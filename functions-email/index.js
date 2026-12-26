const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");
const { onCall } = require("firebase-functions/v2/https");
const { previewComplaint, sendComplaint } = require("./delivery");
const { sendWithResend } = require("./resend");

initializeApp();
const apiKey = defineSecret("RESEND_COMPLAINT_API_KEY");

const runtime = {
  region: "us-central1",
  serviceAccount: "fyp-complaint-email@fypdemo-7745f.iam.gserviceaccount.com",
  minInstances: 0,
  maxInstances: 1,
  concurrency: 1,
  timeoutSeconds: 30,
};

function config() {
  return {
    mode: process.env.COMPLAINT_EMAIL_MODE || "disabled",
    from: process.env.COMPLAINT_EMAIL_FROM,
    verifiedDomain: process.env.COMPLAINT_EMAIL_VERIFIED_DOMAIN,
    testIssueId: process.env.COMPLAINT_EMAIL_TEST_ISSUE_ID,
    testInboxDigest: process.env.COMPLAINT_EMAIL_TEST_INBOX_SHA256,
    retestRecipient: process.env.COMPLAINT_EMAIL_RETEST_RECIPIENT,
    testExpiresAt: process.env.COMPLAINT_EMAIL_TEST_EXPIRES_AT,
  };
}

exports.previewComplaintEmail = onCall(runtime, (request) => previewComplaint(request, {
  db: getFirestore(),
  config: config(),
}));

exports.sendComplaintEmail = onCall({ ...runtime, secrets: [apiKey] }, (request) => sendComplaint(request, {
  db: getFirestore(),
  config: config(),
  send: (message, operationId) => sendWithResend(apiKey.value(), message, operationId),
}));
