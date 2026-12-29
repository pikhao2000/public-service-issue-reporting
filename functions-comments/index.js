const { initializeApp } = require("firebase-admin/app");
const { FieldValue, getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");

initializeApp();
const db = getFirestore();
const options = { region: "us-central1", minInstances: 0, maxInstances: 1, concurrency: 1, timeoutSeconds: 30 };
const visible = ["visible", "approved"];

function requireAuth(request) {
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to continue.");
  return request.auth.uid;
}

function documentId(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value) || /^__.*__$/.test(value)) {
    throw new HttpsError("invalid-argument", `Enter a valid ${field}.`);
  }
  return value;
}

function requiredText(value, field, maxLength) {
  const content = typeof value === "string" ? value.replace(/^[\s\u0085]+|[\s\u0085]+$/g, "") : "";
  if (!content) throw new HttpsError("invalid-argument", `Enter a ${field}.`);
  if (content.length > maxLength) {
    throw new HttpsError("invalid-argument", `Use ${maxLength} characters or fewer for the ${field}.`);
  }
  return content;
}

function checkActiveCitizen(profile) {
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active citizen account is required.");
  }
}

function requireCommunityIssue(report) {
  if (!report.exists || !visible.includes(report.get("moderationStatus")) ||
      !["verified", "in_progress", "resolved"].includes(report.get("status")) || report.get("testOnly") === true) {
    throw new HttpsError("not-found", "This report is unavailable in the community feed.");
  }
}

function authorName(profile) {
  const value = profile.get("displayName");
  const name = typeof value === "string" ? value.trim() : "";
  if (!name || name.length > 100 || /@|https?:|(?:\p{Nd}[\s().+-]*){7}/u.test(name)) return "Citizen";
  return name;
}

function commentRefs(data) {
  const issue = db.collection("issues").doc(documentId(data.issueId, "issue ID"));
  return [issue, issue.collection("comments").doc(documentId(data.commentId, "comment ID"))];
}

exports.addIssueComment = onCall(options, async (request) => {
  const uid = requireAuth(request);
  const data = request.data || {};
  const content = requiredText(data.content, "comment", 2000);
  const [issue, comment] = commentRefs(data);
  await db.runTransaction(async (transaction) => {
    const [profile, report, existing] = await transaction.getAll(db.collection("users").doc(uid), issue, comment);
    checkActiveCitizen(profile);
    requireCommunityIssue(report);
    if (existing.exists) {
      if (existing.get("userId") === uid && existing.get("content") === content) return;
      throw new HttpsError("already-exists", "This comment ID is already in use.");
    }
    transaction.create(comment, {
      userId: uid, authorName: authorName(profile), content,
      moderationStatus: "pending_review", createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { commentId: comment.id };
});

exports.deleteIssueComment = onCall(options, async (request) => {
  const uid = requireAuth(request);
  const [issue, comment] = commentRefs(request.data || {});
  await db.runTransaction(async (transaction) => {
    const [profile, report, existing] = await transaction.getAll(db.collection("users").doc(uid), issue, comment);
    checkActiveCitizen(profile);
    requireCommunityIssue(report);
    if (!existing.exists || existing.get("userId") !== uid) {
      throw new HttpsError("permission-denied", "You can delete only your own comments.");
    }
    if (existing.get("moderationStatus") === "removed") return;
    if (visible.includes(existing.get("moderationStatus"))) {
      transaction.update(issue, { commentCount: Math.max(0, (report.get("commentCount") ?? 0) - 1) });
    }
    transaction.update(comment, {
      moderationStatus: "removed", deletedByAuthor: true, deletedAt: FieldValue.serverTimestamp(),
    });
  });
  return { commentId: comment.id };
});

exports.moderateComment = onCall(options, async (request) => {
  const uid = requireAuth(request);
  if (request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "Administrator access is required.");
  }
  const data = request.data || {};
  const issue = db.collection("issues").doc(documentId(data.issueId, "issue ID"));
  const comment = issue.collection("comments").doc(documentId(data.commentId, "comment ID"));
  const status = data.status;
  if (status !== "approved" && status !== "removed") {
    throw new HttpsError("invalid-argument", "Choose approve or remove.");
  }
  const reason = status === "removed" ? requiredText(data.reason, "removal reason", 2000) : "";

  await db.runTransaction(async (transaction) => {
    const [profile, report, existing] = await transaction.getAll(
      db.collection("users").doc(uid), issue, comment,
    );
    if (profile.get("role") !== "admin" || profile.get("accountStatus") !== "active") {
      throw new HttpsError("permission-denied", "An active admin profile is required.");
    }
    if (!report.exists || !existing.exists) throw new HttpsError("not-found", "Comment not found.");
    if (existing.get("deletedByAuthor") === true && status === "approved") {
      throw new HttpsError("failed-precondition", "The author deleted this comment.");
    }
    if (status === "approved") requireCommunityIssue(report);
    const previousStatus = existing.get("moderationStatus");
    if (previousStatus !== data.expectedStatus) {
      throw new HttpsError("failed-precondition", "The comment changed. Refresh and try again.");
    }
    if (previousStatus === status) return;
    const wasVisible = ["visible", "approved"].includes(previousStatus);
    const delta = Number(status === "approved") - Number(wasVisible);
    if (delta !== 0) {
      transaction.update(issue, { commentCount: Math.max(0, (report.get("commentCount") ?? 0) + delta) });
    }
    transaction.update(comment, { moderationStatus: status });
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "moderate_comment",
      targetType: "comment",
      targetId: comment.id,
      issueId: issue.id,
      previousStatus,
      newStatus: status,
      reason,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { commentId: comment.id, moderationStatus: status };
});
