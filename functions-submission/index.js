const { initializeApp } = require("firebase-admin/app");
const { FieldValue, GeoPoint, getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const app = initializeApp();
const db = getFirestore();
const { onObjectFinalized } = require("firebase-functions/v2/storage");

exports.recordIssueAttachment = onObjectFinalized({retry: true}, async (event) => {
  // Google Cloud's legacy event signature unwraps Storage CloudEvent data.
  const file = event?.data ?? event;
  if (file?.bucket !== app.options.storageBucket || typeof file.name !== "string" || !file.name) {
    throw new Error("Invalid Storage finalization event or bucket.");
  }
  if (!file.name.startsWith("issueMedia/")) return;
  const match = /^issueMedia\/([A-Za-z0-9_-]{1,128})\/([0-4])$/.exec(file.name);
  const size = Number(file.size);
  const uploadedAt = new Date(file.timeCreated);
  if (!match || /^__.*__$/.test(match[1]) || !Number.isSafeInteger(size) || size < 1
      || size > 20 * 1024 * 1024 || !Number.isFinite(uploadedAt.getTime())
      || !/^(image\/(jpeg|png|webp)|video\/mp4)$/.test(file.contentType)) {
    throw new Error("Invalid issue attachment path or metadata.");
  }
  const issue = db.collection("issues").doc(match[1]);
  const attachment = issue.collection("attachments").doc(match[2]);
  await db.runTransaction(async (transaction) => {
    if (!(await transaction.get(issue)).exists || (await transaction.get(attachment)).exists) return;
    transaction.create(attachment, {
      mediaType: file.contentType?.startsWith("video/") ? "video" : "image",
      storagePath: file.name,
      fileSize: size,
      uploadedAt,
      displayName: file.metadata?.displayName || match[2],
    });
  });
});

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to continue.");
  }
  return request.auth.uid;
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

function readLocation(value) {
  if (value == null) return null;
  const { latitude, longitude } = value;
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
      || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new HttpsError("invalid-argument", "Enter a valid location.");
  }
  return new GeoPoint(latitude, longitude);
}

function normalizeAddress(address) {
  return address.toLowerCase().normalize("NFKC").replace(/[\p{P}\s]+/gu, " ").trim();
}

const routingStates = new Set([
  "perlis", "kedah", "penang", "perak", "selangor", "negeri-sembilan",
  "melaka", "johor", "pahang", "terengganu", "kelantan", "kuala-lumpur", "putrajaya",
]);

const pilotRef = db.doc("routingConfig/pilot");

function routingAvailable(authority) {
  return authority.get("isActive") === true || authority.get("routingAvailable") === true;
}

function activePilot(config, uid, build) {
  return config?.enabled === true && typeof build === "string"
    && Array.isArray(config.supportedBuilds) && config.supportedBuilds.includes(build)
    && Array.isArray(config.citizenUids) && config.citizenUids.includes(uid)
    && Array.isArray(config.authorityIds) && config.authorityIds.length > 0
    && config.authorityIds.length <= 19 && config.authorityIds.every((id) =>
      typeof id === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(id) && !/^__.*__$/.test(id))
    && Array.isArray(config.stateCodes) && config.stateCodes.length > 0
    && config.stateCodes.every((state) => routingStates.has(state));
}

function eligibleEmail(routing, email) {
  return routing?.emailEligible === true && routing.emailVerificationStatus === "verified"
    && typeof routing.verificationSource === "string" && routing.verificationSource.startsWith("https://")
    && typeof routing.lastVerified === "string" && /^\d{4}-\d{2}-\d{2}$/.test(routing.lastVerified)
    && typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    && !/(?:\.invalid|\.test|\.example|@example\.(?:com|net|org))$/i.test(email);
}

function requireActiveCitizen(profile, request) {
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active"
      || request.auth.token.admin === true) {
    throw new HttpsError("permission-denied", "An active citizen account is required.");
  }
}

async function readPilot(uid, request, build) {
  return db.runTransaction(async (transaction) => {
    const [profile, configDoc] = await transaction.getAll(db.doc(`users/${uid}`), pilotRef);
    requireActiveCitizen(profile, request);
    const config = configDoc.data();
    if (!activePilot(config, uid, build)) return {authorities: []};

    const records = await transaction.getAll(...[...new Set(config.authorityIds)]
      .map((id) => db.collection("authorities").doc(id)));
    const authorities = [];
    const categoryIds = new Set();
    for (const record of records) {
      const routing = record.get("routing");
      const name = record.get("authorityName");
      if (!routingAvailable(record) || typeof name !== "string" || !name.trim()
          || !eligibleEmail(routing, record.get("complaintEmail"))
          || !["primary", "escalation"].includes(routing.role)) continue;
      const coverage = (Array.isArray(routing.coverage) ? routing.coverage : [])
        .filter((area) => area?.status === "verified" && Array.isArray(area.stateCodes))
        .map((area) => ({
          status: "verified",
          stateCodes: area.stateCodes.filter((state) => config.stateCodes.includes(state)),
          districtCode: area.districtCode ?? null,
          jurisdictionCode: area.jurisdictionCode ?? null,
        }))
        .filter((area) => area.stateCodes.length > 0);
      if (!coverage.length) continue;
      const pairs = Object.entries(routing.serviceCategoryIds || {}).filter(([service, category]) =>
        /^[A-Za-z0-9_-]{1,128}$/.test(service) && typeof category === "string"
        && /^[A-Za-z0-9_-]{1,128}$/.test(category) && !/^__.*__$/.test(category)
        && (service !== "internet" || Boolean(routing.providerCode)));
      for (const [, category] of pairs) categoryIds.add(category);
      authorities.push({id: record.id, authorityName: name, coverage, pairs, routing});
    }
    if (!categoryIds.size || categoryIds.size > 30) return {authorities: []};
    const categories = await transaction.getAll(...[...categoryIds].map((id) => db.collection("categories").doc(id)));
    const active = new Set(categories.filter((category) => category.get("isActive") === true).map((category) => category.id));
    const result = authorities.flatMap(({id, authorityName, coverage, pairs, routing}) => {
      const eligible = pairs.filter(([, category]) => active.has(category));
      if (!eligible.length) return [];
      return [{id, authorityName, isActive: true, routing: {
        emailEligible: true, role: routing.role, providerCode: routing.providerCode ?? null, coverage,
        serviceCategoryIds: Object.fromEntries(eligible),
        categoryIds: [...new Set(eligible.map(([, category]) => category))],
        serviceCodes: eligible.map(([service]) => service),
      }}];
    });
    if (!result.some((authority) => authority.routing.role === "primary")) return {authorities: []};
    return {authorities: result,
      categories: Object.fromEntries(categories.filter((category) => active.has(category.id))
        .map((category) => [category.id, category.get("categoryName") || category.id])),
    };
  });
}

function readRouting(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)
      || Object.keys(value).some((key) => ![
        "stateCode", "districtCode", "jurisdictionCode", "serviceCode", "providerCode", "role",
      ].includes(key))) {
    throw new HttpsError("invalid-argument", "Send only the selected routing details.");
  }
  if (!routingStates.has(value.stateCode) || !["primary", "escalation"].includes(value.role)) {
    throw new HttpsError("invalid-argument", "Choose a supported state and recipient role.");
  }
  return {
    stateCode: value.stateCode,
    districtCode: value.districtCode == null ? null : documentId(value.districtCode, "district"),
    jurisdictionCode: value.jurisdictionCode == null ? null : documentId(value.jurisdictionCode, "jurisdiction"),
    serviceCode: documentId(value.serviceCode, "service"),
    providerCode: value.providerCode == null ? null : documentId(value.providerCode, "provider"),
    role: value.role,
  };
}

function validateRouting(selection, authority, categoryId, email) {
  if (!selection) {
    if (authority.get("routingRequired") === true) {
      throw new HttpsError("failed-precondition", "Confirm the responsible authority using the routing form.");
    }
    return;
  }
  const routing = authority.get("routing");
  if (!eligibleEmail(routing, email)) {
    throw new HttpsError("failed-precondition", "Choose an authority with a verified complaint email.");
  }
  if (!Object.hasOwn(routing.serviceCategoryIds || {}, selection.serviceCode)
      || routing.serviceCategoryIds[selection.serviceCode] !== categoryId
      || routing.role !== selection.role) {
    throw new HttpsError("failed-precondition", "This authority does not match the selected category, service or recipient role.");
  }
  const expectedProvider = routing.providerCode ?? null;
  if (expectedProvider !== selection.providerCode ||
      (selection.serviceCode === "internet" && !expectedProvider)) {
    throw new HttpsError("failed-precondition", "Confirm the correct service provider.");
  }
  if (!Array.isArray(routing.coverage) || !routing.coverage.some((area) =>
    area?.status === "verified" && Array.isArray(area.stateCodes)
    && area.stateCodes.includes(selection.stateCode)
    && (area.districtCode == null || area.districtCode === selection.districtCode)
    && (area.jurisdictionCode == null || area.jurisdictionCode === selection.jurisdictionCode))) {
    throw new HttpsError("failed-precondition", "Confirm a location in this authority’s verified service area.");
  }
}

exports.submitIssue = onCall({minInstances: 0, maxInstances: 1}, async (request) => {
  const uid = requireAuth(request);
  const data = request.data || {};
  if (data.action === "routingReadiness") return readPilot(uid, request, data.routingBuild);
  const requestId = requiredText(data.requestId, "submission ID", 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new HttpsError("invalid-argument", "Use a UUID v4 submission ID.");
  }
  const authorityId = documentId(data.authorityId, "authority");
  const categoryId = documentId(data.categoryId, "category");
  const title = requiredText(data.title, "title", 120);
  const description = requiredText(data.description, "description", 5000);
  const address = requiredText(data.address, "address", 500);
  const location = readLocation(data.location);
  const routing = Object.hasOwn(data, "routing") ? readRouting(data.routing) : null;
  const issue = db.collection("issues").doc(requestId.toLowerCase());

  await db.runTransaction(async (transaction) => {
    const [profile, existing] = await transaction.getAll(
      db.collection("users").doc(uid), issue,
    );
    requireActiveCitizen(profile, request);
    if (existing.exists) {
      if (existing.get("userId") !== uid) {
        throw new HttpsError("already-exists", "This submission ID is already in use.");
      }
      const previousRouting = existing.get("routing");
      if ((previousRouting || routing) &&
          (!previousRouting || !routing || existing.get("authorityId") !== authorityId
          || existing.get("categoryId") !== categoryId
          || Object.entries(routing).some(([key, value]) => previousRouting[key] !== value))) {
        throw new HttpsError("already-exists", "This report was already saved with a different routing selection.");
      }
      return;
    }

    const [authority, category] = await transaction.getAll(
      db.collection("authorities").doc(authorityId),
      db.collection("categories").doc(categoryId),
    );
    const recipientEmail = authority.get("complaintEmail");
    const available = routing ? routingAvailable(authority) : authority.get("isActive") === true;
    if (!available || typeof recipientEmail !== "string"
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)
        || category.get("isActive") !== true) {
      throw new HttpsError("failed-precondition", "Choose an active authority and category.");
    }
    validateRouting(routing, authority, categoryId, recipientEmail);
    if (routing && (authority.get("isActive") !== true ||
        process.env.FUNCTIONS_EMULATOR !== "true" || data.routingBuild != null)) {
      const config = (await transaction.get(pilotRef)).data();
      if (!activePilot(config, uid, data.routingBuild) || !config.authorityIds.includes(authorityId)
          || !config.stateCodes.includes(routing.stateCode)) {
        throw new HttpsError("failed-precondition", "The routing pilot is unavailable for this selection. You can keep your draft and try again later.");
      }
    }

    const timestamp = FieldValue.serverTimestamp();
    transaction.create(issue, {
      userId: uid,
      authorityId,
      categoryId,
      categoryName: category.get("categoryName") || categoryId,
      authorityName: authority.get("authorityName") || authorityId,
      title,
      description,
      address,
      normalizedAddress: normalizeAddress(address),
      location,
      ...(routing ? { routing } : {}),
      status: "pending",
      moderationStatus: "pending_review",
      aiAssisted: data.aiAssisted === true,
      voteCount: 0,
      commentCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    transaction.create(issue.collection("statusLogs").doc("submission"), {
      previousStatus: null,
      newStatus: "pending",
      updatedAt: timestamp,
    });
    transaction.create(issue.collection("emailLogs").doc("attempt-1"), {
      recipientEmail,
      deliveryStatus: "queued",
      attemptNo: 1,
      queuedAt: timestamp,
      sentAt: null,
      lastAttemptAt: null,
      errorMessage: null,
    });
  });

  return { issueId: issue.id };
});
