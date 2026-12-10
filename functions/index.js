const { initializeApp } = require("firebase-admin/app");
const { FieldValue, GeoPoint, getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { defineSecret, defineString } = require("firebase-functions/params");
const geminiKey = defineSecret("GEMINI_API_KEY");
const geminiModel = defineString("GEMINI_MODEL", {
  default: "gemini-flash-latest",
  description: "Gemini model ID enabled for report drafting",
});

initializeApp();
const db = getFirestore();
const { onObjectFinalized } = require("firebase-functions/v2/storage");

exports.recordIssueAttachment = onObjectFinalized({retry: true}, async (event) => {
  const file = event.data;
  const match = /^issueMedia\/([^/]+)\/([^/]+)$/.exec(file.name || "");
  if (!match) return;
  const issue = db.collection("issues").doc(match[1]);
  await issue.collection("attachments").doc(match[2]).set({
    mediaType: file.contentType?.startsWith("video/") ? "video" : "image",
    storagePath: file.name,
    fileSize: Number(file.size),
    uploadedAt: new Date(file.timeCreated),
    displayName: file.metadata?.displayName || match[2],
  });
});

exports.draftIssueDescription = onCall({secrets: [geminiKey], timeoutSeconds: 45}, async (request) => {
  const uid = requireAuth(request);
  const profile = await db.collection("users").doc(uid).get();
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active citizen account is required.");
  }
  const notes = requiredText(request.data?.notes, "incident notes", 5000);
  const address = request.data?.address ? requiredText(request.data.address, "address", 500) : "";
  const endpoint = "https://generativelanguage.googleapis.com/v1beta/models/" +
    encodeURIComponent(geminiModel.value()) + ":generateContent";
  const response = await fetch(endpoint, {
    method: "POST",
    headers: {"Content-Type": "application/json", "x-goog-api-key": geminiKey.value()},
    signal: AbortSignal.timeout(30000),
    body: JSON.stringify({
      systemInstruction: {parts: [{text: "Rewrite the supplied incident notes as a short factual public-service report in the author's language. Preserve observations and uncertainty. Use only supplied facts. Return only the proposed description."}]},
      contents: [{role: "user", parts: [{text: JSON.stringify({notes, address})}]}],
      generationConfig: {temperature: 0.2, maxOutputTokens: 1024},
    }),
  });
  if (!response.ok) {
    console.warn("Gemini draft request failed", {model: geminiModel.value(), status: response.status});
    if (response.status === 429) {
      throw new HttpsError("resource-exhausted", "Gemini's request limit was reached. Try again later.");
    }
    throw new HttpsError("unavailable", "Gemini could not generate a draft. Please try again later.");
  }
  const payload = await response.json();
  const draft = payload.candidates?.[0]?.content?.parts?.filter(part => !part.thought)
    .map(part => part.text || "").join("").trim();
  if (!draft) throw new HttpsError("failed-precondition", "No draft was returned. Edit your notes and retry.");
  return {description: draft};
});

const transitions = new Map([
  ["pending", ["verified", "rejected"]],
  ["verified", ["in_progress", "rejected"]],
  ["in_progress", ["resolved", "rejected"]],
]);

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to continue.");
  }
  return request.auth.uid;
}

function requireAdmin(request) {
  const uid = requireAuth(request);
  if (request.auth.token.admin !== true) {
    throw new HttpsError("permission-denied", "Administrator access is required.");
  }
  return uid;
}

function checkAdminProfile(profile) {
  if (profile.get("role") !== "admin" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active admin profile is required.");
  }
}

function requiredText(value, field, maxLength) {
  if (typeof value !== "string" || !value.trim() || value.trim().length > maxLength) {
    throw new HttpsError("invalid-argument", `Enter a valid ${field}.`);
  }
  return value.trim();
}

function documentId(value, field) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value)
      || /^__.*__$/.test(value)) {
    throw new HttpsError("invalid-argument", `Enter a valid ${field}.`);
  }
  return value;
}

function readLocation(value) {
  if (value == null) return null;
  const { latitude, longitude } = value;
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90
      || !Number.isFinite(longitude) || Math.abs(longitude) > 180) {
    throw new HttpsError("invalid-argument", "Enter a valid location.");
  }
  return new GeoPoint(latitude, longitude);
}

exports.ensureCitizenProfile = onCall(async (request) => {
  const uid = requireAuth(request);
  const profile = db.collection("users").doc(uid);

  await db.runTransaction(async (transaction) => {
    const existing = await transaction.get(profile);
    if (existing.exists) return;
    if (request.auth.token.admin === true) {
      throw new HttpsError("failed-precondition", "An administrator profile must be provisioned first.");
    }

    transaction.create(profile, {
      displayName: request.auth.token.name || "",
      email: request.auth.token.email || "",
      role: "citizen",
      accountStatus: "active",
      createdAt: FieldValue.serverTimestamp(),
    });
  });

  return { uid };
});

exports.submitIssue = onCall(async (request) => {
  const uid = requireAuth(request);
  const data = request.data || {};
  const requestId = requiredText(data.requestId, "submission ID", 36);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestId)) {
    throw new HttpsError("invalid-argument", "Use a UUID v4 submission ID.");
  }
  const authorityId = documentId(data.authorityId, "authority");
  const categoryId = documentId(data.categoryId, "category");
  const title = requiredText(data.title, "title", 120);
  const description = requiredText(data.description, "description", 5000);
  const address = requiredText(data.address, "address", 500);
  const location = readLocation(data.location);
  const issue = db.collection("issues").doc(requestId.toLowerCase());

  await db.runTransaction(async (transaction) => {
    const [profile, existing] = await transaction.getAll(
      db.collection("users").doc(uid), issue,
    );
    if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active"
        || request.auth.token.admin === true) {
      throw new HttpsError("permission-denied", "An active citizen account is required.");
    }
    if (existing.exists) {
      if (existing.get("userId") === uid) return;
      throw new HttpsError("already-exists", "This submission ID is already in use.");
    }

    const [authority, category] = await transaction.getAll(
      db.collection("authorities").doc(authorityId),
      db.collection("categories").doc(categoryId),
    );
    const recipientEmail = authority.get("complaintEmail");
    if (authority.get("isActive") !== true || typeof recipientEmail !== "string"
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)
        || category.get("isActive") !== true) {
      throw new HttpsError("failed-precondition", "Choose an active authority and category.");
    }

    const timestamp = FieldValue.serverTimestamp();
    transaction.create(issue, {
      userId: uid,
      authorityId,
      categoryId,
      categoryName: category.get("categoryName") || categoryId,
      authorityName: authority.get("authorityName") || authorityId,
      title,
      description,
      address,
      normalizedAddress: normalizeAddress(address),
      location,
      status: "pending",
      moderationStatus: "pending_review",
      aiAssisted: data.aiAssisted === true,
      voteCount: 0,
      commentCount: 0,
      createdAt: timestamp,
      updatedAt: timestamp,
    });
    transaction.create(issue.collection("statusLogs").doc("submission"), {
      previousStatus: null,
      newStatus: "pending",
      updatedAt: timestamp,
    });
    transaction.create(issue.collection("emailLogs").doc("attempt-1"), {
      recipientEmail,
      deliveryStatus: "queued",
      attemptNo: 1,
      queuedAt: timestamp,
      sentAt: null,
      lastAttemptAt: null,
      errorMessage: null,
    });
  });

  return { issueId: issue.id };
});

exports.updateIssueStatus = onCall(async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const issue = db.collection("issues").doc(documentId(data.issueId, "issue ID"));
  const status = requiredText(data.status, "status", 30);
  const expectedStatus = requiredText(data.expectedStatus, "current status", 30);
  const publicRemarks = data.publicRemarks == null
    ? "" : requiredText(data.publicRemarks, "public remarks", 2000);
  const internalNote = data.internalNote == null
    ? null : requiredText(data.internalNote, "internal note", 5000);
  const update = issue.collection("statusLogs").doc();
  const moderationLog = db.collection("adminLogs").doc();

  await db.runTransaction(async (transaction) => {
    const [profile, existing] = await transaction.getAll(
      db.collection("users").doc(uid), issue,
    );
    checkAdminProfile(profile);
    if (!existing.exists) throw new HttpsError("not-found", "Issue not found.");
    const previousStatus = existing.get("status");
    if (previousStatus !== expectedStatus) {
      throw new HttpsError("failed-precondition", "The issue changed. Refresh and try again.");
    }
    if (!transitions.get(previousStatus)?.includes(status)) {
      throw new HttpsError("failed-precondition", "That status change is unavailable.");
    }

    const timestamp = FieldValue.serverTimestamp();
    const previousVisibility = existing.get("moderationStatus");
    let visibility;
    if (status === "verified" && previousVisibility === "pending_review") {
      visibility = "approved";
    } else if (status === "rejected" &&
        ["pending_review", "approved", "visible"].includes(previousVisibility)) {
      visibility = "removed";
    }
    transaction.update(issue, {
      status,
      updatedAt: timestamp,
      ...(visibility && { moderationStatus: visibility, moderationLogId: moderationLog.id }),
    });
    if (visibility) {
      transaction.create(moderationLog, {
        adminId: uid,
        actionType: "moderate_issue",
        targetType: "issue",
        targetId: issue.id,
        previousStatus: previousVisibility,
        newStatus: visibility,
        reason: status === "rejected" ? "Issue rejected" : "",
        createdAt: timestamp,
      });
    }
    transaction.create(update, {
      previousStatus,
      newStatus: status,
      remarks: publicRemarks,
      updatedAt: timestamp,
    });
    transaction.create(issue.collection("privateStatusNotes").doc(update.id), {
      updatedBy: uid,
      internalNote,
      createdAt: timestamp,
    });
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "update_issue_status",
      targetType: "issue",
      targetId: issue.id,
      statusUpdateId: update.id,
      previousStatus,
      newStatus: status,
      createdAt: timestamp,
    });
  });

  return { issueId: issue.id, statusUpdateId: update.id };
});

exports.moderateIssue = onCall(async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const issue = db.collection("issues").doc(documentId(data.issueId, "issue ID"));
  const status = data.status;
  if (status !== "approved" && status !== "removed") {
    throw new HttpsError("invalid-argument", "Choose approve or remove.");
  }
  const reason = status === "removed"
    ? requiredText(data.reason, "removal reason", 2000) : "";

  await db.runTransaction(async (transaction) => {
    const [profile, existing] = await transaction.getAll(
      db.collection("users").doc(uid), issue,
    );
    checkAdminProfile(profile);
    if (!existing.exists) throw new HttpsError("not-found", "Issue not found.");
    const previousStatus = existing.get("moderationStatus");
    if (previousStatus !== data.expectedStatus) {
      throw new HttpsError("failed-precondition", "The issue changed. Refresh and try again.");
    }
    if (previousStatus === status) return;

    const timestamp = FieldValue.serverTimestamp();
    transaction.update(issue, { moderationStatus: status, updatedAt: timestamp });
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "moderate_issue",
      targetType: "issue",
      targetId: issue.id,
      previousStatus,
      newStatus: status,
      reason,
      createdAt: timestamp,
    });
  });

  return { issueId: issue.id, moderationStatus: status };
});

async function requireActiveCitizen(transaction, uid) {
  const profile = await transaction.get(db.collection("users").doc(uid));
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active citizen account is required.");
  }
}

function requireCommunityIssue(issue) {
  if (!issue.exists || !["visible", "approved"].includes(issue.get("moderationStatus"))) {
    throw new HttpsError("not-found", "This report is unavailable in the community feed.");
  }
}

exports.setIssueVote = onCall(async (request) => {
  const uid = requireAuth(request);
  const data = request.data || {};
  if (typeof data.voted !== "boolean") {
    throw new HttpsError("invalid-argument", "Specify whether to upvote.");
  }
  const issue = db.collection("issues").doc(documentId(data.issueId, "issue ID"));
  const vote = issue.collection("votes").doc(uid);

  return db.runTransaction(async (transaction) => {
    await requireActiveCitizen(transaction, uid);
    const [report, existingVote] = await transaction.getAll(issue, vote);
    requireCommunityIssue(report);
    const count = report.get("voteCount") ?? 0;
    if (existingVote.exists === data.voted) return { voteCount: count };

    const voteCount = Math.max(0, count + (data.voted ? 1 : -1));
    if (data.voted) {
      transaction.create(vote, { userId: uid, createdAt: FieldValue.serverTimestamp() });
    } else {
      transaction.delete(vote);
    }
    transaction.update(issue, { voteCount });
    return { voteCount };
  });
});

exports.addIssueComment = onCall(async (request) => {
  const uid = requireAuth(request);
  const data = request.data || {};
  const content = requiredText(data.content, "comment", 2000);
  const issue = db.collection("issues").doc(documentId(data.issueId, "issue ID"));
  const comment = issue.collection("comments").doc(documentId(data.commentId, "comment ID"));

  await db.runTransaction(async (transaction) => {
    await requireActiveCitizen(transaction, uid);
    const [report, existing] = await transaction.getAll(issue, comment);
    requireCommunityIssue(report);
    if (existing.exists) {
      if (existing.get("userId") === uid && existing.get("content") === content) return;
      throw new HttpsError("already-exists", "This comment ID is already in use.");
    }
    transaction.create(comment, {
      userId: uid,
      content,
      moderationStatus: "pending_review",
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { commentId: comment.id };
});

exports.moderateComment = onCall(async (request) => {
  const uid = requireAdmin(request);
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
    checkAdminProfile(profile);
    if (!report.exists || !existing.exists) throw new HttpsError("not-found", "Comment not found.");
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

exports.saveAuthority = onCall(async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const id = documentId(data.authorityId, "authority ID");
  const authorityName = requiredText(data.authorityName, "authority name", 160);
  const shortName = requiredText(data.shortName, "abbreviation", 32);
  const state = requiredText(data.state, "state", 80);
  const jurisdiction = requiredText(data.jurisdiction, "jurisdiction", 160);
  const complaintEmail = requiredText(data.complaintEmail, "complaint email", 254);
  const contactPhone = requiredText(data.contactPhone, "contact phone", 40);
  if (typeof data.isActive !== "boolean" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(complaintEmail)) {
    throw new HttpsError("invalid-argument", "Enter a valid complaint email and active status.");
  }
  const directory = { authorityName, shortName, state, jurisdiction, isActive: data.isActive };

  await db.runTransaction(async (transaction) => {
    checkAdminProfile(await transaction.get(db.collection("users").doc(uid)));
    transaction.set(db.collection("authorities").doc(id), {
      ...directory,
      complaintEmail,
      contactPhone,
    });
    transaction.set(db.collection("publicAuthorities").doc(id), directory);
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "save_authority",
      targetType: "authority",
      targetId: id,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { authorityId: id };
});

exports.setCitizenAccountStatus = onCall(async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const citizen = db.collection("users").doc(documentId(data.userId, "user ID"));
  const status = data.accountStatus;
  if (status !== "active" && status !== "suspended") {
    throw new HttpsError("invalid-argument", "Choose active or suspended.");
  }
  const reason = requiredText(data.reason, "reason", 2000);
  await db.runTransaction(async (transaction) => {
    const [profile, target] = await transaction.getAll(db.collection("users").doc(uid), citizen);
    checkAdminProfile(profile);
    if (target.get("role") !== "citizen") {
      throw new HttpsError("not-found", "Citizen account not found.");
    }
    if (target.get("accountStatus") === status) return;
    transaction.update(citizen, { accountStatus: status });
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "set_citizen_account_status",
      targetType: "user",
      targetId: citizen.id,
      reason,
      previousStatus: target.get("accountStatus"),
      newStatus: status,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { userId: citizen.id, accountStatus: status };
});

function normalizeAddress(address) {
  return address.toLowerCase().normalize("NFKC").replace(/[\p{P}\s]+/gu, " ").trim();
}

exports.findPotentialDuplicates = onCall(async (request) => {
  const uid = requireAuth(request);
  const profile = await db.collection("users").doc(uid).get();
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active citizen account is required.");
  }
  const data = request.data || {};
  const categoryId = documentId(data.categoryId, "category");
  const address = normalizeAddress(requiredText(data.address, "address", 500));
  const matches = await db.collection("issues")
    .where("categoryId", "==", categoryId)
    .where("normalizedAddress", "==", address)
    .where("moderationStatus", "in", ["visible", "approved"])
    .where("status", "in", ["pending", "verified", "in_progress"])
    .limit(5)
    .get();
  return {
    matches: matches.docs.map((doc) => ({
      issueId: doc.id,
      title: doc.get("title"),
      status: doc.get("status"),
    })),
  };
});

exports.queueEmailRetry = onCall(async (request) => {
  const uid = requireAdmin(request);
  const data = request.data || {};
  const issue = db.collection("issues").doc(documentId(data.issueId, "issue ID"));
  const attemptId = documentId(data.attemptId, "email attempt ID");
  const attempts = issue.collection("emailLogs");

  return db.runTransaction(async (transaction) => {
    const [profile, report, failed] = await transaction.getAll(
      db.collection("users").doc(uid), issue, attempts.doc(attemptId),
    );
    checkAdminProfile(profile);
    if (!report.exists || !failed.exists || failed.get("deliveryStatus") !== "failed") {
      throw new HttpsError("failed-precondition", "Select a failed email attempt.");
    }
    const attemptNo = failed.get("attemptNo") + 1;
    const retry = attempts.doc(`attempt-${attemptNo}`);
    if ((await transaction.get(retry)).exists) return { attemptId: retry.id };

    const authority = await transaction.get(db.collection("authorities").doc(report.get("authorityId")));
    const recipientEmail = authority.get("complaintEmail");
    if (authority.get("isActive") !== true || typeof recipientEmail !== "string"
        || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
      throw new HttpsError("failed-precondition", "Update the authority's complaint email first.");
    }

    const timestamp = FieldValue.serverTimestamp();
    transaction.create(retry, {
      recipientEmail,
      deliveryStatus: "queued",
      attemptNo,
      queuedAt: timestamp,
      sentAt: null,
      lastAttemptAt: null,
      errorMessage: null,
    });
    transaction.create(db.collection("adminLogs").doc(), {
      adminId: uid,
      actionType: "queue_email_retry",
      targetType: "issue",
      targetId: issue.id,
      attemptId: retry.id,
      createdAt: timestamp,
    });
    return { attemptId: retry.id };
  });
});
