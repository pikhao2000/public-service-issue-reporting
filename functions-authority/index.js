const { initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");

initializeApp();
const db = getFirestore();

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to continue.");
  }
  return request.auth.uid;
}

function requireAdmin(request) {
  const uid = requireAuth(request);
  if (request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "Administrator access is required.");
  }
  return uid;
}

function checkAdminProfile(profile) {
  if (profile.get("role") !== "admin" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active admin profile is required.");
  }
}

function requiredText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new HttpsError("invalid-argument", `Enter a valid ${field}.`);
  }
  return value.trim();
}

function documentId(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)
      || /^__.*__$/.test(value)) {
    throw new HttpsError("invalid-argument", `Enter a valid ${field}.`);
  }
  return value;
}

function optionalText(value, field, limit) {
  return value == null || value === "" ? "" : requiredText(value, field, limit);
}

function httpsUrl(value, field, optional = false) {
  const text = optional ? optionalText(value, field, 500) : requiredText(value, field, 500);
  if (!text && optional) return "";
  try {
    const url = new URL(text);
    if (url.protocol === "https:" && !url.username && !url.password) return text;
  } catch (_) {
    // Return the same validation error for invalid URLs.
  }
  throw new HttpsError("invalid-argument", `Enter a valid HTTPS ${field}.`);
}

const supportedStates = new Set([
  "perlis", "kedah", "penang", "perak", "selangor", "negeri-sembilan",
  "melaka", "johor", "pahang", "terengganu", "kelantan", "kuala-lumpur", "putrajaya",
]);

function routingFields(input, email) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new HttpsError("invalid-argument", "Enter routing information.");
  }
  const pairs = Object.entries(input.serviceCategoryIds || {});
  if (!pairs.length || pairs.length > 30 || !Array.isArray(input.coverage)
      || !input.coverage.length || input.coverage.length > 30) {
    throw new HttpsError("invalid-argument", "Enter services and coverage.");
  }
  const serviceCategoryIds = Object.fromEntries(pairs.map(([service, category]) =>
    [documentId(service, "service code"), documentId(category, "category ID")]));
  const coverage = input.coverage.map((area) => {
    if (!area || !Array.isArray(area.stateCodes) || !area.stateCodes.length
        || area.stateCodes.length > supportedStates.size
        || area.stateCodes.some((state) => !supportedStates.has(state))
        || !["partial", "verified"].includes(area.status)) {
      throw new HttpsError("invalid-argument", "Enter valid Peninsular coverage.");
    }
    return {
      stateCodes: [...new Set(area.stateCodes)],
      districtCode: area.districtCode ? documentId(area.districtCode, "district code") : null,
      jurisdictionCode: area.jurisdictionCode ? documentId(area.jurisdictionCode, "jurisdiction code") : null,
      status: area.status,
    };
  });
  const emailVerificationStatus = input.emailVerificationStatus;
  const role = input.role;
  if (!["pending", "verified"].includes(emailVerificationStatus)
      || !["primary", "escalation"].includes(role)) {
    throw new HttpsError("invalid-argument", "Select a verification status and recipient role.");
  }
  const emailEligible = emailVerificationStatus === "verified";
  const lastVerified = optionalText(input.lastVerified, "verification date", 10);
  const verificationSource = httpsUrl(input.verificationSource, "verification source", !emailEligible);
  if ((emailEligible || lastVerified) &&
      (!/^\d{4}-\d{2}-\d{2}$/.test(lastVerified)
      || !Number.isFinite(Date.parse(lastVerified))
      || new Date(lastVerified).toISOString().slice(0, 10) !== lastVerified
      || lastVerified > new Date().toISOString().slice(0, 10))) {
    throw new HttpsError("invalid-argument", "Enter a valid past or current verification date.");
  }
  if (emailEligible && /(?:\.invalid|\.test|\.example)$/i.test(email)) {
    throw new HttpsError("invalid-argument", "Use an official complaint address.");
  }
  const providerCode = input.providerCode ? documentId(input.providerCode, "provider code") : null;
  if (serviceCategoryIds.internet && !providerCode) {
    throw new HttpsError("invalid-argument", "Enter a provider code for internet service.");
  }
  const publicRouting = {
    organizationType: documentId(input.organizationType, "organization type"),
    categoryIds: [...new Set(Object.values(serviceCategoryIds))],
    serviceCodes: Object.keys(serviceCategoryIds),
    serviceCategoryIds, coverage, role, providerCode, emailEligible,
  };
  return {
    publicRouting,
    privateRouting: {
      ...publicRouting, emailVerificationStatus, verificationSource, lastVerified,
      hotline: optionalText(input.hotline, "hotline", 40),
      website: httpsUrl(input.website, "official website", true),
      complaintPortalUrl: httpsUrl(input.complaintPortalUrl, "complaint portal", true),
    },
  };
}

exports.saveAuthority = onCall({minInstances: 0, maxInstances: 1}, async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const id = documentId(data.authorityId, "authority ID");
  const authorityName = requiredText(data.authorityName, "authority name", 160);
  const shortName = requiredText(data.shortName, "abbreviation", 32);
  const state = requiredText(data.state, "state", 80);
  const jurisdiction = requiredText(data.jurisdiction, "jurisdiction", 160);
  const complaintEmail = requiredText(data.complaintEmail, "complaint email", 254);
  const contactPhone = optionalText(data.contactPhone, "contact phone", 40);
  if (typeof data.isActive !== "boolean" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(complaintEmail)) {
    throw new HttpsError("invalid-argument", "Enter a valid complaint email and active status.");
  }
  const directory = { authorityName, shortName, state, jurisdiction, isActive: data.isActive };
  const routing = data.routing === undefined ? null : routingFields(data.routing, complaintEmail);
  const privateRef = db.collection("authorities").doc(id);
  const publicRef = db.collection("publicAuthorities").doc(id);

  await db.runTransaction(async (transaction) => {
    checkAdminProfile(await transaction.get(db.collection("users").doc(uid)));
    const previous = await transaction.get(privateRef);
    if (routing) {
      const categories = await transaction.getAll(
        ...routing.publicRouting.categoryIds.map((id) => db.collection("categories").doc(id)));
      if (categories.some((category) => category.get("isActive") !== true)) {
        throw new HttpsError("invalid-argument", "Select existing active categories.");
      }
    }
    const privateUpdate = {
      ...directory,
      complaintEmail,
      contactPhone,
    };
    const publicUpdate = {...directory};
    if (routing) {
      privateUpdate.routing = routing.privateRouting;
      publicUpdate.routing = routing.publicRouting;
    } else if (previous.get("routing") && previous.get("complaintEmail") !== complaintEmail) {
      privateUpdate.routing = {emailEligible: false, emailVerificationStatus: "pending"};
      publicUpdate.routing = {emailEligible: false};
    }
    const mergeFields = (update) => Object.keys(update).flatMap((key) =>
      key === "routing" ? Object.keys(update.routing).map((field) => `routing.${field}`) : key);
    transaction.set(privateRef, privateUpdate, {mergeFields: mergeFields(privateUpdate)});
    transaction.set(publicRef, publicUpdate, {mergeFields: mergeFields(publicUpdate)});
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "save_authority",
      targetType: "authority",
      targetId: id,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { authorityId: id };
});
