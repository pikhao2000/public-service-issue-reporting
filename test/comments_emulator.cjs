const assert = require("node:assert/strict");
const path = require("node:path");
const { createRequire } = require("node:module");
const { randomUUID } = require("node:crypto");

const projectId = "demo-fyp-comments";
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:39099");
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:38085");
const local = createRequire(path.join(process.env.FYP_COMMENTS_EMULATOR, "functions-comments/package.json"));
const app = local("firebase-admin/app").initializeApp({ projectId });
const auth = local("firebase-admin/auth").getAuth(app);
const db = local("firebase-admin/firestore").getFirestore(app);
const firestore = `http://127.0.0.1:38085/v1/projects/${projectId}/databases/(default)/documents`;
const callable = `http://127.0.0.1:35001/${projectId}/us-central1`;

async function account(role, accountStatus, displayName) {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const { uid } = await auth.createUser({ email, password });
  await db.doc(`users/${uid}`).set({ role, accountStatus, displayName, email, phoneNumber: "private fixture" });
  if (role === "admin") await auth.setCustomUserClaims(uid, { admin: true });
  const login = await fetch("http://127.0.0.1:39099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(login.status, 200);
  return { uid, headers: { authorization: `Bearer ${(await login.json()).idToken}` } };
}
async function call(name, user, data, expected = 200) {
  const response = await fetch(`${callable}/${name}`, {
    method: "POST", headers: { "content-type": "application/json", ...user?.headers }, body: JSON.stringify({ data }),
  });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body.result;
}
const status = (op, user, parent, id) => fetch(`${firestore}/issues/${parent}/comments/${id}`, {
  method: op, headers: user?.headers,
}).then(response => response.status);
function fieldFilter(fieldPath, op, value) {
  return { fieldFilter: { field: { fieldPath }, op, value } };
}
function list(user, issue, own = false) {
  const where = own ? { compositeFilter: { op: "AND", filters: [
    fieldFilter("moderationStatus", "EQUAL", { stringValue: "pending_review" }),
    fieldFilter("userId", "EQUAL", { stringValue: user.uid }),
  ] } } : fieldFilter("moderationStatus", "IN", {
    arrayValue: { values: [{ stringValue: "approved" }, { stringValue: "visible" }] },
  });
  return fetch(`${firestore}/issues/${issue}:runQuery`, {
    method: "POST", headers: { ...user?.headers, "content-type": "application/json" },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "comments" }], where } }),
  });
}

async function main() {
  const [first, second, suspended, admin] = await Promise.all([
    account("citizen", "active", "Synthetic A"), account("citizen", "active", "private@example.test"),
    account("citizen", "suspended", "Suspended"), account("admin", "active", "Admin"),
  ]);
  const report = db.doc("issues/eligible");
  await report.set({ userId: first.uid, status: "verified", moderationStatus: "approved", commentCount: 0 });
  await db.doc("issues/other").set({ userId: second.uid, status: "verified", moderationStatus: "visible", commentCount: 0 });
  const a = { issueId: "eligible", commentId: "first", content: "  路灯 rosak — தெருவிளக்கு 42! 💡  " };
  const b = { issueId: "eligible", commentId: "second", content: "Second synthetic comment" };
  const add = (user, input, code) => call("addIssueComment", user, input, code);
  const remove = (user, input, code) => call("deleteIssueComment", user, input, code);
  const moderate = (input, next, expectedStatus = "pending_review", code = 200) =>
    call("moderateComment", admin, { ...input, status: next, expectedStatus, reason: "Synthetic audit" }, code);
  await add(null, a, 401);
  await add(suspended, a, 403);
  await add(admin, a, 403);
  await add(first, { ...a, content: " \u0085\u3000\uFEFF" }, 400);
  await add(first, { ...a, content: "💡".repeat(1001) }, 400);
  await Promise.all([add(first, {...a, userId: second.uid, authorName: "Forged", createdAt: 1}), add(first, a)]);
  await add(second, a, 409);
  await add(second, b);
  const record = (await report.collection("comments").doc("first").get()).data();
  assert.equal(record.userId, first.uid);
  assert.equal(record.authorName, "Synthetic A");
  assert.equal(record.content, a.content.trim());
  assert.equal(typeof record.createdAt.toMillis, "function");
  assert.deepEqual(Object.keys(record).sort(), ["authorName","content","createdAt","moderationStatus","userId"]);
  assert.equal((await report.collection("comments").get()).size, 2);
  assert.equal((await report.collection("comments").doc("second").get()).get("authorName"), "Citizen");
  assert.equal((await report.get()).get("commentCount"), 0);
  assert.equal((await list(first, "eligible", true)).status, 200);
  assert.equal(await status("GET", first, "eligible", "first"), 200);
  assert.equal(await status("GET", second, "eligible", "first"), 403);
  assert.equal((await list(first, "other")).status, 200);
  assert.equal((await (await list(first, "other")).json()).filter(x => x.document).length, 0);
  await remove(second, a, 403);
  await call("moderateComment", first, { ...a, expectedStatus: "pending_review", status: "approved" }, 403);
  await moderate(a, "approved");
  await moderate(b, "approved");
  assert.equal((await report.get()).get("commentCount"), 2);
  for (const user of [first, second]) {
    const response = await list(user, "eligible");
    assert.equal(response.status, 200);
    assert.equal((await response.json()).filter(x => x.document).length, 2);
  }
  assert.equal(await status("GET", suspended, "eligible", "first"), 403);
  assert.equal(await status("GET", null, "eligible", "first"), 403);
  assert.equal(await status("DELETE", first, "eligible", "first"), 403);
  await Promise.all([remove(first, a), remove(first, a)]);
  await add(first, a);
  assert.equal((await report.get()).get("commentCount"), 1);
  assert.equal(await status("GET", first, "eligible", "first"), 403);
  await moderate(a, "approved", "removed", 400);
  await moderate(b, "removed", "approved");
  assert.equal((await report.get()).get("commentCount"), 0);
  assert.equal((await db.collection("adminLogs").where("actionType", "==", "moderate_comment").get()).size, 3);
  const fresh = { ...b, commentId: "pending" };
  await add(second, fresh);
  await remove(second, fresh);
  assert.equal((await report.get()).get("commentCount"), 0);
  for (const patch of [
    { status: "pending", moderationStatus: "approved", testOnly: false },
    { status: "rejected", moderationStatus: "approved", testOnly: false },
    { status: "verified", moderationStatus: "removed", testOnly: false },
    { status: "verified", moderationStatus: "approved", testOnly: true },
    { status: "pending", moderationStatus: "pending_review", testOnly: false },
  ]) {
    await report.update(patch);
    // Seed a visible fixture to ensure denial is due to the parent, not comment state.
    await report.collection("comments").doc("protected").set({ ...record, moderationStatus: "approved" });
    for (const user of [first, second]) {
      assert.equal(await status("GET", user, "eligible", "protected"), 403);
      assert.equal((await list(user, "eligible")).status, 403);
      await add(user, { ...fresh, commentId: "blocked" }, 404);
      await remove(user, a, 404);
    }
    assert.equal(await status("GET", admin, "eligible", "protected"), 200);
  }
  console.log("Citizen comments emulator passed: two accounts, trusted author, multilingual input, private pending review, visibility, ownership, counts, retries, and withdrawal.");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
