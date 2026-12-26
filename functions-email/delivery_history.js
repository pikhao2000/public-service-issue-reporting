const { digest, mailbox } = require("./forwarding");

const labels = {
  complaint: "Authority forwarding",
  controlled_test: "Controlled email test",
  controlled_retest: "Controlled email retest",
};

function timestamp(value) {
  return value?.toDate?.().toISOString() ?? null;
}

function failureMessage(status, reason) {
  if (status === "bounced") return "The receiving mail server rejected the message.";
  if (status === "uncertain") {
    return "Provider acceptance could not be confirmed. Do not resend without reconciling this attempt.";
  }
  if (status !== "failed") return null;
  switch (reason) {
    case "provider_disabled":
      return "The email provider is unavailable for this configuration.";
    case "provider_authentication":
      return "The provider rejected the sender credentials or permissions.";
    case "provider_rate_limited":
      return "The provider declined the request because a sending limit was reached.";
    default:
      return "The provider rejected the request. Review the recipient and sender configuration.";
  }
}

async function deliveryHistory(tx, issue, preview, now) {
  const deliveries = issue.collection("emailDeliveries");
  const snapshots = await tx.getAll(...Object.keys(labels).map((mode) =>
    deliveries.doc(`fyp-${mode}-v1-${issue.id}`)));
  const attempts = snapshots.filter((record) => record.exists);
  if (!attempts.length) return [];
  const original = await tx.get(issue.collection("emailLogs").doc("attempt-1"));
  const queueRecipient = mailbox(original.get("recipientEmail"));
  const queueDigest = queueRecipient ? digest(queueRecipient) : null;
  const history = [];
  for (const record of attempts) {
    const data = record.data();
    const status = data.status === "sending" && data.expiresAt?.toMillis() <= now
      ? "uncertain" : data.status;
    const verifiedEvents = data.providerEventAt
      ? await tx.get(record.ref.collection("providerEvents").orderBy("occurredAt", "desc").limit(5))
      : null;
    history.push({
      mode: data.mode,
      label: labels[data.mode] ?? "Email attempt",
      status,
      authority: data.authorityName ||
        (preview.authorityId === data.authorityId ? preview.authorityName : null) || data.authorityId,
      recipient: queueDigest && queueDigest === data.recipientDigest ? queueRecipient : null,
      approvedAt: timestamp(data.approvedAt),
      attemptedAt: timestamp(data.attemptedAt),
      acceptedAt: data.providerMessageId ? timestamp(data.finishedAt) : null,
      deliveredAt: status === "delivered" ? timestamp(data.providerEventAt) : null,
      outcomeAt: timestamp(data.providerEventAt ?? data.finishedAt),
      providerMessageId: data.providerMessageId ?? null,
      reason: failureMessage(status, data.reason),
      events: verifiedEvents?.docs.map((event) => ({
        status: event.get("status"), occurredAt: timestamp(event.get("occurredAt")),
      })) ?? [],
    });
  }
  return history.sort((left, right) => (right.approvedAt ?? "").localeCompare(left.approvedAt ?? ""));
}

module.exports = { deliveryHistory };
