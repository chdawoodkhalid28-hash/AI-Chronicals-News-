import test from "node:test";
import assert from "node:assert/strict";
import { createQueueHandler } from "../api/admin/queue.js";
import { adminSessionHeaders } from "./admin-session-fixture.js";

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

function validItem() {
  return {
    id: "run-12345",
    instruction: "Daily news briefing",
    completedDepartments: 26,
    decision: "PENDING_ADMIN_REVIEW",
    payload: {
      buland: { instruction: "Research and prepare" },
      executionSummary: { publication: "ENABLED", editorialStatus: "VERIFIED" },
      departmentTeams: {}
    }
  };
}

function memoryQueue() {
  const records = new Map();
  const calls = [];
  const getBlob = async pathname => {
    calls.push(["get", pathname]);
    if (!records.has(pathname)) return null;
    const bytes = new TextEncoder().encode(records.get(pathname));
    return {
      statusCode: 200,
      stream: new ReadableStream({
        start(controller) {
          controller.enqueue(bytes);
          controller.close();
        }
      })
    };
  };
  const putBlob = async (pathname, body, options) => {
    calls.push(["put", pathname, options]);
    records.set(pathname, body);
    return { pathname };
  };
  const listBlobs = async options => {
    calls.push(["list", options]);
    return {
      blobs: [...records.keys()].filter(pathname => pathname.startsWith(options.prefix)).map(pathname => ({ pathname })),
      hasMore: false,
      cursor: null
    };
  };
  const deleteBlob = async (pathname, options) => {
    calls.push(["delete", pathname, options]);
    records.delete(pathname);
    return { pathname };
  };
  return { records, calls, handler: createQueueHandler({ getBlob, putBlob, listBlobs, deleteBlob }) };
}

const originalEnv = { ...process.env };
test.afterEach(() => { process.env = { ...originalEnv }; });

test("Approval Queue rejects unauthenticated requests before Blob access", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const memory = memoryQueue();
  const res = responseRecorder();
  await memory.handler({ method: "GET", headers: {}, query: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(memory.calls.length, 0);
});

test("Approval Queue fails closed when private Blob storage is not configured", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const memory = memoryQueue();
  const res = responseRecorder();
  await memory.handler({ method: "GET", headers: adminSessionHeaders("queue-test-password"), query: {} }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.error, "Private Blob storage is not configured");
  assert.equal(memory.calls.length, 0);
});

test("Approval Queue POST stores a sanitized private record and keeps publication disabled", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const memory = memoryQueue();
  const res = responseRecorder();
  await memory.handler({
    method: "POST",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { item: validItem() }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.item.payload.executionSummary.publication, "DISABLED");
  assert.equal(res.body.item.payload.executionSummary.editorialStatus, "PENDING_ADMIN_APPROVAL");
  assert.equal(res.body.publication, "DISABLED");
  assert.equal(memory.records.size, 1);
  assert.equal(memory.calls[0][0], "put");
  assert.equal(memory.calls[0][2].access, "private");
  assert.equal(memory.calls[0][2].allowOverwrite, true);
});

test("Approval Queue GET reads private records and skips corrupt JSON without failing the queue", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const memory = memoryQueue();
  memory.records.set("approval-queue/corrupt.json", "{not-json");
  const post = responseRecorder();
  await memory.handler({
    method: "POST",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { item: validItem() }
  }, post);
  const res = responseRecorder();
  await memory.handler({ method: "GET", headers: adminSessionHeaders("queue-test-password"), query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.count, 1);
  assert.equal(res.body.items[0].id, "run-12345");
  assert.equal(res.body.publication, "DISABLED");
});

test("Approval Queue PATCH updates only an allowed admin decision without enabling publication", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const memory = memoryQueue();
  const post = responseRecorder();
  await memory.handler({
    method: "POST",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { item: validItem() }
  }, post);
  const res = responseRecorder();
  await memory.handler({
    method: "PATCH",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { id: "run-12345", decision: "APPROVED_BY_ADMIN — NOT PUBLISHED" }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.item.decision, "APPROVED_BY_ADMIN — NOT PUBLISHED");
  assert.ok(res.body.item.decisionAt);
  assert.equal(res.body.item.payload.executionSummary.publication, "DISABLED");
  assert.equal(res.body.publication, "DISABLED");
});

test("Approval Queue PATCH rejects invalid decisions and missing records", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const memory = memoryQueue();
  const invalid = responseRecorder();
  await memory.handler({
    method: "PATCH",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { id: "run-12345", decision: "PUBLISH_NOW" }
  }, invalid);
  assert.equal(invalid.statusCode, 400);
  const missing = responseRecorder();
  await memory.handler({
    method: "PATCH",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { id: "run-12345", decision: "REVISION_REQUIRED" }
  }, missing);
  assert.equal(missing.statusCode, 404);
});

test("Approval Queue DELETE removes a private record and rejects unsafe IDs", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const memory = memoryQueue();
  const post = responseRecorder();
  await memory.handler({
    method: "POST",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { item: validItem() }
  }, post);
  const res = responseRecorder();
  await memory.handler({
    method: "DELETE",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { id: "run-12345" }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(memory.records.size, 0);
  assert.deepEqual(memory.calls.at(-1), ["delete", "approval-queue/run-12345.json", { access: "private" }]);
  const invalid = responseRecorder();
  await memory.handler({
    method: "DELETE",
    headers: adminSessionHeaders("queue-test-password"),
    query: {},
    body: { id: "../run-1" }
  }, invalid);
  assert.equal(invalid.statusCode, 400);
});

test("Approval Queue sanitizes storage errors and advertises supported methods", async () => {
  process.env.ADMIN_PASSWORD = "queue-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const failing = createQueueHandler({ listBlobs: async () => { throw new Error("private provider diagnostic"); } });
  const res = responseRecorder();
  await failing({ method: "GET", headers: adminSessionHeaders("queue-test-password"), query: {} }, res);
  assert.equal(res.statusCode, 500);
  assert.equal(res.body.error, "Approval queue operation failed");
  assert.equal(JSON.stringify(res.body).includes("private provider diagnostic"), false);
  const method = responseRecorder();
  const memory = memoryQueue();
  await memory.handler({ method: "OPTIONS", headers: adminSessionHeaders("queue-test-password"), query: {} }, method);
  assert.equal(method.statusCode, 405);
  assert.equal(method.headers.Allow, "GET, POST, PATCH, DELETE");
});
