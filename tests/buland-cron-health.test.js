import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/cron/health.js";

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

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

test.beforeEach(() => {
  process.env.BULAND_CRON_SECRET = "cron-test-secret";
  process.env.SUPABASE_URL = "https://cron-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "server-only-cron-test-key";
});

test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("scheduled monitoring rejects missing or invalid bearer credentials", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected database access"); };
  const res = responseRecorder();
  await handler({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(calls, 0);
});

test("scheduled monitoring checks all eight tables read-only and never exposes secrets", async () => {
  const tables = [];
  globalThis.fetch = async url => {
    const parsed = new URL(String(url));
    tables.push(parsed.pathname.split("/").pop());
    assert.equal(parsed.searchParams.get("select"), "*");
    assert.equal(parsed.searchParams.get("limit"), "0");
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({
    method: "GET",
    headers: { authorization: "Bearer cron-test-secret" }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.controller, "Buland");
  assert.equal(res.body.checks.length, 8);
  assert.equal(res.body.checks.every(check => check.ok), true);
  assert.equal(res.body.publication, "FINAL_YES_REQUIRED");
  assert.equal(res.body.note.includes("does not create, verify, approve, or publish"), true);
  assert.equal(JSON.stringify(res.body).includes("server-only-cron-test-key"), false);
  assert.equal(JSON.stringify(res.body).includes("cron-test-secret"), false);
  assert.equal(tables.length, 8);
});

test("scheduled monitoring returns 503 and sanitized status when a table is unavailable", async () => {
  globalThis.fetch = async url => {
    const table = new URL(String(url)).pathname.split("/").pop();
    return table === "approval_queue"
      ? new Response(JSON.stringify({ message: "private database detail" }), { status: 401 })
      : new Response("[]", { status: 200 });
  };
  const res = responseRecorder();
  await handler({ method: "GET", headers: { authorization: "Bearer cron-test-secret" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.ok, false);
  assert.deepEqual(res.body.checks.find(x => x.table === "approval_queue"), {
    table: "approval_queue", ok: false, statusCode: 401
  });
  assert.equal(JSON.stringify(res.body).includes("private database detail"), false);
});

test("scheduled monitoring rejects non-GET requests", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("must not run"); };
  const res = responseRecorder();
  await handler({ method: "POST", headers: { authorization: "Bearer cron-test-secret" } }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET");
  assert.equal(calls, 0);
});
