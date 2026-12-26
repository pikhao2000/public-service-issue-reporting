// Copy into the isolated emulator package as index.js. Never load this in a release.
const { randomUUID } = require("node:crypto");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { HttpsError, onCall } = require("firebase-functions/v2/https");
const { previewComplaint, sendComplaint } = require("./delivery");

const projectId = "demo-fyp-routing";
const app = initializeApp({ projectId });
const db = getFirestore(app);
const config = {
  mode: "complaint",
  from: "acceptance@phase12.example.org",
  verifiedDomain: "phase12.example.org",
};

function assertIsolated() {
  if (process.env.FUNCTIONS_EMULATOR !== "true" ||
      process.env.GCLOUD_PROJECT !== projectId ||
      !/^127\.0\.0\.1:\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || "")) {
    throw new HttpsError("failed-precondition", "Acceptance fixtures require the isolated demo emulators.");
  }
}

exports.draftIssueFromImage = onCall(async (request) => {
  assertIsolated();
  if (!request.auth) throw new HttpsError("unauthenticated", "Sign in to continue.");
  const profile = await db.doc(`users/${request.auth.uid}`).get();
  if (profile.get("role") !== "citizen" || profile.get("accountStatus") !== "active") {
    throw new HttpsError("permission-denied", "An active Citizen is required.");
  }
  if (typeof request.data?.image !== "string" || !request.data.image.length ||
      request.data.image.length > 1_500_000) {
    throw new HttpsError("invalid-argument", "A fixture image is required.");
  }
  return {
    issueDetected: true,
    title: "Mocked damaged streetlight",
    categoryId: "infrastructure",
    description: "Mock response from the local acceptance fixture. No Gemini request was made.",
  };
});

exports.previewComplaintEmail = onCall((request) => {
  assertIsolated();
  return previewComplaint(request, { db, config });
});

exports.sendComplaintEmail = onCall((request) => {
  assertIsolated();
  return sendComplaint(request, {
    db,
    config,
    send: async (message) => {
      if (message.to.length !== 1 || !message.to[0].endsWith("@phase12.example.org")) {
        throw new Error("Only synthetic acceptance recipients are allowed.");
      }
      if (message.text.includes("[mock rejection]")) {
        return { status: "failed", reason: "provider_rejected" };
      }
      if (message.text.includes("[mock uncertainty]")) throw new Error("Fixture timeout");
      return { status: "accepted", providerMessageId: randomUUID() };
    },
  });
});
