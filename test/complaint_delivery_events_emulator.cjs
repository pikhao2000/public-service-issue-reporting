const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");

const projectId = process.env.FYP_AUTHORITY_TEST_PROJECT;
assert.match(projectId, /^demo-/);
assert.match(process.env.FIRESTORE_EMULATOR_HOST, /^127\.0\.0\.1:\d+$/);
const local = createRequire(path.join(process.env.FYP_ROUTING_EMULATOR_WORKSPACE,
  "functions-email/package.json"));
const { initializeApp } = local("firebase-admin/app");
const { Timestamp, getFirestore } = local("firebase-admin/firestore");
const { Webhook } = local("svix");
const { digest } = local("./forwarding");
const { reconcileDelivery } = local("./delivery_events");
const db = getFirestore(initializeApp({ projectId }));
const signingSecret = randomBytes(32).toString("base64");
const signer = new Webhook(signingSecret);
const receiver = "council@fixture.example.com";
const sender = "complaints@fixture.example.com";
const base = Date.now() - 10_000;

function fixtureEvent(type, emailId, offset, fields = {}) {
  return {
    type: `email.${type}`,
    created_at: new Date(base + offset).toISOString(),
    data: { email_id: emailId, from: `FYP <${sender}>`, to: [receiver], ...fields },
  };
}

function sign(event, eventId = `msg_${randomUUID()}`, sentAt = new Date()) {
  const rawBody = Buffer.from(JSON.stringify(event));
  return { rawBody, signingSecret, headers: {
    "svix-id": eventId,
    "svix-timestamp": String(Math.floor(sentAt.getTime() / 1000)),
    "svix-signature": signer.sign(eventId, sentAt, rawBody),
  } };
}

async function attempt(status = "accepted", mode = "complaint", providerMessageId = randomUUID()) {
  const issue = db.collection("issues").doc(randomUUID());
  const delivery = issue.collection("emailDeliveries").doc(`fyp-${mode}-v1-${issue.id}`);
  const queue = issue.collection("emailLogs").doc("attempt-1");
  const report = { status: "verified", moderationStatus: "approved" };
  const held = { recipientEmail: receiver, deliveryStatus: "held" };
  const approvedAt = Timestamp.fromMillis(base - 3_000);
  const finishedAt = Timestamp.fromMillis(base + 500);
  await Promise.all([
    delivery.create({ mode, status, providerMessageId, approvedAt, finishedAt,
      recipientDigest: digest(receiver), senderDigest: digest(sender) }),
    issue.create(report),
    queue.create(held),
  ]);
  return { providerMessageId, issue, delivery, queue, report, held, finishedAt };
}

async function main() {
  const first = await attempt();
  const id = first.providerMessageId;
  const apply = (request) => reconcileDelivery(request, { db });
  const expect = async (request, outcome, status) =>
    assert.deepEqual(await apply(request), status ? { outcome, status } : { outcome });
  const delays = sign(fixtureEvent("delivery_delayed", id, 2_000));
  await expect({ ...delays, rawBody: Buffer.concat([delays.rawBody, Buffer.from(" ")]) }, "invalid_signature");
  await expect({ ...delays, signingSecret: randomBytes(32).toString("base64") }, "invalid_signature");
  await expect({ ...delays, headers: { ...delays.headers, "svix-id": "another_id" } }, "invalid_signature");
  await expect(sign(fixtureEvent("delivered", id, 1_000), undefined, new Date(Date.now() - 360_000)),
    "invalid_signature");
  await expect(sign(fixtureEvent("delivered", id, 1_000), undefined, new Date(Date.now() + 360_000)),
    "invalid_signature");
  assert.equal((await first.delivery.get()).get("status"), "accepted");
  await expect(sign(fixtureEvent("delivered", "invalid", 1_000)), "invalid_event");
  await expect(sign(fixtureEvent("delivered", id, 900_000)), "invalid_event");
  await expect(sign(fixtureEvent("delivered", id, -900_000)), "stale");
  await expect(sign(fixtureEvent("opened", id, 1_000)), "unsupported");
  await expect(sign(fixtureEvent("delivered", randomUUID(), 1_000)), "unmatched");
  await expect(sign(fixtureEvent("delivered", id, 1_000, { to: ["other@fixture.example.com"] })), "mismatch");
  await expect(sign(fixtureEvent("delivered", id, 1_000, { from: "other@fixture.example.com" })), "mismatch");
  await expect(sign(fixtureEvent("delivered", id, 1_000, { to: [receiver, receiver] })), "invalid_event");

  const simultaneous = await Promise.all([apply(delays), apply(delays)]);
  assert.deepEqual(simultaneous.map((result) => result.outcome).sort(), ["applied", "duplicate"]);
  const events = first.delivery.collection("providerEvents");
  assert.equal((await events.get()).size, 1);
  await expect(sign(fixtureEvent("delivery_delayed", id, 2_000)), "stale");
  await expect(sign(fixtureEvent("bounced", id, 1_000)), "stale");
  await expect(sign(fixtureEvent("bounced", id, 3_000, {
    bounce: { type: "Temporary", message: "Fixture raw diagnostic which must not be stored" },
  })), "applied", "delayed");
  await expect(sign(fixtureEvent("delivered", id, 4_000)), "applied", "delivered");
  await expect(sign(fixtureEvent("delivery_delayed", id, 3_500)), "invalid_transition");
  await expect(sign(fixtureEvent("bounced", id, 5_000)), "invalid_transition");
  await expect(delays, "duplicate");
  const finished = await first.delivery.get();
  assert.equal(finished.get("status"), "delivered");
  assert.equal(finished.get("providerEventAt").toMillis(), base + 4_000);
  assert.ok(finished.get("finishedAt").isEqual(first.finishedAt));
  assert.equal((await events.get()).size, 3);
  for (const entry of (await events.get()).docs) {
    assert.deepEqual(Object.keys(entry.data()).sort(), ["occurredAt", "recordedAt", "status", "type"]);
  }
  assert.deepEqual((await first.issue.get()).data(), first.report);
  assert.deepEqual((await first.queue.get()).data(), first.held);

  const bounced = await attempt();
  await expect(sign(fixtureEvent("bounced", bounced.providerMessageId, 2_000,
    { bounce: { type: "Permanent" } })), "applied", "bounced");
  await expect(sign(fixtureEvent("delivered", bounced.providerMessageId, 3_000)), "invalid_transition");
  const uncertainWithId = await attempt("uncertain");
  await expect(sign(fixtureEvent("delivered", uncertainWithId.providerMessageId, 2_000)), "applied", "delivered");
  const uncertainWithoutId = await attempt("uncertain", "complaint", null);
  await expect(sign(fixtureEvent("delivered", randomUUID(), 2_000)), "unmatched");
  assert.equal((await uncertainWithoutId.delivery.get()).get("status"), "uncertain");
  const controlled = await attempt("accepted", "controlled_retest");
  await expect(sign(fixtureEvent("delivered", controlled.providerMessageId, 2_000)), "mismatch");
  assert.equal((await controlled.delivery.get()).get("status"), "accepted");
  for (const status of ["failed", "sending", "held"]) {
    const protectedAttempt = await attempt(status);
    await expect(sign(fixtureEvent("delivered", protectedAttempt.providerMessageId, 2_000)), "invalid_transition");
  }
  await attempt("accepted", "complaint", id);
  await expect(sign(fixtureEvent("delivered", id, 6_000)), "mismatch");
  console.log("Delivery event checks passed: signatures, deduplication, ordering, matching, atomic audit and record preservation.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
