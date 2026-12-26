const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { Webhook } = require("svix");
const { digest, mailbox } = require("./forwarding");

const providerIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const signedTimestampToleranceMs = 5 * 60_000;
const supportedTypes = new Map([
  ["email.delivered", "delivered"],
  ["email.delivery_delayed", "delayed"],
  ["email.bounced", "bounced"],
]);

// Local integration point only. A future HTTP adapter must supply the original request bytes.
async function reconcileDelivery({ rawBody, headers, signingSecret }, { db }) {
  const eventId = headers?.["svix-id"];
  const timestamp = headers?.["svix-timestamp"];
  const signature = headers?.["svix-signature"];
  if (!Buffer.isBuffer(rawBody) || rawBody.length === 0 || rawBody.length > 65_536 ||
      typeof eventId !== "string" || !/^[A-Za-z0-9_-]{1,160}$/.test(eventId) ||
      typeof timestamp !== "string" || !/^\d{10}$/.test(timestamp) ||
      typeof signature !== "string" || signature.length > 2048) {
    return { outcome: "invalid_signature" };
  }
  try {
    new Webhook(signingSecret).verify(rawBody, {
      "svix-id": eventId,
      "svix-timestamp": timestamp,
      "svix-signature": signature,
    });
  } catch {
    return { outcome: "invalid_signature" };
  }
  let event;
  try {
    event = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBody));
  } catch {
    return { outcome: "invalid_event" };
  }
  let next = supportedTypes.get(event?.type);
  if (!next) return { outcome: "unsupported" };
  const eventTime = typeof event.created_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T/.test(event.created_at) ? Date.parse(event.created_at) : NaN;
  const providerMessageId = event.data?.email_id;
  const recipient = Array.isArray(event.data?.to) && event.data.to.length === 1
    ? mailbox(event.data.to[0]) : null;
  if (!Number.isFinite(eventTime) || eventTime > Date.now() + signedTimestampToleranceMs ||
      typeof providerMessageId !== "string" || !providerIdPattern.test(providerMessageId) || !recipient) {
    return { outcome: "invalid_event" };
  }

  // A temporary bounce is a delay, and can be superseded by delivery or a terminal bounce.
  if (next === "bounced" && event.data.bounce?.type === "Temporary") next = "delayed";
  const senderField = event.data.from;
  const sender = typeof senderField === "string"
    ? mailbox(senderField.match(/<([^<>]+)>$/)?.[1] ?? senderField) : null;
  const recipientDigest = digest(recipient);
  const deduplicationId = digest(eventId);
  const candidates = db.collectionGroup("emailDeliveries")
    .where("providerMessageId", "==", providerMessageId).limit(2);
  return db.runTransaction(async (tx) => {
    const matches = await tx.get(candidates);
    if (matches.empty) return { outcome: "unmatched" };
    if (matches.size !== 1) return { outcome: "mismatch" };
    const attempt = matches.docs[0];
    const issue = attempt.ref.parent.parent;
    const { mode, status, approvedAt, providerEventAt, senderDigest } = attempt.data();
    if (issue?.parent.path !== "issues" || attempt.id !== `fyp-complaint-v1-${issue.id}` ||
        mode !== "complaint" || attempt.get("recipientDigest") !== recipientDigest ||
        (senderDigest && (!sender || senderDigest !== digest(sender)))) {
      return { outcome: "mismatch" };
    }
    const audit = attempt.ref.collection("providerEvents").doc(deduplicationId);
    if ((await tx.get(audit)).exists) return { outcome: "duplicate" };
    if (!["accepted", "delayed", "uncertain"].includes(status)) {
      return { outcome: "invalid_transition" };
    }
    const approvedTime = approvedAt?.toMillis?.();
    if (!Number.isFinite(approvedTime) || eventTime < approvedTime - signedTimestampToleranceMs ||
        (providerEventAt && eventTime <= providerEventAt.toMillis())) {
      return { outcome: "stale" };
    }
    const at = Timestamp.fromMillis(eventTime);
    tx.update(attempt.ref, { status: next, providerEventAt: at });
    tx.create(audit, {
      type: event.type,
      status: next,
      occurredAt: at,
      recordedAt: FieldValue.serverTimestamp(),
    });
    return { outcome: "applied", status: next };
  });
}

module.exports = { reconcileDelivery };
