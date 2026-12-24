const { createHash } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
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

const approvedImportIds = new Set([
  "mbpp", "jkr", "tnb", "jps", "iwk", "swcorp", "unifi", "cfm", "ranhill-saj",
  "pbapp", "sada", "aksb", "satu", "paip", "lap", "samb", "mdkp", "kdebwm",
]);
const importServiceCategories = new Map([
  ...["municipal_streetlight", "municipal_road", "public_facility", "jkr_road",
    "electricity_supply", "tnb_streetlight", "river_flooding", "internet",
    "telecom_consumer_complaint", "water_supply"].map((service) => [service, "infrastructure"]),
  ...["waste", "local_drainage", "jps_drainage", "sewerage"].map((service) => [service, "sanitation"]),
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

// Directory lists are unordered sets. Persist the reviewed order but compare normalized content.
function canonicalDirectoryJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalDirectoryJson).sort().join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) =>
      `${JSON.stringify(key)}:${canonicalDirectoryJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const sepangPublicRouting = {
  organizationType: "municipal_council",
  categoryIds: ["infrastructure"],
  serviceCodes: ["municipal_streetlight", "municipal_road", "public_facility"],
  serviceCategoryIds: {
    municipal_streetlight: "infrastructure", municipal_road: "infrastructure", public_facility: "infrastructure",
  },
  role: "primary", providerCode: null, emailEligible: true,
  coverage: [{stateCodes: ["selangor"], districtCode: null, jurisdictionCode: "mps-sepang", status: "verified"}],
};
const sepangPrivateRouting = {
  ...sepangPublicRouting,
  emailVerificationStatus: "verified",
  verificationSource: "https://www.mpsepang.gov.my/jabatan-pengurusan/",
  lastVerified: "2026-12-23",
};
const sepangBaselineDigests = [
  "dafac0b89fe324d373b49720d63ed809b75c720d484d47d701cb503792b4b11c",
  "a64d2cc6e2e12efb115032dc938dd53c3e19c73472c157a619a2d1e225220424",
];
const sepangRefs = [db.doc("authorities/sepang"), db.doc("publicAuthorities/sepang")];
const sepangCategoryRef = db.doc("categories/infrastructure");
const pilotConfigRef = db.doc("routingConfig/pilot");

function hasExactKeys(data, keys) {
  return Object.keys(data).length === keys.length && keys.every((key) => Object.hasOwn(data, key));
}

function sameDirectoryData(actual, expected) {
  return canonicalDirectoryJson(actual) === canonicalDirectoryJson(expected);
}

function directoryDigest(value) {
  return createHash("sha256").update(canonicalDirectoryJson(value)).digest("hex");
}

function checkSepangBaseline(records) {
  if (records.some((record, index) => {
    if (!record.exists) return true;
    const {routing, ...baseline} = record.data();
    return directoryDigest(baseline) !== sepangBaselineDigests[index];
  })) {
    throw new HttpsError("failed-precondition", "The Sepang directory pair differs from the approved baseline.");
  }
}

function verifiedAudit(snapshot, fields) {
  return snapshot.exists && typeof snapshot.get("adminId") === "string" && Boolean(snapshot.get("createdAt")) &&
    Object.entries(fields).every(([key, value]) => snapshot.get(key) === value);
}

function writeAudit(transaction, ref, fields, uid) {
  transaction.create(ref, {...fields, adminId: uid, createdAt: FieldValue.serverTimestamp()});
}

async function enrichSepang(uid, data) {
  if (!hasExactKeys(data, ["operation", "authorityId"]) || data.authorityId !== "sepang") {
    throw new HttpsError("invalid-argument", "Only the approved Sepang routing update is supported.");
  }
  const ref = db.doc("adminLogs/authority_sepang_routing_v1");
  const fields = {actionType: "enrich_authority_routing", targetType: "authority", targetId: "sepang",
    routingDigest: directoryDigest([sepangPrivateRouting, sepangPublicRouting])};
  const result = {authorityId: "sepang", auditId: ref.id};
  return db.runTransaction(async (transaction) => {
    const [admin, privateRecord, publicRecord, category, audit] = await transaction.getAll(
      db.doc(`users/${uid}`), ...sepangRefs, sepangCategoryRef, ref);
    checkAdminProfile(admin);
    checkSepangBaseline([privateRecord, publicRecord]);
    const privateExisting = privateRecord.get("routing");
    const publicExisting = publicRecord.get("routing");
    if (audit.exists) {
      if (verifiedAudit(audit, fields) && sameDirectoryData(privateExisting, sepangPrivateRouting) &&
          sameDirectoryData(publicExisting, sepangPublicRouting)) return result;
      throw new HttpsError("already-exists", "The Sepang routing audit or directory pair conflicts.");
    }
    if (privateExisting !== undefined || publicExisting !== undefined || category.get("isActive") !== true) {
      throw new HttpsError("failed-precondition", "Sepang has existing routing or its category is unavailable.");
    }
    transaction.update(sepangRefs[0], {routing: sepangPrivateRouting});
    transaction.update(sepangRefs[1], {routing: sepangPublicRouting});
    writeAudit(transaction, ref, fields, uid);
    return result;
  });
}

const pilotOperations = new Map([
  ["prepareRoutingPilot", "prepare"], ["enableRoutingPilot", "enable"], ["disableRoutingPilot", "disable"],
]);

async function changePilot(uid, data, step) {
  if (!hasExactKeys(data, ["operation"])) {
    throw new HttpsError("invalid-argument", "Pilot operations use the preset scope.");
  }
  const adminRef = db.doc(`users/${uid}`);
  const auditRef = db.doc(`adminLogs/routing_pilot_v1_${step}`);
  const fields = {actionType: `${step}_routing_pilot`, targetType: "routing_config", targetId: "pilot"};
  const result = (enabled, audited = true) => ({enabled, auditId: audited ? auditRef.id : null});

  if (step === "disable") {
    return db.runTransaction(async (transaction) => {
      const [admin, config, audit] = await transaction.getAll(adminRef, pilotConfigRef, auditRef);
      checkAdminProfile(admin);
      if (audit.exists && (!verifiedAudit(audit, fields) || config.get("enabled") !== false)) {
        throw new HttpsError("failed-precondition", "The pilot shutdown audit conflicts with its current state.");
      }
      if (!config.exists || config.get("enabled") === false) return result(false, audit.exists);
      transaction.update(pilotConfigRef, {enabled: false});
      writeAudit(transaction, auditRef, fields, uid);
      return result(false);
    });
  }

  await adminRef.get().then(checkAdminProfile);
  const citizenUid = process.env.AUTHORITY_PILOT_CITIZEN_UID;
  const androidBuild = process.env.AUTHORITY_PILOT_ANDROID_BUILD;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(citizenUid || "") || /^__.*__$/.test(citizenUid) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(androidBuild || "")) {
    throw new HttpsError("failed-precondition", "The approved pilot account and build are not configured.");
  }
  const citizen = await getAuth().getUser(citizenUid).catch((error) => {
    if (error.code === "auth/user-not-found") {
      throw new HttpsError("failed-precondition", "The approved Citizen account is unavailable.");
    }
    throw error;
  });
  if (citizen.disabled || citizen.customClaims?.admin === true) {
    throw new HttpsError("failed-precondition", "The approved account must be an enabled Citizen.");
  }
  const scope = {citizenUids: [citizenUid], supportedBuilds: [androidBuild], stateCodes: ["selangor"], authorityIds: ["sepang"]};
  const configDigest = directoryDigest(scope);
  const prepareRef = db.doc("adminLogs/routing_pilot_v1_prepare");
  const disableRef = db.doc("adminLogs/routing_pilot_v1_disable");
  return db.runTransaction(async (transaction) => {
    const refs = [adminRef, db.doc(`users/${citizenUid}`), pilotConfigRef, ...sepangRefs, sepangCategoryRef, prepareRef];
    if (step === "enable") refs.push(auditRef, disableRef);
    const [admin, profile, config, privateRecord, publicRecord, category, prepared, enabled, disabled] =
      await transaction.getAll(...refs);
    checkAdminProfile(admin);
    const configEnabled = config.get("enabled");
    const preparedFields = {...fields, actionType: "prepare_routing_pilot", configDigest};
    if (config.exists || prepared.exists || enabled?.exists || disabled?.exists) {
      if (!verifiedAudit(prepared, preparedFields) || typeof configEnabled !== "boolean" ||
          !sameDirectoryData(config.data(), {...scope, enabled: configEnabled})) {
        throw new HttpsError("failed-precondition", "The installed pilot configuration conflicts with the approved scope.");
      }
      if (step === "prepare") return result(configEnabled);
      if (configEnabled && !disabled.exists && verifiedAudit(enabled, {...fields, configDigest})) return result(true);
      if (configEnabled || enabled.exists || disabled.exists) {
        throw new HttpsError("failed-precondition", "This pilot activation has already been used or conflicts with the audit.");
      }
    } else if (step === "enable") {
      throw new HttpsError("failed-precondition", "Prepare the disabled pilot before enabling it.");
    }
    checkSepangBaseline([privateRecord, publicRecord]);
    if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active" ||
        category.get("isActive") !== true || !sameDirectoryData(privateRecord.get("routing"), sepangPrivateRouting) ||
        !sameDirectoryData(publicRecord.get("routing"), sepangPublicRouting)) {
      throw new HttpsError("failed-precondition", "Pilot readiness requires the approved active Citizen, Sepang routing and category.");
    }
    const activating = step === "enable";
    if (activating) transaction.update(pilotConfigRef, {enabled: true});
    else transaction.create(pilotConfigRef, {...scope, enabled: false});
    writeAudit(transaction, auditRef, {...fields, configDigest}, uid);
    return result(activating);
  });
}

async function importAuthority({uid, id, data, directory, routing, complaintEmail, contactPhone,
  privateRef, publicRef}) {
  if (!approvedImportIds.has(id) || directory.isActive !== false ||
      (data.routingRequired !== undefined && data.routingRequired !== false) ||
      routing?.publicRouting.emailEligible !== true) {
    throw new HttpsError("invalid-argument", "Import an approved inactive authority with verified routing.");
  }
  const {publicRouting, privateRouting} = routing;
  if (Object.entries(publicRouting.serviceCategoryIds).some(([service, category]) =>
    importServiceCategories.get(service) !== category)) {
    throw new HttpsError("invalid-argument", "Select approved service and category mappings.");
  }
  const evidence = data.routing.coverageEvidence;
  if (!Array.isArray(evidence) || !evidence.length || evidence.length > 30) {
    throw new HttpsError("invalid-argument", "Enter official coverage evidence.");
  }
  const coverageEvidence = [...new Set(evidence.map((url) => httpsUrl(url, "coverage evidence")))];
  const privateImportRouting = {...privateRouting, coverageEvidence};
  for (const field of ["hotline", "website", "complaintPortalUrl"]) {
    if (data.routing[field] === null) privateImportRouting[field] = null;
  }
  const privateRecord = {...directory, complaintEmail, contactPhone, routing: privateImportRouting};
  const publicRecord = {...directory, routing: publicRouting};
  const normalizedPrivate = canonicalDirectoryJson(privateRecord);
  const normalizedPublic = canonicalDirectoryJson(publicRecord);
  const importDigest = createHash("sha256").update(canonicalDirectoryJson([privateRecord, publicRecord])).digest("hex");
  const auditRef = db.collection("adminLogs").doc(`authority_import_v1_${id}`);
  const auditFields = {actionType: "save_authority", targetType: "authority", targetId: id, importDigest};
  const result = {authorityId: id, auditId: auditRef.id};

  return db.runTransaction(async (transaction) => {
    const [profile, existingPrivate, existingPublic, audit] = await transaction.getAll(
      db.collection("users").doc(uid), privateRef, publicRef, auditRef);
    checkAdminProfile(profile);
    if (existingPrivate.exists !== existingPublic.exists) {
      throw new HttpsError("failed-precondition", "The authority directory pair is incomplete. Manual review is required.");
    }
    if (audit.exists && (!existingPrivate.exists ||
        Object.entries(auditFields).some(([key, value]) => audit.get(key) !== value) ||
        typeof audit.get("adminId") !== "string" || !audit.get("createdAt"))) {
      throw new HttpsError("already-exists", "The authority import audit conflicts with this request.");
    }
    if (existingPrivate.exists) {
      if (audit.exists && canonicalDirectoryJson(existingPrivate.data()) === normalizedPrivate &&
          canonicalDirectoryJson(existingPublic.data()) === normalizedPublic) return result;
      throw new HttpsError("already-exists", "The authority ID is already in use or has changed since import.");
    }
    const categories = await transaction.getAll(...publicRouting.categoryIds.map((categoryId) =>
      db.collection("categories").doc(categoryId)));
    if (categories.some((category) => category.get("isActive") !== true)) {
      throw new HttpsError("invalid-argument", "Select existing active categories.");
    }
    transaction.create(privateRef, privateRecord);
    transaction.create(publicRef, publicRecord);
    transaction.create(auditRef, {...auditFields, adminId: uid, createdAt: FieldValue.serverTimestamp()});
    return result;
  });
}

exports.saveAuthority = onCall({minInstances: 0, maxInstances: 1}, async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  if (data.operation === "enrichSepangRouting") return enrichSepang(uid, data);
  const pilotStep = pilotOperations.get(data.operation);
  if (pilotStep) return changePilot(uid, data, pilotStep);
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
  if (data.operation === "import") {
    return importAuthority({uid, id, data, directory, routing, complaintEmail, contactPhone, privateRef, publicRef});
  }
  if (data.operation !== undefined) {
    throw new HttpsError("invalid-argument", "Unknown authority save operation.");
  }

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
