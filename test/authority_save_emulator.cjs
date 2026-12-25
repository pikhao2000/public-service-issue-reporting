const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { createRequire } = require("node:module");
const { readFileSync } = require("node:fs");
const path = require("node:path");

const project = process.env.FYP_AUTHORITY_TEST_PROJECT || "demo-fyp-routing";
assert.match(project, /^demo-/);
const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
const dbHost = process.env.FIRESTORE_EMULATOR_HOST;
const functionsHost = process.env.FYP_AUTHORITY_TEST_FUNCTIONS_HOST || "127.0.0.1:5001";
for (const host of [authHost, dbHost, functionsHost]) assert.match(host, /^127\.0\.0\.1:\d+$/);
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, authHost);
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, dbHost);
const localRequire = createRequire(path.join(process.env.FYP_ROUTING_EMULATOR_WORKSPACE,
  process.env.FYP_AUTHORITY_TEST_PACKAGE || "functions", "package.json"));
const { initializeApp } = localRequire("firebase-admin/app");
const { getAuth } = localRequire("firebase-admin/auth");
const { getFirestore } = localRequire("firebase-admin/firestore");
initializeApp({projectId: project});

const auth = getAuth();
const db = getFirestore();
async function account(kind, admin, accountStatus = "active", uid) {
  const password = randomUUID();
  const email = `routing-${kind}@example.test`;
  const user = await auth.createUser({email, password, uid});
  if (admin) await auth.setCustomUserClaims(user.uid, {admin: true});
  await db.doc(`users/${user.uid}`).set({displayName: kind, role: admin ? "admin" : "citizen", accountStatus});
  const response = await fetch(`http://${authHost}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key`, {
    method: "POST",
    headers: {"content-type": "application/json"},
    body: JSON.stringify({email, password, returnSecureToken: true}),
  });
  assert.equal(response.status, 200);
  return {uid: user.uid, token: (await response.json()).idToken};
}

async function verifySepangPilot(admin, citizen) {
  const baselineFile = process.env.FYP_SEPANG_TEST_BASELINE;
  const planFile = process.env.FYP_SEPANG_TEST_PLAN;
  if (!baselineFile || !planFile) throw new Error("Both approved Sepang fixture paths are required.");
  const raw = JSON.parse(readFileSync(baselineFile, "utf8").replace(/^\uFEFF/, ""));
  const exact = JSON.parse(readFileSync(planFile, "utf8"));
  const refs = [db.doc("authorities/sepang"), db.doc("publicAuthorities/sepang")];
  const baseline = refs.map((ref) => Object.fromEntries(Object.entries(raw[ref.parent.id]
    .find((document) => document.name.endsWith(`/${ref.path}`)).fields).map(([key, encoded]) =>
    [key, Object.values(encoded)[0]])));
  const enrichment = {operation: "enrichSepangRouting", authorityId: "sepang"};
  const prepare = {operation: "prepareRoutingPilot", previousCycleId: null};
  const enable = {operation: "enableRoutingPilot", cycleId: randomUUID()};
  const disable = {operation: "disableRoutingPilot", cycleId: enable.cycleId};
  const call = (data) => save(admin.token, data);
  const checkStatus = async (promise, status) => {
    const response = await promise;
    assert.equal(response.status, status, JSON.stringify(response.body));
    return response.body.result;
  };
  const configRef = db.doc("routingConfig/pilot");
  await configRef.delete();
  const enrichmentAudit = db.doc("adminLogs/authority_sepang_routing_v1");
  const setup = () => Promise.all(refs.map((ref, index) => ref.set(baseline[index])));
  await setup();
  const inactive = await account("sepang-inactive", true, "inactive");
  const suspended = await account("sepang-suspended", true, "suspended");
  for (const data of [enrichment, prepare, enable, disable]) {
    await checkStatus(save(null, data), 401);
    for (const user of [citizen, inactive, suspended]) await checkStatus(save(user.token, data), 403);
  }
  await checkStatus(call({...enrichment, authorityId: "mbpp"}), 400);
  await checkStatus(call({...enrichment, routing: exact.private.routing}), 400);
  await checkStatus(call({...prepare, citizenUids: [citizen.uid]}), 400);
  await checkStatus(call({...prepare, authorityIds: ["sepang", "mbpp"]}), 400);
  await checkStatus(call({...enable, supportedBuilds: ["*"]}), 400);
  await checkStatus(call({...prepare, stateCodes: ["selangor", "penang"]}), 400);
  await refs[1].delete();
  await checkStatus(call(enrichment), 400);
  assert.equal((await enrichmentAudit.get()).exists, false);
  assert.deepEqual((await refs[0].get()).data(), baseline[0]);
  assert.equal((await refs[1].get()).exists, false);
  await setup();
  await refs[0].update({routing: {role: "escalation"}});
  await checkStatus(call(enrichment), 400);
  assert.equal((await refs[0].get()).get("routing.role"), "escalation");
  assert.equal((await refs[1].get()).get("routing"), undefined);
  assert.equal((await enrichmentAudit.get()).exists, false);
  await setup();
  await refs[0].update({contactPhone: "local changed fixture"});
  await checkStatus(call(enrichment), 400);
  assert.equal((await refs[0].get()).get("contactPhone"), "local changed fixture");
  await setup();
  await checkStatus(call(enrichment), 200);
  const completed = await db.getAll(...refs, enrichmentAudit);
  assert.deepEqual(completed[0].data(), {...baseline[0], routing: exact.private.routing});
  assert.deepEqual(completed[1].data(), {...baseline[1], routing: exact.public.routing});
  assert.equal(completed[2].get("actionType"), "enrich_authority_routing");
  await checkStatus(call(enrichment), 200);
  const retried = await db.getAll(...refs, enrichmentAudit);
  assert(retried.every((snapshot, index) => snapshot.updateTime.isEqual(completed[index].updateTime)));

  const approvedUid = process.env.AUTHORITY_PILOT_CITIZEN_UID;
  const approvedBuild = process.env.AUTHORITY_PILOT_ANDROID_BUILD;
  assert(approvedUid && approvedBuild);
  await checkStatus(call(prepare), 400);
  const pilot = await account("approved-routing-pilot", false, "active", approvedUid);
  const scope = {citizenUids: [pilot.uid], supportedBuilds: [approvedBuild], authorityIds: ["sepang"], stateCodes: ["selangor"]};
  const ready = async (user, build) => {
    const result = await fetch(`http://${functionsHost}/${project}/us-central1/submitIssue`, {
      method: "POST", headers: {"content-type": "application/json", authorization: `Bearer ${user.token}`},
      body: JSON.stringify({data: {action: "routingReadiness", routingBuild: build}}),
    });
    assert.equal(result.status, 200);
    return (await result.json()).result.authorities;
  };
  await checkStatus(call(enable), 400);
  const fresh = await checkStatus(call(prepare), 200);
  assert.equal(fresh.enabled, false);
  assert.deepEqual(await checkStatus(call(prepare), 200), fresh);
  assert.deepEqual((await configRef.get()).data(), {...scope, cycleId: fresh.cycleId, enabled: false});
  await checkStatus(call({...disable, cycleId: fresh.cycleId}), 200);
  await checkStatus(call({...enable, cycleId: fresh.cycleId}), 400);
  // Replace only emulator fixtures to exercise adoption of the historic v1 schema.
  const freshLogs = await db.collection("adminLogs").where("targetId", "==", "pilot").get();
  const reset = db.batch().set(configRef, {...scope, enabled: false});
  for (const log of freshLogs.docs) reset.delete(log.ref);
  const v1 = ["prepare", "enable", "disable"].map(step => db.doc(`adminLogs/routing_pilot_v1_${step}`));
  const digest = createHash("sha256")
    .update(JSON.stringify(scope, Object.keys(scope).sort())).digest("hex");
  for (const [index, step] of ["prepare", "enable", "disable"].entries()) {
    reset.create(v1[index], {
      actionType: `${step}_routing_pilot`, targetType: "routing_config", targetId: "pilot",
      ...(step !== "disable" && {configDigest: digest}),
      adminId: admin.uid, createdAt: new Date(),
    });
  }
  await reset.commit();
  const v1Before = await db.getAll(...v1);
  const v1Predecessor = {...prepare, previousCycleId: "v1"};
  const preparations = await Promise.all([call(v1Predecessor), call(v1Predecessor)]);
  assert(preparations.every(({status}) => status === 200));
  const prepared = preparations[0].body.result;
  assert.deepEqual(preparations[1].body.result, prepared);
  assert.equal(prepared.enabled, false);
  assert.deepEqual((await configRef.get()).data(), {...scope, cycleId: prepared.cycleId, enabled: false});
  assert.deepEqual(await ready(pilot, approvedBuild), []);

  const activate = {...enable, cycleId: prepared.cycleId};
  const deactivate = {...disable, cycleId: prepared.cycleId};
  await configRef.update({authorityIds: ["sepang", "mbpp"]});
  await checkStatus(call(activate), 400);
  await configRef.update({authorityIds: ["sepang"]});
  const category = db.doc("categories/infrastructure");
  await category.update({isActive: false});
  await checkStatus(call(activate), 400);
  assert.equal((await configRef.get()).get("enabled"), false);
  await category.update({isActive: true});
  const concurrent = await Promise.all([call(activate), call(activate), call({...activate, cycleId: randomUUID()})]);
  assert.deepEqual(concurrent.map(({status}) => status), [200, 200, 400]);
  const enabled = concurrent[0].body.result;
  assert.equal(enabled.enabled, true);
  assert.deepEqual(concurrent[1].body.result, enabled);
  assert.deepEqual((await ready(pilot, approvedBuild)).map((entry) => entry.id), ["sepang"]);
  assert.deepEqual(await ready(pilot, "unsupported-build"), []);
  assert.deepEqual(await ready(citizen, approvedBuild), []);
  await checkStatus(call({...prepare, previousCycleId: prepared.cycleId}), 400);

  await category.update({isActive: false});
  await auth.updateUser(pilot.uid, {disabled: true});
  const disabled = await checkStatus(call(deactivate), 200);
  assert.deepEqual(await checkStatus(call(deactivate), 200), disabled);
  assert.deepEqual((await configRef.get()).data(), {...scope, cycleId: prepared.cycleId, enabled: false});
  await category.update({isActive: true});
  await auth.updateUser(pilot.uid, {disabled: false});
  assert.deepEqual(await ready(pilot, approvedBuild), []);
  await checkStatus(call(activate), 400);

  const next = await checkStatus(call({...prepare, previousCycleId: prepared.cycleId}), 200);
  assert.notEqual(next.cycleId, prepared.cycleId);
  const nextActive = await checkStatus(call({...enable, cycleId: next.cycleId}), 200);
  await checkStatus(call(v1Predecessor), 400);
  await checkStatus(call(activate), 400);
  await checkStatus(call(deactivate), 400);
  assert.equal((await configRef.get()).get("enabled"), true);
  const nextDisabled = await checkStatus(call({...disable, cycleId: next.cycleId}), 200);
  assert.deepEqual(await ready(pilot, approvedBuild), []);
  const v1After = await db.getAll(...v1);
  assert(v1After.every((audit, index) => audit.updateTime.isEqual(v1Before[index].updateTime)));
  const pilotAudits = await db.collection("adminLogs").where("targetId", "==", "pilot").get();
  const expectedAuditIds = [...v1.map(ref => ref.id), prepared.auditId, enabled.auditId, disabled.auditId,
    next.auditId, nextActive.auditId, nextDisabled.auditId];
  assert.deepEqual(pilotAudits.docs.map((audit) => audit.id).sort(), expectedAuditIds.sort());
  const afterPilot = await db.getAll(...refs, enrichmentAudit);
  assert(afterPilot.every((snapshot, index) => snapshot.updateTime.isEqual(completed[index].updateTime)));
  console.log("Sepang and pilot emulator checks passed: exact projections, conflicts, authorization, scoping, audit uniqueness and rollback.");

  if (!process.env.FYP_AUTHORITY_TEST_PLAN) return;
  const prepareExpanded = {operation: "prepareMultiAuthorityRoutingPilot", previousCycleId: next.cycleId};
  const ids = ["mbpp", "tnb", "unifi", "sada"];
  const privateRefs = ids.map(id => db.doc(`authorities/${id}`));
  const publicRefs = ids.map(id => db.doc(`publicAuthorities/${id}`));
  const importRefs = ids.map(id => db.doc(`adminLogs/authority_import_v1_${id}`));
  const originals = await db.getAll(...privateRefs, ...publicRefs, ...importRefs);
  await checkStatus(save(null, prepareExpanded), 401);
  await checkStatus(save(citizen.token, prepareExpanded), 403);
  await checkStatus(save(inactive.token, prepareExpanded), 403);
  await checkStatus(call({...prepareExpanded, authorityIds: ["*"]}), 400);
  await publicRefs[0].update({authorityName: "Changed fixture"});
  await checkStatus(call(prepareExpanded), 400);
  await publicRefs[0].set(originals[4].data());
  const unchangedPublicAndAudits = await db.getAll(...publicRefs, ...importRefs);
  const expanded = await checkStatus(call(prepareExpanded), 200);
  assert.deepEqual(await checkStatus(call(prepareExpanded), 200), expanded);
  await checkStatus(call({...prepare, previousCycleId: next.cycleId}), 400);
  assert.deepEqual(await ready(pilot, approvedBuild), []);
  const expandedEnable = {...enable, cycleId: expanded.cycleId};
  const expandedDisable = {...disable, cycleId: expanded.cycleId};
  const sanitation = db.doc("categories/sanitation");
  await sanitation.update({isActive: false});
  await checkStatus(call(expandedEnable), 400);
  assert((await db.getAll(...privateRefs)).every(doc => doc.get("routingAvailable") === undefined));
  await sanitation.update({isActive: true});
  const activated = await checkStatus(call(expandedEnable), 200);
  assert.deepEqual(await checkStatus(call(expandedEnable), 200), activated);
  assert.deepEqual(await ready(citizen, approvedBuild), []);
  assert.deepEqual(await ready(pilot, "old-build"), []);
  const available = await ready(pilot, approvedBuild);
  assert.deepEqual(available.map(entry => entry.id).sort(), ["sepang", ...ids].sort());
  assert(available.every(entry => !entry.complaintEmail && !entry.routing.verificationSource));
  assert.deepEqual(available.find(entry => entry.id === "mbpp").routing.categoryIds.sort(), ["infrastructure", "sanitation"]);

  const root = `projects/${project}/databases/(default)/documents`;
  const api = `http://${dbHost}/v1/${root}`;
  const clientHeaders = {authorization: `Bearer ${pilot.token}`, "content-type": "application/json"};
  const query = await fetch(`${api}:runQuery`, {method: "POST", headers: clientHeaders, body: JSON.stringify({
    structuredQuery: {from: [{collectionId: "publicAuthorities"}], where: {fieldFilter: {
      field: {fieldPath: "isActive"}, op: "EQUAL", value: {booleanValue: true},
    }}},
  })});
  assert.equal(query.status, 200);
  const legacyIds = (await query.json()).filter(row => row.document).map(row => row.document.name.split("/").at(-1));
  assert(legacyIds.includes("sepang") && ids.every(id => !legacyIds.includes(id)));
  for (const target of ["authorities/mbpp", "publicAuthorities/mbpp", "routingConfig/pilot"]) {
    const response = await fetch(`${api}/${target}?updateMask.fieldPaths=routingAvailable`, {
      method: "PATCH", headers: clientHeaders,
      body: JSON.stringify({fields: {routingAvailable: {booleanValue: true}}}),
    });
    assert.equal(response.status, 403);
  }
  const mbpp = originals[0].data();
  await checkStatus(call({...mbpp, authorityId: "mbpp", isActive: true}), 400);
  const submit = async (payload, status) => {
    const response = await fetch(`http://${functionsHost}/${project}/us-central1/submitIssue`, {
      method: "POST", headers: clientHeaders, body: JSON.stringify({data: payload}),
    });
    assert.equal(response.status, status, JSON.stringify(await response.json()));
  };
  const issueId = randomUUID();
  const draft = {requestId: issueId, authorityId: "mbpp", categoryId: "sanitation", title: "Local routing test",
    description: "Emulator fixture", address: "Local test address", location: {latitude: 5.4, longitude: 100.3}};
  const routed = {...draft, routingBuild: approvedBuild, routing: {stateCode: "penang", jurisdictionCode: "mbpp",
    serviceCode: "waste", role: "primary"}};
  await submit({...draft, authorityId: "sepang", categoryId: "infrastructure", requestId: randomUUID()}, 200);
  await submit(draft, 400);
  await submit({...routed, routingBuild: undefined}, 400);
  await submit({...routed, routing: {...routed.routing, stateCode: "selangor"}}, 400);
  await submit(routed, 200);
  const mail = await db.doc(`issues/${issueId}`).collection("emailLogs").doc("attempt-1").get();
  assert.equal(mail.get("recipientEmail"), originals[0].get("complaintEmail"));
  assert.equal(mail.get("deliveryStatus"), "queued");
  assert.equal((await db.doc(`issues/${issueId}`).get()).get("authorityId"), "mbpp");
  await privateRefs[0].update({routingAvailable: false});
  assert(!(await ready(pilot, approvedBuild)).some(entry => entry.id === "mbpp"));
  await submit({...routed, requestId: randomUUID()}, 400);
  await sanitation.update({isActive: false});
  const rolledBack = await checkStatus(call(expandedDisable), 200);
  assert.deepEqual(await checkStatus(call(expandedDisable), 200), rolledBack);
  assert.deepEqual(await ready(pilot, approvedBuild), []);
  await submit(routed, 200);
  assert.equal((await db.doc(`issues/${issueId}`).collection("emailLogs").get()).size, 1);
  await submit({...routed, authorityId: "tnb", requestId: randomUUID()}, 400);
  const after = await db.getAll(...privateRefs, ...publicRefs, ...importRefs);
  for (const [index, record] of after.slice(0, 4).entries()) {
    assert.deepEqual(record.data(), {...originals[index].data(), routingAvailable: false});
  }
  assert(after.slice(4).every((record, index) => record.updateTime.isEqual(unchangedPublicAndAudits[index].updateTime)));
  const finalAudits = await db.collection("adminLogs").where("targetId", "==", "pilot").get();
  assert.deepEqual(finalAudits.docs.map(audit => audit.id).sort(),
    [...expectedAuditIds, expanded.auditId, activated.auditId, rolledBack.auditId].sort());
  console.log("Expanded pilot checks passed: audited scope, legacy isolation, routed validation, safe retry and rollback.");
  if (process.env.AUTHORITY_SMOKE_RECIPIENT) {
    await verifyControlledSmoke({admin, citizen, pilot, inactive, approvedBuild, predecessor: expanded.cycleId});
  }
}

async function verifyControlledSmoke({admin, citizen, pilot, inactive, approvedBuild, predecessor}) {
  const id = "fyp-controlled-routing-smoke-v1";
  const config = db.doc("routingConfig/controlledSmoke");
  const privateRef = db.doc(`authorities/${id}`);
  const publicRef = db.doc(`publicAuthorities/${id}`);
  const prepare = {operation:"prepareControlledRoutingSmoke", previousCycleId:predecessor, confirmInboxOwnership:true};
  const call = async (name, user, data, status) => {
    const response = await fetch(`http://${functionsHost}/${project}/us-central1/${name}`, {
      method:"POST", headers:{"content-type":"application/json", ...(user && {authorization:`Bearer ${user.token}`})},
      body:JSON.stringify({data}),
    });
    const body = await response.json();
    if (status != null) assert.equal(response.status,status,JSON.stringify(body));
    return {status:response.status,result:body.result};
  };
  const manage = (data, status = 200, user = admin) => call("saveAuthority",user,data,status);
  const ready = (user, build = approvedBuild, status = 200) =>
    call("submitIssue",user,{action:"routingReadiness",routingBuild:build},status);
  await manage(prepare,401,null);
  await manage(prepare,403,citizen);
  await manage(prepare,403,inactive);
  await manage({...prepare, recipientEmail:"other@fixture-mail.net"},400);
  await manage({...prepare, confirmInboxOwnership:false},400);
  await manage({authorityId:id},400);
  await publicRef.create({isActive:false});
  await manage(prepare,400);
  assert.equal((await privateRef.get()).exists,false);
  await publicRef.delete();

  const {result:prepared} = await manage(prepare);
  assert.deepEqual((await manage(prepare)).result,prepared);
  assert.equal(prepared.enabled,false);
  assert.deepEqual((await ready(pilot)).result.authorities,[]);
  assert.equal((await privateRef.get()).get("complaintEmail"),process.env.AUTHORITY_SMOKE_RECIPIENT);
  assert.equal((await privateRef.get()).get("routing.verificationSource"),undefined);
  assert.equal((await publicRef.get()).get("complaintEmail"),undefined);
  assert.equal((await publicRef.get()).get("isActive"),false);

  const enable = {operation:"enableControlledRoutingSmoke",cycleId:prepared.cycleId};
  const disable = {operation:"disableControlledRoutingSmoke",cycleId:prepared.cycleId};
  const normal = db.doc("routingConfig/pilot");
  await normal.update({enabled:true});
  await manage(enable,400);
  await normal.update({enabled:false});
  const {result:enabled} = await manage(enable);
  assert.deepEqual((await manage(enable)).result,enabled);
  assert.equal(enabled.enabled,true);
  await manage({operation:"prepareRoutingPilot",previousCycleId:predecessor},400);
  const authorized = (await ready(pilot)).result;
  assert.deepEqual(authorized.authorities.map(row=>row.id),[id]);
  assert(authorized.categories.infrastructure);
  assert(!JSON.stringify(authorized).includes(process.env.AUTHORITY_SMOKE_RECIPIENT));
  assert.deepEqual((await ready(pilot,"unsupported-build")).result.authorities,[]);
  assert.deepEqual((await ready(citizen)).result.authorities,[]);
  await ready(admin,approvedBuild,403);

  const draft = {authorityId:id,categoryId:"infrastructure",routingBuild:approvedBuild,
    title:"TEST ONLY — FYP routed streetlight smoke test",description:"Synthetic fixture, no action requested",
    address:"Cyberjaya, Selangor",location:{latitude:2.92242,longitude:101.65433},
    routing:{stateCode:"selangor",districtCode:"sepang",jurisdictionCode:"mps-sepang",serviceCode:"municipal_streetlight",role:"primary"}};
  const submit = (patch = {}, status = 200, user = pilot) =>
    call("submitIssue",user,{...draft,requestId:randomUUID(),...patch},status);
  await submit({},403,citizen);
  await submit({routingBuild:"unsupported-build"},403);
  await submit({recipientEmail:"other@fixture-mail.net"},400);
  await submit({authorityId:"sepang"},400);
  await submit({location:{latitude:3,longitude:101.65433}},400);
  await submit({routing:undefined},400);
  await privateRef.update({complaintEmail:"other@fixture-mail.net"});
  await submit({},400);
  assert.deepEqual((await ready(pilot)).result.authorities,[]);
  await privateRef.update({complaintEmail:process.env.AUTHORITY_SMOKE_RECIPIENT});
  const expiry = (await config.get()).get("expiresAt");
  await config.update({expiresAt:new Date(0)});
  await submit({},400);
  await config.update({expiresAt:expiry});

  const requests = [randomUUID(), randomUUID()];
  const concurrent = await Promise.all(requests.map(requestId=>submit({requestId},null)));
  assert.deepEqual(concurrent.map(row=>row.status).sort(),[200,400]);
  const issueId = concurrent.find(row=>row.status===200).result.issueId;
  const issue = db.doc(`issues/${issueId}`);
  assert.equal((await config.get()).get("issueId"),issueId);
  const original = await issue.get();
  assert.equal(original.get("testOnly"),true);
  assert.equal(original.get("status"),"pending");
  assert.equal(original.get("moderationStatus"),"pending_review");
  assert.equal(original.get("authorityId"),id);
  assert.equal(original.get("aiAssisted"),false);
  const queued = await issue.collection("emailLogs").doc("attempt-1").get();
  assert.equal(queued.get("recipientEmail"),process.env.AUTHORITY_SMOKE_RECIPIENT);
  assert.equal(queued.get("deliveryStatus"),"held");
  assert.equal(queued.get("holdReason"),"controlled_smoke_no_delivery");
  assert.equal(queued.get("sentAt"),null);
  await call("queueEmailRetry",citizen,{issueId,attemptId:"attempt-1"},403);
  await call("queueEmailRetry",admin,{issueId,attemptId:"attempt-1"},400);
  await queued.ref.update({deliveryStatus:"failed"});
  await call("queueEmailRetry",admin,{issueId,attemptId:"attempt-1"},400);
  await queued.ref.update({deliveryStatus:"held"});
  assert.equal((await issue.collection("emailLogs").get()).size,1);

  const root = `projects/${project}/databases/(default)/documents`;
  const api = `http://${dbHost}/v1/${root}`;
  for (const [user,status] of [[admin,200],[pilot,403],[citizen,403]]) {
    for (const resource of [`authorities/${id}`,`publicAuthorities/${id}`]) {
      const response = await fetch(`${api}/${resource}`,{headers:{authorization:`Bearer ${user.token}`}});
      assert.equal(response.status,status);
    }
  }
  const object = `issueMedia/${issueId}/0`;
  const storage = `http://127.0.0.1:19199/v0/b/${project}.appspot.com/o`;
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLeQAAAAASUVORK5CYII=","base64");
  const uploaded = await fetch(`${storage}?name=${encodeURIComponent(object)}`,{method:"POST",
    headers:{authorization:`Firebase ${pilot.token}`,"content-type":"image/png","x-goog-upload-protocol":"raw"},body:bytes});
  assert.equal(uploaded.status,200,await uploaded.text());
  const attachment = issue.collection("attachments").doc("0");
  for (let i=0;i<25 && !(await attachment.get()).exists;i++) await new Promise(resolve=>setTimeout(resolve,400));
  assert.equal((await attachment.get()).get("storagePath"),object);
  for (const [user,status] of [[pilot,200],[admin,200],[citizen,403]]) {
    for (const endpoint of [`${api}/issues/${issueId}`,`${api}/issues/${issueId}/attachments/0`]) {
      assert.equal((await fetch(endpoint,{headers:{authorization:`Bearer ${user.token}`}})).status,status);
    }
    assert.equal((await fetch(`${storage}/${encodeURIComponent(object)}?alt=media`,{
      headers:{authorization:`Firebase ${user.token}`},
    })).status,status);
  }
  if (process.env.FYP_SMOKE_PUBLICATION_GUARD === "true") {
    const issuePath = `${api}/issues/${issueId}?updateMask.fieldPaths=testOnly`;
    for (const user of [pilot, citizen, admin]) {
      for (const fields of [{}, {testOnly:{booleanValue:false}}]) {
        const response = await fetch(issuePath,{method:"PATCH",headers:{
          authorization:`Bearer ${user.token}`,"content-type":"application/json",
        },body:JSON.stringify({fields})});
        assert.equal(response.status,403,await response.text());
      }
    }
    assert.equal((await issue.get()).get("testOnly"),true);
    const field = (value) => ({stringValue:value});
    const docWrite = (relative, data, timestamp, update = false) => ({
      update:{name:`${root}/${relative}`,fields:Object.fromEntries(Object.entries(data).map(([key,value])=>[key,field(value)]))},
      updateTransforms:[{fieldPath:timestamp,setToServerValue:"REQUEST_TIME"}],
      ...(update ? {updateMask:{fieldPaths:Object.keys(data)}} : {currentDocument:{exists:false}}),
    });
    const moderationId = randomUUID();
    const statusId = randomUUID();
    const path = `issues/${issueId}`;
    const moderationLog = docWrite(`adminLogs/${moderationId}`,{adminId:admin.uid,actionType:"moderate_issue",
      targetType:"issue",targetId:issueId,previousStatus:"pending_review",newStatus:"approved",reason:""},"createdAt");
    const approve = {moderationStatus:"approved",moderationLogId:moderationId};
    for (const writes of [
      [docWrite(path,approve,"updatedAt",true),moderationLog],
      [docWrite(path,{...approve,status:"verified",statusUpdateId:statusId},"updatedAt",true),moderationLog,
        docWrite(`${path}/statusLogs/${statusId}`,{previousStatus:"pending",newStatus:"verified",remarks:""},"updatedAt"),
        docWrite(`${path}/privateStatusNotes/${statusId}`,{internalNote:"",updatedBy:admin.uid},"createdAt"),
        docWrite(`adminLogs/${statusId}`,{adminId:admin.uid,actionType:"update_issue_status",targetType:"issue",
          targetId:issueId,statusUpdateId:statusId,previousStatus:"pending",newStatus:"verified"},"createdAt")],
    ]) {
      const response = await fetch(`${api}:commit`,{method:"POST",headers:{
        authorization:`Bearer ${admin.token}`,"content-type":"application/json",
      },body:JSON.stringify({writes})});
      assert.equal(response.status,403,await response.text());
    }
  }
  const {result:disabled} = await manage(disable);
  assert.deepEqual((await manage(disable)).result,disabled);
  assert.equal(disabled.enabled,false);
  await manage(enable,400);
  assert.deepEqual((await ready(pilot)).result.authorities,[]);
  await submit({},400);
  await submit({requestId:issueId});
  await submit({requestId:issueId,description:"Edited replay"},409);
  assert((await issue.get()).updateTime.isEqual(original.updateTime));
  assert.equal((await issue.collection("attachments").get()).size,1);
  assert.equal((await issue.collection("emailLogs").get()).size,1);
  const issues = await db.collection("issues").where("authorityId","==",id).get();
  assert.deepEqual(issues.docs.map(doc=>doc.id),[issueId]);
  const audits = await db.collection("adminLogs").where("targetId","==","controlledSmoke").get();
  assert.deepEqual(audits.docs.map(doc=>doc.id).sort(),[prepared.auditId,enabled.auditId,disabled.auditId].sort());
  console.log("Controlled smoke checks passed: scoped lifecycle, concurrent one-report reservation, private media, held retry denial and idempotence.");
}

async function save(token, data) {
  const response = await fetch(`http://${functionsHost}/${project}/us-central1/saveAuthority`, {
    method: "POST",
    headers: {"content-type": "application/json", ...(token && {authorization: `Bearer ${token}`})},
    body: JSON.stringify({data}),
  });
  return {status: response.status, body: await response.json()};
}

async function verifyImports(admin, citizen, record) {
  const importRecord = {
    ...record, operation: "import", authorityId: "mbpp", isActive: false,
    routing: {...record.routing, coverageEvidence: [record.routing.verificationSource]},
  };
  const submit = (data = importRecord) => save(admin.token, data);
  const denied = await Promise.all([
    save(null, importRecord), save(citizen.token, importRecord),
    account("inactive", true, "inactive").then((user) => save(user.token, importRecord)),
    account("suspended", true, "suspended").then((user) => save(user.token, importRecord)),
    submit({...importRecord, isActive: true}), submit({...importRecord, routingRequired: true}),
    submit({...importRecord, authorityId: "sepang"}),
    submit({...importRecord, routing: {...importRecord.routing, coverageEvidence: ["http://example.org/"]}}),
    submit({...importRecord, routing: {...importRecord.routing, serviceCategoryIds: {water_supply: "sanitation"}}}),
  ]);
  assert.deepEqual(denied.map(({status}) => status), [401, 403, 403, 403, 400, 400, 400, 400, 400]);
  const privateRef = db.doc("authorities/mbpp");
  const publicRef = db.doc("publicAuthorities/mbpp");
  const auditRef = db.doc("adminLogs/authority_import_v1_mbpp");
  const infrastructure = db.doc("categories/infrastructure");
  await infrastructure.update({isActive: false});
  assert.equal((await submit()).status, 400);
  assert((await db.getAll(privateRef, publicRef, auditRef)).every((doc) => !doc.exists));
  await infrastructure.update({isActive: true});
  for (const partialRef of [privateRef, publicRef]) {
    await partialRef.set({sentinel: true});
    assert.equal((await submit()).body.error.status, "FAILED_PRECONDITION");
    assert.equal((await partialRef.get()).get("sentinel"), true);
    assert.equal((await auditRef.get()).exists, false);
    await partialRef.delete();
  }
  await auditRef.set({sentinel: true});
  assert.equal((await submit()).body.error.status, "ALREADY_EXISTS");
  assert.equal((await auditRef.get()).get("sentinel"), true);
  assert((await db.getAll(privateRef, publicRef)).every((doc) => !doc.exists));
  await auditRef.delete();

  const expectedResult = {authorityId: "mbpp", auditId: auditRef.id};
  const concurrent = await Promise.all([submit(), submit(), submit()]);
  for (const response of concurrent) assert.deepEqual(response.body.result, expectedResult, JSON.stringify(response.body));
  const before = await db.getAll(privateRef, publicRef, auditRef);
  assert.deepEqual((await submit({...importRecord, authorityName: ` ${record.authorityName} `})).body.result, expectedResult);
  assert.equal((await submit({...importRecord, authorityName: "Different name"})).body.error.status, "ALREADY_EXISTS");
  const after = await db.getAll(privateRef, publicRef, auditRef);
  for (const [index, doc] of after.entries()) assert(doc.updateTime.isEqual(before[index].updateTime));
  assert.equal(after[0].get("isActive"), false);
  assert.equal(after[1].get("isActive"), false);
  assert(after.slice(0, 2).every((doc) => doc.get("routingRequired") === undefined));
  assert.deepEqual(after[0].get("routing.coverageEvidence"), importRecord.routing.coverageEvidence);
  for (const field of ["complaintEmail", "contactPhone", "routing.verificationSource", "routing.lastVerified",
    "routing.coverageEvidence", "routing.emailVerificationStatus", "routing.hotline", "routing.complaintPortalUrl"]) {
    assert.equal(after[1].get(field), undefined);
  }
  const audits = db.collection("adminLogs").where("targetId", "==", "mbpp");
  assert.equal((await audits.get()).size, 1);
  await auditRef.update({importDigest: "fixture conflict"});
  assert.equal((await submit()).body.error.status, "ALREADY_EXISTS");
  assert.equal((await audits.get()).size, 1);
  const legacy = {...record, authorityId: "kdebwm"};
  assert.equal((await save(admin.token, legacy)).status, 200);
  assert.equal((await save(admin.token, {...legacy, isActive: false})).status, 200);
  assert.equal((await db.doc("publicAuthorities/kdebwm").get()).get("isActive"), false);
  assert.equal((await submit({...importRecord, authorityId: "kdebwm"})).body.error.status, "ALREADY_EXISTS");

  if (process.env.FYP_AUTHORITY_TEST_PLAN) {
    const plan = JSON.parse(readFileSync(process.env.FYP_AUTHORITY_TEST_PLAN, "utf8"));
    assert.equal(plan.records.length, 18);
    const kdebAudit = await db.collection("adminLogs").where("targetId", "==", "kdebwm").get();
    const cleanup = db.batch().delete(privateRef).delete(publicRef).delete(auditRef)
      .delete(db.doc("authorities/kdebwm")).delete(db.doc("publicAuthorities/kdebwm"));
    for (const doc of kdebAudit.docs) cleanup.delete(doc.ref);
    await cleanup.commit();
    for (const item of plan.records) {
      const payload = {...item.privateFields, operation: "import", authorityId: item.id};
      const response = await submit(payload);
      assert.equal(response.status, 200, `${item.id}: ${JSON.stringify(response.body)}`);
      const [privateDoc, publicDoc, log] = await db.getAll(db.doc(item.privatePath), db.doc(item.publicPath),
        db.doc(`adminLogs/${response.body.result.auditId}`));
      assert.deepEqual(privateDoc.data(), item.privateFields, item.privatePath);
      assert.deepEqual(publicDoc.data(), item.publicFields, item.publicPath);
      assert.equal(log.get("adminId"), admin.uid);
      assert.equal(log.get("actionType"), "save_authority");
      assert.equal((await db.collection("adminLogs").where("targetId", "==", item.id).get()).size, 1);
    }
    console.log("The exact 18-record import plan matched all emulator projections and audit entries.");
  }
  console.log("Import checks passed: authorization, atomic failure and recovery, partial pairs, concurrency, retries, collisions and privacy.");
}

async function main() {
  const admin = await account("admin", true);
  const citizen = await account("citizen", false);
  await db.doc("categories/infrastructure").set({categoryName: "Infrastructure", isActive: true});
  await db.doc("categories/sanitation").set({categoryName: "Sanitation", isActive: true});
  const privateRef = db.doc("authorities/sepang");
  const publicRef = db.doc("publicAuthorities/sepang");
  await privateRef.set({futurePrivateField: true, routing: {futurePrivateRouting: true}});
  await publicRef.set({futurePublicField: true, routing: {futurePublicRouting: true}});
  const record = {
    authorityId: "sepang", authorityName: "MPSepang local fixture", shortName: "MPS",
    state: "Selangor", jurisdiction: "Sepang", isActive: true,
    complaintEmail: "aduan@mpsepang.gov.my",
    routing: {
      organizationType: "municipal_council", role: "primary",
      serviceCategoryIds: {municipal_streetlight: "infrastructure"},
      coverage: [{stateCodes: ["selangor"], jurisdictionCode: "mps-sepang", status: "verified"}],
      emailVerificationStatus: "verified", verificationSource: "https://www.mpsepang.gov.my/jabatan-pengurusan/",
      lastVerified: "2026-12-23",
    },
  };
  assert.equal((await save(citizen.token, record)).status, 403);
  assert.equal((await save(admin.token, {...record, complaintEmail: ""})).status, 400);
  assert.equal((await save(admin.token, {...record, contactPhone: "1".repeat(41)})).status, 400);
  const accepted = await save(admin.token, record);
  assert.equal(accepted.status, 200, JSON.stringify(accepted.body));
  const [priv, pub] = (await db.getAll(privateRef, publicRef)).map((doc) => doc.data());
  assert.equal(priv.contactPhone, "");
  assert.equal(priv.complaintEmail, record.complaintEmail);
  assert.equal(priv.routing.verificationSource, record.routing.verificationSource);
  assert.equal(pub.complaintEmail, undefined);
  assert.equal(pub.routing.verificationSource, undefined);
  assert.equal(pub.routing.lastVerified, undefined);
  assert.equal(priv.futurePrivateField && priv.routing.futurePrivateRouting, true);
  assert.equal(pub.futurePublicField && pub.routing.futurePublicRouting, true);
  assert.equal(pub.routing.emailEligible, true);
  assert.deepEqual(pub.routing.serviceCategoryIds, record.routing.serviceCategoryIds);

  const api = `http://${dbHost}/v1/projects/${project}/databases/(default)/documents`;
  const headers = {authorization: `Bearer ${citizen.token}`};
  assert.equal((await fetch(`${api}/authorities/sepang`, {headers})).status, 403);
  assert.equal((await fetch(`${api}/publicAuthorities/sepang`, {headers})).status, 200);
  assert.equal((await fetch(`${api}/publicAuthorities/sepang`, {
    method: "PATCH", headers: {...headers, "content-type": "application/json"},
    body: JSON.stringify({fields: {isActive: {booleanValue: false}}}),
  })).status, 403);

  const legacy = {...record, routing: undefined};
  assert.equal((await save(admin.token, legacy)).status, 200);
  assert.equal((await publicRef.get()).get("routing.emailEligible"), true);
  assert.equal((await save(admin.token, {...legacy, complaintEmail: "other@example.test"})).status, 200);
  assert.equal((await publicRef.get()).get("routing.emailEligible"), false);
  assert.equal((await privateRef.get()).get("routing.emailVerificationStatus"), "pending");
  assert.equal((await save(admin.token, record)).status, 200);
  const audit = await db.collection("adminLogs").where("targetId", "==", "sepang").get();
  assert.equal(audit.size, 4);
  assert(audit.docs.every((doc) => doc.get("adminId") === admin.uid && doc.get("actionType") === "save_authority"));
  await verifyImports(admin, citizen, record);
  assert.equal((await db.collection("adminLogs").where("targetId", "==", "sepang").get()).size, 4);
  if (process.env.FYP_SEPANG_TEST_BASELINE || process.env.FYP_SEPANG_TEST_PLAN) await verifySepangPilot(admin, citizen);
  console.log("Authority emulator checks passed: optional phone, authorization, projection privacy, merge preservation, legacy edits, and audit records.");
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error.message);
  process.exit(1);
});
