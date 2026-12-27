const { createHash, randomUUID } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");
const { FieldValue, Timestamp, getFirestore } = require("firebase-admin/firestore");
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
const smokeId = "fyp-controlled-routing-smoke-v1";
const smokeConfigRef = db.doc("routingConfig/controlledSmoke");
const smokePrivateRef = db.doc(`authorities/${smokeId}`);
const smokePublicRef = db.doc(`publicAuthorities/${smokeId}`);
const smokeDirectory = {
  authorityName: "TEST ONLY — FYP Controlled Inbox", shortName: "FYP Test",
  state: "Selangor", jurisdiction: "Cyberjaya synthetic fixture", isActive: false, testOnly: true,
};
const smokeOperations = new Map([
  ["prepareControlledRoutingSmoke", "prepare"],
  ["enableControlledRoutingSmoke", "enable"],
  ["disableControlledRoutingSmoke", "disable"],
]);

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
  ["prepareMultiAuthorityRoutingPilot", "prepare"],
]);

const routingOnlyIds = ["mbpp", "tnb", "unifi", "sada"];
const expandedPilotStates = ["selangor", "penang", "kedah"];

const pilotCyclePattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const pilotSteps = ["prepare", "enable", "disable"];

function pilotAuditFields(step, configDigest, cycleId) {
  return {actionType: `${step}_routing_pilot`, targetType: "routing_config", targetId: "pilot",
    configDigest, ...(cycleId && {cycleId})};
}

function pilotAuditRefs(cycleId) {
  const prefix = cycleId === "v1" ? "routing_pilot_v1" : `routing_pilot_v2_${cycleId}`;
  return pilotSteps.map((step) => db.doc(`adminLogs/${prefix}_${step}`));
}

function pilotConflict() {
  return new HttpsError("failed-precondition", "The pilot cycle is stale, incomplete or conflicts with its audit.");
}

function approvedPilotScope(expanded = false) {
  const citizenUid = process.env.AUTHORITY_PILOT_CITIZEN_UID;
  const androidBuild = process.env.AUTHORITY_PILOT_ANDROID_BUILD;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(citizenUid || "") || /^__.*__$/.test(citizenUid) ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(androidBuild || "")) {
    throw new HttpsError("failed-precondition", "The approved pilot account and build are not configured.");
  }
  return {citizenUids: [citizenUid], supportedBuilds: [androidBuild],
    stateCodes: expanded ? expandedPilotStates : ["selangor"],
    authorityIds: expanded ? ["sepang", ...routingOnlyIds] : ["sepang"]};
}

function recordedPilotScope(config) {
  const {cycleId, enabled, ...scope} = config.data();
  return scope;
}

function importedPrivateFields(record) {
  const {routingAvailable, ...imported} = record;
  return imported;
}

async function requireExpandedReadiness(transaction) {
  const rows = await transaction.getAll(
    db.doc("categories/sanitation"),
    ...routingOnlyIds.flatMap(id =>
      [db.doc(`authorities/${id}`), db.doc(`publicAuthorities/${id}`), db.doc(`adminLogs/authority_import_v1_${id}`)]),
  );
  if (rows[0].get("isActive") !== true) {
    throw new HttpsError("failed-precondition", "The Sanitation category must be active.");
  }
  for (let index = 0; index < routingOnlyIds.length; index++) {
    const [privateRecord, publicRecord, audit] = rows.slice(1 + index * 3, 4 + index * 3);
    const id = routingOnlyIds[index];
    if (privateRecord.get("isActive") !== false || publicRecord.get("isActive") !== false ||
        ![undefined, false].includes(privateRecord.get("routingAvailable")) ||
        !verifiedAudit(audit, {actionType: "save_authority", targetType: "authority", targetId: id,
          importDigest: directoryDigest([importedPrivateFields(privateRecord.data()), publicRecord.data()])})) {
      throw new HttpsError("failed-precondition", `The inactive directory pair for ${id} must match its approved import.`);
    }
  }
}

async function requirePilotReadiness(transaction, scope) {
  const [uid] = scope.citizenUids;
  const [profile, privateRecord, publicRecord, category] = await transaction.getAll(
    db.doc(`users/${uid}`), ...sepangRefs, sepangCategoryRef);
  checkSepangBaseline([privateRecord, publicRecord]);
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active" ||
      category.get("isActive") !== true || !sameDirectoryData(privateRecord.get("routing"), sepangPrivateRouting) ||
      !sameDirectoryData(publicRecord.get("routing"), sepangPublicRouting)) {
    throw new HttpsError("failed-precondition", "Pilot readiness requires the approved active Citizen, Sepang routing and category.");
  }
  const citizen = await getAuth().getUser(uid).catch((error) => {
    if (error.code === "auth/user-not-found") {
      throw new HttpsError("failed-precondition", "The approved Citizen account is unavailable.");
    }
    throw error;
  });
  if (citizen.disabled || citizen.customClaims?.admin === true) {
    throw new HttpsError("failed-precondition", "The approved account must be an enabled Citizen.");
  }
  if (scope.authorityIds.length > 1) await requireExpandedReadiness(transaction);
}

async function changePilot(uid, data, step) {
  const preparing = step === "prepare";
  const key = preparing ? "previousCycleId" : "cycleId";
  const requested = data[key];
  if (!hasExactKeys(data, ["operation", key]) ||
      !(preparing && (requested === null || requested === "v1") ||
        typeof requested === "string" && pilotCyclePattern.test(requested))) {
    throw new HttpsError("invalid-argument", "Supply the required pilot cycle identity and no additional fields.");
  }

  const nextCycleId = preparing ? randomUUID() : null;
  return db.runTransaction(async (transaction) => {
    const [admin, config] = await transaction.getAll(db.doc(`users/${uid}`), pilotConfigRef);
    checkAdminProfile(admin);
    if (step !== "disable" && (await transaction.get(smokeConfigRef)).get("enabled") === true) {
      throw new HttpsError("failed-precondition", "Close the controlled smoke test before changing the routing pilot.");
    }
    const current = config.exists ? config.get("cycleId") ?? "v1" : null;
    if (current !== null && current !== "v1" && (typeof current !== "string" || !pilotCyclePattern.test(current))) {
      throw pilotConflict();
    }
    const enabled = config.get("enabled");
    if (config.exists && typeof enabled !== "boolean") throw pilotConflict();

    if (preparing) {
      const scope = approvedPilotScope(data.operation === "prepareMultiAuthorityRoutingPilot");
      const digest = directoryDigest(scope);
      const [prepared, activated, disabled] = await transaction.getAll(...pilotAuditRefs(current ?? "v1"));
      if (current === null) {
        if (requested !== null || [prepared, activated, disabled].some((audit) => audit.exists)) throw pilotConflict();
      } else if (current === "v1") {
        const previousScope = approvedPilotScope();
        const previousDigest = directoryDigest(previousScope);
        if (requested !== "v1" || enabled || !sameDirectoryData(config.data(), {...previousScope, enabled: false}) ||
            ![prepared, activated, disabled].every((audit, index) =>
              verifiedAudit(audit, pilotAuditFields(pilotSteps[index], index === 2 ? undefined : previousDigest)))) throw pilotConflict();
      } else {
        const previousScope = recordedPilotScope(config);
        const previousDigest = directoryDigest(previousScope);
        if (!verifiedAudit(prepared, pilotAuditFields("prepare", previousDigest, current))) throw pilotConflict();
        if (prepared.get("previousCycleId") === requested) {
          if (digest !== previousDigest) throw pilotConflict();
          return {cycleId: current, enabled, auditId: prepared.id};
        }
        if (requested !== current || enabled || !verifiedAudit(disabled, pilotAuditFields("disable", previousDigest, current))) {
          throw pilotConflict();
        }
      }
      await requirePilotReadiness(transaction, scope);
      const [prepareRef] = pilotAuditRefs(nextCycleId);
      transaction.set(pilotConfigRef, {...scope, cycleId: nextCycleId, enabled: false});
      writeAudit(transaction, prepareRef,
        {...pilotAuditFields("prepare", digest, nextCycleId), previousCycleId: requested}, uid);
      return {cycleId: nextCycleId, enabled: false, auditId: prepareRef.id};
    }

    if (requested !== current) throw pilotConflict();
    const [prepared, activated, disabled] = await transaction.getAll(...pilotAuditRefs(current));
    const digest = prepared.get("configDigest");
    if (typeof digest !== "string" || !/^[0-9a-f]{64}$/.test(digest) ||
        !verifiedAudit(prepared, pilotAuditFields("prepare", digest, current))) throw pilotConflict();
    const activationFields = pilotAuditFields("enable", digest, current);
    const disableFields = pilotAuditFields("disable", digest, current);
    if (step === "disable") {
      if (disabled.exists) {
        if (enabled || !verifiedAudit(disabled, disableFields)) throw pilotConflict();
      } else {
        const scope = recordedPilotScope(config);
        if (directoryDigest(scope) !== digest) throw pilotConflict();
        if (sameDirectoryData(scope.authorityIds, ["sepang", ...routingOnlyIds])) {
          const records = await transaction.getAll(...routingOnlyIds.map(id => db.doc(`authorities/${id}`)));
          for (const record of records) {
            if (record.get("routingAvailable") === true) transaction.update(record.ref, {routingAvailable: false});
          }
        }
        transaction.update(pilotConfigRef, {enabled: false});
        writeAudit(transaction, disabled.ref, disableFields, uid);
      }
      return {cycleId: current, enabled: false, auditId: disabled.id};
    }

    const expanded = sameDirectoryData(config.get("authorityIds"), ["sepang", ...routingOnlyIds]);
    const scope = approvedPilotScope(expanded);
    if (disabled.exists || digest !== directoryDigest(scope) ||
        !sameDirectoryData(config.data(), {...scope, cycleId: current, enabled})) throw pilotConflict();
    if (enabled) {
      if (!verifiedAudit(activated, activationFields)) throw pilotConflict();
    } else {
      if (activated.exists) throw pilotConflict();
      await requirePilotReadiness(transaction, scope);
      if (expanded) {
        for (const id of routingOnlyIds) transaction.update(db.doc(`authorities/${id}`), {routingAvailable: true});
      }
      transaction.update(pilotConfigRef, {enabled: true});
      writeAudit(transaction, activated.ref, activationFields, uid);
    }
    return {cycleId: current, enabled: true, auditId: activated.id};
  });
}

function approvedSmokeInbox() {
  const email = process.env.AUTHORITY_SMOKE_RECIPIENT;
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      /(?:\.invalid|\.test|\.example|@example\.(?:com|net|org))$/i.test(email)) {
    throw new HttpsError("failed-precondition", "Configure the approved controlled inbox privately.");
  }
  return email;
}

async function changeControlledSmoke(uid, data, step) {
  const prepare = step === "prepare";
  const keys = prepare ? ["operation", "previousCycleId", "confirmInboxOwnership"] : ["operation", "cycleId"];
  const requested = prepare ? data.previousCycleId : data.cycleId;
  if (!hasExactKeys(data, keys) || typeof requested !== "string" || !pilotCyclePattern.test(requested) ||
      (prepare && data.confirmInboxOwnership !== true)) {
    throw new HttpsError("invalid-argument", "Provide the exact cycle and required inbox confirmation.");
  }
  const newCycle = prepare ? randomUUID() : null;
  return db.runTransaction(async (transaction) => {
    const [admin, config] = await transaction.getAll(db.doc(`users/${uid}`), smokeConfigRef);
    checkAdminProfile(admin);
    const current = config.data();
    const cycleId = prepare ? current?.cycleId ?? newCycle : requested;
    const auditRefs = ["prepare", "enable", "disable"].map(name =>
      db.doc(`adminLogs/controlled_routing_smoke_${cycleId}_${name}`));
    const [prepared, activated, disabled] = await transaction.getAll(...auditRefs);
    const auditFields = (name) => ({
      actionType: `${name}_controlled_routing_smoke`, targetType: "routing_config",
      targetId: "controlledSmoke", cycleId, authorityId: smokeId,
    });
    const result = (enabled, audit) => ({cycleId, enabled, auditId: audit.id});
    if (!prepare && (current?.cycleId !== cycleId || !verifiedAudit(prepared, auditFields("prepare")))) {
      throw pilotConflict();
    }
    if (step === "disable") {
      if (disabled.exists) {
        if (current.enabled || !current.closed || !verifiedAudit(disabled, auditFields("disable"))) throw pilotConflict();
      } else {
        transaction.update(smokeConfigRef, {enabled: false, closed: true});
        writeAudit(transaction, disabled.ref, auditFields("disable"), uid);
      }
      return result(false, disabled);
    }

    const email = approvedSmokeInbox();
    const privateRecord = {...smokeDirectory, complaintEmail: email, recipientSource: "owner_confirmed"};
    const scope = approvedPilotScope();
    const [citizenUid] = scope.citizenUids;
    const [build] = scope.supportedBuilds;
    const inboxDigest = createHash("sha256").update(email).digest("hex");
    const predecessor = prepare ? requested : current.previousCycleId;
    const [pilot, priorDisable, category, citizen, privateDoc, publicDoc] = await transaction.getAll(
      pilotConfigRef, pilotAuditRefs(predecessor)[2], sepangCategoryRef, db.doc(`users/${citizenUid}`),
      smokePrivateRef, smokePublicRef);
    if (pilot.get("cycleId") !== predecessor || pilot.get("enabled") !== false ||
        !verifiedAudit(priorDisable, pilotAuditFields("disable", directoryDigest(recordedPilotScope(pilot)), predecessor)) ||
        category.get("isActive") !== true || citizen.get("role") !== "citizen" ||
        citizen.get("accountStatus") !== "active") throw pilotConflict();
    const auth = await getAuth().getUser(citizenUid);
    if (auth.disabled || auth.customClaims?.admin === true) throw pilotConflict();

    const binding = {cycleId, previousCycleId: predecessor, citizenUid, build, authorityId: smokeId, inboxDigest};
    if (current && (!Object.entries(binding).every(([key, value]) => current[key] === value) ||
        current.closed || !verifiedAudit(prepared, auditFields("prepare")) ||
        !sameDirectoryData(privateDoc.data(), privateRecord) || !sameDirectoryData(publicDoc.data(), smokeDirectory))) {
      throw pilotConflict();
    }
    if (prepare) {
      if (current) return result(current.enabled, prepared);
      if (privateDoc.exists || publicDoc.exists || [prepared, activated, disabled].some(audit => audit.exists)) {
        throw pilotConflict();
      }
      transaction.create(smokePrivateRef, privateRecord);
      transaction.create(smokePublicRef, smokeDirectory);
      transaction.create(smokeConfigRef, {...binding, enabled: false, closed: false, issueId: null, expiresAt: null});
      writeAudit(transaction, prepared.ref, {...auditFields("prepare"), previousCycleId: predecessor}, uid);
      return result(false, prepared);
    }
    if (current.enabled) {
      if (!verifiedAudit(activated, auditFields("enable")) || !(current.expiresAt?.toMillis() > Date.now())) {
        throw pilotConflict();
      }
    } else {
      if (activated.exists || disabled.exists || current.issueId !== null) throw pilotConflict();
      transaction.update(smokeConfigRef, {enabled: true, expiresAt: Timestamp.fromMillis(Date.now() + 20 * 60 * 1000)});
      writeAudit(transaction, activated.ref, auditFields("enable"), uid);
    }
    return result(true, activated);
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
      if (audit.exists && canonicalDirectoryJson(importedPrivateFields(existingPrivate.data())) === normalizedPrivate &&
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

const assistedIds = ["sepang", "mbpp", "tnb", "unifi", "sada"];
const assistedConfigRef = db.doc("routingConfig/assisted");
const assistedAuditRef = (step, revision) => db.doc(`adminLogs/assisted_routing_${step}_${revision}`);
const assistedSnapshotFields = ["authorityName", "isActive", "routingAvailable", "routingRequired",
  "testOnly", "routing", "complaintEmail", "contactPhone"];

// Use the same order-preserving fingerprint as the submission package.
function assistedFingerprint({authorityName, isActive, complaintEmail, routing}) {
  function canonical(value) {
    if (Array.isArray(value)) return value.map(canonical);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
    }
    return value;
  }
  return createHash("sha256").update(JSON.stringify(canonical({authorityName, isActive, complaintEmail, routing}))).digest("hex");
}

async function assistedSnapshot(transaction, scope) {
  const profile = await transaction.get(db.doc(`users/${scope.citizenUid}`));
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("failed-precondition", "An active Citizen profile is required.");
  }
  const directory = await assistedDirectorySnapshot(transaction, scope.directoryDigest);
  const citizen = await getAuth().getUser(scope.citizenUid).catch((error) => {
    if (error.code === "auth/user-not-found") return null;
    throw error;
  });
  if (!citizen || citizen.disabled || citizen.customClaims?.admin === true) {
    throw new HttpsError("failed-precondition", "An enabled Citizen account is required.");
  }
  return directory;
}

async function assistedDirectorySnapshot(transaction, expectedDigest) {
  const [pilot, general, smoke, infrastructure, sanitation, ...records] = await transaction.getAll(
    pilotConfigRef, db.doc("routingConfig/general"), smokeConfigRef,
    db.doc("categories/infrastructure"), db.doc("categories/sanitation"),
    ...assistedIds.flatMap((id) => [db.doc(`authorities/${id}`), db.doc(`publicAuthorities/${id}`)]));
  if ([pilot, general, smoke].some((config) => config.get("enabled") === true) ||
      [infrastructure, sanitation].some((category) => category.get("isActive") !== true) ||
      records.some((record) => !record.exists) ||
      directoryDigest(records.map((record) => ({
        path: record.ref.path,
        fields: Object.fromEntries(assistedSnapshotFields.map((key) => [key, record.get(key) ?? null])),
      }))) !== expectedDigest) {
    throw new HttpsError("failed-precondition", "Assisted routing prerequisites or the reviewed directory snapshot changed.");
  }
  return Object.fromEntries(assistedIds.map((id, index) => {
    const privateRecord = records[index * 2];
    const publicRecord = records[index * 2 + 1];
    const email = privateRecord.get("complaintEmail");
    if ([privateRecord, publicRecord].some((record) =>
      record.get("isActive") !== (id === "sepang") || record.get("routingAvailable") === true ||
      record.get("routingRequired") === true || record.get("testOnly") === true ||
      record.get("routing.emailEligible") !== true || record.get("routing.role") !== "primary") ||
      typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
      /(?:\.invalid|\.test|\.example|@example\.(?:com|net|org))$/i.test(email) ||
      privateRecord.get("routing.emailVerificationStatus") !== "verified" ||
      !String(privateRecord.get("routing.verificationSource") ?? "").startsWith("https://") ||
      !/^\d{4}-\d{2}-\d{2}$/.test(privateRecord.get("routing.lastVerified")) ||
      ["complaintEmail", "contactPhone", "routing.complaintEmail", "routing.verificationSource"].some(
        (key) => publicRecord.get(key) !== undefined)) {
      throw new HttpsError("failed-precondition", "A reviewed authority or its public projection is no longer eligible.");
    }
    return [id, assistedFingerprint(privateRecord.data())];
  }));
}

async function changeAssistedRouting(uid, data, preparing) {
  const revision = documentId(data.revision, "routing revision");
  if (preparing) {
    if (!hasExactKeys(data, ["operation", "revision", "previousRevision", "citizenUid", "build", "directoryDigest"]) ||
        typeof data.directoryDigest !== "string" || !/^[a-f0-9]{64}$/.test(data.directoryDigest)) {
      throw new HttpsError("invalid-argument", "Supply only the reviewed assisted configuration.");
    }
    documentId(data.citizenUid, "Citizen UID");
    documentId(data.build, "Android build");
    if (data.previousRevision !== null) documentId(data.previousRevision, "previous revision");
  } else if (!hasExactKeys(data, ["operation", "revision", "minutes"]) ||
      !Number.isInteger(data.minutes) || data.minutes < 1 || data.minutes > 20) {
    throw new HttpsError("invalid-argument", "Choose a restricted window from 1 to 20 minutes.");
  }
  return db.runTransaction(async (transaction) => {
    const [admin, current, prepared, opened, closed] = await transaction.getAll(db.doc(`users/${uid}`),
      assistedConfigRef, ...["prepare", "open", "disable"].map((step) => assistedAuditRef(step, revision)));
    checkAdminProfile(admin);
    const event = {targetType: "routingConfig", targetId: "assisted", revision};
    const previousRevision = current.get("revision") ?? null;
    const prepareEvent = { ...event, actionType: "prepare_assisted_routing" };
    const conflict = () => new HttpsError("failed-precondition", "Assisted routing revision or audit conflict.");
    if (preparing) {
      const scope = {citizenUid: data.citizenUid, build: data.build, directoryDigest: data.directoryDigest};
      const fields = {...prepareEvent, ...scope, previousRevision: data.previousRevision};
      if (previousRevision === revision && verifiedAudit(prepared, fields) &&
          current.get("access") === "restricted" &&
          Object.entries(scope).every(([key, value]) => current.get(key) === value)) {
        return {revision, enabled: current.get("enabled"), auditId: prepared.id};
      }
      if (previousRevision !== data.previousRevision || previousRevision === revision ||
          [prepared, opened, closed].some((audit) => audit.exists) ||
          (current.exists && (current.get("enabled") !== false || !verifiedAudit(
            await transaction.get(assistedAuditRef("disable", previousRevision)),
            {targetType: "routingConfig", targetId: "assisted", revision: previousRevision, actionType: "disable_assisted_routing"})))) {
        throw conflict();
      }
      const authorityFingerprints = await assistedSnapshot(transaction, scope);
      transaction.set(assistedConfigRef, {...scope, authorityFingerprints, revision, access: "restricted", enabled: false});
      writeAudit(transaction, prepared.ref, {...fields, authorityFingerprints}, uid);
      return {revision, enabled: false, auditId: prepared.id};
    }

    const scope = {citizenUid: current.get("citizenUid"), build: current.get("build"), directoryDigest: current.get("directoryDigest")};
    const authorityFingerprints = current.get("authorityFingerprints");
    if (previousRevision !== revision || current.get("access") !== "restricted" || closed.exists ||
        !verifiedAudit(prepared, {...prepareEvent, ...scope}) || !authorityFingerprints ||
        !sameDirectoryData(authorityFingerprints, prepared.get("authorityFingerprints"))) throw conflict();
    const fields = {...event, actionType: "open_restricted_assisted_routing", ...scope, minutes: data.minutes};
    if (current.get("enabled") === true) {
      if (!verifiedAudit(opened, fields) || !sameDirectoryData(authorityFingerprints, opened.get("authorityFingerprints")) ||
          !current.get("expiresAt")?.isEqual(opened.get("expiresAt"))) throw conflict();
      return {revision, enabled: true, expiresAt: opened.get("expiresAt").toMillis(), auditId: opened.id};
    }
    if (current.get("enabled") !== false || opened.exists ||
        !sameDirectoryData(authorityFingerprints, await assistedSnapshot(transaction, scope))) throw conflict();
    const openedAt = Timestamp.now();
    const expiresAt = Timestamp.fromMillis(openedAt.toMillis() + data.minutes * 60 * 1000);
    transaction.update(assistedConfigRef, {enabled: true, expiresAt});
    writeAudit(transaction, opened.ref, {...fields, authorityFingerprints, openedAt, expiresAt}, uid);
    return {revision, enabled: true, expiresAt: expiresAt.toMillis(), auditId: opened.id};
  });
}

async function activateAssistedRouting(uid, data) {
  if (!hasExactKeys(data, ["operation", "revision", "previousRevision", "directoryDigest", "supportedBuilds"]) ||
      typeof data.directoryDigest !== "string" || !/^[a-f0-9]{64}$/.test(data.directoryDigest) ||
      !Array.isArray(data.supportedBuilds) || data.supportedBuilds.length !== 1) {
    throw new HttpsError("invalid-argument", "Supply one reviewed Android build and the prior restricted revision.");
  }
  const revision = documentId(data.revision, "routing revision");
  const previousRevision = documentId(data.previousRevision, "previous revision");
  const build = documentId(data.supportedBuilds[0], "Android build");
  if (revision === previousRevision) {
    throw new HttpsError("invalid-argument", "Choose a fresh ordinary revision.");
  }
  const directoryDigest = data.directoryDigest;
  const event = {targetType: "routingConfig", targetId: "assisted"};
  const action = {...event, revision, previousRevision, directoryDigest, actionType: "activate_assisted_routing"};
  const conflict = () => new HttpsError("failed-precondition", "The reviewed restricted pilot or ordinary activation audit does not match.");
  return db.runTransaction(async (transaction) => {
    const [admin, current, activated, prepared, opened, closed, reusedPrepare, reusedOpen, reusedClose] =
      await transaction.getAll(db.doc(`users/${uid}`), assistedConfigRef, assistedAuditRef("activate", revision),
        ...["prepare", "open", "disable"].map((step) => assistedAuditRef(step, previousRevision)),
        ...["prepare", "open", "disable"].map((step) => assistedAuditRef(step, revision)));
    checkAdminProfile(admin);
    if (current.get("revision") === revision && current.get("access") === "ordinary" &&
        current.get("enabled") === true && !reusedClose.exists && verifiedAudit(activated, action) &&
        current.get("previousRevision") === previousRevision && current.get("directoryDigest") === directoryDigest &&
        sameDirectoryData(current.get("supportedBuilds"), [build]) &&
        sameDirectoryData(activated.get("supportedBuilds"), [build]) &&
        sameDirectoryData(current.get("authorityFingerprints"), activated.get("authorityFingerprints"))) {
      return {revision, enabled: true, auditId: activated.id};
    }
    const prior = {...event, revision: previousRevision};
    const scope = {citizenUid: current.get("citizenUid"), build, directoryDigest};
    const openedAt = opened.get("openedAt")?.toMillis?.();
    const expiresAt = opened.get("expiresAt")?.toMillis?.();
    const closedAt = closed.get("createdAt")?.toMillis?.();
    if (current.get("revision") !== previousRevision || current.get("access") !== "restricted" ||
        current.get("enabled") !== false || current.get("build") !== build ||
        current.get("directoryDigest") !== directoryDigest || !scope.citizenUid ||
        activated.exists || [reusedPrepare, reusedOpen, reusedClose].some((audit) => audit.exists) ||
        !verifiedAudit(prepared, {...prior, ...scope, actionType: "prepare_assisted_routing"}) ||
        !verifiedAudit(opened, {...prior, ...scope, actionType: "open_restricted_assisted_routing"}) ||
        !verifiedAudit(closed, {...prior, actionType: "disable_assisted_routing"}) ||
        !(openedAt <= closedAt && closedAt < expiresAt && expiresAt - openedAt === 15 * 60 * 1000) ||
        current.get("expiresAt")?.toMillis?.() !== expiresAt) throw conflict();
    const authorityFingerprints = await assistedDirectorySnapshot(transaction, directoryDigest);
    if ([current, prepared, opened].some((record) =>
      !sameDirectoryData(record.get("authorityFingerprints"), authorityFingerprints))) throw conflict();
    const configuration = {revision, previousRevision, directoryDigest, supportedBuilds: [build], authorityFingerprints};
    transaction.set(assistedConfigRef, {...configuration, access: "ordinary", enabled: true});
    writeAudit(transaction, activated.ref, {...action, supportedBuilds: [build], authorityFingerprints}, uid);
    return {revision, enabled: true, auditId: activated.id};
  });
}

async function disableRouting(uid, data, target) {
  const revision = documentId(data.revision, "routing revision");
  if (Object.keys(data).some((key) => key !== "operation" && key !== "revision")) {
    throw new HttpsError("invalid-argument", "Send only the revision to disable.");
  }
  const configRef = db.doc(`routingConfig/${target}`);
  const auditRef = db.collection("adminLogs").doc(`${target}_routing_disable_${revision}`);
  return db.runTransaction(async (transaction) => {
    const [profile, config, audit] = await transaction.getAll(db.doc(`users/${uid}`), configRef, auditRef);
    checkAdminProfile(profile);
    if (config.get("revision") !== revision) {
      throw new HttpsError("failed-precondition", `The ${target} routing revision has changed.`);
    }
    const event = {actionType: `disable_${target}_routing`, targetType: "routingConfig", targetId: target, revision};
    if (config.get("enabled") === false && audit.exists &&
        Object.entries(event).every(([key, value]) => audit.get(key) === value)) {
      return {revision, auditId: auditRef.id};
    }
    const mayClosePreparedAssisted = target === "assisted" && config.get("access") === "restricted" &&
      config.get("enabled") === false;
    if ((!mayClosePreparedAssisted && config.get("enabled") !== true) || audit.exists) {
      throw new HttpsError("failed-precondition", "Routing is disabled or its rollback audit conflicts.");
    }
    transaction.update(configRef, {enabled: false});
    transaction.create(auditRef, {...event, adminId: uid, createdAt: FieldValue.serverTimestamp()});
    return {revision, auditId: auditRef.id};
  });
}

exports.saveAuthority = onCall({minInstances: 0, maxInstances: 1}, async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  if (data.operation === "disableGeneralRouting") return disableRouting(uid, data, "general");
  if (data.operation === "disableAssistedRouting") return disableRouting(uid, data, "assisted");
  if (data.operation === "prepareAssistedRouting") return changeAssistedRouting(uid, data, true);
  if (data.operation === "openRestrictedAssistedRouting") return changeAssistedRouting(uid, data, false);
  if (data.operation === "activateAssistedRouting") return activateAssistedRouting(uid, data);
  const smokeStep = smokeOperations.get(data.operation);
  if (smokeStep) return changeControlledSmoke(uid, data, smokeStep);
  if (data.operation === "enrichSepangRouting") return enrichSepang(uid, data);
  const pilotStep = pilotOperations.get(data.operation);
  if (pilotStep) return changePilot(uid, data, pilotStep);
  if (Object.hasOwn(data, "routingAvailable")) {
    throw new HttpsError("invalid-argument", "Routing availability is managed by the pilot lifecycle.");
  }
  const id = documentId(data.authorityId, "authority ID");
  if (id === smokeId) throw new HttpsError("failed-precondition", "This ID is reserved for the controlled smoke test.");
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
    if (routingOnlyIds.includes(id) && (directory.isActive || previous.get("routingAvailable") === true)) {
      throw new HttpsError("failed-precondition", "This authority is routing-only. Disable its routing pilot before editing it.");
    }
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
