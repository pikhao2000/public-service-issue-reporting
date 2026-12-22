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

exports.saveAuthority = onCall({minInstances: 0, maxInstances: 1}, async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const id = documentId(data.authorityId, "authority ID");
  const authorityName = requiredText(data.authorityName, "authority name", 160);
  const shortName = requiredText(data.shortName, "abbreviation", 32);
  const state = requiredText(data.state, "state", 80);
  const jurisdiction = requiredText(data.jurisdiction, "jurisdiction", 160);
  const complaintEmail = requiredText(data.complaintEmail, "complaint email", 254);
  const contactPhone = requiredText(data.contactPhone, "contact phone", 40);
  if (typeof data.isActive !== "boolean" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(complaintEmail)) {
    throw new HttpsError("invalid-argument", "Enter a valid complaint email and active status.");
  }
  const directory = { authorityName, shortName, state, jurisdiction, isActive: data.isActive };

  await db.runTransaction(async (transaction) => {
    checkAdminProfile(await transaction.get(db.collection("users").doc(uid)));
    transaction.set(db.collection("authorities").doc(id), {
      ...directory,
      complaintEmail,
      contactPhone,
    });
    transaction.set(db.collection("publicAuthorities").doc(id), directory);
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
