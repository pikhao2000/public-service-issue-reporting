const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
const { defineSecret } = require("firebase-functions/params");
const { onCall } = require("firebase-functions/v2/https");
const { sendComplaint } = require("./delivery");
const { sendWithResend } = require("./resend");

initializeApp();
const apiKey = defineSecret("RESEND_COMPLAINT_API_KEY");

exports.sendComplaintEmail = onCall({
  region: "us-central1",
  serviceAccount: "fyp-complaint-email@fypdemo-7745f.iam.gserviceaccount.com",
  minInstances: 0,
  maxInstances: 1,
  concurrency: 1,
  timeoutSeconds: 30,
  secrets: [apiKey],
}, (request) => sendComplaint(request, {
  db: getFirestore(),
  config: {
    mode: process.env.COMPLAINT_EMAIL_MODE || "disabled",
    from: process.env.COMPLAINT_EMAIL_FROM,
    testIssueId: process.env.COMPLAINT_EMAIL_TEST_ISSUE_ID,
    testInboxDigest: process.env.COMPLAINT_EMAIL_TEST_INBOX_SHA256,
    retestRecipient: process.env.COMPLAINT_EMAIL_RETEST_RECIPIENT,
    testExpiresAt: process.env.COMPLAINT_EMAIL_TEST_EXPIRES_AT,
  },
  send: (message, operationId) => sendWithResend(apiKey.value(), message, operationId),
}));
