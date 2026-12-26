const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const { HttpsError } = require("firebase-functions/v2/https");
const { digest, mailbox, prepareComplaint, reservedMailbox, testAuthority } = require("./forwarding");
const { deliveryHistory } = require("./delivery_history");

const retestIssueId = "fa9e2c66-fbe5-4829-81a6-23ee8f2e7429";
const issuePattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const authorityPattern = /^(?!__.*__$)[A-Za-z0-9_-]{1,128}$/;
const sendingWindowMs = 90_000;

function eligibleTest(report, queue, authority, config, recipient) {
  return report.get("testOnly") === true && report.get("status") === "pending" &&
    report.get("moderationStatus") === "pending_review" &&
    queue.get("deliveryStatus") === "held" && queue.get("testOnly") === true &&
    queue.get("holdReason") === "controlled_smoke_no_delivery" &&
    authority.get("testOnly") === true && authority.get("isActive") === false &&
    authority.get("recipientSource") === "owner_confirmed" &&
    digest(recipient) === config.testInboxDigest;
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

function adminUid(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to continue.");
  if (request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "Administrator access is required.");
  }
  return request.auth.uid;
}

function checkAdmin(admin) {
  if (admin.get("role") !== "admin" || admin.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active Admin profile is required.");
  }
}

async function previewComplaint(request, { db, config, now = Date.now }) {
  const uid = adminUid(request);
  const data = request.data;
  if (!data || Object.keys(data).length !== 1 || typeof data.issueId !== "string" ||
      !issuePattern.test(data.issueId)) {
    throw new HttpsError("invalid-argument", "Select a complaint.");
  }
  const issue = db.doc(`issues/${data.issueId}`);
  return db.runTransaction(async (tx) => {
    checkAdmin(await tx.get(db.doc(`users/${uid}`)));
    const report = await tx.get(issue);
    if (!report.exists) throw new HttpsError("not-found", "Complaint not found.");
    const preview = await prepareComplaint(tx, report, db, config);
    const history = await deliveryHistory(tx, issue, preview, now());
    const complaint = history.find((attempt) => attempt.mode === "complaint");
    if (!complaint) return { ...preview, history };
    return {
      ...preview, history, status: complaint.status,
      attemptedAt: complaint.attemptedAt ?? complaint.approvedAt,
      approvalToken: null, reason: complaint.reason, message: null,
    };
  }, { readOnly: true });
}

async function sendComplaint(request, { db, config, send, now = Date.now }) {
  const uid = adminUid(request);
  const data = request.data;
  const production = data?.mode === "complaint";
  if (!data || Object.keys(data).length !== (production ? 5 : 4) ||
      (production && (typeof data.approvalToken !== "string" || !/^[0-9a-f]{64}$/.test(data.approvalToken))) ||
      typeof data.issueId !== "string" ||
      !issuePattern.test(data.issueId) || typeof data.authorityId !== "string" ||
      !authorityPattern.test(data.authorityId) || data.confirmSend !== true ||
      !["complaint", "controlled_test", "controlled_retest"].includes(data.mode)) {
    throw new HttpsError("invalid-argument", "Confirm the report, authority and delivery mode.");
  }

  const retest = data.mode === "controlled_retest";
  const retestRecipient = retest ? mailbox(config.retestRecipient) : null;
  const retestConfigured = !retest ||
    (data.issueId === retestIssueId && retestRecipient && !reservedMailbox.test(retestRecipient));
  const from = mailbox(config.from);
  const testExpiry = Date.parse(config.testExpiresAt);
  const configured = config.mode === data.mode && from && retestConfigured &&
    from === "onboarding@resend.dev" && data.issueId === config.testIssueId &&
    data.authorityId === testAuthority && Number.isFinite(testExpiry);
  const issue = db.doc(`issues/${data.issueId}`);
  const queue = issue.collection("emailLogs");
  const operationId = `fyp-${data.mode}-v1-${data.issueId}`;
  const deliveries = issue.collection("emailDeliveries");
  const delivery = deliveries.doc(operationId);
  const profile = db.doc(`users/${uid}`);
  const authorityRef = db.doc(`authorities/${data.authorityId}`);

  const reservation = await db.runTransaction(async (tx) => {
    const [admin, existing] = await tx.getAll(profile, delivery);
    checkAdmin(admin);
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
    const reserve = (recipient, details = {}) => tx.create(delivery, {
      mode: data.mode,
      authorityId: data.authorityId,
      queueAttemptId: "attempt-1",
      recipientDigest: digest(recipient),
      approvedBy: uid,
      approvedAt: FieldValue.serverTimestamp(),
      expiresAt: Timestamp.fromMillis(now() + sendingWindowMs),
      status: "sending",
      ...details,
    });
    if (production) {
      const report = await tx.get(issue);
      if (!report.exists) throw new HttpsError("not-found", "Complaint not found.");
      const preview = await prepareComplaint(tx, report, db, config);
      if (!preview.approvalToken) {
        throw new HttpsError("failed-precondition", preview.reason);
      }
      if (preview.authorityId !== data.authorityId || preview.approvalToken !== data.approvalToken) {
        throw new HttpsError("failed-precondition", "Email details changed. Open a fresh preview before forwarding.");
      }
      reserve(preview.recipient, {
        authorityName: preview.authorityName,
        senderDigest: digest(preview.message.from),
      });
      return { message: preview.message };
    }

    const validityLimit = retest ? 20 * 60_000 : 86_400_000;
    const time = now();
    if (!configured || testExpiry <= time || testExpiry - time > validityLimit) {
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
        !eligibleTest(report, attempt, authority, config, originalRecipient)) {
      throw new HttpsError("failed-precondition", "The report, authority or queued email is ineligible.");
    }

    if (retest) {
      const prior = await tx.get(deliveries.doc(`fyp-controlled_test-v1-${data.issueId}`));
      if (retestRecipient === originalRecipient || !eligiblePriorFailure(prior, originalRecipient)) {
        throw new HttpsError("failed-precondition", "The restricted retest is ineligible.");
      }
    }

    const recipient = retest ? retestRecipient : originalRecipient;
    reserve(recipient);
    return { message: {
      from, to: [recipient], subject: "TEST ONLY — FYP complaint delivery check",
      text: `Synthetic FYP delivery test. No real complaint or action requested. Reference: ${data.issueId}.`,
    } };
  });
  if (reservation.result) return reservation.result;

  const attemptedAt = Timestamp.now();
  let outcome;
  try {
    outcome = await send(reservation.message, operationId);
  } catch {
    outcome = { status: "uncertain", reason: "provider_interrupted" };
  }

  // If finalization fails or the invocation terminates, the reservation still blocks all resends.
  return db.runTransaction(async (tx) => {
    const saved = await tx.get(delivery);
    if (saved.get("status") !== "sending") return resultFor(saved);
    tx.update(delivery, { ...outcome, attemptedAt, finishedAt: FieldValue.serverTimestamp() });
    const { status, providerMessageId } = outcome;
    return providerMessageId ? { status, providerMessageId } : { status };
  });
}

module.exports = { sendComplaint, previewComplaint };
