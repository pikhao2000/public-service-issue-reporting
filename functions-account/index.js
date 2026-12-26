const { initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");

initializeApp();
const db = getFirestore();
const runtime = {
  region: "us-central1",
  minInstances: 0,
  maxInstances: 1,
  concurrency: 1,
  timeoutSeconds: 30,
};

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

exports.setCitizenAccountStatus = onCall(runtime, async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const citizen = db.collection("users").doc(documentId(data.userId, "user ID"));
  const status = data.accountStatus;
  if (status !== "active" && status !== "suspended") {
    throw new HttpsError("invalid-argument", "Choose active or suspended.");
  }
  const reason = requiredText(data.reason, "reason", 2000);
  await db.runTransaction(async (transaction) => {
    const [profile, target] = await transaction.getAll(db.collection("users").doc(uid), citizen);
    checkAdminProfile(profile);
    if (target.get("role") !== "citizen") {
      throw new HttpsError("not-found", "Citizen account not found.");
    }
    if (target.get("accountStatus") === status) return;
    transaction.update(citizen, { accountStatus: status });
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "set_citizen_account_status",
      targetType: "user",
      targetId: citizen.id,
      reason,
      previousStatus: target.get("accountStatus"),
      newStatus: status,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { userId: citizen.id, accountStatus: status };
});
