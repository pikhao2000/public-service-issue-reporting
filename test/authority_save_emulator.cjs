const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");

const project = "demo-fyp-routing";
const authHost = "127.0.0.1:9099";
const dbHost = "127.0.0.1:8085";
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, dbHost);
const localRequire = createRequire(path.join(process.env.FYP_ROUTING_EMULATOR_WORKSPACE, "functions", "package.json"));
const { initializeApp } = localRequire("firebase-admin/app");
const { getAuth } = localRequire("firebase-admin/auth");
const { getFirestore } = localRequire("firebase-admin/firestore");
initializeApp({projectId: project});

const auth = getAuth();
const db = getFirestore();
async function account(kind, admin) {
  const password = randomUUID();
  const email = `routing-${kind}@example.test`;
  const user = await auth.createUser({email, password});
  if (admin) await auth.setCustomUserClaims(user.uid, {admin: true});
  await db.doc(`users/${user.uid}`).set({displayName: kind, role: admin ? "admin" : "citizen", accountStatus: "active"});
  const response = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({email, password, returnSecureToken: true}),
  });
  assert.equal(response.status, 200);
  return {uid: user.uid, token: (await response.json()).idToken};
}

async function save(token, data) {
  const response = await fetch(`http://127.0.0.1:5001/${project}/us-central1/saveAuthority`, {
    method: "POST",
    headers: {"content-type": "application/json", authorization: `Bearer ${token}`},
    body: JSON.stringify({data}),
  });
  return {status: response.status, body: await response.json()};
}

async function main() {
  const admin = await account("admin", true);
  const citizen = await account("citizen", false);
  await db.doc("categories/infrastructure").set({categoryName: "Infrastructure", isActive: true});
  await db.doc("categories/sanitation").set({categoryName: "Sanitation", isActive: true});
  const privateRef = db.doc("authorities/sepang");
  const publicRef = db.doc("publicAuthorities/sepang");
  await privateRef.set({futurePrivateField: true, routing: {futurePrivateRouting: true}});
  await publicRef.set({futurePublicField: true, routing: {futurePublicRouting: true}});
  const record = {
    authorityId: "sepang", authorityName: "MPSepang local fixture", shortName: "MPS",
    state: "Selangor", jurisdiction: "Sepang", isActive: true,
    complaintEmail: "aduan@mpsepang.gov.my",
    routing: {
      organizationType: "municipal_council", role: "primary",
      serviceCategoryIds: {municipal_streetlight: "infrastructure"},
      coverage: [{stateCodes: ["selangor"], jurisdictionCode: "mps-sepang", status: "verified"}],
      emailVerificationStatus: "verified", verificationSource: "https://www.mpsepang.gov.my/jabatan-pengurusan/",
      lastVerified: "2026-12-23",
    },
  };
  assert.equal((await save(citizen.token, record)).status, 403);
  assert.equal((await save(admin.token, {...record, complaintEmail: ""})).status, 400);
  assert.equal((await save(admin.token, {...record, contactPhone: "1".repeat(41)})).status, 400);
  const accepted = await save(admin.token, record);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  const [priv, pub] = (await db.getAll(privateRef, publicRef)).map((doc) => doc.data());
  assert.equal(priv.contactPhone, "");
  assert.equal(priv.complaintEmail, record.complaintEmail);
  assert.equal(priv.routing.verificationSource, record.routing.verificationSource);
  assert.equal(pub.complaintEmail, undefined);
  assert.equal(pub.routing.verificationSource, undefined);
  assert.equal(pub.routing.lastVerified, undefined);
  assert.equal(priv.futurePrivateField && priv.routing.futurePrivateRouting, true);
  assert.equal(pub.futurePublicField && pub.routing.futurePublicRouting, true);
  assert.equal(pub.routing.emailEligible, true);
  assert.deepEqual(pub.routing.serviceCategoryIds, record.routing.serviceCategoryIds);

  const api = `http://${dbHost}/v1/projects/${project}/databases/(default)/documents`;
  const headers = {authorization: `Bearer ${citizen.token}`};
  assert.equal((await fetch(`${api}/authorities/sepang`, {headers})).status, 403);
  assert.equal((await fetch(`${api}/publicAuthorities/sepang`, {headers})).status, 200);
  assert.equal((await fetch(`${api}/publicAuthorities/sepang`, {
    method: "PATCH", headers: {...headers, "content-type": "application/json"},
    body: JSON.stringify({fields: {isActive: {booleanValue: false}}}),
  })).status, 403);

  const legacy = {...record, routing: undefined};
  assert.equal((await save(admin.token, legacy)).status, 200);
  assert.equal((await publicRef.get()).get("routing.emailEligible"), true);
  assert.equal((await save(admin.token, {...legacy, complaintEmail: "other@example.test"})).status, 200);
  assert.equal((await publicRef.get()).get("routing.emailEligible"), false);
  assert.equal((await privateRef.get()).get("routing.emailVerificationStatus"), "pending");
  assert.equal((await save(admin.token, record)).status, 200);
  const audit = await db.collection("adminLogs").where("targetId", "==", "sepang").get();
  assert.equal(audit.size, 4);
  assert(audit.docs.every((doc) => doc.get("adminId") === admin.uid && doc.get("actionType") === "save_authority"));
  console.log("Authority emulator checks passed: optional phone, authorization, projection privacy, merge preservation, legacy edits, and audit records.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error.message);
  process.exit(1);
});
