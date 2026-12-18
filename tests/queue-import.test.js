import test from "node:test";
import assert from "node:assert/strict";
import { mergeImportedQueue, normalizeImportedQueueItem, queueRecordTimestamp } from "../lib/admin/queue-import.js";
function item(overrides = {}) {
  return { id:"run-12345", instruction:"Daily briefing", completedDepartments:99, decision:"PUBLISH_NOW", savedAt:"2026-12-18T08:00:00.000Z",
    payload:{buland:{instruction:"Research"},executionSummary:{publication:"ENABLED",editorialStatus:"VERIFIED"},departmentTeams:{}}, ...overrides };
}
test("normalizes imported records and always keeps publication disabled",()=>{
 const safe=normalizeImportedQueueItem(item());
 assert.equal(safe.completedDepartments,26); assert.equal(safe.decision,"PENDING_ADMIN_REVIEW");
 assert.equal(safe.payload.executionSummary.publication,"DISABLED");
 assert.equal(safe.payload.executionSummary.editorialStatus,"PENDING_ADMIN_APPROVAL");
});
test("rejects malformed IDs, arrays and malformed newsroom payloads",()=>{
 assert.equal(normalizeImportedQueueItem(item({id:"../escape"})),null);
 assert.equal(normalizeImportedQueueItem(item({payload:[]})),null);
 assert.equal(normalizeImportedQueueItem(item({payload:{buland:{},executionSummary:{},departmentTeams:[]}})),null);
 assert.equal(normalizeImportedQueueItem(item({payload:{buland:[],executionSummary:{},departmentTeams:{}}})),null);
});
test("rejects oversized imported records",()=>assert.equal(normalizeImportedQueueItem(item({instruction:"x".repeat(3_000_001)})),null));
test("merges by ID, keeps the newest decision and caps the queue",()=>{
 const older=item(); const newer=item({savedAt:"2026-12-18T09:00:00.000Z",decision:"REVISION_REQUIRED"});
 const merged=mergeImportedQueue([older],[newer,item({id:"run-67890"})],2);
 assert.equal(merged.length,2); assert.equal(merged.find(x=>x.id==="run-12345").decision,"REVISION_REQUIRED");
});

test("server record timestamp wins over an older imported backup", () => {
  const remote = item({ savedAt: "2026-12-18T10:00:00.000Z", decision: "REVISION_REQUIRED" });
  const backup = item({ savedAt: "2026-12-18T08:00:00.000Z", decision: "PENDING_ADMIN_REVIEW" });
  const merged = mergeImportedQueue([remote], [backup]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].decision, "REVISION_REQUIRED");
  assert.ok(queueRecordTimestamp(merged[0]) > queueRecordTimestamp(backup));
});
