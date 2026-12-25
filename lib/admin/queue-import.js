const MAX_ITEM_CHARS = 3_000_000;
const ALLOWED_DECISIONS = new Set(["PENDING_ADMIN_REVIEW","APPROVED_BY_ADMIN — NOT PUBLISHED","REVISION_REQUIRED"]);
function isPlainObject(value) { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
export function normalizeImportedQueueItem(item, now = new Date().toISOString()) {
  if (!isPlainObject(item) || !/^run-[A-Za-z0-9_-]{1,100}$/.test(item.id || "")) return null;
  const payload = item.payload;
  if (!isPlainObject(payload) || !isPlainObject(payload.buland) || !isPlainObject(payload.executionSummary) || !isPlainObject(payload.departmentTeams)) return null;
  let serialized;
  try { serialized = JSON.stringify(item); if (serialized.length > MAX_ITEM_CHARS) return null; } catch { return null; }
  const safe = JSON.parse(serialized);
  safe.payload.executionSummary.publication = "DISABLED";
  safe.payload.executionSummary.editorialStatus = "PENDING_ADMIN_APPROVAL";
  safe.instruction = String(safe.instruction || "").slice(0, 2000);
  safe.completedDepartments = Math.max(0, Math.min(26, Number(safe.completedDepartments) || 0));
  safe.savedAt = typeof safe.savedAt === "string" ? safe.savedAt.slice(0, 64) : now;
  if (!ALLOWED_DECISIONS.has(safe.decision)) safe.decision = "PENDING_ADMIN_REVIEW";
  return safe;
}
export function queueRecordTimestamp(item) { return Math.max(Date.parse(item?.savedAt || "") || 0, Date.parse(item?.decisionAt || "") || 0); }
export function mergeImportedQueue(existingItems, importedItems, limit = 20) {
  const merged = new Map();
  for (const item of [...(Array.isArray(existingItems) ? existingItems : []), ...(Array.isArray(importedItems) ? importedItems : [])]) {
    if (!isPlainObject(item) || typeof item.id !== "string") continue;
    const previous = merged.get(item.id);
    if (!previous || queueRecordTimestamp(item) > queueRecordTimestamp(previous)) merged.set(item.id, item);
  }
  return [...merged.values()].sort((a, b) => queueRecordTimestamp(b) - queueRecordTimestamp(a)).slice(0, Math.max(0, limit));
}
