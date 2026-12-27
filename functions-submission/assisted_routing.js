const {authorityFingerprint} = require("./general_routing");

const infrastructure = "infrastructure";
const municipal = {
  municipal_streetlight: infrastructure,
  municipal_road: infrastructure,
  public_facility: infrastructure,
};
const reviewedStates = ["selangor", "penang", "kedah"];
const scope = new Map([
  ["sepang", {states: ["selangor"], jurisdiction: "mps-sepang", services: municipal}],
  ["mbpp", {states: ["penang"], jurisdiction: "mbpp",
    services: {...municipal, waste: "sanitation", local_drainage: "sanitation"}}],
  ["tnb", {states: reviewedStates,
    services: {electricity_supply: infrastructure, tnb_streetlight: infrastructure}}],
  ["unifi", {states: reviewedStates, provider: "unifi", services: {internet: infrastructure}}],
  ["sada", {states: ["kedah"], services: {water_supply: infrastructure}}],
]);

function assistedApprovals(config) {
  const approvals = config?.authorityFingerprints;
  if (config?.enabled !== true || typeof config.revision !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(config.revision) || /^__.*__$/.test(config.revision) ||
      !approvals || typeof approvals !== "object" || Array.isArray(approvals)) return null;
  const entries = Object.entries(approvals);
  if (!entries.length || entries.some(([id, fingerprint]) =>
    !scope.has(id) || typeof fingerprint !== "string" || !/^[a-f0-9]{64}$/.test(fingerprint))) return null;
  return new Map(entries);
}

function assistedDirectoryEntry(record, approvedFingerprint) {
  const reviewed = scope.get(record.id);
  if (!record.exists || !reviewed || !approvedFingerprint || record.get("testOnly") === true ||
      authorityFingerprint(record.data()) !== approvedFingerprint) return null;
  const routing = record.get("routing");
  if (routing?.role !== "primary" || (routing.providerCode ?? null) !== (reviewed.provider ?? null)) return null;
  const coverage = (Array.isArray(routing.coverage) ? routing.coverage : [])
    .filter((area) => area?.status === "verified" && Array.isArray(area.stateCodes) &&
      (area.jurisdictionCode ?? null) === (reviewed.jurisdiction ?? null) &&
      (reviewed.jurisdiction || area.districtCode == null))
    .map((area) => ({
      status: "verified",
      stateCodes: reviewed.states.filter((state) => area.stateCodes.includes(state)),
      districtCode: area.districtCode ?? null,
      jurisdictionCode: area.jurisdictionCode ?? null,
    }))
    .filter((area) => area.stateCodes.length > 0);
  const pairs = Object.entries(reviewed.services).filter(([service, category]) =>
    routing.serviceCategoryIds?.[service] === category);
  return coverage.length && pairs.length ? {coverage, pairs} : null;
}

function matchesAssistedAudit(config, audit, action) {
  const approvals = assistedApprovals(config);
  const captured = audit.get("authorityFingerprints");
  return approvals && audit.get("actionType") === action &&
    audit.get("targetType") === "routingConfig" && audit.get("targetId") === "assisted" &&
    audit.get("revision") === config.revision && captured &&
    Object.keys(captured).length === approvals.size &&
    [...approvals].every(([id, fingerprint]) => captured[id] === fingerprint);
}

function restrictedAssistedMatches(config, audit, uid, build) {
  const expiry = config.expiresAt?.toMillis?.();
  const opened = audit.get("openedAt")?.toMillis?.();
  return matchesAssistedAudit(config, audit, "open_restricted_assisted_routing") &&
    typeof build === "string" && config.citizenUid === uid && config.build === build &&
    audit.get("citizenUid") === uid && audit.get("build") === build &&
    audit.get("expiresAt")?.toMillis?.() === expiry && opened <= Date.now() &&
    expiry > Date.now() && expiry - opened <= 20 * 60 * 1000;
}

function ordinaryAssistedMatches(config, audit, build) {
  const approved = config.supportedBuilds;
  const audited = audit.get("supportedBuilds");
  return config.access === "ordinary" && typeof build === "string" &&
    /^[A-Za-z0-9_-]{1,128}$/.test(build) && !/^__.*__$/.test(build) &&
    Array.isArray(approved) && approved.length === 1 && approved[0] === build &&
    Array.isArray(audited) && audited.length === 1 && audited[0] === build &&
    assistedApprovals(config)?.size === scope.size &&
    matchesAssistedAudit(config, audit, "activate_assisted_routing");
}

module.exports = {assistedApprovals, assistedDirectoryEntry, ordinaryAssistedMatches, restrictedAssistedMatches};
