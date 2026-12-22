const { initializeApp } = require("firebase-admin/app");
const { FieldValue, GeoPoint, getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const app = initializeApp();
const db = getFirestore();
const { onObjectFinalized } = require("firebase-functions/v2/storage");

exports.recordIssueAttachment = onObjectFinalized({retry: true}, async (event) => {
  // Google Cloud's legacy event signature unwraps Storage CloudEvent data.
  const file = event?.data ?? event;
  if (file?.bucket !== app.options.storageBucket || typeof file.name !== "string" || !file.name) {
    throw new Error("Invalid Storage finalization event or bucket.");
  }
  if (!file.name.startsWith("issueMedia/")) return;
  const match = /^issueMedia\/([A-Za-z0-9_-]{1,128})\/([0-4])$/.exec(file.name);
  const size = Number(file.size);
  const uploadedAt = new Date(file.timeCreated);
  if (!match || /^__.*__$/.test(match[1]) || !Number.isSafeInteger(size) || size < 1
      || size > 20 * 1024 * 1024 || !Number.isFinite(uploadedAt.getTime())
      || !/^(image\/(jpeg|png|webp)|video\/mp4)$/.test(file.contentType)) {
    throw new Error("Invalid issue attachment path or metadata.");
  }
  const issue = db.collection("issues").doc(match[1]);
  const attachment = issue.collection("attachments").doc(match[2]);
  await db.runTransaction(async (transaction) => {
    if (!(await transaction.get(issue)).exists || (await transaction.get(attachment)).exists) return;
    transaction.create(attachment, {
      mediaType: file.contentType?.startsWith("video/") ? "video" : "image",
      storagePath: file.name,
      fileSize: size,
      uploadedAt,
      displayName: file.metadata?.displayName || match[2],
    });
  });
});

function requireAuth(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Sign in to continue.");
  }
  return request.auth.uid;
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

function normalizeAddress(address) {
  return address.toLowerCase().normalize("NFKC").replace(/[\p{P}\s]+/gu, " ").trim();
}

exports.submitIssue = onCall({minInstances: 0, maxInstances: 1}, async (request) => {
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
