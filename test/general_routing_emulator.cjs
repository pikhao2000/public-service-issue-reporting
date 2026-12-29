const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const path = require("node:path");
const { authorityFingerprint } = require("../functions-submission/general_routing");

const project = "demo-fyp-routing";
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18085");
const local = createRequire(path.join(process.env.FYP_ROUTING_EMULATOR_WORKSPACE, "functions-submission/package.json"));
local("firebase-admin/app").initializeApp({ projectId: project });
const auth = local("firebase-admin/auth").getAuth();
const db = local("firebase-admin/firestore").getFirestore();
const root = `http://127.0.0.1:18085/v1/projects/${project}/databases/(default)/documents`;

async function account(role = "citizen", accountStatus = "active") {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const { uid } = await auth.createUser({ email, password });
  if (role === "admin") await auth.setCustomUserClaims(uid, { admin: true });
  await db.doc(`users/${uid}`).set({ role, accountStatus });
  const response = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password, returnSecureToken: true }),
  });
  assert.equal(response.status, 200);
  return { uid, headers: { authorization: `Bearer ${(await response.json()).idToken}` } };
}

async function call(name, user, data, expected = 200) {
  const response = await fetch(`http://127.0.0.1:15001/${project}/us-central1/${name}`, {
    method: "POST", headers: { "content-type": "application/json", ...user?.headers },
    body: JSON.stringify({ data }),
  });
  const body = await response.json();
  assert.equal(response.status, expected, JSON.stringify(body));
  return body.result;
}

const boundary = JSON.stringify({
  type: "Polygon",
  coordinates: [
    [[101, 2], [102, 2], [101, 3], [101, 2]],
    [[101.2, 2.2], [101.3, 2.2], [101.2, 2.3], [101.2, 2.2]],
  ],
});
const legacyId = "phase11b-legacy";
const councilId = "phase11b-council";
const providerId = "phase11b-internet";
const partialId = "phase11b-partial";
const revision = "general-fixture-v1";
const selection = {
  stateCode: "selangor", districtCode: "fixture-district", jurisdictionCode: "fixture-area",
  serviceCode: "municipal_streetlight", providerCode: null, role: "primary",
};

function authority(authorityName, status, service, providerCode = null, isActive = false) {
  return {
    authorityName, isActive, complaintEmail: "reports@phase11.example.org",
    routing: {
      emailEligible: true, emailVerificationStatus: "verified",
      verificationSource: "https://example.test/fixture-email-evidence", lastVerified: "2026-12-23",
      role: "primary", providerCode, serviceCategoryIds: { [service]: "infrastructure" },
      coverage: [{ stateCodes: ["selangor"], districtCode: selection.districtCode, jurisdictionCode: selection.jurisdictionCode, status }],
    },
  };
}

async function main() {
  const [citizen, second, inactive, admin, inactiveAdmin] = await Promise.all([
    account(), account(), account("citizen", "inactive"), account("admin"), account("admin", "inactive"),
  ]);
  const pilot = db.doc("routingConfig/pilot");
  const config = db.doc("routingConfig/general");
  const category = db.doc("categories/infrastructure");
  await pilot.set({ enabled: false });
  await category.set({ categoryName: "Infrastructure", isActive: true });
  const council = authority("Synthetic routing council", "verified", selection.serviceCode);
  const provider = authority("Synthetic internet provider", "verified", "internet", "fixture-isp");
  const partial = authority("Synthetic partial council", "partial", selection.serviceCode);
  const legacy = authority("Synthetic legacy council", "verified", selection.serviceCode, null, true);
  const directory = [[councilId, council], [providerId, provider], [partialId, partial], [legacyId, legacy]];
  for (const [id, entry] of directory) {
    await db.doc(`authorities/${id}`).set(entry);
    await db.doc(`publicAuthorities/${id}`).set({ authorityName: entry.authorityName, isActive: entry.isActive });
  }
  const approved = ([authorityId, entry]) => ({
    authorityId, stateCode: selection.stateCode, districtCode: selection.districtCode,
    jurisdictionCode: selection.jurisdictionCode, serviceCodes: Object.keys(entry.routing.serviceCategoryIds),
    boundary: JSON.stringify({ ...JSON.parse(boundary), privateReviewNote: "synthetic private note" }),
    boundarySource: "https://example.test/synthetic-boundary",
    authorityFingerprint: authorityFingerprint(entry),
  });
  const fixture = { enabled: true, revision, approvals: directory.slice(0, 3).map(approved) };
  const readiness = (user, data = {}, code = 200) =>
    call("submitIssue", user, { action: "routingReadiness", routingProtocol: 2, ...data }, code);
  const rollback = (user, value = revision, status = 200) =>
    call("saveAuthority", user, { operation: "disableGeneralRouting", revision: value }, status);
  const draft = {
    requestId: randomUUID(), authorityId: councilId, categoryId: "infrastructure",
    title: "Synthetic general report", description: "Emulator fixture only", address: "Synthetic address",
    location: { latitude: 2.1, longitude: 101.1 }, routing: selection, generalRoutingRevision: revision,
  };
  const submit = (user, data = {}, status = 200) => call("submitIssue", user, { ...draft, ...data }, status);
  const reject = (data, status = 400) => submit(citizen, { requestId: randomUUID(), ...data }, status);
  assert.equal((await readiness(citizen)).mode, "disabled");
  await readiness(null, {}, 401);
  await readiness(inactive, {}, 403);
  await readiness(admin, {}, 403);
  await reject({});

  await config.set(fixture);
  for (const user of [citizen, second]) {
    const result = await readiness(user);
    assert.equal(result.mode, "general");
    assert.equal(result.revision, revision);
    assert.deepEqual(result.authorities.map(({ id }) => id), [councilId, providerId]);
    assert.ok(result.authorities.every((entry) => entry.boundary === boundary));
    assert.doesNotMatch(JSON.stringify(result), /complaintEmail|verificationSource|boundarySource|authorityFingerprint|privateReviewNote|reports@/);
  }
  const oldClient = await call("submitIssue", citizen, { action: "routingReadiness" });
  assert.deepEqual(oldClient, { authorities: [] });
  for (const [id, status] of [[legacyId, 200], [councilId, 403]]) {
    assert.equal((await fetch(`${root}/publicAuthorities/${id}`, { headers: citizen.headers })).status, status);
  }
  for (const user of [citizen, admin]) {
    assert.equal((await fetch(`${root}/routingConfig/general`, { headers: user.headers })).status, 403);
    assert.equal((await fetch(`${root}/routingConfig/general?updateMask.fieldPaths=enabled`, {
      method: "PATCH", headers: { ...user.headers, "content-type": "application/json" },
      body: JSON.stringify({ fields: { enabled: { booleanValue: false } } }),
    })).status, 403);
  }
  assert.equal((await fetch(`${root}/authorities/${councilId}`, { headers: citizen.headers })).status, 403);
  await rollback(null, revision, 401);
  await rollback(second, revision, 403);
  await rollback(inactiveAdmin, revision, 403);
  await rollback(admin, "stale-revision", 400);

  const build = "synthetic-compatibility-build";
  await pilot.set({ enabled: true, supportedBuilds: [build], citizenUids: [citizen.uid], stateCodes: ["selangor"], authorityIds: [legacyId] });
  assert.equal((await readiness(citizen, { routingBuild: build })).mode, "pilot");
  assert.equal((await readiness(second, { routingBuild: build })).mode, "unavailable");
  await reject({});
  await pilot.update({ enabled: false });

  await reject({ generalRoutingRevision: "stale-revision" });
  await reject({ generalRoutingRevision: undefined, routingBuild: build });
  await reject({ generalRoutingRevision: undefined, routing: undefined });
  await reject({ authorityId: partialId });
  await reject({ authorityId: legacyId });
  await reject({ routing: { ...selection, stateCode: "penang" } });
  await reject({ routing: { ...selection, jurisdictionCode: "unrelated" } });
  await reject({ routing: { ...selection, districtCode: "wrong-district" } });
  await reject({ routing: { ...selection, role: "escalation" } });
  await reject({ authorityId: providerId, routing: { ...selection, serviceCode: "internet" } });
  for (const location of [null, { latitude: 2.9, longitude: 101.9 },
    { latitude: 2.21, longitude: 101.21 }, { latitude: 2, longitude: 101.4 }]) {
    await reject({ location });
  }

  const authorityRef = db.doc(`authorities/${councilId}`);
  await authorityRef.update({ complaintEmail: "changed@phase11.example.org" });
  assert.deepEqual((await readiness(citizen)).authorities.map(({ id }) => id), [providerId]);
  await reject({});
  await authorityRef.set(council);
  await category.update({ isActive: false });
  assert.equal((await readiness(citizen)).mode, "unavailable");
  await reject({});
  await category.update({ isActive: true });
  await config.update({ approvals: [{ ...fixture.approvals[0], boundary: '{"type":"Polygon","coordinates":[]}' }] });
  assert.equal((await readiness(citizen)).mode, "unavailable");
  await reject({});
  await config.set(fixture);

  const saved = await submit(citizen, { recipientEmail: "untrusted@phase11.example.org" });
  assert.deepEqual(await submit(citizen), saved);
  await submit(second, {}, 409);
  await submit(citizen, { location: { latitude: 2.11, longitude: 101.1 } }, 409);
  await submit(second, {
    requestId: randomUUID(), authorityId: providerId,
    routing: { ...selection, serviceCode: "internet", providerCode: "fixture-isp" },
  });
  const report = db.doc(`issues/${saved.issueId}`);
  const stored = (await report.get()).data();
  assert.deepEqual(stored.routing, selection);
  assert.equal(stored.generalRoutingRevision, revision);
  assert.equal(stored.status, "pending");
  assert.equal(stored.moderationStatus, "pending_review");
  const mail = await report.collection("emailLogs").get();
  assert.equal(mail.size, 1);
  assert.equal(mail.docs[0].get("recipientEmail"), council.complaintEmail);
  assert.equal(mail.docs[0].get("deliveryStatus"), "queued");
  assert.equal((await report.collection("statusLogs").get()).size, 1);
  assert.equal((await fetch(`${root}/issues/${saved.issueId}`, { headers: second.headers })).status, 403);

  const [disabled, duplicate] = await Promise.all([rollback(admin), rollback(admin)]);
  assert.deepEqual(disabled, duplicate);
  const audit = await db.doc(`adminLogs/${disabled.auditId}`).get();
  assert.equal(audit.get("actionType"), "disable_general_routing");
  assert.equal(audit.get("revision"), revision);
  assert.equal(audit.get("adminId"), admin.uid);
  assert.equal((await db.collection("adminLogs").where("targetId", "==", "general").get()).size, 1);
  assert.deepEqual((await config.get()).data(), { ...fixture, enabled: false });
  assert.equal((await readiness(second)).mode, "disabled");
  await reject({});
  assert.deepEqual(await submit(citizen), saved);
  assert.equal((await report.collection("emailLogs").get()).size, 1);
  assert.deepEqual((await authorityRef.get()).data(), council);
  await submit(second, { requestId: randomUUID(), authorityId: legacyId, routing: undefined, generalRoutingRevision: undefined });

  console.log("General routing emulator checks passed: modes, ordinary Citizens, projection privacy, forged and stale selections, private submissions, same-ID retry, legacy compatibility, and audited rollback.");

  const assistedConfig = db.doc("routingConfig/assisted");
  const assistedRevision = "assisted-fixture-v1";
  const cases = [
    ["sepang", "selangor", "mps-sepang", "municipal_streetlight", null],
    ["mbpp", "penang", "mbpp", "municipal_streetlight", null],
    ["tnb", "selangor", null, "tnb_streetlight", null],
    ["unifi", "penang", null, "internet", "unifi"],
    ["sada", "kedah", null, "water_supply", null],
  ];
  const records = cases.map(([id, stateCode, jurisdictionCode, service, providerCode]) => {
    const entry = authority(`Synthetic ${id}`, "verified", service, providerCode, id === "sepang");
    entry.routing.coverage = [{ stateCodes: [stateCode], districtCode: null, jurisdictionCode, status: "verified" }];
    return [id, entry];
  });
  const projections = records.map(([id, entry]) => [id, {
    authorityName: entry.authorityName, isActive: entry.isActive,
    routing: {emailEligible: true, role: "primary"},
  }]);
  await Promise.all(records.map(async ([id, entry]) => {
    await db.doc(`authorities/${id}`).set(entry);
    await db.doc(`publicAuthorities/${id}`).set(projections.find(([recordId]) => recordId === id)[1]);
  }));
  const approvals = Object.fromEntries(records.map(([id, entry]) => [id, authorityFingerprint(entry)]));
  await db.doc("categories/sanitation").set({isActive: true, categoryName: "Sanitation"});
  const digestFields = ["authorityName", "isActive", "routingAvailable", "routingRequired",
    "testOnly", "routing", "complaintEmail", "contactPhone"];
  const inputs = [["authorities", records], ["publicAuthorities", projections]].flatMap(([collection, rows]) =>
    rows.map(([id, document]) => ({path: `${collection}/${id}`,
      fields: Object.fromEntries(digestFields.map((key) => [key, document[key] ?? null]))})));
  function canonical(value) {
    if (Array.isArray(value)) return `[${value.map(canonical).sort().join(",")}]`;
    if (value !== null && typeof value === "object") {
      return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(",")}}`;
    }
    return JSON.stringify(value);
  }
  const restrictedRevision = "restricted-assisted-fixture-v1";
  const restrictedBuild = "synthetic-assisted-android";
  const prepare = {
    operation: "prepareAssistedRouting", revision: restrictedRevision, previousRevision: null,
    citizenUid: citizen.uid, build: restrictedBuild,
    directoryDigest: createHash("sha256").update(canonical(inputs)).digest("hex"),
  };
  const open = {operation: "openRestrictedAssistedRouting", revision: restrictedRevision, minutes: 15};
  const close = {operation: "disableAssistedRouting", revision: restrictedRevision};
  const manage = (data, expected = 200, user = admin) => call("saveAuthority", user, data, expected);
  const restricted = (user, routingBuild = restrictedBuild) =>
    readiness(user, {assistedProtocol: 1, routingBuild});
  await manage(prepare, 401, null);
  await manage(prepare, 403, citizen);
  await manage(prepare, 403, inactiveAdmin);
  await manage({...prepare, enabled: true}, 400);
  await manage({...prepare, directoryDigest: "a".repeat(64)}, 400);
  await manage({...prepare, citizenUid: inactive.uid}, 400);
  await manage(open, 400);
  const [firstPreparation, repeatedPreparation] = await Promise.all([manage(prepare), manage(prepare)]);
  assert.deepEqual(firstPreparation, repeatedPreparation);
  assert.equal((await assistedConfig.get()).get("enabled"), false);
  assert.equal((await restricted(citizen)).mode, "disabled");
  await manage({...open, minutes: 21}, 400);
  await manage({...open, access: "ordinary"}, 400);
  await manage(open, 403, citizen);
  await manage(open, 403, inactiveAdmin);
  await db.doc("publicAuthorities/mbpp").update({authorityName:"Changed"});
  await manage(open, 400);
  await db.doc("publicAuthorities/mbpp").set(projections[1][1]);
  const [firstOpen, repeatedOpen] = await Promise.all([manage(open), manage(open)]);
  assert.deepEqual(firstOpen, repeatedOpen);
  await manage({...open, minutes: 2}, 400);
  assert.equal((await restricted(citizen)).authorities.length, 5);
  assert.equal((await restricted(second)).mode, "disabled");
  assert.equal((await restricted(citizen, "other-build")).mode, "disabled");
  assert.equal((await readiness(citizen, {routingBuild: restrictedBuild})).mode, "disabled");
  for (const user of [citizen, admin]) {
    const response = await fetch(`${root}/routingConfig/assisted?updateMask.fieldPaths=access`, {
      method:"PATCH", headers:{...user.headers, "content-type":"application/json"},
      body: JSON.stringify({fields:{access:{stringValue:"ordinary"}}}),
    });
    assert.equal(response.status, 403);
  }
  const restrictedRequest = {...draft, requestId: randomUUID(), authorityId: "sepang",
    generalRoutingRevision: undefined, assistedRoutingRevision: restrictedRevision, confirmedResponsibility: true,
    routingBuild: restrictedBuild, routing: {...selection, districtCode: null, jurisdictionCode: "mps-sepang"}};
  await call("submitIssue", citizen, restrictedRequest, 400);
  await call("submitIssue", citizen, {...restrictedRequest, assistedRoutingRevision: undefined, confirmedResponsibility: undefined}, 400);
  await call("submitIssue", second, restrictedRequest, 400);
  const blockedReport = db.doc(`issues/${restrictedRequest.requestId}`);
  assert.equal((await blockedReport.get()).exists, false);
  assert.equal((await blockedReport.collection("emailLogs").get()).size, 0);
  assert.equal((await blockedReport.collection("attachments").get()).size, 0);
  const openAudit = db.doc(`adminLogs/${firstOpen.auditId}`);
  const originalOpening = (await openAudit.get()).data();
  const timestamps = local("firebase-admin/firestore").Timestamp;
  const past = timestamps.fromMillis(Date.now() - 1000);
  await assistedConfig.update({expiresAt: past});
  await openAudit.update({expiresAt: past, openedAt: timestamps.fromMillis(past.toMillis()-60000)});
  assert.equal((await restricted(citizen)).mode, "disabled");
  await assistedConfig.update({access:"ordinary"});
  assert.equal((await restricted(citizen)).mode, "disabled");
  await call("submitIssue", citizen, restrictedRequest, 400);
  await assistedConfig.update({access:"restricted",expiresAt:originalOpening.expiresAt});
  await openAudit.set(originalOpening);
  const [firstClose, repeatedClose] = await Promise.all([manage(close), manage(close)]);
  assert.deepEqual(firstClose, repeatedClose);
  assert.equal((await assistedConfig.get()).get("enabled"), false);
  await manage(open, 400);
  assert.equal((await db.doc(`adminLogs/${firstPreparation.auditId}`).get()).exists, true);
  assert.equal((await openAudit.get()).exists, true);
  console.log("Restricted assisted lifecycle passed: audited preparation, account/build isolation, expiry, no submission writes, tamper denial and rollback.");

  const activate = {operation: "activateAssistedRouting", revision: assistedRevision,
    previousRevision: restrictedRevision, directoryDigest: prepare.directoryDigest, supportedBuilds: [restrictedBuild]};
  await manage(activate, 401, null);
  await manage(activate, 403, second);
  await manage(activate, 403, inactiveAdmin);
  await manage({...activate, supportedBuilds: []}, 400);
  await manage({...activate, supportedBuilds: [restrictedBuild, "other-build"]}, 400);
  await manage({...activate, supportedBuilds: ["other-build"]}, 400);
  await manage({...activate, previousRevision: "stale-revision"}, 400);
  await manage({...activate, directoryDigest: "b".repeat(64)}, 400);
  await db.doc("publicAuthorities/mbpp").update({authorityName:"Changed"});
  await manage(activate, 400);
  await db.doc("publicAuthorities/mbpp").set(projections[1][1]);
  const [activated, repeatedActivation] = await Promise.all([manage(activate), manage(activate)]);
  assert.deepEqual(activated, repeatedActivation);
  const ordinaryAudit = db.doc(`adminLogs/${activated.auditId}`);
  assert.equal((await ordinaryAudit.get()).get("actionType"), "activate_assisted_routing");
  assert.deepEqual((await ordinaryAudit.get()).get("authorityFingerprints"), approvals);
  assert.deepEqual((await ordinaryAudit.get()).get("supportedBuilds"), [restrictedBuild]);
  assert.equal((await assistedConfig.get()).get("citizenUid"), undefined);
  await manage({...activate, supportedBuilds: ["other-build"]}, 400);
  const readAssisted = (user, status) => readiness(user, {assistedProtocol: 1, routingBuild: restrictedBuild}, status);
  assert.equal((await readiness(citizen)).mode, "disabled");
  for (const routingBuild of [undefined, "other-build", "", 7]) {
    assert.equal((await readiness(second, {assistedProtocol: 1, routingBuild})).mode, "disabled");
  }
  await readAssisted(null, 401);
  await readAssisted(inactive, 403);
  await readAssisted(admin, 403);
  for (const user of [citizen, second]) {
    const result = await readAssisted(user);
    assert.equal(result.mode, "assisted");
    assert.equal(result.revision, assistedRevision);
    assert.deepEqual(result.authorities.map(({id}) => id).sort(), cases.map(([id]) => id).sort());
    assert.doesNotMatch(JSON.stringify(result), /complaintEmail|verificationSource|authorityFingerprint|boundary|reports@/);
    assert.equal((await fetch(`${root}/routingConfig/assisted`, {headers: user.headers})).status, 403);
  }
  assert.equal((await fetch(`${root}/publicAuthorities/mbpp`, {headers: citizen.headers})).status, 403);
  await config.set(fixture);
  assert.equal((await readAssisted(citizen)).mode, "general");
  await config.update({enabled: false});
  await pilot.update({enabled: true});
  assert.equal((await readiness(citizen, {routingBuild: build, assistedProtocol: 1})).mode, "pilot");
  assert.equal((await readAssisted(second)).mode, "disabled");
  await pilot.update({enabled: false});
  const issueFor = ([id, stateCode, jurisdictionCode, serviceCode, providerCode]) => ({
    ...draft, title: "Synthetic assisted report", requestId: randomUUID(),
    authorityId: id, generalRoutingRevision: undefined, assistedRoutingRevision: assistedRevision,
    confirmedResponsibility: true, routingBuild: restrictedBuild,
    routing: {stateCode, districtCode: null, jurisdictionCode, serviceCode, providerCode, role: "primary"},
  });
  const assistedSubmit = (report, expected = 200, user = citizen) => call("submitIssue", user, report, expected);
  const sepang = {...issueFor(cases[0]), title: "Broken light", description: "Streetlight rosak, tolong saya."};
  const reportPath = db.doc(`issues/${sepang.requestId}`);
  const missingTitle = await fetch(`http://127.0.0.1:15001/${project}/us-central1/submitIssue`, {
    method: "POST", headers: { "content-type": "application/json", ...citizen.headers },
    body: JSON.stringify({ data: {...sepang, title: ""} }),
  });
  assert.equal(missingTitle.status, 400);
  assert.equal((await missingTitle.json()).error.message, "Enter a valid title.");
  assert.equal((await reportPath.get()).exists, false);
  assert.equal((await reportPath.collection("emailLogs").get()).size, 0);
  for (const routingBuild of [undefined, "", "other-build", 7]) {
    await assistedSubmit({...sepang, routingBuild}, 400, second);
  }
  await assistedSubmit(sepang, 401, null);
  await assistedSubmit(sepang, 403, inactive);
  await assistedSubmit(sepang, 403, admin);
  for (const record of [assistedConfig, ordinaryAudit]) {
    await record.update({supportedBuilds:["other-build"]});
    assert.equal((await readAssisted(second)).mode, "disabled");
    await assistedSubmit(sepang, 400);
    await record.update({supportedBuilds:[restrictedBuild]});
  }
  await assistedSubmit({...sepang, confirmedResponsibility: false}, 400);
  await assistedSubmit({...sepang, assistedRoutingRevision: undefined}, 400);
  await assistedSubmit({...sepang, recipientEmail: "untrusted@fixture.example.org"}, 400);
  await assistedSubmit({...sepang, routingMethod: "general"}, 400);
  await assistedSubmit({...sepang, location: null}, 400);
  await assistedSubmit({...sepang, authorityId: legacyId}, 400);
  await assistedSubmit({...sepang, routing: {...sepang.routing, stateCode: "penang"}}, 400);
  await assistedSubmit({...sepang, routing: {...sepang.routing, jurisdictionCode: null}}, 400);
  await assistedSubmit({...sepang, categoryId: "sanitation"}, 400);
  await assistedSubmit({...sepang, routing: {...sepang.routing, serviceCode: "road_unknown"}}, 400);
  const unifi = issueFor(cases[3]);
  await assistedSubmit({...unifi, routing: {...unifi.routing, providerCode: null}}, 400);
  await assistedSubmit({...unifi, routing: {...unifi.routing, providerCode: "wrong"}}, 400);
  const mbppRef = db.doc("authorities/mbpp");
  await mbppRef.update({complaintEmail: "changed@fixture.example.org"});
  assert.ok(!(await readAssisted(citizen)).authorities.some(({id}) => id === "mbpp"));
  await assistedSubmit(issueFor(cases[1]), 400);
  await mbppRef.set(records[1][1]);
  for (const [index, spec] of cases.entries()) {
    const input = index === 0 ? sepang : issueFor(spec);
    const result = await assistedSubmit(input);
    const savedRef = db.doc(`issues/${result.issueId}`);
    const savedIssue = await savedRef.get();
    assert.equal(savedIssue.get("routingMethod"), "assisted");
    assert.equal(savedIssue.get("assistedRoutingBuild"), restrictedBuild);
    assert.equal(savedIssue.get("confirmedResponsibility"), true);
    assert.equal(savedIssue.get("status"), "pending");
    assert.equal(savedIssue.get("moderationStatus"), "pending_review");
    assert.equal(savedIssue.get("title"), input.title);
    assert.deepEqual(savedIssue.get("routing"), input.routing);
    assert.equal((await fetch(`${root}/issues/${result.issueId}`, {headers: admin.headers})).status, 200);
    assert.equal((await fetch(`${root}/issues/${result.issueId}`, {headers: second.headers})).status, 403);
    assert.deepEqual(await assistedSubmit(input), result);
    await assistedSubmit({...input, routingBuild: "other-build"}, 409);
    const held = await savedRef.collection("emailLogs").get();
    assert.equal(held.size, 1);
    assert.equal(held.docs[0].get("recipientEmail"), records[index][1].complaintEmail);
    assert.equal(held.docs[0].get("deliveryStatus"), "held");
  }
  const disable = (user, expected, selectedRevision = assistedRevision) =>
    call("saveAuthority", user, {operation: "disableAssistedRouting", revision: selectedRevision}, expected);
  await disable(null, 401);
  await disable(citizen, 403);
  await disable(inactiveAdmin, 403);
  await disable(admin, 400, "stale-assisted-revision");
  const [first, repeated] = await Promise.all([disable(admin), disable(admin)]);
  assert.deepEqual(first, repeated);
  assert.equal((await db.doc(`adminLogs/${first.auditId}`).get()).get("actionType"), "disable_assisted_routing");
  assert.equal((await db.collection("adminLogs").where("targetId", "==", "assisted").get()).size, 5);
  assert.equal((await assistedConfig.get()).get("enabled"), false);
  await manage(activate, 400);
  assert.equal((await readAssisted(citizen)).mode, "disabled");
  await assistedSubmit(issueFor(cases[0]), 400);
  await assistedSubmit(sepang);
  await submit(second, { requestId: randomUUID(), authorityId: "sepang", routing: undefined, generalRoutingRevision: undefined });
  assert.equal((await report.get()).get("routingMethod"), undefined);
  console.log("Assisted routing emulator checks passed: five authorities, declarations, exclusions, snapshot drift, private reports, held email, mode compatibility and audited rollback.");
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
