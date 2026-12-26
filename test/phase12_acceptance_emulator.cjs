const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");
const { authorityFingerprint } = require("../functions-submission/general_routing");

const project = "demo-fyp-routing";
const offset = Number(process.env.PHASE12_ACCEPTANCE_PORT_OFFSET || 0);
assert.ok([0, 10000].includes(offset));
const authPort = 19099 + offset, firestorePort = 18085 + offset;
const functionsPort = 15001 + offset, storagePort = 19199 + offset;
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, `127.0.0.1:${authPort}`);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, `127.0.0.1:${firestorePort}`);
const local = createRequire(path.join(process.env.FYP_ROUTING_EMULATOR_WORKSPACE, "functions-submission/package.json"));
const app = local("firebase-admin/app").initializeApp({ projectId: project });
const auth = local("firebase-admin/auth").getAuth(app);
const db = local("firebase-admin/firestore").getFirestore(app);
const root = `projects/${project}/databases/(default)/documents`;
const firestore = `http://127.0.0.1:${firestorePort}/v1/${root}`;
const storage = `http://127.0.0.1:${storagePort}/v0/b/${project}.appspot.com/o`;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLeQAAAAASUVORK5CYII=", "base64");

async function post(url, data, headers = {}) {
  const response = await fetch(url, {
    method: "POST", headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() };
}

function authCall(name, data) {
  return post(`http://127.0.0.1:${authPort}/identitytoolkit.googleapis.com/v1/accounts:${name}?key=fake`, data);
}

async function call(name, user, data, expected = 200) {
  const response = await post(`http://127.0.0.1:${functionsPort}/${project}/us-central1/${name}`, { data }, user?.headers);
  assert.equal(response.status, expected, `${name}: ${JSON.stringify(response.body)}`);
  return response.body.result;
}

const encoded = (data) => Object.fromEntries(Object.entries(data).map(([key, value]) => [
  key,
  typeof value === "boolean" ? { booleanValue: value }
    : typeof value === "number" ? { integerValue: String(value) } : { stringValue: value },
]));

function write(resource, data, timestamp, patch = false) {
  return {
    update: { name: `${root}/${resource}`, fields: encoded(data) },
    ...(patch ? { updateMask: { fieldPaths: Object.keys(data) } } : { currentDocument: { exists: false } }),
    ...(timestamp ? { updateTransforms: [{ fieldPath: timestamp, setToServerValue: "REQUEST_TIME" }] } : {}),
  };
}

const commit = (user, ...writes) => post(`${firestore}:commit`, { writes }, user.headers);
const read = (user, resource) => fetch(`${firestore}/${resource}`, { headers: user.headers });

async function account(role) {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  if (role === "admin") {
    const { uid } = await auth.createUser({ email, password });
    await auth.setCustomUserClaims(uid, { admin: true });
    await db.doc(`users/${uid}`).set({ role, accountStatus: "active" });
  } else {
    const created = await authCall("signUp", { email, password, returnSecureToken: true });
    assert.equal(created.status, 200);
    const headers = { authorization: `Bearer ${created.body.idToken}` };
    const profile = write(`users/${created.body.localId}`, { email, role, accountStatus: "active", displayName: "" }, "createdAt");
    assert.equal((await commit({ headers }, profile)).status, 200);
  }
  const login = await authCall("signInWithPassword", { email, password, returnSecureToken: true });
  assert.equal(login.status, 200);
  return { uid: login.body.localId, headers: { authorization: `Bearer ${login.body.idToken}` },
    storageHeaders: { authorization: `Firebase ${login.body.idToken}` } };
}

async function review(admin, id, previous, status, earlierVisibility, visibility) {
  const statusId = randomUUID(), moderationId = randomUUID();
  const issue = `issues/${id}`;
  const common = { adminId: admin.uid, targetType: "issue", targetId: id };
  const result = await commit(admin,
    write(issue, { status, moderationStatus: visibility, statusUpdateId: statusId, moderationLogId: moderationId }, "updatedAt", true),
    write(`${issue}/statusLogs/${statusId}`, { previousStatus: previous, newStatus: status, remarks: "" }, "updatedAt"),
    write(`${issue}/privateStatusNotes/${statusId}`, { internalNote: "", updatedBy: admin.uid }, "createdAt"),
    write(`adminLogs/${statusId}`, { ...common, actionType: "update_issue_status", statusUpdateId: statusId,
      previousStatus: previous, newStatus: status }, "createdAt"),
    write(`adminLogs/${moderationId}`, { ...common, actionType: "moderate_issue",
      previousStatus: earlierVisibility, newStatus: visibility, reason: visibility === "removed" ? "Issue rejected" : "" }, "createdAt"));
  assert.equal(result.status, 200, JSON.stringify(result.body));
  return [statusId, moderationId];
}

async function main() {
  const invalid = await authCall("signUp", { email: "invalid-input", password: "x", returnSecureToken: true });
  assert.equal(invalid.status, 400);
  const [citizen, observer, admin] = await Promise.all([account("citizen"), account("citizen"), account("admin")]);
  const profile = `users/${citizen.uid}`;
  assert.equal((await commit(citizen, write(profile, { displayName: "Acceptance Citizen", state: "Selangor",
    phoneNumber: "+60123456789", cityOrDistrict: "Synthetic district" }, null, true))).status, 200);
  for (const patch of [{ displayName: "  " }, { role: "admin" }, { phoneNumber: "invalid" }]) {
    assert.equal((await commit(citizen, write(profile, patch, null, true))).status, 403);
  }
  assert.equal((await read(observer, profile)).status, 403);
  assert.equal((await read(admin, profile)).status, 200);
  assert.equal((await db.doc(profile).get()).get("displayName"), "Acceptance Citizen");
  const accountStatus = { userId: observer.uid, accountStatus: "suspended", reason: "Synthetic acceptance check" };
  await call("setCitizenAccountStatus", citizen, accountStatus, 403);
  await call("setCitizenAccountStatus", admin, accountStatus);
  await call("submitIssue", observer, { action: "routingReadiness", routingProtocol: 2 }, 403);
  await call("setCitizenAccountStatus", admin, { ...accountStatus, accountStatus: "active" });
  assert.equal((await db.collection("adminLogs").where("targetId", "==", observer.uid).get()).size, 2);
  console.log("Acceptance account checks passed: signup, login, profile formats, ownership, and Admin audit.");

  await db.doc("categories/infrastructure").set({ categoryName: "Infrastructure", isActive: true });
  await db.doc("routingConfig/pilot").set({ enabled: false });
  const districtCode = "acceptance-district", jurisdictionCode = "acceptance-jurisdiction";
  const coverage = [{ stateCodes: ["selangor"], districtCode, jurisdictionCode, status: "verified" }];
  const revision = "phase12-acceptance-v1";
  const boundary = JSON.stringify({ type: "Polygon", coordinates: [[[101, 2], [102, 2], [101, 3], [101, 2]]] });
  const council = "phase12-acceptance-council", isp = "phase12-acceptance-isp";
  const recipient = "council@phase12.example.org";
  const route = (serviceCode, providerCode = null) => ({
    stateCode: "selangor", districtCode, jurisdictionCode, serviceCode, providerCode, role: "primary",
  });
  const records = [
    [council, "Synthetic Acceptance Council", true, "municipal_streetlight", null, recipient],
    [isp, "Synthetic Acceptance ISP", false, "internet", "fixture-isp", "isp@phase12.example.org"],
  ];
  const approvals = [];
  for (const [authorityId, authorityName, isActive, service, providerCode, complaintEmail] of records) {
    const record = { authorityName, isActive, complaintEmail,
      routing: { emailEligible: true, emailVerificationStatus: "verified", verificationSource: "https://example.test/fixture",
        lastVerified: "2026-12-23", role: "primary", providerCode, coverage, serviceCategoryIds: { [service]: "infrastructure" } } };
    await db.doc(`authorities/${authorityId}`).set(record);
    await db.doc(`publicAuthorities/${authorityId}`).set({ authorityName, isActive });
    approvals.push({ authorityId, stateCode: "selangor", districtCode, jurisdictionCode, serviceCodes: [service],
      boundary, boundarySource: "https://example.test/synthetic-polygon", authorityFingerprint: authorityFingerprint(record) });
  }
  const readiness = (user) => call("submitIssue", user, { action: "routingReadiness", routingProtocol: 2 });
  assert.equal((await readiness(citizen)).mode, "disabled");
  await db.doc("routingConfig/general").set({ enabled: true, revision, approvals });
  const options = await readiness(citizen);
  assert.deepEqual(options.authorities.filter(a => a.routing.serviceCodes.includes("internet")).map(a => a.id), [isp]);
  const draft = {
    authorityId: council, categoryId: "infrastructure", title: "Synthetic municipal streetlight",
    description: "Synthetic outage report", address: "Synthetic road",
    location: { latitude: 2.1, longitude: 101.1 },
    routing: route("municipal_streetlight"), generalRoutingRevision: revision,
  };
  const submit = (user, patch, expected = 200) =>
    call("submitIssue", user, { ...draft, requestId: randomUUID(), ...patch }, expected);
  const a = await submit(citizen, { recipientEmail: "wrong@phase12.example.org" });
  const b = { authorityId: isp, routing: route("internet", "fixture-isp") };
  await submit(citizen, { ...b, routing: route("internet") }, 400);
  await submit(citizen, { ...b, authorityId: council }, 400);
  const internet = await submit(citizen, b);
  assert.equal((await db.doc(`issues/${internet.issueId}`).get()).get("authorityId"), isp);
  console.log("Scenario B passed: actual internet submission requires the matching confirmed provider.");
  const ai = await call("draftIssueFromImage", citizen, { image: png.toString("base64") });
  assert.equal(ai.issueDetected, true);
  const edited = { title: "Edited synthetic streetlight draft", description: "Edited mock text", aiAssisted: true };
  const c = await submit(citizen, edited);
  const cReport = db.doc(`issues/${c.issueId}`);
  for (const [key, value] of Object.entries(edited)) assert.equal((await cReport.get()).get(key), value);
  const report = db.doc(`issues/${a.issueId}`);
  const files = (id, slot) => `issueMedia/${id}/${slot}`;
  const upload = (user, id, slot, type, payload = png) => fetch(
    `${storage}?name=${encodeURIComponent(files(id, slot))}`, {
      method: "POST", headers: { ...user.storageHeaders, "content-type": type, "x-goog-upload-protocol": "raw" }, body: payload,
    });
  const media = (user, id) => fetch(`${storage}/${encodeURIComponent(files(id, 0))}?alt=media`, { headers: user.storageHeaders });
  async function deniedUpload(label, user, slot, type, bytes) {
    const response = await upload(user, a.issueId, slot, type, bytes);
    assert.equal(response.status, 403, `${label}: ${(await response.text()).slice(0, 400)}`);
  }
  await deniedUpload("non-owner PNG upload", observer, 0, "image/png");
  await deniedUpload("sixth image", citizen, 5, "image/png");
  await deniedUpload("sixth video", citizen, 5, "video/mp4");
  await deniedUpload("unsupported video type", citizen, 1, "video/quicktime");
  const oversized = Buffer.alloc(20 * 1024 * 1024 + 1);
  await deniedUpload("oversized image", citizen, 1, "image/png", oversized);
  await deniedUpload("oversized video", citizen, 1, "video/mp4", oversized);
  for (const id of [a.issueId, c.issueId]) {
    assert.equal((await upload(citizen, id, 0, "image/png")).status, 200);
    const attachment = db.doc(`issues/${id}/attachments/0`);
    let snapshot;
    for (let attempt = 0; attempt < 30; attempt++) {
      snapshot = await attachment.get();
      if (snapshot.exists) break;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    assert.equal(snapshot.get("storagePath"), files(id, 0));
    assert.equal(snapshot.get("fileSize"), png.byteLength);
    assert.equal((await media(observer, id)).status, 403);
    assert.deepEqual(Buffer.from(await (await media(citizen, id)).arrayBuffer()), png);
    assert.deepEqual(Buffer.from(await (await media(admin, id)).arrayBuffer()), png);
  }
  assert.equal((await report.collection("emailLogs").doc("attempt-1").get()).get("recipientEmail"), recipient);
  console.log("Scenario C passed: the mocked draft was edited, routed, saved and linked to its authenticated PNG.");

  const firstAudit = await review(admin, a.issueId, "pending", "verified", "pending_review", "approved");
  const feed = async () => {
    const result = await post(`${firestore}:runQuery`, { structuredQuery: { from: [{ collectionId: "issues" }],
      where: { fieldFilter: { field: { fieldPath: "moderationStatus" }, op: "IN",
        value: { arrayValue: { values: [{ stringValue: "approved" }, { stringValue: "visible" }] } } } } } }, observer.headers);
    assert.equal(result.status, 200);
    return result.body.some(row => row.document?.name === `${root}/issues/${a.issueId}`);
  };
  assert.ok(await feed());
  assert.equal((await media(observer, a.issueId)).status, 200);
  const votes = `issues/${a.issueId}/votes/${observer.uid}`;
  const reportPath = `issues/${a.issueId}`;
  assert.equal((await commit(observer, write(votes, { userId: observer.uid }, "createdAt"),
    write(reportPath, { voteCount: 1 }, null, true))).status, 200);
  assert.equal((await commit(observer, { delete: `${root}/${votes}` },
    write(reportPath, { voteCount: 0 }, null, true))).status, 200);
  assert.equal((await report.get()).get("voteCount"), 0);
  console.log("Scenario A passed: a new routed PNG report was approved, became visible, and supported a vote toggle.");

  await call("previewComplaintEmail", citizen, { issueId: a.issueId }, 403);
  const preview = await call("previewComplaintEmail", admin, { issueId: a.issueId });
  assert.deepEqual(preview.message.to, [recipient]);
  assert.match(preview.message.text, /Synthetic municipal streetlight/);
  const send = { mode: "complaint", issueId: a.issueId, authorityId: council, approvalToken: preview.approvalToken, confirmSend: true };
  await call("sendComplaintEmail", admin, { ...send, confirmSend: false }, 400);
  const accepted = await call("sendComplaintEmail", admin, send);
  assert.equal(accepted.status, "accepted");
  assert.deepEqual(await call("sendComplaintEmail", admin, send), accepted);
  const history = await call("previewComplaintEmail", admin, { issueId: a.issueId });
  assert.equal(history.history.length, 1);
  assert.equal(history.history[0].status, "accepted");
  assert.equal((await report.get()).get("status"), "verified");
  for (const [description, status] of [["[mock rejection]", "failed"], ["[mock uncertainty]", "uncertain"]]) {
    const alternate = await submit(citizen, { description });
    await review(admin, alternate.issueId, "pending", "verified", "pending_review", "approved");
    const details = await call("previewComplaintEmail", admin, { issueId: alternate.issueId });
    const request = { ...send, issueId: alternate.issueId, approvalToken: details.approvalToken };
    const result = await call("sendComplaintEmail", admin, request);
    assert.equal(result.status, status);
    assert.deepEqual(await call("sendComplaintEmail", admin, request), result);
    assert.equal((await db.doc(`issues/${alternate.issueId}`).collection("emailDeliveries").get()).size, 1);
    assert.equal((await db.doc(`issues/${alternate.issueId}`).get()).get("status"), "verified");
  }
  console.log("Scenario D passed: explicit confirmation, mock acceptance/rejection/uncertainty, one audit per attempt, and unchanged resolution status.");

  const withdrawnAudit = await review(admin, a.issueId, "verified", "rejected", "approved", "removed");
  assert.equal(await feed(), false);
  for (const resource of [reportPath, `${reportPath}/attachments/0`, ...firstAudit.map(id => `adminLogs/${id}`)]) {
    assert.equal((await read(observer, resource)).status, 403);
  }
  assert.equal((await media(observer, a.issueId)).status, 403);
  assert.equal((await media(citizen, a.issueId)).status, 200);
  for (const id of [...firstAudit, ...withdrawnAudit]) assert.ok((await db.doc(`adminLogs/${id}`).get()).exists);
  console.log("Scenario E passed: withdrawal removed feed and non-owner file access while preserving both audits.");

  const rollback = { operation: "disableGeneralRouting", revision };
  await call("saveAuthority", citizen, rollback, 403);
  const disabled = await call("saveAuthority", admin, rollback);
  assert.deepEqual(await call("saveAuthority", admin, rollback), disabled);
  assert.equal((await readiness(observer)).mode, "disabled");
  await submit(citizen, {}, 400);
  const retry = await submit(citizen, { requestId: a.issueId });
  assert.deepEqual(retry, a);
  assert.equal((await report.get()).get("moderationStatus"), "removed");
  assert.equal((await report.collection("emailLogs").get()).size, 1);
  await submit(citizen, { generalRoutingRevision: undefined, routing: undefined });
  console.log("Scenario F passed: audited rollback restored legacy reporting and preserved existing reports and queues.");
}

main().catch(error => {
  console.error(error.stack);
  process.exitCode = 1;
});
