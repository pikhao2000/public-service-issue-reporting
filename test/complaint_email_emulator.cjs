const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const path = require("node:path");
const { createRequire } = require("node:module");

const project = process.env.FYP_AUTHORITY_TEST_PROJECT;
const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
assert.match(project, /^demo-/);
for (const host of [firestoreHost, authHost]) assert.match(host, /^127\.0\.0\.1:\d+$/);

const local = createRequire(path.join(process.env.FYP_ROUTING_EMULATOR_WORKSPACE,
  "functions-email/package.json"));
const { initializeApp } = local("firebase-admin/app");
const { getAuth } = local("firebase-admin/auth");
const { getFirestore } = local("firebase-admin/firestore");
const { sendComplaint } = local("./delivery");
const { sendWithResend } = local("./resend");
const app = initializeApp({ projectId: project });
const db = getFirestore(app);
const authorityId = "email-emulator-council";
const controlledAuthority = "fyp-controlled-routing-smoke-v1";
const inbox = "email-smoke@fixture.example.com";
const normalConfig = { mode: "complaint", from: "complaints@fixture.example.com" };
const providerId = randomUUID();

async function account(role, status = "active") {
  const password = randomUUID();
  const email = `${randomUUID()}@example.test`;
  const user = await getAuth(app).createUser({ email, password });
  if (role === "admin") await getAuth(app).setCustomUserClaims(user.uid, { admin: true });
  await db.doc(`users/${user.uid}`).set({ role, accountStatus: status });
  const response = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  const token = (await response.json()).idToken;
  const claims = await getAuth(app).verifyIdToken(token);
  return { uid: user.uid, auth: { uid: claims.uid, token: claims }, token };
}

async function fixture({ controlled = false, report = {}, attempt = {} } = {}) {
  const issue = db.collection("issues").doc(randomUUID());
  const selectedAuthority = controlled ? controlledAuthority : authorityId;
  const queue = issue.collection("emailLogs").doc("attempt-1");
  await Promise.all([
    issue.create({
      authorityId: selectedAuthority,
      status: controlled ? "pending" : "verified",
      moderationStatus: controlled ? "pending_review" : "approved",
      ...(controlled && { testOnly: true }),
      userId: "private-fixture-owner", title: "Private fixture title",
      description: "Private fixture description", address: "Private fixture address",
      ...report,
    }),
    queue.create({
      recipientEmail: inbox, deliveryStatus: controlled ? "held" : "queued",
      ...(controlled && { testOnly: true, holdReason: "controlled_smoke_no_delivery" }),
      sentAt: null, lastAttemptAt: null, attemptNo: 1, ...attempt,
    }),
  ]);
  const data = {
    issueId: issue.id, authorityId: selectedAuthority, confirmSend: true,
    mode: controlled ? "controlled_test" : "complaint",
  };
  const delivery = issue.collection("emailDeliveries").doc(`fyp-${data.mode}-v1-${issue.id}`);
  return { data, queue, delivery, issue };
}

async function main() {
  const admin = await account("admin");
  const citizen = await account("citizen");
  const inactive = await account("admin", "suspended");
  const authority = db.doc(`authorities/${authorityId}`);
  await authority.set({
    complaintEmail: inbox, isActive: true,
    routing: { emailEligible: true, emailVerificationStatus: "verified",
      verificationSource: "https://fixture.example.com", lastVerified: "2026-01-01" },
  });
  await db.doc(`authorities/${controlledAuthority}`).set({
    complaintEmail: inbox, isActive: false, testOnly: true, recipientSource: "owner_confirmed",
  });
  const sent = [];
  const send = async (message, operationId) => {
    sent.push({ message, operationId });
    return { status: "accepted", providerMessageId: providerId };
  };
  const call = (data, auth = admin.auth, config = normalConfig, provider = send, now) =>
    sendComplaint({ data, auth }, { db, config, send: provider, now });
  const allowed = await fixture();
  const functionsHost = process.env.FYP_AUTHORITY_TEST_FUNCTIONS_HOST;
  if (functionsHost) {
    assert.match(functionsHost, /^127\.0\.0\.1:\d+$/);
    const endpoint = `http://${functionsHost}/${project}/us-central1/sendComplaintEmail`;
    for (const [actor, status] of [[null, 401], [citizen, 403], [admin, 400]]) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(actor && { Authorization: `Bearer ${actor.token}` }) },
        body: JSON.stringify({ data: allowed.data }),
      });
      assert.equal(response.status, status);
    }
  }
  await assert.rejects(call(allowed.data, null), { code: "unauthenticated" });
  for (const user of [citizen, inactive]) {
    await assert.rejects(call(allowed.data, user.auth), { code: "permission-denied" });
  }
  await assert.rejects(call({ ...allowed.data, confirmSend: false }), { code: "invalid-argument" });
  await assert.rejects(call({ ...allowed.data, recipient: inbox }), { code: "invalid-argument" });
  await assert.rejects(call(allowed.data, admin.auth, { mode: "disabled" }), { code: "failed-precondition" });
  await assert.rejects(call(allowed.data, admin.auth, { ...normalConfig, from: "onboarding@resend.dev" }),
    { code: "failed-precondition" });
  await authority.update({ "routing.emailVerificationStatus": "pending" });
  await assert.rejects(call(allowed.data), { code: "failed-precondition" });
  await authority.update({ "routing.emailVerificationStatus": "verified" });
  for (const report of [{ status: "pending" }, { status: "rejected" }, { moderationStatus: "removed" },
    { moderationStatus: "pending_review" }, { testOnly: true }, { authorityId: "different-authority" }]) {
    await assert.rejects(call((await fixture({ report })).data), { code: "failed-precondition" });
  }
  for (const attempt of [{ recipientEmail: "other@fixture.example.com" }, { deliveryStatus: "held" },
    { deliveryStatus: "sent" }, { testOnly: true }, { lastAttemptAt: new Date() }]) {
    await assert.rejects(call((await fixture({ attempt })).data), { code: "failed-precondition" });
  }
  const historical = await fixture();
  await historical.issue.collection("emailLogs").doc("attempt-2").create({ deliveryStatus: "queued" });
  await assert.rejects(call(historical.data), { code: "failed-precondition" });
  assert.equal(sent.length, 0);
  assert.equal((await historical.issue.collection("emailLogs").get()).size, 2);

  let unblock;
  let started;
  const firstStarted = new Promise((resolve) => { started = resolve; });
  const gate = new Promise((resolve) => { unblock = resolve; });
  const first = call(allowed.data, admin.auth, normalConfig, async (...args) => {
    started();
    await gate;
    return send(...args);
  });
  try {
    await Promise.race([firstStarted, first]);
    assert.deepEqual(await call(allowed.data), { status: "sending" });
  } finally {
    unblock();
  }
  const accepted = { status: "accepted", providerMessageId: providerId };
  assert.deepEqual(await first, accepted);
  assert.deepEqual(await call(allowed.data), accepted);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].operationId, allowed.delivery.id);
  assert.deepEqual(sent[0].message.to, [inbox]);
  assert.deepEqual(Object.keys(sent[0].message).sort(), ["from", "subject", "text", "to"]);
  assert.doesNotMatch(sent[0].message.text, /private/i);
  assert.equal((await allowed.delivery.get()).get("approvedBy"), admin.uid);
  assert.equal((await allowed.queue.get()).get("deliveryStatus"), "queued");

  const deliveryUrl = `http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents/${allowed.delivery.path}`;
  for (const actor of [admin, citizen]) {
    const headers = { Authorization: `Bearer ${actor.token}` };
    assert.equal((await fetch(deliveryUrl, { headers })).status, 403);
    assert.equal((await fetch(deliveryUrl, { method: "DELETE", headers })).status, 403);
  }

  const failed = await fixture();
  const failedProvider = async () => ({ status: "failed", reason: "provider_rejected" });
  assert.deepEqual(await call(failed.data, admin.auth, normalConfig, failedProvider), { status: "failed" });
  assert.deepEqual(await call(failed.data), { status: "failed" });
  const timedOut = await fixture();
  assert.deepEqual(await call(timedOut.data, admin.auth, normalConfig, async () => {
    throw new Error("private provider response");
  }), { status: "uncertain" });
  assert.deepEqual(await call(timedOut.data, admin.auth, normalConfig, send, () => Date.now() + 90_000_000),
    { status: "uncertain" });
  assert.equal(JSON.stringify((await timedOut.delivery.get()).data()).includes("private provider response"), false);

  const abandoned = await fixture();
  await abandoned.delivery.create({ status: "sending", authorityId, expiresAt: new Date(1) });
  assert.deepEqual(await call(abandoned.data), { status: "uncertain" });
  assert.equal((await abandoned.delivery.get()).get("reason"), "reservation_expired");
  assert.equal(sent.length, 1);

  const controlled = await fixture({ controlled: true });
  const heldBefore = (await controlled.queue.get()).data();
  const testConfig = {
    mode: "controlled_test", from: "onboarding@resend.dev", testIssueId: controlled.issue.id,
    testInboxDigest: createHash("sha256").update(inbox).digest("hex"),
    testExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  await assert.rejects(call({ ...controlled.data, mode: "complaint" }), { code: "failed-precondition" });
  for (const config of [{ testIssueId: randomUUID() }, { testInboxDigest: "wrong" },
    { testExpiresAt: new Date(1).toISOString() }, { from: normalConfig.from }]) {
    await assert.rejects(call(controlled.data, admin.auth, { ...testConfig, ...config }),
      { code: "failed-precondition" });
  }
  await assert.rejects(call(controlled.data, citizen.auth, testConfig), { code: "permission-denied" });
  assert.deepEqual(await call(controlled.data, admin.auth, testConfig), accepted);
  assert.deepEqual(await call(controlled.data, admin.auth, { mode: "disabled" }), accepted);
  assert.equal(sent.length, 2);
  assert.match(sent[1].message.subject, /^TEST ONLY/);
  assert.deepEqual((await controlled.queue.get()).data(), heldBefore);
  assert.equal((await controlled.issue.collection("emailLogs").get()).size, 1);

  // No real requests: each adapter call receives a fake fetch implementation.
  const priorEmulatorFlag = process.env.FUNCTIONS_EMULATOR;
  delete process.env.FUNCTIONS_EMULATOR;
  try {
    const check = (fetchFn) => sendWithResend("fixture-key", sent[0].message, allowed.delivery.id, fetchFn);
    assert.deepEqual(await check(async (url, options) => {
      assert.equal(url, "https://api.resend.com/emails");
      assert.equal(options.headers["Idempotency-Key"], allowed.delivery.id);
      assert.equal(options.redirect, "error");
      assert.ok(options.signal);
      return Response.json({ id: providerId });
    }), accepted);
    for (const [httpStatus, name, expected] of [[429, "daily_quota_exceeded", "failed"],
      [422, "validation_error", "failed"], [409, "concurrent_idempotent_requests", "uncertain"],
      [500, "internal_server_error", "uncertain"], [200, "malformed", "uncertain"]]) {
      assert.equal((await check(async () => Response.json({ name }, { status: httpStatus }))).status, expected);
    }
    assert.equal((await check(async () => { throw new DOMException("mock timeout", "TimeoutError"); })).status,
      "uncertain");
    process.env.FUNCTIONS_EMULATOR = "true";
    assert.deepEqual(await check(() => assert.fail("Emulator contacted the provider")),
      { status: "failed", reason: "provider_disabled" });
  } finally {
    if (priorEmulatorFlag === undefined) delete process.env.FUNCTIONS_EMULATOR;
    else process.env.FUNCTIONS_EMULATOR = priorEmulatorFlag;
  }
  console.log("Complaint email emulator checks passed with mocked delivery.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
