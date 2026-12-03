import test from "node:test";
import assert from "node:assert/strict";
import { publicBulandTask, validateBulandTaskRequest } from "../lib/buland-task-core.js";

test("accepts only the implemented health-check task type", () => {
  assert.deepEqual(validateBulandTaskRequest({ taskType: "database_health_check" }), {
    task_type: "database_health_check", payload: {}, max_attempts: 3
  });
  assert.equal(validateBulandTaskRequest({ taskType: "publish_news" }), null);
  assert.equal(validateBulandTaskRequest({ taskType: "department_package" }), null);
});

test("rejects malformed, oversized and invalid retry payloads", () => {
  assert.equal(validateBulandTaskRequest(null), null);
  assert.equal(validateBulandTaskRequest({ taskType: "database_health_check", payload: [] }), null);
  assert.equal(validateBulandTaskRequest({ taskType: "database_health_check", maxAttempts: 0 }), null);
  assert.equal(validateBulandTaskRequest({ taskType: "database_health_check", maxAttempts: 6 }), null);
  assert.equal(validateBulandTaskRequest({ taskType: "database_health_check", payload: { data: "x".repeat(9000) } }), null);
});

test("public task projection omits leases, worker identity and payload", () => {
  const safe = publicBulandTask({
    id: "id", task_type: "database_health_check", status: "queued", attempts: 0,
    max_attempts: 3, locked_by: "secret-worker", payload: { private: true }, locked_until: "later"
  });
  assert.equal(safe.status, "queued");
  assert.equal("locked_by" in safe, false);
  assert.equal("payload" in safe, false);
  assert.equal("locked_until" in safe, false);
});
