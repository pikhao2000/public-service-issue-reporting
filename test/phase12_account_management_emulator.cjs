const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");

const project = "demo-fyp-routing";
const authPort = 29099;
const firestorePort = 28085;
const functionsPort = 25001;
const storagePort = 29199;
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, `127.0.0.1:${authPort}`);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, `127.0.0.1:${firestorePort}`);
const local = createRequire(path.resolve(process.env.FYP_ACCOUNT_EMULATOR_WORKSPACE,
  "functions-account/package.json"));
const app = local("firebase-admin/app").initializeApp({ projectId: project });
const auth = local("firebase-admin/auth").getAuth(app);
const db = local("firebase-admin/firestore").getFirestore(app);
const firestore = `http://127.0.0.1:${firestorePort}/v1/projects/${project}/databases/(default)/documents`;
const storage = `http://127.0.0.1:${storagePort}/v0/b/${project}.appspot.com/o`;

async function account(role, status = "active", adminClaim = role === "admin") {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const { uid } = await auth.createUser({ email, password });
  if (adminClaim) await auth.setCustomUserClaims(uid, { admin: true });
  await db.doc(`users/${uid}`).set({ role, accountStatus: status, email, displayName: "Synthetic user" });
  return { uid, email, password };
}

async function login({ email, password, uid }) {
  const response = await fetch(`http://127.0.0.1:${authPort}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.localId, uid);
  return data.idToken;
}

async function callable(name, token, data, status, code) {
  const response = await fetch(`http://127.0.0.1:${functionsPort}/${project}/us-central1/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(token && { authorization: `Bearer ${token}` }) },
    body: JSON.stringify({ data }),
  });
  assert.equal(response.status, status, name);
  const payload = await response.json();
  if (code) assert.equal(payload.error.status, code);
  return payload.result;
}

const read = (name, token) => fetch(`${firestore}/${name}`, { headers: { authorization: `Bearer ${token}` } });
const readiness = (token, http, code) => callable("submitIssue", token, { action: "routingReadiness", routingProtocol: 2 }, http, code);
const audit = (uid) => db.collection("adminLogs").where("targetId", "==", uid).get();

async function main() {
  const [admin, citizen, inactive, noClaim, incorrectProfile] = await Promise.all([
    account("admin"), account("citizen"), account("admin", "suspended"), account("admin", "active", false),
    account("citizen", "active", true),
  ]);
  const [adminToken, citizenToken, inactiveToken, noClaimToken, incorrectProfileToken] =
    await Promise.all([admin, citizen, inactive, noClaim, incorrectProfile].map(login));
  const status = (token, change, http, code) => callable("setCitizenAccountStatus", token, change, http, code);
  const change = { userId: citizen.uid, accountStatus: "suspended", reason: "Synthetic suspension" };
  const profile = db.doc(`users/${citizen.uid}`);
  const before = (await profile.get()).data();
  const issue = db.doc(`issues/${randomUUID()}`);
  await issue.set({ userId: citizen.uid, status: "pending", moderationStatus: "pending_review" });
  const existingIssue = await issue.get();
  const object = `issueMedia/${issue.id}/0`;
  const mediaHeaders = { authorization: `Firebase ${citizenToken}` };
  const upload = (slot) => fetch(`${storage}?name=${encodeURIComponent(`issueMedia/${issue.id}/${slot}`)}`, {
    method: "POST", headers: { ...mediaHeaders, "content-type": "image/png", "x-goog-upload-protocol": "raw" },
    body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLeQAAAAASUVORK5CYII=", "base64"),
  });
  const download = () => fetch(`${storage}/${encodeURIComponent(object)}?alt=media`, { headers: mediaHeaders });
  const directStatus = (accountStatus) => fetch(`${firestore}/${profile.path}?updateMask.fieldPaths=accountStatus`, {
    method: "PATCH", headers: { authorization: `Bearer ${citizenToken}`, "content-type": "application/json" },
    body: JSON.stringify({ fields: { accountStatus: { stringValue: accountStatus } } }),
  });

  await status(null, change, 401, "UNAUTHENTICATED");
  for (const token of [citizenToken, inactiveToken, noClaimToken, incorrectProfileToken]) {
    await status(token, change, 403, "PERMISSION_DENIED");
  }
  await status(adminToken, { ...change, userId: admin.uid }, 404, "NOT_FOUND");
  assert.equal((await audit(admin.uid)).size, 0);
  assert.equal((await audit(citizen.uid)).size, 0);
  assert.deepEqual((await profile.get()).data(), before);
  assert.equal((await directStatus("suspended")).status, 403);
  assert.equal((await read(issue.path, citizenToken)).status, 200);
  assert.equal((await upload(0)).status, 200);
  assert.equal((await download()).status, 200);
  await readiness(citizenToken, 200);

  assert.deepEqual(await status(adminToken, change, 200), { userId: citizen.uid, accountStatus: "suspended" });
  const suspended = await profile.get();
  assert.deepEqual(suspended.data(), { ...before, accountStatus: "suspended" });
  await status(adminToken, change, 200);
  const suspensionAudit = await audit(citizen.uid);
  assert.equal(suspensionAudit.size, 1);
  assert.ok(suspensionAudit.docs[0].createTime.isEqual(suspended.updateTime), "status and audit commit together");
  assert.equal((await read(profile.path, citizenToken)).status, 200, "own profile remains readable");
  assert.equal((await read(issue.path, citizenToken)).status, 403);
  assert.equal((await directStatus("active")).status, 403);
  assert.equal((await download()).status, 403);
  assert.equal((await upload(1)).status, 403);
  await readiness(citizenToken, 403, "PERMISSION_DENIED");
  await login(citizen); // The original credentials still authenticate while the profile is suspended.

  assert.deepEqual(await status(adminToken, { ...change, accountStatus: "active", reason: "Synthetic reactivation" }, 200),
    { userId: citizen.uid, accountStatus: "active" });
  const reactivated = await profile.get();
  assert.deepEqual(reactivated.data(), before);
  const audits = await audit(citizen.uid);
  assert.equal(audits.size, 2);
  const transitions = audits.docs.map((doc) => {
    const record = doc.data();
    assert.equal(record.adminId, admin.uid);
    assert.equal(record.actionType, "set_citizen_account_status");
    assert.equal(record.targetType, "user");
    assert.equal(record.targetId, citizen.uid);
    assert.ok(record.createdAt);
    const restoring = record.newStatus === "active";
    assert.equal(record.reason, restoring ? "Synthetic reactivation" : "Synthetic suspension");
    assert.ok(doc.createTime.isEqual(restoring ? reactivated.updateTime : suspended.updateTime));
    return `${record.previousStatus}:${record.newStatus}`;
  }).sort();
  assert.deepEqual(transitions, ["active:suspended", "suspended:active"]);
  assert.deepEqual((await issue.get()).data(), existingIssue.data());
  assert.ok((await issue.get()).updateTime.isEqual(existingIssue.updateTime));
  const authRecord = await auth.getUser(citizen.uid);
  assert.equal(authRecord.email, citizen.email);
  assert.equal(authRecord.disabled, false);
  assert.equal((await read(issue.path, citizenToken)).status, 200);
  assert.equal((await download()).status, 200);
  await readiness(citizenToken, 200);
  console.log("Isolated account callable passed authorization, atomic audits, existing-token enforcement, and data preservation.");
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
