const assert = require("node:assert/strict");
const {randomUUID} = require("node:crypto");
const {createRequire} = require("node:module");
const path = require("node:path");

const project = "demo-fyp-routing";
assert.equal(process.env.FIREBASE_AUTH_EMULATOR_HOST, "127.0.0.1:19099");
assert.equal(process.env.FIRESTORE_EMULATOR_HOST, "127.0.0.1:18085");
const local = createRequire(path.join(process.env.FYP_ROUTING_EMULATOR_WORKSPACE, "functions-submission/package.json"));
local("firebase-admin/app").initializeApp({projectId: project});
const auth = local("firebase-admin/auth").getAuth();
const db = local("firebase-admin/firestore").getFirestore();

async function account(role = "citizen", accountStatus = "active") {
  const email = `${randomUUID()}@example.test`;
  const password = randomUUID();
  const {uid} = await auth.createUser({email, password});
  if (role === "admin") await auth.setCustomUserClaims(uid, {admin: true});
  await db.doc(`users/${uid}`).set({role, accountStatus});
  const response = await fetch("http://127.0.0.1:19099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake-api-key", {
    method: "POST", headers: {"content-type":"application/json"},
    body: JSON.stringify({email,password,returnSecureToken:true}),
  });
  assert.equal(response.status, 200);
  return {uid, token:(await response.json()).idToken};
}
async function submit(token, data) {
  const headers = {"content-type":"application/json"};
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`http://127.0.0.1:15001/${project}/us-central1/submitIssue`, {
    method:"POST", headers, body: JSON.stringify({data}),
  });
  return {status:response.status, body:await response.json()};
}
const fields = (object) => Object.fromEntries(Object.entries(object).map(([key,value]) =>
  [key, typeof value === "string" ? {stringValue:value}
    : typeof value === "boolean" ? {booleanValue:value}
      : value === null ? {nullValue:null} : {integerValue:String(value)}]));
const root = `projects/${project}/databases/(default)/documents`;
const firestore = `http://127.0.0.1:18085/v1/${root}`;
function write(path, data, timestamp, update = false) {
  const value = {update:{name:`${root}/${path}`,fields:fields(data)},
    updateTransforms:[{fieldPath:timestamp,setToServerValue:"REQUEST_TIME"}]};
  if (update) value.updateMask = {fieldPaths:Object.keys(data)};
  else value.currentDocument = {exists:false};
  return value;
}
function commit(user, writes) {
  return fetch(`${firestore}:commit`, {method:"POST",
    headers:{"content-type":"application/json",authorization:`Bearer ${user.token}`},
    body:JSON.stringify({writes}),
  });
}
async function main() {
  const [citizen, stranger, inactive, admin] = await Promise.all([
    account(), account(), account("citizen","inactive"), account("admin"),
  ]);
  for (const id of ["infrastructure","sanitation"]) {
    await db.doc(`categories/${id}`).set({isActive:true, categoryName:id});
  }
  const email = "aduan@mpsepang.gov.my";
  const directory = {isActive:true, authorityName:"Local Sepang fixture", complaintEmail:email};
  const routing = {
    emailEligible:true,emailVerificationStatus:"verified",
    verificationSource:"https://www.mpsepang.gov.my/jabatan-pengurusan/",lastVerified:"2026-12-23",
    role:"primary",serviceCategoryIds:{municipal_streetlight:"infrastructure"},
    coverage:[{stateCodes:["selangor"],districtCode:"sepang",jurisdictionCode:"mps-sepang",status:"verified"}],
  };
  const authority = db.doc("authorities/sepang");
  await authority.set({...directory,routing});
  await db.doc("authorities/legacy").set(directory);
  await db.doc("publicAuthorities/sepang").set({isActive:true,authorityName:directory.authorityName});
  const selection = {stateCode:"selangor",districtCode:"sepang",jurisdictionCode:"mps-sepang",
    serviceCode:"municipal_streetlight",providerCode:null,role:"primary"};
  const draft = {authorityId:"sepang",categoryId:"infrastructure",
    title:"Synthetic routed issue",description:"Local test only",address:"Test road",
    location:{latitude:2.92,longitude:101.65},routing:selection};

  const build = "phase9f-local-pilot";
  const pilot = db.doc("routingConfig/pilot");
  const config = {enabled:true,supportedBuilds:[build],citizenUids:[citizen.uid],
    stateCodes:["selangor"],authorityIds:["sepang","legacy"]};
  const readiness = (token, routingBuild = build) => submit(token,{action:"routingReadiness",routingBuild});
  assert.deepEqual((await readiness(citizen.token)).body.result.authorities,[]);
  await pilot.set(config);
  assert.deepEqual((await readiness(citizen.token,"old-build")).body.result.authorities,[]);
  assert.deepEqual((await readiness(stranger.token)).body.result.authorities,[]);
  assert.equal((await readiness(admin.token)).status,403);
  const ready = (await readiness(citizen.token)).body.result;
  assert.deepEqual(ready.authorities.map((row) => row.id),["sepang"]);
  assert.deepEqual(ready.categories,{infrastructure:"infrastructure"});
  assert.equal(ready.authorities[0].complaintEmail,undefined);
  assert.equal(ready.authorities[0].routing.verificationSource,undefined);
  const citizenHeaders = {authorization:`Bearer ${citizen.token}`};
  assert.equal((await fetch(`${firestore}/routingConfig/pilot`, {headers:citizenHeaders})).status,403);
  assert.equal((await commit(citizen,[write("routingConfig/pilot",{enabled:false},"updatedAt",true)])).status,403);
  const publicSepang = db.doc("publicAuthorities/sepang");
  await publicSepang.update({isActive:false});
  assert.equal((await fetch(`${firestore}/publicAuthorities/sepang`, {headers:citizenHeaders})).status,403);
  assert.deepEqual((await readiness(citizen.token)).body.result.authorities.map(({id}) => id),["sepang"]);
  await publicSepang.update({isActive:true});
  const profile = {update:{name:`${root}/users/${citizen.uid}`,fields:fields({displayName:"Local pilot citizen"})},
    updateMask:{fieldPaths:["displayName"]}};
  assert.equal((await commit(citizen,[profile])).status,200);
  assert.equal((await db.doc(`users/${citizen.uid}`).get()).get("displayName"),"Local pilot citizen");
  const pilotId = randomUUID();
  const pilotDraft = {...draft,routingBuild:build,requestId:pilotId};
  assert.equal((await submit(citizen.token,pilotDraft)).status,200);
  await pilot.update({enabled:false});
  assert.deepEqual((await readiness(citizen.token)).body.result.authorities,[]);
  const rejectedPilotId = randomUUID();
  assert.equal((await submit(citizen.token,{...pilotDraft,requestId:rejectedPilotId})).status,400);
  assert.equal((await db.doc(`issues/${rejectedPilotId}`).get()).exists,false);
  assert.equal((await submit(citizen.token,pilotDraft)).status,200);
  assert.equal((await db.doc(`issues/${pilotId}`).collection("emailLogs").get()).size,1);
  await pilot.update({enabled:true,stateCodes:["johor"]});
  assert.deepEqual((await readiness(citizen.token)).body.result.authorities,[]);
  await pilot.update({stateCodes:["selangor"]});
  await authority.update({isActive:false});
  assert.deepEqual((await readiness(citizen.token)).body.result.authorities,[]);
  await authority.update({isActive:true});

  async function rejected(expected, data, token = citizen.token) {
    const id = randomUUID();
    const result = await submit(token, {...draft,...data,requestId:id});
    assert.equal(result.status, expected, JSON.stringify(result.body));
    const ref = db.doc(`issues/${id}`);
    assert.equal((await ref.get()).exists,false);
    for (const name of ["statusLogs","emailLogs","attachments"]) {
      assert.equal((await ref.collection(name).get()).empty,true);
    }
  }
  await rejected(401, {}, "");
  await rejected(403, {}, inactive.token);
  await rejected(403, {}, admin.token);
  await rejected(400, {routing:null});
  await rejected(400, {routing:{...selection, emailEligible:true}});
  await rejected(400, {routing:{...selection, stateCode:"sabah"}});
  await rejected(400, {location:{latitude:999,longitude:101}});
  for (const change of [
    {categoryId:"sanitation"}, {authorityId:"legacy"},
    {routing:{...selection, serviceCode:"unknown"}},
    {routing:{...selection, role:"escalation"}},
    {routing:{...selection, stateCode:"putrajaya"}},
    {routing:{...selection, districtCode:"gombak"}},
    {routing:{...selection, jurisdictionCode:"ppj"}},
    {routing:{...selection, providerCode:"other"}},
  ]) await rejected(400, change);
  for (const change of [
    {isActive:false}, {complaintEmail:null}, {complaintEmail:"contact@example.test"},
    {routing:{...routing,emailEligible:false}},
    {routing:{...routing,coverage:[{...routing.coverage[0],status:"partial"}]}},
  ]) {
    await authority.set({...directory,routing,...change});
    await rejected(400,{});
  }
  await authority.set({...directory,routing,routingRequired:true});
  const noRouting = {...draft};
  delete noRouting.routing;
  const missing = await submit(citizen.token,{...noRouting,requestId:randomUUID()});
  assert.equal(missing.status,400);
  const legacyId = randomUUID();
  assert.equal((await submit(citizen.token,{...noRouting,authorityId:"legacy",requestId:legacyId})).status,200);
  assert.equal((await db.doc(`issues/${legacyId}`).get()).get("routing"),undefined);

  const requestId = randomUUID();
  const smokeDraft = {...draft,requestId,routingBuild:build,aiAssisted:true,recipientEmail:"ignored@example.test"};
  const success = await submit(citizen.token,smokeDraft);
  assert.equal(success.status,200,JSON.stringify(success.body));
  const ref = db.doc(`issues/${requestId}`);
  const original = await ref.get();
  for (const field of ["authorityId","categoryId","address","title","description"]) {
    assert.equal(original.get(field),draft[field],field);
  }
  assert.equal(original.get("location").latitude,draft.location.latitude);
  assert.equal(original.get("location").longitude,draft.location.longitude);
  assert.deepEqual(original.get("routing"),selection);
  assert.equal(original.get("aiAssisted"),true);
  assert.equal(original.get("status"),"pending");
  assert.equal(original.get("moderationStatus"),"pending_review");
  const queueRef = ref.collection("emailLogs").doc("attempt-1");
  const queued = await queueRef.get();
  assert.equal(queued.get("recipientEmail"),email);
  assert.equal(queued.get("deliveryStatus"),"queued");
  assert.equal(queued.get("sentAt"),null);
  assert.equal((await ref.collection("statusLogs").get()).size,1);
  assert.equal((await submit(stranger.token,{...draft,requestId})).status,409);
  assert.equal((await submit(citizen.token,{...draft,requestId,routing:{...selection,role:"escalation"}})).status,409);
  assert.equal((await submit(citizen.token,{...draft,requestId})).status,200);
  assert.equal((await ref.collection("emailLogs").get()).size,1);

  const direct = {userId:citizen.uid, authorityId:"sepang", authorityName:directory.authorityName,
    categoryId:"infrastructure",categoryName:"infrastructure",title:"Synthetic direct legacy fixture",
    description:"Local rules verification",address:"Test road",location:null,status:"pending",
    moderationStatus:"pending_review",aiAssisted:false,voteCount:0,commentCount:0};
  const legacyWrite = write(`issues/${randomUUID()}`,direct,"createdAt");
  legacyWrite.updateTransforms.push({fieldPath:"updatedAt",setToServerValue:"REQUEST_TIME"});
  const routedWrite = structuredClone(legacyWrite);
  routedWrite.update.fields.routing = {mapValue:{fields:fields(selection)}};
  assert.equal((await commit(citizen,[routedWrite])).status,403);
  assert.equal((await commit(citizen,[legacyWrite])).status,200);
  await db.doc("publicAuthorities/routing-only-fixture").set({isActive:false, authorityName:"Routing-only fixture"});
  const bypass = structuredClone(legacyWrite);
  bypass.update.name = `${root}/issues/${randomUUID()}`;
  bypass.update.fields.authorityId = {stringValue:"routing-only-fixture"};
  bypass.update.fields.authorityName = {stringValue:"Routing-only fixture"};
  assert.equal((await commit(citizen,[bypass])).status,403);
  if (process.env.FYP_TEST_ROUTING_RULES === "true") {
    const publicAuthority = db.doc("publicAuthorities/sepang");
    const nextLegacyWrite = () => {
      const candidate = structuredClone(legacyWrite);
      candidate.update.name = `${root}/issues/${randomUUID()}`;
      return candidate;
    };
    await publicAuthority.update({routingRequired:false});
    assert.equal((await commit(citizen,[nextLegacyWrite()])).status,200);
    await publicAuthority.update({routingRequired:true});
    assert.equal((await commit(citizen,[nextLegacyWrite()])).status,403);
    for (const [collection, value] of [["publicAuthorities",false],["authorities",false],
      ["publicAuthorities",true],["authorities",true]]) {
      const flagWrite = write(`${collection}/sepang`,{routingRequired:value},"updatedAt",true);
      assert.equal((await commit(citizen,[flagWrite])).status,403);
    }
    assert.equal((await submit(citizen.token,{...draft,requestId:randomUUID()})).status,200);
  }

  const object = `issueMedia/${requestId}/0`;
  const bucket = `${project}.appspot.com`;
  const storage = `http://127.0.0.1:19199/v0/b/${bucket}/o`;
  const tokenHeaders = (user) => ({authorization:`Firebase ${user.token}`});
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aLeQAAAAASUVORK5CYII=","base64");
  const upload = await fetch(`${storage}?name=${encodeURIComponent(object)}`, {method:"POST",
    headers:{...tokenHeaders(citizen),"content-type":"image/png","x-goog-upload-protocol":"raw"},
    body:bytes,
  });
  assert.equal(upload.status,200,await upload.text());
  let media;
  for (let attempt=0; attempt<25; attempt++) {
    media = await ref.collection("attachments").doc("0").get();
    if (media.exists) break;
    await new Promise((resolve) => setTimeout(resolve,400));
  }
  assert.equal(media.get("storagePath"),object);
  assert.equal(media.get("mediaType"),"image");
  assert.equal(media.get("fileSize"),bytes.length);
  const videoObject = `issueMedia/${requestId}/1`;
  // Storage/metadata fixture only; no video decoding is part of this test.
  const videoBytes = Buffer.from("00000018667479706d703432000000006d70343269736f6d", "hex");
  const uploadVideo = () => fetch(`${storage}?name=${encodeURIComponent(videoObject)}`, {
    method: "POST",
    headers: {...tokenHeaders(citizen), "content-type":"video/mp4", "x-goog-upload-protocol":"raw"},
    body: videoBytes,
  });
  const videoResponse = await uploadVideo();
  assert.equal(videoResponse.status, 200, await videoResponse.text());
  const videoRef = ref.collection("attachments").doc("1");
  let video;
  for (let attempt=0; attempt<25; attempt++) {
    video = await videoRef.get();
    if (video.exists) break;
    await new Promise((resolve) => setTimeout(resolve,400));
  }
  assert.equal(video.get("storagePath"), videoObject);
  assert.equal(video.get("mediaType"), "video");
  assert.equal(video.get("fileSize"), videoBytes.length);
  const access = (user) => fetch(`${storage}/${encodeURIComponent(object)}?alt=media`, {headers:tokenHeaders(user)});
  assert.equal((await access(citizen)).status,200);
  assert.equal((await access(admin)).status,200);
  assert.equal((await access(stranger)).status,403);
  for (const [user,status] of [[citizen,200],[admin,200],[stranger,403]]) {
    const metadata = await fetch(`${firestore}/issues/${requestId}/attachments/0`, {
      headers:{authorization:`Bearer ${user.token}`},
    });
    assert.equal(metadata.status,status);
  }
  await pilot.update({enabled:false});
  assert.equal((await submit(citizen.token,smokeDraft)).status,200);
  const duplicateUpload = await fetch(`${storage}?name=${encodeURIComponent(object)}`, {
    method:"POST", headers:{...tokenHeaders(citizen),"content-type":"image/png","x-goog-upload-protocol":"raw"},
    body:bytes,
  });
  assert.equal(duplicateUpload.status,403,await duplicateUpload.text());
  const duplicateVideoUpload = await uploadVideo();
  assert.equal(duplicateVideoUpload.status,403,await duplicateVideoUpload.text());
  assert((await ref.get()).updateTime.isEqual(original.updateTime));
  assert((await queueRef.get()).updateTime.isEqual(queued.updateTime));
  assert((await ref.collection("attachments").doc("0").get()).updateTime.isEqual(media.updateTime));
  assert((await videoRef.get()).updateTime.isEqual(video.updateTime));
  assert.equal((await ref.collection("emailLogs").get()).size,1);
  assert.equal((await ref.collection("attachments").get()).size,2);
  await pilot.update({enabled:true});
  const authHeader = {authorization:`Bearer ${stranger.token}`};
  assert.equal((await fetch(`${firestore}/issues/${requestId}`,{headers:authHeader})).status,403);
  async function feedIncludesReport() {
    const response = await fetch(`${firestore}:runQuery`, {
      method:"POST", headers:{...authHeader,"content-type":"application/json"},
      body:JSON.stringify({structuredQuery:{
        from:[{collectionId:"issues"}],
        where:{fieldFilter:{field:{fieldPath:"moderationStatus"},op:"IN",
          value:{arrayValue:{values:[{stringValue:"approved"},{stringValue:"visible"}]}}}},
      }}),
    });
    assert.equal(response.status,200);
    return (await response.json()).some((row) => row.document?.name === `${root}/issues/${requestId}`);
  }
  assert.equal(await feedIncludesReport(),false);
  async function moderate(previous, status, earlierVisibility, visibility) {
    const auditId = randomUUID();
    const logId = randomUUID();
    const base = `issues/${requestId}`;
    const response = await commit(admin,[
      write(base,{status,moderationStatus:visibility,statusUpdateId:logId,moderationLogId:auditId},"updatedAt",true),
      write(`${base}/statusLogs/${logId}`,{previousStatus:previous,newStatus:status,remarks:""},"updatedAt"),
      write(`${base}/privateStatusNotes/${logId}`,{internalNote:"",updatedBy:admin.uid},"createdAt"),
      write(`adminLogs/${logId}`,{adminId:admin.uid,actionType:"update_issue_status",targetType:"issue",
        targetId:requestId,statusUpdateId:logId,previousStatus:previous,newStatus:status},"createdAt"),
      write(`adminLogs/${auditId}`,{adminId:admin.uid,actionType:"moderate_issue",targetType:"issue",
        targetId:requestId,previousStatus:earlierVisibility,newStatus:visibility,
        reason:visibility === "removed" ? "Issue rejected" : ""},"createdAt"),
    ]);
    assert.equal(response.status,200,await response.text());
  }
  await moderate("pending","verified","pending_review","approved");
  assert.equal((await access(stranger)).status,200);
  assert.equal(await feedIncludesReport(),true);
  if (process.env.FYP_TEST_ROUTING_RULES === "true") {
    const voteWrite = write(`issues/${requestId}/votes/${stranger.uid}`,{userId:stranger.uid},"createdAt");
    const countWrite = {update:{name:`${root}/issues/${requestId}`,fields:fields({voteCount:1})},
      updateMask:{fieldPaths:["voteCount"]}};
    assert.equal((await commit(stranger,[voteWrite,countWrite])).status,200);
    assert.equal((await ref.get()).get("voteCount"),1);
  }
  assert.equal((await fetch(`${firestore}/issues/${requestId}`,{headers:authHeader})).status,200);
  await moderate("verified","rejected","approved","removed");
  assert.equal((await access(stranger)).status,403);
  assert.equal(await feedIncludesReport(),false);
  assert.equal((await fetch(`${firestore}/issues/${requestId}`,{headers:authHeader})).status,403);
  assert.deepEqual((await ref.get()).get("routing"),selection);

  await authority.set({...directory,routing:{
    ...routing,role:"escalation",providerCode:"demo-provider",
    serviceCategoryIds:{internet:"infrastructure"},
  }});
  await rejected(400,{routing:{...selection,role:"escalation",serviceCode:"internet"}});
  const escalation = await submit(citizen.token,{...draft,requestId:randomUUID(),
    routing:{...selection,role:"escalation",serviceCode:"internet",providerCode:"demo-provider"}});
  assert.equal(escalation.status,200,JSON.stringify(escalation.body));
  console.log("Submission emulator assertions passed: authorization, routing, provider and role, atomic rejection, legacy direct-write boundary, same-ID retry, trusted recipient, automatic attachment metadata, and audited visibility/access transitions.");
}
main().then(() => process.exit(0)).catch((error) => {
  console.error(error.message);
  process.exit(1);
});
