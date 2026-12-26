const fs = require("node:fs");

const read = (file) => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
const [directoryPath, snapshotPath, ...extra] = process.argv.slice(2);
if (!directoryPath || !snapshotPath || extra.length) {
  throw new Error("Usage: node doc/phase9/plan_authority_import.cjs <directory.json> <local-snapshot.json>");
}
const directory = read(directoryPath);
const snapshot = read(snapshotPath);
if (!Array.isArray(snapshot.authorities) || !Array.isArray(snapshot.publicAuthorities)) {
  throw new Error("The snapshot must contain authorities and publicAuthorities arrays with document IDs.");
}

const normalize = (value) => String(value || "").normalize("NFKC").trim().toLowerCase().replace(/\s+/g, " ");
const idValid = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value)
  && !/^__.*__$/.test(value);
function urlValid(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch (_) {
    return false;
  }
}
function dateValid(value) {
  const date = new Date(value);
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
    && value <= new Date().toISOString().slice(0, 10);
}
function duplicate(list, key) {
  const seen = new Set();
  const duplicates = new Set();
  for (const row of list) {
    const value = key(row);
    if (!value) continue;
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}
const rows = directory.authorities;
const duplicates = {
  candidateIds: duplicate(rows, (row) => row.id),
  candidateNames: duplicate(rows, (row) => normalize(row.authorityName)),
  snapshotPrivateIds: duplicate(snapshot.authorities, (row) => row.id),
  snapshotPublicIds: duplicate(snapshot.publicAuthorities, (row) => row.id),
};
const reports = [];
const snapshotIds = new Set([...snapshot.authorities, ...snapshot.publicAuthorities].map((row) => row.id));
const candidateIds = new Set(rows.map((row) => row.id));
for (const row of rows) {
  const {id, authorityName, shortName, complaintEmail, contactPhone, coverage, serviceCategoryIds} = row;
  const existing = snapshot.authorities.find((record) => record.id === id);
  const existingPublic = snapshot.publicAuthorities.find((record) => record.id === id);
  const couldBeDuplicate = [...snapshot.authorities, ...snapshot.publicAuthorities].filter((record) =>
    record.id !== id && (normalize(record.authorityName) === normalize(authorityName)
      || (record.complaintEmail && normalize(record.complaintEmail) === normalize(complaintEmail))));
  const missing = [];
  if (!idValid(id) || !normalize(authorityName) || !normalize(shortName) || !idValid(row.organizationType)) {
    missing.push("organization identity");
  }
  if (row.emailVerificationStatus !== "verified" || typeof complaintEmail !== "string"
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(complaintEmail)
      || /(?:\.invalid|\.test|\.example|@example\.(?:com|net|org))$/i.test(complaintEmail)
      || !urlValid(row.sourceUrl) || !dateValid(row.lastVerified)) missing.push("official email evidence");
  if (!Array.isArray(coverage) || !coverage.length || coverage.some((area) =>
    !urlValid(area.sourceUrl) || !["verified", "partial"].includes(area.status)
    || !Array.isArray(area.stateCodes) || !area.stateCodes.length
    || area.stateCodes.some((state) => !directory.scopeStateCodes.includes(state))
    || [area.districtCode, area.jurisdictionCode].some((code) => code != null && !idValid(code)))) {
    missing.push("coverage evidence");
  }
  if (!serviceCategoryIds || !Object.keys(serviceCategoryIds).length
      || Object.entries(serviceCategoryIds).some(([service, category]) => !idValid(service) || !idValid(category))
      || !sameDistinctValues(row.serviceCodes, Object.keys(serviceCategoryIds))
      || !sameDistinctValues(row.categoryIds, [...new Set(Object.values(serviceCategoryIds))])
      || !["primary", "escalation"].includes(row.role)
      || (serviceCategoryIds.internet && !idValid(row.providerCode))) missing.push("service or recipient metadata");
  const conflicts = [];
  if (!!existing !== !!existingPublic) conflicts.push("directory pair incomplete");
  if (couldBeDuplicate.length) conflicts.push("matching name or email under another ID");
  if (duplicates.candidateIds.includes(id) || duplicates.candidateNames.includes(normalize(authorityName))
      || duplicates.snapshotPrivateIds.includes(id) || duplicates.snapshotPublicIds.includes(id)) {
    conflicts.push("duplicate ID or name");
  }
  if (normalize(shortName) === "mpsepang" && id !== "sepang") conflicts.push("MPSepang must use sepang");
  for (const record of [existing, existingPublic].filter(Boolean)) {
    for (const key of ["authorityName", "shortName"]) {
      if (normalize(record[key]) !== normalize(row[key])) conflicts.push(`existing ${key} differs`);
    }
  }
  if (existing && normalize(existing.complaintEmail) !== normalize(complaintEmail)) conflicts.push("existing complaint email differs");
  const status = missing.length ? "invalid" : conflicts.length ? "conflict"
    : !existing ? "new" : !existing.routing || !existingPublic.routing ? "enrichment_requires_approval"
      : "existing_review_metadata";
  const routing = {
    organizationType: row.organizationType, role: row.role, providerCode: row.providerCode ?? null,
    categoryIds: row.categoryIds, serviceCodes: row.serviceCodes, serviceCategoryIds,
    coverage: Array.isArray(coverage) ? coverage.map(({sourceUrl, ...area}) => area) : [],
    emailEligible: missing.length === 0,
  };
  const state = row.state ?? "Peninsular Malaysia (see coverage)";
  const base = {authorityName, shortName, state, jurisdiction: row.jurisdiction ?? state, isActive: false};
  reports.push({
    id, status, missing, conflicts: [...new Set(conflicts)],
    duplicateSnapshotIds: [...new Set(couldBeDuplicate.map((record) => record.id))],
    projections: missing.length || conflicts.length ? null : {
      private: {...base, complaintEmail, contactPhone: contactPhone ?? "", routing: {
        ...routing, emailVerificationStatus: row.emailVerificationStatus,
        verificationSource: row.sourceUrl, lastVerified: row.lastVerified,
        hotline: row.hotline, website: row.website, complaintPortalUrl: row.complaintPortalUrl,
        coverageEvidence: coverage.map((area) => area.sourceUrl),
      }},
      public: {...base, routing},
    },
  });
}
const count = (status) => reports.filter((row) => row.status === status).length;
function sameDistinctValues(values, expected) {
  return Array.isArray(values) && values.length === expected.length
    && new Set(values).size === expected.length && expected.every((value) => values.includes(value));
}
console.log(JSON.stringify({
  dryRun: true,
  actualFirestoreOperations: {reads: 0, writes: 0},
  hypothetical: {
    fullSnapshotDocumentReads: snapshot.authorities.length + snapshot.publicAuthorities.length,
    candidatePairPreconditionReads: candidateIds.size * 2,
    // An initial import reads the Admin profile, both projections, the audit and each category.
    newImportTransactionReads: reports.reduce((total, report) =>
      report.status === "new" ? total + 4 + report.projections.public.routing.categoryIds.length : total, 0),
    newPairWrites: count("new") * 2,
    newAuditWritesIfOnePerAuthority: count("new"),
    enrichmentPairWritesIfSeparatelyApproved: count("enrichment_requires_approval") * 2,
  },
  duplicates,
  untouchedSnapshotIds: [...snapshotIds].filter((id) => !candidateIds.has(id)),
  counts: Object.fromEntries(["new", "enrichment_requires_approval", "existing_review_metadata", "conflict", "invalid"]
    .map((status) => [status, count(status)])),
  reports,
}, null, 2));
