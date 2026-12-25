const { createHash } = require("node:crypto");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { HttpsError } = require("firebase-functions/v2/https");

const testAuthority = "fyp-controlled-routing-smoke-v1";
const retestIssueId = "fa9e2c66-fbe5-4829-81a6-23ee8f2e7429";
const issuePattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const authorityPattern = /^(?!__.*__$)[A-Za-z0-9_-]{1,128}$/;
const sendingWindowMs = 90_000;
const reservedMailbox = /(?:\.(?:invalid|test|example|localhost)|@example\.(?:com|net|org))$/i;

function digest(value) {
  return createHash("sha256").update(value).digest("hex");
}

function mailbox(value) {
  if (typeof value !== "string" || value.length > 254 ||
      !/^[A-Za-z0-9_+.!#$%&'*\/=?^`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value)) {
    return null;
  }
  const at = value.indexOf("@");
  return value.slice(0, at + 1) + value.slice(at + 1).toLowerCase();
}

function eligibleTest(report, queue, authority, config, recipient) {
  return report.get("testOnly") === true && report.get("status") === "pending" &&
    report.get("moderationStatus") === "pending_review" &&
    queue.get("deliveryStatus") === "held" && queue.get("testOnly") === true &&
    queue.get("holdReason") === "controlled_smoke_no_delivery" &&
    authority.get("testOnly") === true && authority.get("isActive") === false &&
    authority.get("recipientSource") === "owner_confirmed" &&
    digest(recipient) === config.testInboxDigest;
}

function eligibleComplaint(report, queue, authority) {
  return report.get("testOnly") !== true && queue.get("testOnly") !== true &&
    authority.id !== testAuthority && authority.get("testOnly") !== true &&
    authority.get("isActive") === true && authority.get("routing.emailEligible") === true &&
    authority.get("routing.emailVerificationStatus") === "verified" &&
    /^https:\/\//.test(authority.get("routing.verificationSource") || "") &&
    /^\d{4}-\d{2}-\d{2}$/.test(authority.get("routing.lastVerified") || "") &&
    report.get("status") === "verified" &&
    ["approved", "visible"].includes(report.get("moderationStatus")) &&
    queue.get("deliveryStatus") === "queued" && queue.get("holdReason") == null;
}

function eligiblePriorFailure(prior, originalRecipient) {
  return prior.get("mode") === "controlled_test" && prior.get("authorityId") === testAuthority &&
    prior.get("queueAttemptId") === "attempt-1" && prior.get("status") === "failed" &&
    prior.get("reason") === "provider_rejected" && prior.get("providerMessageId") == null &&
    prior.get("recipientDigest") === digest(originalRecipient);
}

function resultFor(record) {
  const { status, providerMessageId } = record.data();
  return providerMessageId ? { status, providerMessageId } : { status };
}

async function sendComplaint(request, { db, config, send, now = Date.now }) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to continue.");
  if (request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "Administrator access is required.");
  }
  const data = request.data;
  if (!data || Object.keys(data).length !== 4 || typeof data.issueId !== "string" ||
      !issuePattern.test(data.issueId) || typeof data.authorityId !== "string" ||
      !authorityPattern.test(data.authorityId) || data.confirmSend !== true ||
      !["complaint", "controlled_test", "controlled_retest"].includes(data.mode)) {
    throw new HttpsError("invalid-argument", "Confirm the report, authority and delivery mode.");
  }

  const retest = data.mode === "controlled_retest";
  const controlled = data.mode !== "complaint";
  const retestRecipient = retest ? mailbox(config.retestRecipient) : null;
  const retestConfigured = !retest ||
    (data.issueId === retestIssueId && retestRecipient && !reservedMailbox.test(retestRecipient));
  const from = mailbox(config.from);
  const testExpiry = Date.parse(config.testExpiresAt);
  const configured = config.mode === data.mode && from && retestConfigured &&
    (controlled ? from === "onboarding@resend.dev" && data.issueId === config.testIssueId &&
      data.authorityId === testAuthority && Number.isFinite(testExpiry) :
      !/@(?:[^@.]+\.)*resend\.dev$/i.test(from));
  const issue = db.doc(`issues/${data.issueId}`);
  const queue = issue.collection("emailLogs");
  const operationId = `fyp-${data.mode}-v1-${data.issueId}`;
  const deliveries = issue.collection("emailDeliveries");
  const delivery = deliveries.doc(operationId);
  const profile = db.doc(`users/${request.auth.uid}`);
  const authorityRef = db.doc(`authorities/${data.authorityId}`);

  const reservation = await db.runTransaction(async (tx) => {
    const [admin, existing] = await tx.getAll(profile, delivery);
    if (admin.get("role") !== "admin" || admin.get("accountStatus") !== "active") {
      throw new HttpsError("permission-denied", "An active Admin profile is required.");
    }
    if (existing.exists) {
      if (existing.get("authorityId") !== data.authorityId) {
        throw new HttpsError("failed-precondition", "The recorded delivery has a different authority.");
      }
      if (existing.get("status") === "sending" && existing.get("expiresAt").toMillis() <= now()) {
        tx.update(delivery, {
          status: "uncertain",
          reason: "reservation_expired",
          finishedAt: FieldValue.serverTimestamp(),
        });
        return { result: { status: "uncertain" } };
      }
      return { result: resultFor(existing) };
    }
    const validityLimit = retest ? 20 * 60_000 : 86_400_000;
    const time = now();
    if (!configured || (controlled && (testExpiry <= time || testExpiry - time > validityLimit))) {
      throw new HttpsError("failed-precondition", "Email delivery is disabled for this operation.");
    }

    const [report, authority] = await tx.getAll(issue, authorityRef);
    const attempts = await tx.get(queue.limit(2));
    const attempt = attempts.docs[0];
    const originalRecipient = mailbox(authority.get("complaintEmail"));
    if (!report.exists || report.get("authorityId") !== authority.id ||
        attempts.size !== 1 || attempt.id !== "attempt-1" ||
        attempt.get("attemptNo") !== 1 || attempt.get("sentAt") !== null ||
        attempt.get("lastAttemptAt") !== null ||
        !originalRecipient || reservedMailbox.test(originalRecipient) ||
        mailbox(attempt.get("recipientEmail")) !== originalRecipient ||
        !(controlled ? eligibleTest(report, attempt, authority, config, originalRecipient) :
          eligibleComplaint(report, attempt, authority))) {
      throw new HttpsError("failed-precondition", "The report, authority or queued email is ineligible.");
    }

    if (retest) {
      const prior = await tx.get(deliveries.doc(`fyp-controlled_test-v1-${data.issueId}`));
      if (retestRecipient === originalRecipient || !eligiblePriorFailure(prior, originalRecipient)) {
        throw new HttpsError("failed-precondition", "The restricted retest is ineligible.");
      }
    }

    const recipient = retest ? retestRecipient : originalRecipient;
    tx.create(delivery, {
      mode: data.mode,
      authorityId: authority.id,
      queueAttemptId: attempt.id,
      recipientDigest: digest(recipient),
      approvedBy: request.auth.uid,
      approvedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now() + sendingWindowMs),
      status: "sending",
    });
    return { recipient };
  });
  if (reservation.result) return reservation.result;

  // No report text, precise location, attachment or Citizen fields leave Firebase.
  const message = controlled ? {
    subject: "TEST ONLY — FYP complaint delivery check",
    text: `Synthetic FYP delivery test. No real complaint or action requested. Reference: ${data.issueId}.`,
  } : {
    subject: "FYP public service complaint notification",
    text: `An administrator verified a public service complaint for your authority. Reference: ${data.issueId}.`,
  };
  let outcome;
  try {
    outcome = await send({ from, to: [reservation.recipient], ...message }, operationId);
  } catch {
    outcome = { status: "uncertain", reason: "provider_interrupted" };
  }

  // If finalization fails or the invocation terminates, the reservation still blocks all resends.
  return db.runTransaction(async (tx) => {
    const saved = await tx.get(delivery);
    if (saved.get("status") !== "sending") return resultFor(saved);
    tx.update(delivery, { ...outcome, finishedAt: FieldValue.serverTimestamp() });
    const { status, providerMessageId } = outcome;
    return providerMessageId ? { status, providerMessageId } : { status };
  });
}

module.exports = { sendComplaint };
