const { createHash } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { FieldValue, GeoPoint, getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { authorityFingerprint, containsPin, readApprovals, matchesApprovedScope } = require("./general_routing");
const { assistedApprovals, assistedDirectoryEntry, ordinaryAssistedMatches,
  restrictedAssistedMatches } = require("./assisted_routing");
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
const generalRef = db.doc("routingConfig/general");
const assistedRef = db.doc("routingConfig/assisted");
const assistedAudit = (step, revision) => db.doc(`adminLogs/assisted_routing_${step}_${revision}`);
const smokeId = "fyp-controlled-routing-smoke-v1";
const smokeName = "TEST ONLY — FYP Controlled Inbox";
const smokeTitle = "TEST ONLY — FYP routed streetlight smoke test";
const smokeConfigRef = db.doc("routingConfig/controlledSmoke");
const smokeSelection = {
  stateCode: "selangor", districtCode: "sepang", jurisdictionCode: "mps-sepang",
  serviceCode: "municipal_streetlight", providerCode: null, role: "primary",
};

function smokeMatchesAccount(config, uid, build) {
  return config?.authorityId === smokeId && config.citizenUid === uid &&
    typeof build === "string" && config.build === build;
}

function smokeIsOpen(config, pilot) {
  return config?.enabled === true && config.closed === false &&
    config.expiresAt?.toMillis() > Date.now() && pilot?.enabled === false &&
    pilot.cycleId === config.previousCycleId;
}

function smokeRecipient(authority, config) {
  const email = authority.get("complaintEmail");
  return authority.get("testOnly") === true && authority.get("isActive") === false &&
    authority.get("authorityName") === smokeName && authority.get("recipientSource") === "owner_confirmed" &&
    typeof email === "string" && createHash("sha256").update(email).digest("hex") === config.inboxDigest
    ? email : null;
}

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

function approvedAuthority(approval, record) {
  if (!approval || !record.exists || record.id === smokeId || record.get("testOnly") === true) return false;
  const routing = record.get("routing");
  return routing?.role === "primary" && eligibleEmail(routing, record.get("complaintEmail"))
    && typeof record.get("isActive") === "boolean"
    && approval.authorityFingerprint === authorityFingerprint(record.data())
    && Array.isArray(routing.coverage) && routing.coverage.some((area) => matchesApprovedScope(approval, area));
}

async function readRoutingReadiness(uid, request, build, supportsGeneral, supportsAssisted) {
  return db.runTransaction(async (transaction) => {
    const [profile, configDoc, smokeDoc] = await transaction.getAll(db.doc(`users/${uid}`), pilotRef, smokeConfigRef);
    requireActiveCitizen(profile, request);
    const config = configDoc.data();
    const smoke = smokeDoc.data();
    if (smokeIsOpen(smoke, config) && smokeMatchesAccount(smoke, uid, build) && smoke.issueId === null) {
      const [authority, category] = await transaction.getAll(db.doc(`authorities/${smokeId}`), db.doc("categories/infrastructure"));
      if (category.get("isActive") !== true || !smokeRecipient(authority, smoke)) {
        return supportsGeneral ? {mode: "unavailable", authorities: []} : {authorities: []};
      }
      return {...(supportsGeneral ? {mode: "pilot"} : {}), categories: {infrastructure: category.get("categoryName") || "infrastructure"},
        authorities: [{id: smokeId, authorityName: smokeName, isActive: true, routing: {
          emailEligible: true, role: "primary", providerCode: null,
          serviceCategoryIds: {municipal_streetlight: "infrastructure"},
          categoryIds: ["infrastructure"], serviceCodes: ["municipal_streetlight"],
          coverage: [{status: "verified", stateCodes: ["selangor"], districtCode: "sepang", jurisdictionCode: "mps-sepang"}],
        }}]};
    }
    const pilot = activePilot(config, uid, build);
    const unavailable = supportsGeneral ? {mode: "unavailable", authorities: []} : {authorities: []};
    let general;
    let assisted;
    if (!pilot) {
      if (!supportsGeneral) return {authorities: []};
      general = (await transaction.get(generalRef)).data();
      if (general?.enabled !== true) {
        general = null;
        if (supportsAssisted && config?.enabled !== true && !smokeIsOpen(smoke, config)) {
          assisted = (await transaction.get(assistedRef)).data();
        }
        if (assisted?.enabled !== true) return {mode: "disabled", authorities: []};
      }
    }
    const approvals = general ? readApprovals(general, routingStates) : null;
    if (general && (!approvals || config?.enabled === true || smokeIsOpen(smoke, config))) return unavailable;
    const assistedApproval = assisted ? assistedApprovals(assisted) : null;
    if (assisted && !assistedApproval) return unavailable;
    if (assisted) {
      const allowed = assisted.access === "restricted" && assisted.citizenUid === uid && assisted.build === build
        ? restrictedAssistedMatches(assisted, await transaction.get(assistedAudit("open", assisted.revision)), uid, build)
        : assisted.access === "ordinary" &&
          ordinaryAssistedMatches(assisted, await transaction.get(assistedAudit("activate", assisted.revision)), build);
      if (!allowed) return {mode: "disabled", authorities: []};
    }

    const ids = pilot ? [...new Set(config.authorityIds)] : [...(approvals ?? assistedApproval).keys()];
    const records = await transaction.getAll(...ids
      .map((id) => db.collection("authorities").doc(id)));
    const authorities = [];
    const categoryIds = new Set();
    for (const record of records) {
      if (record.id === smokeId || record.get("testOnly") === true) continue;
      const approval = approvals?.get(record.id);
      const assistedEntry = assisted && assistedDirectoryEntry(record, assistedApproval.get(record.id));
      const routing = record.get("routing");
      const name = record.get("authorityName");
      if ((assisted ? !assistedEntry : general ? !approvedAuthority(approval, record) : !routingAvailable(record))
          || typeof name !== "string" || !name.trim()
          || !eligibleEmail(routing, record.get("complaintEmail"))
          || !["primary", "escalation"].includes(routing.role)) continue;
      const coverage = assistedEntry?.coverage ?? (Array.isArray(routing.coverage) ? routing.coverage : [])
        .filter((area) => general ? matchesApprovedScope(approval, area)
          : area?.status === "verified" && Array.isArray(area.stateCodes))
        .map((area) => ({
          status: "verified",
          stateCodes: general ? [approval.stateCode] : area.stateCodes.filter((state) => config.stateCodes.includes(state)),
          districtCode: area.districtCode ?? null,
          jurisdictionCode: area.jurisdictionCode ?? null,
        }))
        .filter((area) => area.stateCodes.length > 0);
      if (!coverage.length) continue;
      const pairs = assistedEntry?.pairs ?? Object.entries(routing.serviceCategoryIds || {}).filter(([service, category]) =>
        /^[A-Za-z0-9_-]{1,128}$/.test(service) && typeof category === "string"
        && /^[A-Za-z0-9_-]{1,128}$/.test(category) && !/^__.*__$/.test(category)
        && (!general || approval.serviceCodes.includes(service))
        && (service !== "internet" || Boolean(routing.providerCode)));
      for (const [, category] of pairs) categoryIds.add(category);
      authorities.push({id: record.id, authorityName: name, coverage, pairs, routing, approval});
    }
    if (!categoryIds.size || categoryIds.size > 30) return unavailable;
    const categories = await transaction.getAll(...[...categoryIds].map((id) => db.collection("categories").doc(id)));
    const active = new Set(categories.filter((category) => category.get("isActive") === true).map((category) => category.id));
    const result = authorities.flatMap(({id, authorityName, coverage, pairs, routing, approval}) => {
      const eligible = pairs.filter(([, category]) => active.has(category));
      if (!eligible.length) return [];
      const boundary = general ? JSON.stringify({type: "Polygon", coordinates: approval.rings}) : null;
      return [{id, authorityName, isActive: true, ...(boundary ? {boundary} : {}), routing: {
        emailEligible: true, role: routing.role, providerCode: routing.providerCode ?? null, coverage,
        serviceCategoryIds: Object.fromEntries(eligible),
        categoryIds: [...new Set(eligible.map(([, category]) => category))],
        serviceCodes: eligible.map(([service]) => service),
      }}];
    });
    if (!result.some((authority) => authority.routing.role === "primary")) return unavailable;
    return {...(supportsGeneral ? {mode: assisted ? "assisted" : general ? "general" : "pilot"} : {}),
      ...((general || assisted) ? {revision: (general ?? assisted).revision} : {}), authorities: result,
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
  if (data.action === "routingReadiness") {
    return readRoutingReadiness(uid, request, data.routingBuild, data.routingProtocol === 2, data.assistedProtocol === 1);
  }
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
  const generalRevision = Object.hasOwn(data, "generalRoutingRevision")
    ? documentId(data.generalRoutingRevision, "routing revision") : null;
  const assistedRevision = Object.hasOwn(data, "assistedRoutingRevision")
    ? documentId(data.assistedRoutingRevision, "assisted routing revision") : null;
  const issue = db.collection("issues").doc(requestId.toLowerCase());
  const controlled = authorityId === smokeId;
  if (assistedRevision ? (!routing || !location || controlled || generalRevision ||
      data.confirmedResponsibility !== true ||
      ["recipientEmail", "emailEligible", "routingMethod", "routingAvailable"].some((key) => Object.hasOwn(data, key)))
    : Object.hasOwn(data, "confirmedResponsibility")) {
    throw new HttpsError("invalid-argument", "Confirm the location and service responsibility in the assisted form.");
  }
  if (generalRevision && (!routing || controlled)) {
    throw new HttpsError("invalid-argument", "Choose a responsible authority using the current routing form.");
  }
  if (controlled && (Object.hasOwn(data, "recipientEmail") || data.aiAssisted === true ||
      title !== smokeTitle || categoryId !== "infrastructure" || !routing ||
      Object.entries(smokeSelection).some(([key, value]) => routing[key] !== value) ||
      !location || Math.abs(location.latitude - 2.92242) > 0.004 ||
      Math.abs(location.longitude - 101.65433) > 0.004)) {
    throw new HttpsError("invalid-argument", "Use the exact controlled smoke-test scope and synthetic report title.");
  }

  await db.runTransaction(async (transaction) => {
    const [profile, existing] = await transaction.getAll(
      db.collection("users").doc(uid), issue,
    );
    requireActiveCitizen(profile, request);
    const smoke = controlled ? (await transaction.get(smokeConfigRef)).data() : null;
    if (controlled && !smokeMatchesAccount(smoke, uid, data.routingBuild)) {
      throw new HttpsError("permission-denied", "This controlled test is unavailable for this account or build.");
    }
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
      if ((existing.get("generalRoutingRevision") ?? null) !== generalRevision ||
          (existing.get("assistedRoutingRevision") ?? null) !== assistedRevision ||
          (assistedRevision && (typeof data.routingBuild !== "string" ||
            existing.get("assistedRoutingBuild") !== data.routingBuild)) ||
          ((generalRevision || assistedRevision) && (!location || !location.isEqual(existing.get("location"))))) {
        throw new HttpsError("already-exists", "Retry the same routing revision and location.");
      }
      if (controlled && (smoke.issueId !== issue.id || existing.get("testOnly") !== true ||
          existing.get("title") !== title || existing.get("description") !== description ||
          existing.get("address") !== address || !location.isEqual(existing.get("location")))) {
        throw new HttpsError("already-exists", "Retry the exact saved controlled report.");
      }
      return;
    }

    let assistedConfig;
    if (assistedRevision) {
      assistedConfig = (await transaction.get(assistedRef)).data();
      if (assistedConfig?.access !== "ordinary" || assistedConfig.revision !== assistedRevision ||
          !ordinaryAssistedMatches(assistedConfig, await transaction.get(assistedAudit("activate", assistedRevision)),
            data.routingBuild)) {
        throw new HttpsError("failed-precondition", "Assisted submissions are unavailable. Your draft is still open.");
      }
    }
    const [authority, category] = await transaction.getAll(
      db.collection("authorities").doc(authorityId),
      db.collection("categories").doc(categoryId),
    );
    const recipientEmail = controlled ? smokeRecipient(authority, smoke) : authority.get("complaintEmail");
    const available = generalRevision || assistedRevision ||
      (routing ? routingAvailable(authority) : authority.get("isActive") === true);
    if ((!controlled && (!available || authority.get("testOnly") === true)) || typeof recipientEmail !== "string"
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)
        || category.get("isActive") !== true) {
      throw new HttpsError("failed-precondition", "Choose an active authority and category.");
    }
    if (controlled) {
      if (!smokeIsOpen(smoke, (await transaction.get(pilotRef)).data()) || smoke.issueId !== null) {
        throw new HttpsError("failed-precondition", "The controlled test is closed or has already saved its one report.");
      }
      transaction.update(smokeConfigRef, {issueId: issue.id});
    } else {
      validateRouting(routing, authority, categoryId, recipientEmail);
    }
    if (assistedRevision) {
      const [generalDoc, pilotDoc, smokeDoc] =
        await transaction.getAll(generalRef, pilotRef, smokeConfigRef);
      const approval = assistedApprovals(assistedConfig)?.get(authorityId);
      const entry = assistedDirectoryEntry(authority, approval);
      const pilot = pilotDoc.data();
      if (!entry || generalDoc.get("enabled") === true || pilot?.enabled === true ||
          smokeIsOpen(smokeDoc.data(), pilot) ||
          !entry.pairs.some(([service, category]) => service === routing.serviceCode && category === categoryId) ||
          !entry.coverage.some((area) => area.stateCodes.includes(routing.stateCode) &&
            area.districtCode === routing.districtCode && area.jurisdictionCode === routing.jurisdictionCode)) {
        throw new HttpsError("failed-precondition", "This assisted selection is no longer available. Your draft is still open.");
      }
    } else if (generalRevision) {
      const [generalDoc, pilotDoc, smokeDoc] = await transaction.getAll(generalRef, pilotRef, smokeConfigRef);
      const general = generalDoc.data();
      const pilot = pilotDoc.data();
      const approval = general?.enabled === true && general.revision === generalRevision
        ? readApprovals(general, routingStates)?.get(authorityId) : null;
      if (!approvedAuthority(approval, authority) || pilot?.enabled === true
          || smokeIsOpen(smokeDoc.data(), pilot) || !approval.serviceCodes.includes(routing.serviceCode)
          || approval.stateCode !== routing.stateCode || (approval.districtCode ?? null) !== routing.districtCode
          || (approval.jurisdictionCode ?? null) !== routing.jurisdictionCode || !containsPin(approval.rings, location)) {
        throw new HttpsError("failed-precondition", "This routing selection is no longer available for the confirmed location. Your draft is still open.");
      }
    } else if (!controlled && routing) {
      const config = (await transaction.get(pilotRef)).data();
      const localFixture = process.env.FUNCTIONS_EMULATOR === "true" && data.routingBuild == null
        && authority.get("isActive") === true && !(await transaction.get(generalRef)).exists;
      if (!localFixture && (!activePilot(config, uid, data.routingBuild) || !config.authorityIds.includes(authorityId)
          || !config.stateCodes.includes(routing.stateCode))) {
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
      ...(generalRevision ? { generalRoutingRevision: generalRevision } : {}),
      ...(assistedRevision ? {
        routingMethod: "assisted", assistedRoutingRevision: assistedRevision,
        assistedRoutingBuild: data.routingBuild, confirmedResponsibility: true,
      } : {}),
      status: "pending",
      moderationStatus: "pending_review",
      ...(controlled ? {testOnly: true} : {}),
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
      deliveryStatus: controlled || assistedRevision ? "held" : "queued",
      ...(assistedRevision ? {holdReason: "assisted_authority_review"} : {}),
      ...(controlled ? {testOnly: true, holdReason: "controlled_smoke_no_delivery"} : {}),
      attemptNo: 1,
      queuedAt: timestamp,
      sentAt: null,
      lastAttemptAt: null,
      errorMessage: null,
    });
  });

  return { issueId: issue.id };
});
