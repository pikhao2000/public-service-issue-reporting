const { createHash } = require("node:crypto");

const code = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value)
  && !/^__.*__$/.test(value);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function authorityFingerprint({ authorityName, isActive, complaintEmail, routing }) {
  return createHash("sha256")
    .update(JSON.stringify(canonical({ authorityName, isActive, complaintEmail, routing })))
    .digest("hex");
}

function parseBoundary(value) {
  if (typeof value !== "string" || value.length > 20_000) return null;
  let geometry;
  try {
    geometry = JSON.parse(value);
  } catch (_) {
    return null;
  }
  const rings = geometry?.coordinates;
  if (geometry?.type !== "Polygon" || !Array.isArray(rings) || !rings.length) return null;
  let count = 0;
  for (const ring of rings) {
    if (!Array.isArray(ring) || ring.length < 4 || (count += ring.length) > 512 ||
        ring.some((pair) => !Array.isArray(pair) || pair.length !== 2
          || !pair.every(Number.isFinite) || Math.abs(pair[0]) > 180 || Math.abs(pair[1]) > 90)) {
      return null;
    }
    const [firstX, firstY] = ring[0];
    const [lastX, lastY] = ring.at(-1);
    if (firstX !== lastX || firstY !== lastY || new Set(ring.slice(0, -1).map(String)).size < 3) return null;
  }
  return rings;
}

// Return null at an edge. Shared boundaries must never select an authority by default.
function inRing(ring, x, y) {
  let inside = false;
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = ring[i - 1];
    const [bx, by] = ring[i];
    const cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
    if (Math.abs(cross) <= 1e-12 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx)
        && y >= Math.min(ay, by) && y <= Math.max(ay, by)) return null;
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
  }
  return inside;
}

function containsPin(rings, location) {
  if (!location) return false;
  const { longitude, latitude } = location;
  return inRing(rings[0], longitude, latitude) === true
    && rings.slice(1).every((ring) => inRing(ring, longitude, latitude) === false);
}

function readApprovals(config, states) {
  if (!code(config.revision) || !Array.isArray(config.approvals)
      || !config.approvals.length || config.approvals.length > 19) return null;
  const approvals = new Map();
  for (const item of config.approvals) {
    if (!item || !code(item.authorityId) || approvals.has(item.authorityId) || !states.has(item.stateCode)
        || [item.districtCode, item.jurisdictionCode].some((value) => value != null && !code(value))
        || !Array.isArray(item.serviceCodes) || !item.serviceCodes.length || item.serviceCodes.length > 24
        || !item.serviceCodes.every(code) || new Set(item.serviceCodes).size !== item.serviceCodes.length
        || typeof item.boundarySource !== "string" || !/^https:\/\/[^\s/]+/.test(item.boundarySource)
        || typeof item.authorityFingerprint !== "string" || !/^[a-f0-9]{64}$/.test(item.authorityFingerprint)) return null;
    const rings = parseBoundary(item.boundary);
    if (!rings) return null;
    approvals.set(item.authorityId, { ...item, rings });
  }
  return approvals;
}

function matchesApprovedScope(approval, area) {
  return area?.status === "verified" && Array.isArray(area.stateCodes)
    && area.stateCodes.includes(approval.stateCode)
    && (area.districtCode ?? null) === (approval.districtCode ?? null)
    && (area.jurisdictionCode ?? null) === (approval.jurisdictionCode ?? null);
}

module.exports = { authorityFingerprint, containsPin, readApprovals, matchesApprovedScope };
