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
const { GeoPoint, Timestamp, getFirestore } = local("firebase-admin/firestore");
const { previewComplaint, sendComplaint } = local("./delivery");
const { sendWithResend } = local("./resend");
const app = initializeApp({ projectId: project });
const db = getFirestore(app);
const authorityId = "email-emulator-council";
const controlledAuthority = "fyp-controlled-routing-smoke-v1";
const inbox = "email-smoke@fixture.example.com";
const normalConfig = {
  mode: "complaint", from: "complaints@fixture.example.com", verifiedDomain: "fixture.example.com",
};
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

async function fixture({ controlled = false, report = {}, attempt = {}, issueId = randomUUID() } = {}) {
  const issue = db.collection("issues").doc(issueId);
  const selectedAuthority = controlled ? controlledAuthority : authorityId;
  const queue = issue.collection("emailLogs").doc("attempt-1");
  await Promise.all([
    issue.create({
      authorityId: selectedAuthority,
      status: controlled ? "pending" : "verified",
      moderationStatus: controlled ? "pending_review" : "approved",
      ...(controlled && { testOnly: true }),
      userId: "private-fixture-owner", title: "Synthetic broken streetlight",
      categoryName: "Infrastructure", address: "Synthetic fixture address",
      description: "The light has stopped working. Contact person@fixture.example.com or +60 12-345 6789.\n" +
        "password=fixture-password https://firebasestorage.googleapis.com/v0/object?token=fixture",
      location: new GeoPoint(2.92242, 101.65433),
      createdAt: Timestamp.fromDate(new Date("2026-01-03T10:00:00Z")),
      routing: { serviceCode: "municipal_streetlight" },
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
    complaintEmail: inbox, isActive: true, authorityName: "Synthetic Municipal Council",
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
  const preview = (data, auth = admin.auth, config = normalConfig, now) =>
    previewComplaint({ data: { issueId: data.issueId }, auth }, { db, config, now });
  const call = async (data, auth = admin.auth, config = normalConfig, provider = send, now) => {
    if (data.mode === "complaint" && !Object.hasOwn(data, "approvalToken")) {
      const canPreview = auth?.uid === admin.uid;
      const token = canPreview ? (await preview(data, auth, config, now)).approvalToken : null;
      data = { ...data, approvalToken: token || "0".repeat(64) };
    }
    return sendComplaint({ data, auth }, { db, config, send: provider, now });
  };
  const allowed = await fixture();
  const before = await preview(allowed.data);
  assert.equal(before.status, "awaiting_approval");
  assert.equal(before.recipient, inbox);
  assert.match(before.approvalToken, /^[0-9a-f]{64}$/);
  assert.equal((await allowed.delivery.get()).exists, false);
  for (const text of [allowed.issue.id, "Synthetic Municipal Council", "Infrastructure",
    "Synthetic broken streetlight", "municipal streetlight", "2026-01-03", "Synthetic fixture address",
    "2.92242,101.65433", "https://www.google.com/maps/search/", "The light has stopped working.",
    "[email removed]", "[number removed]", "[credential removed]"]) {
    assert.ok(before.message.text.includes(text), text);
  }
  assert.doesNotMatch(before.message.text, /private-fixture-owner|fixture-password|person@|firebasestorage/);
  await assert.rejects(preview(allowed.data, null), { code: "unauthenticated" });
  for (const user of [citizen, inactive]) {
    await assert.rejects(preview(allowed.data, user.auth), { code: "permission-denied" });
  }
  for (const config of [{ mode: "disabled" }, { ...normalConfig, verifiedDomain: null },
    { ...normalConfig, verifiedDomain: "resend.dev", from: "onboarding@resend.dev" }]) {
    const blocked = await preview(allowed.data, admin.auth, config);
    assert.equal(blocked.approvalToken, null);
    assert.match(blocked.reason, /verified sending domain/);
    await assert.rejects(call(allowed.data, admin.auth, config), { code: "failed-precondition" });
  }
  const withdrawn = await fixture({ report: { moderationStatus: "removed" } });
  assert.match((await preview(withdrawn.data)).reason, /Only verified/);
  const withoutOptional = await fixture({ report: { location: null, createdAt: null, routing: null } });
  const sparse = await preview(withoutOptional.data);
  assert.doesNotMatch(sparse.message.text, /Google Maps|Coordinates:|Submitted:|Service:/);
  for (const missing of [{ authorityId: "missing-authority" }, { testOnly: true }, { status: "pending" }]) {
    assert.equal((await preview((await fixture({ report: missing })).data)).message, undefined);
  }
  await authority.update({ isActive: false });
  assert.match((await preview(allowed.data)).reason, /inactive/);
  await authority.update({ isActive: true, complaintEmail: "" });
  assert.match((await preview(allowed.data)).reason, /no verified official/);
  await authority.update({ complaintEmail: "new@fixture.example.com" });
  assert.match((await preview(allowed.data)).reason, /recipient changed/);
  await allowed.queue.update({ recipientEmail: "new@fixture.example.com" });
  await assert.rejects(call({ ...allowed.data, approvalToken: before.approvalToken }), { code: "failed-precondition" });
  await authority.update({ complaintEmail: inbox });
  await allowed.queue.update({ recipientEmail: inbox });
  await allowed.issue.update({ description: "Changed after the original preview." });
  await assert.rejects(call({ ...allowed.data, approvalToken: before.approvalToken }), { code: "failed-precondition" });
  await allowed.issue.update({ description: "The light has stopped working." });
  const approvedMessage = (await preview(allowed.data)).message;
  const functionsHost = process.env.FYP_AUTHORITY_TEST_FUNCTIONS_HOST;
  if (functionsHost) {
    assert.match(functionsHost, /^127\.0\.0\.1:\d+$/);
    const endpoint = `http://${functionsHost}/${project}/us-central1/sendComplaintEmail`;
    const previewEndpoint = `http://${functionsHost}/${project}/us-central1/previewComplaintEmail`;
    for (const [actor, status] of [[null, 401], [citizen, 403], [inactive, 403], [admin, 200]]) {
      const response = await fetch(previewEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(actor && { Authorization: `Bearer ${actor.token}` }) },
        body: JSON.stringify({ data: { issueId: allowed.issue.id } }),
      });
      assert.equal(response.status, status);
      if (actor === admin) {
        const { result } = await response.json();
        assert.equal(result.approvalToken, null);
        assert.equal(result.recipient, inbox);
      }
    }
    for (const [actor, status] of [[null, 401], [citizen, 403], [admin, 400]]) {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(actor && { Authorization: `Bearer ${actor.token}` }) },
        body: JSON.stringify({ data: { ...allowed.data, approvalToken: before.approvalToken } }),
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
  assert.deepEqual(sent[0].message, approvedMessage);
  assert.equal((await allowed.delivery.get()).get("approvedBy"), admin.uid);
  assert.equal((await allowed.queue.get()).get("deliveryStatus"), "queued");
  const sentPreview = await preview(allowed.data);
  assert.equal(sentPreview.status, "accepted");
  assert.ok(sentPreview.attemptedAt);
  assert.equal(sentPreview.approvalToken, null);
  assert.equal(sentPreview.history.length, 1);
  assert.ok(sentPreview.history[0].approvedAt);
  assert.ok(sentPreview.history[0].acceptedAt);
  assert.equal(sentPreview.history[0].deliveredAt, null);
  assert.equal(sentPreview.history[0].recipient, inbox);
  assert.equal(sentPreview.history[0].providerMessageId, providerId);

  const deliveryUrl = `http://${firestoreHost}/v1/projects/${project}/databases/(default)/documents/${allowed.delivery.path}`;
  for (const actor of [admin, citizen]) {
    const headers = { Authorization: `Bearer ${actor.token}` };
    assert.equal((await fetch(deliveryUrl, { headers })).status, 403);
    assert.equal((await fetch(deliveryUrl, { method: "DELETE", headers })).status, 403);
  }
  const eventAt = Timestamp.now();
  const verifiedEvent = allowed.delivery.collection("providerEvents").doc("synthetic-event");
  await db.runTransaction(async (tx) => {
    tx.update(allowed.delivery, { status: "delivered", providerEventAt: eventAt });
    tx.create(verifiedEvent, { status: "delivered", occurredAt: eventAt });
  });
  const delivered = await preview(allowed.data);
  assert.equal(delivered.status, "delivered");
  assert.equal(delivered.history[0].deliveredAt, eventAt.toDate().toISOString());
  assert.deepEqual(delivered.history[0].events, [{
    status: "delivered", occurredAt: eventAt.toDate().toISOString(),
  }]);
  assert.equal((await fetch(`${deliveryUrl}/providerEvents/${verifiedEvent.id}`, {
    headers: { Authorization: `Bearer ${citizen.token}` },
  })).status, 403);
  assert.deepEqual(await call(allowed.data), { status: "delivered", providerMessageId: providerId });
  assert.equal(sent.length, 1);

  const failed = await fixture();
  const failedProvider = async () => ({ status: "failed", reason: "provider_rejected" });
  assert.deepEqual(await call(failed.data, admin.auth, normalConfig, failedProvider), { status: "failed" });
  assert.deepEqual(await call(failed.data), { status: "failed" });
  assert.equal((await preview(failed.data)).status, "failed");
  const timedOut = await fixture();
  assert.deepEqual(await call(timedOut.data, admin.auth, normalConfig, async () => {
    throw new Error("private provider response");
  }), { status: "uncertain" });
  assert.deepEqual(await call(timedOut.data, admin.auth, normalConfig, send, () => Date.now() + 90_000_000),
    { status: "uncertain" });
  assert.equal((await preview(timedOut.data)).status, "uncertain");
  assert.equal(JSON.stringify((await timedOut.delivery.get()).data()).includes("private provider response"), false);

  const abandoned = await fixture();
  await abandoned.delivery.create({ status: "sending", authorityId, expiresAt: new Date(1) });
  assert.deepEqual(await call(abandoned.data), { status: "uncertain" });
  assert.equal((await abandoned.delivery.get()).get("reason"), "reservation_expired");
  assert.equal(sent.length, 1);

  const controlled = await fixture({ controlled: true });
  assert.equal((await preview(controlled.data)).status, "held");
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
  assert.equal(sent[1].message.text,
    `Synthetic FYP delivery test. No real complaint or action requested. Reference: ${controlled.issue.id}.`);
  assert.deepEqual((await controlled.queue.get()).data(), heldBefore);
  assert.equal((await controlled.issue.collection("emailLogs").get()).size, 1);

  const retest = await fixture({
    controlled: true, issueId: "fa9e2c66-fbe5-4829-81a6-23ee8f2e7429",
  });
  const retestData = { ...retest.data, mode: "controlled_retest" };
  const retestInbox = "registered-owner@fixture.example.com";
  const retestConfig = {
    ...testConfig, mode: "controlled_retest", testIssueId: retest.issue.id,
    retestRecipient: retestInbox, testExpiresAt: new Date(Date.now() + 60_000).toISOString(),
  };
  const retestDelivery = retest.issue.collection("emailDeliveries")
    .doc(`fyp-controlled_retest-v1-${retest.issue.id}`);
  const issueBeforeRetest = (await retest.issue.get()).data();
  const heldBeforeRetest = (await retest.queue.get()).data();
  const expectRetestBlocked = (data = retestData, config = retestConfig) =>
    assert.rejects(call(data, admin.auth, config), { code: "failed-precondition" });

  await expectRetestBlocked();
  const prior = {
    mode: "controlled_test", authorityId: controlledAuthority, queueAttemptId: "attempt-1",
    recipientDigest: testConfig.testInboxDigest, status: "failed", reason: "provider_rejected",
    approvedBy: admin.uid,
  };
  for (const invalidPrior of [
    { status: "uncertain" }, { status: "accepted" }, { reason: "provider_disabled" },
    { providerMessageId: providerId }, { recipientDigest: "wrong" }, { queueAttemptId: "attempt-2" },
  ]) {
    await retest.delivery.set({ ...prior, ...invalidPrior });
    await expectRetestBlocked();
  }
  await retest.delivery.set(prior);
  for (const invalidConfig of [
    { retestRecipient: inbox }, { retestRecipient: null }, { retestRecipient: "user@example.com" },
    { testInboxDigest: createHash("sha256").update(retestInbox).digest("hex") },
    { testExpiresAt: new Date(1).toISOString() },
    { testExpiresAt: new Date(Date.now() + 21 * 60_000).toISOString() },
    { mode: "disabled" }, { from: normalConfig.from },
  ]) {
    await expectRetestBlocked(retestData, { ...retestConfig, ...invalidConfig });
  }
  await expectRetestBlocked({ ...retestData, issueId: controlled.issue.id },
    { ...retestConfig, testIssueId: controlled.issue.id });
  await expectRetestBlocked({ ...retestData, authorityId });
  await assert.rejects(call({ ...retestData, recipient: retestInbox }, admin.auth, retestConfig),
    { code: "invalid-argument" });
  await assert.rejects(call(retestData, citizen.auth, retestConfig), { code: "permission-denied" });
  assert.equal(sent.length, 2);
  assert.equal((await retestDelivery.get()).exists, false);

  let releaseRetest;
  let retestStarted;
  const retestGate = new Promise((resolve) => { releaseRetest = resolve; });
  const retestStart = new Promise((resolve) => { retestStarted = resolve; });
  const liveRetest = call(retestData, admin.auth, retestConfig, async (...args) => {
    retestStarted();
    await retestGate;
    return send(...args);
  });
  try {
    await Promise.race([retestStart, liveRetest]);
    assert.deepEqual(await call(retestData, admin.auth, retestConfig), { status: "sending" });
  } finally {
    releaseRetest();
  }
  assert.deepEqual(await liveRetest, accepted);
  assert.deepEqual(await call(retestData, admin.auth, { mode: "disabled" }), accepted);
  assert.deepEqual(await call(retest.data, admin.auth, retestConfig), { status: "failed" });
  assert.equal(sent.length, 3);
  assert.equal(sent[2].operationId, retestDelivery.id);
  assert.deepEqual(sent[2].message.to, [retestInbox]);
  assert.equal((await retestDelivery.get()).get("recipientDigest"),
    createHash("sha256").update(retestInbox).digest("hex"));
  assert.deepEqual((await retest.delivery.get()).data(), prior);
  assert.deepEqual((await retest.issue.get()).data(), issueBeforeRetest);
  assert.deepEqual((await retest.queue.get()).data(), heldBeforeRetest);
  const protectedHistory = await preview(retestData);
  assert.equal(protectedHistory.status, "held");
  assert.equal(protectedHistory.history.find((item) => item.mode === "controlled_retest").recipient, null);
  assert.equal(protectedHistory.history.find((item) => item.mode === "controlled_test").status, "failed");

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
    const refusal = (status, name) => check(async () => Response.json({ name }, { status }));
    assert.deepEqual(await refusal(401, "restricted_api_key"),
      { status: "failed", reason: "provider_authentication" });
    assert.deepEqual(await refusal(429, "rate_limit_exceeded"),
      { status: "failed", reason: "provider_rate_limited" });
    assert.deepEqual(await refusal(422, "validation_error"),
      { status: "failed", reason: "provider_rejected" });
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
