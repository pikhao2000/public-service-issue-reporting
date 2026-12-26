const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const root = path.resolve(__dirname, "..");
const directory = require("../doc/phase9/authority_directory_draft.json");
const legacyRows = directory.authorities.filter((row) => !row.coverageLimitations);
const proposedRows = directory.authorities.filter((row) => row.coverageLimitations);

function plan(t, rows, modifySnapshot = () => {}) {
  const snapshot = { authorities: [], publicAuthorities: [] };
  for (const { id, authorityName, shortName, complaintEmail } of legacyRows) {
    const common = { id, authorityName, shortName, isActive: id === "sepang", routing: {} };
    snapshot.authorities.push({ ...common, complaintEmail });
    snapshot.publicAuthorities.push(common);
  }
  modifySnapshot(snapshot);
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "fyp-authority-plan-"));
  t.after(() => {
    fs.unlinkSync(path.join(temp, "directory.json"));
    fs.unlinkSync(path.join(temp, "snapshot.json"));
    fs.rmdirSync(temp);
  });
  const input = path.join(temp, "directory.json");
  const baseline = path.join(temp, "snapshot.json");
  fs.writeFileSync(input, JSON.stringify({ ...directory, authorities: rows }));
  fs.writeFileSync(baseline, JSON.stringify(snapshot));
  const result = spawnSync(process.execPath, [
    path.join(root, "doc/phase9/plan_authority_import.cjs"), input, baseline,
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
}

test("plans inactive pairs and private evidence without changing existing IDs", (t) => {
  const result = plan(t, directory.authorities);
  assert.deepEqual(result.actualFirestoreOperations, { reads: 0, writes: 0 });
  assert.ok(proposedRows.length > 0);
  assert.equal(result.counts.new, proposedRows.length);
  assert.equal(result.counts.existing_review_metadata, legacyRows.length);
  assert.equal(result.reports.find((row) => row.id === "sepang").status, "existing_review_metadata");
  assert.equal(result.hypothetical.newPairWrites, 2 * proposedRows.length);
  assert.equal(result.hypothetical.newAuditWritesIfOnePerAuthority, proposedRows.length);
  assert.equal(result.hypothetical.newImportTransactionReads,
    proposedRows.reduce((total, row) => total + 4 + row.categoryIds.length, 0));
  for (const report of result.reports.filter((row) => row.status === "new")) {
    const { private: privateRecord, public: publicRecord } = report.projections;
    assert.equal(privateRecord.isActive, false);
    assert.equal(publicRecord.isActive, false);
    assert.equal(publicRecord.routingRequired, undefined);
    assert.equal(privateRecord.routingAvailable, undefined);
    assert.ok(privateRecord.complaintEmail);
    assert.ok(privateRecord.routing.verificationSource);
    assert.ok(publicRecord.routing.coverage.every((area) => area.status === "partial"));
    assert.ok(!/complaintEmail|contactPhone|sourceUrl|verificationSource|coverageEvidence|lastVerified|coverageLimitations/.test(JSON.stringify(publicRecord)));
  }
});

test("rejects absent complaint evidence and inconsistent service mappings", (t) => {
  const [a, b] = proposedRows;
  const result = plan(t, [
    { ...a, complaintEmail: null },
    { ...b, categoryIds: ["sanitation"], serviceCodes: ["road_unknown"] },
  ]);
  assert.equal(result.counts.invalid, 2);
  assert.ok(result.reports[0].missing.includes("official email evidence"));
  assert.ok(result.reports[1].missing.includes("service or recipient metadata"));
  assert.ok(result.reports.every((row) => row.projections === null));
});

test("holds duplicate IDs, conflicting records and incomplete pairs", (t) => {
  const [candidate] = proposedRows;
  const sepang = legacyRows.find((row) => row.id === "sepang");
  const result = plan(t, [candidate, { ...candidate, authorityName: "Other council" }, sepang], (snapshot) => {
    snapshot.publicAuthorities = snapshot.publicAuthorities.filter((row) => row.id !== "sepang");
    snapshot.authorities.find((row) => row.id === "sepang").complaintEmail = "changed@example.test";
  });
  assert.deepEqual(result.duplicates.candidateIds, [candidate.id]);
  assert.equal(result.counts.conflict, 3);
  assert.ok(result.reports[2].conflicts.includes("directory pair incomplete"));
  assert.ok(result.reports[2].conflicts.includes("existing complaint email differs"));
  assert.ok(result.reports.every((row) => row.projections === null));
});
