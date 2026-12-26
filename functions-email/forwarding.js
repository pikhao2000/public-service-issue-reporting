const { createHash } = require("node:crypto");

const testAuthority = "fyp-controlled-routing-smoke-v1";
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

function complaintSender(config) {
  const from = mailbox(config.from);
  const domain = from?.split("@")[1];
  if (config.mode !== "complaint" || !domain || domain !== config.verifiedDomain ||
      /(?:^|\.)(?:resend\.dev|invalid|localhost|test|example)$/i.test(domain) ||
      reservedMailbox.test(from)) return null;
  return from;
}

function safeText(value, limit, multiline = false) {
  if (typeof value !== "string" || value.length > limit) return "";
  const text = value.replace(/[\p{Cc}\p{Cf}]/gu, (char) => multiline && char === "\n" ? "\n" : " ")
    .replace(/(?:[a-z][a-z0-9+.-]*:\/\/|www\.)[^\s<>"']+/gi, "[link removed]")
    .replace(/\b(?:firebasestorage\.googleapis\.com|storage\.googleapis\.com|[^\s/]+\.firebasestorage\.app)[^\s<>"']*/gi,
      "[link removed]")
    .replace(/\b(?:password|passcode|api[ _-]?key|token|secret)\s*[:=]\s*[^\s,;]+/gi, "[credential removed]")
    .replace(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email removed]")
    .replace(/(?<!\w)(?:\+?\d[\d ().-]{6,}\d)(?!\w)/g, (match) =>
      match.replace(/\D/g, "").length >= 8 ? "[number removed]" : match)
    .trim();
  return text;
}

function messageFor(report, authorityName, recipient, from) {
  const title = safeText(report.get("title"), 120);
  const category = safeText(report.get("categoryName") || report.get("categoryId"), 128);
  const description = safeText(report.get("description"), 5000, true);
  const address = safeText(report.get("address"), 500);
  if (!title || !category || !description || !address || !authorityName) return null;
  const serviceCode = report.get("routing.serviceCode");
  const service = typeof serviceCode === "string" && /^[a-z0-9_]{1,128}$/.test(serviceCode)
    ? serviceCode.replaceAll("_", " ") : "";
  const date = report.get("createdAt")?.toDate?.();
  const point = report.get("location");
  const lat = point?.latitude;
  const lng = point?.longitude;
  const coordinates = Number.isFinite(lat) && Math.abs(lat) <= 90 &&
      Number.isFinite(lng) && Math.abs(lng) <= 180 ? `${lat},${lng}` : "";
  return {
    from, to: [recipient],
    subject: `Public service complaint · ${report.id}`,
    text: [
      `Dear ${authorityName} team,`, "",
      "An administrator reviewed and verified the following public service complaint.", "",
      `Reference: ${report.id}`,
      `Responsible authority: ${authorityName}`,
      `Title: ${title}`,
      `Category: ${category}`,
      ...(service ? [`Service: ${service}`] : []),
      ...(date && Number.isFinite(date.getTime()) ? [`Submitted: ${date.toISOString().slice(0, 10)} (UTC)`] : []),
      `Reported address: ${address}`,
      ...(coordinates ? [`Coordinates: ${coordinates}`,
        `Google Maps: https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordinates)}`] : []),
      "", "Complaint description", description, "",
      "Please review this report through your official complaint process.", "",
      "Public Service Reporting System",
    ].join("\n"),
  };
}

async function prepareComplaint(tx, report, db, config) {
  const authorityId = report.get("authorityId");
  const unavailable = { authorityId: null, authorityName: null, recipient: null };
  if (typeof authorityId !== "string" || !/^(?!__.*__$)[A-Za-z0-9_-]{1,128}$/.test(authorityId)) {
    return { ...unavailable, status: "not_forwarded", reason: "No responsible authority is recorded." };
  }
  if (report.get("testOnly") === true || authorityId === testAuthority) {
    return { ...unavailable, status: "held", reason: "Controlled test reports cannot be forwarded." };
  }

  const authority = await tx.get(db.doc(`authorities/${authorityId}`));
  const queue = await tx.get(report.ref.collection("emailLogs").limit(2));
  const attempt = queue.docs[0];
  const authorityName = safeText(authority.get("authorityName") ?? report.get("authorityName"), 250);
  const recipient = mailbox(authority.get("complaintEmail"));
  const verified = authority.get("routing.emailEligible") === true &&
    authority.get("routing.emailVerificationStatus") === "verified" &&
    /^https:\/\//.test(authority.get("routing.verificationSource") || "") &&
    /^\d{4}-\d{2}-\d{2}$/.test(authority.get("routing.lastVerified") || "") &&
    recipient && !reservedMailbox.test(recipient);
  const result = { authorityId, authorityName, recipient: verified ? recipient : null,
    status: attempt?.get("deliveryStatus") === "held" || attempt?.get("holdReason") != null
      ? "held" : "not_forwarded" };
  if (report.get("status") !== "verified" || !["approved", "visible"].includes(report.get("moderationStatus"))) {
    return { ...result, reason: "Only verified, publicly approved complaints can be forwarded." };
  }
  if (!authority.exists || authority.get("isActive") !== true || authority.get("testOnly") === true) {
    return { ...result, reason: "The responsible authority is missing or inactive." };
  }
  if (!verified) return { ...result, reason: "The authority has no verified official complaint email." };
  if (result.status === "held") return { ...result, reason: "The original email is held." };
  if (queue.size !== 1 || attempt.id !== "attempt-1" || attempt.get("attemptNo") !== 1 ||
      attempt.get("sentAt") !== null || attempt.get("lastAttemptAt") !== null ||
      attempt.get("testOnly") === true || attempt.get("deliveryStatus") !== "queued") {
    return { ...result, reason: "There is no eligible original email queue entry." };
  }
  if (mailbox(attempt.get("recipientEmail")) !== recipient) {
    return { ...result, reason: "The official recipient changed. Review the authority and queued address before forwarding." };
  }
  const from = complaintSender(config);
  const message = messageFor(report, authorityName, recipient, from);
  if (!message) return { ...result, reason: "Required complaint details are missing or invalid." };
  const approvalToken = from ? digest(JSON.stringify([authorityId, message])) : null;
  return {
    ...result, status: "awaiting_approval", message, approvalToken,
    reason: from ? null : "Forwarding is disabled until an approved verified sending domain is configured.",
  };
}

module.exports = { digest, mailbox, prepareComplaint, reservedMailbox, testAuthority };
