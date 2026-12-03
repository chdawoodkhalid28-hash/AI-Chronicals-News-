import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/health.js";
import { createAdminSession } from "../lib/admin-auth.js";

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
  process.env.ADMIN_PASSWORD = "diagnostics-test-password";
  process.env.SUPABASE_URL = "https://diagnostics-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "server-only-test-key";
  process.env.NEWS_PUBLISHING_ENABLED = "false";
});

test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("database diagnostics require Admin authentication and do not query Supabase anonymously", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected database request"); };
  const res = responseRecorder();
  await handler({ method: "GET", query: { database: "check" }, headers: {} }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(calls, 0);
});

test("database diagnostics perform read-only checks against all eight newsroom tables", async () => {
  const tables = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    tables.push(parsed.pathname.split("/").pop());
    assert.equal(options.method || "GET", "GET");
    assert.equal(parsed.searchParams.get("limit"), "0");
    assert.equal(parsed.searchParams.get("select"), "*");
    assert.equal(options.headers.apikey, "server-only-test-key");
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({
    method: "GET",
    query: { database: "check" },
    headers: { authorization: "Bearer diagnostics-test-password" }
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.mode, "read-only");
  assert.equal(res.body.checks.length, 8);
  assert.equal(res.body.checks.every(item => item.ok), true);
  assert.deepEqual([...tables].sort(), [
    "approval_queue", "department_knowledge", "department_outputs", "editorial_events",
    "media_assets", "news_articles", "news_sources", "news_verification_checks"
  ]);
  assert.equal(JSON.stringify(res.body).includes("server-only-test-key"), false);
});

test("database diagnostics report unavailable tables without exposing database errors", async () => {
  globalThis.fetch = async url => {
    const table = new URL(String(url)).pathname.split("/").pop();
    if (table === "department_knowledge") {
      return new Response(JSON.stringify({ message: "sensitive database detail" }), {
        status: 404,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({
    method: "GET",
    query: { database: "check" },
    headers: { authorization: "Bearer diagnostics-test-password" }
  }, res);

  assert.equal(res.statusCode, 503);
  assert.equal(res.body.ok, false);
  const failed = res.body.checks.find(item => item.table === "department_knowledge");
  assert.deepEqual(failed, { table: "department_knowledge", ok: false, statusCode: 404 });
  assert.equal(JSON.stringify(res.body).includes("sensitive database detail"), false);
});


test("public news feed stays empty and does not query the database while publishing is frozen", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("database must not be queried while publication is paused"); };
  const res = responseRecorder();
  await handler({ method: "GET", query: { news: "published" }, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual(res.body.items, []);
  assert.equal(res.body.publication, "PAUSED");
  assert.equal(calls, 0);
  assert.equal(res.headers["Cache-Control"], "no-store");
});


test("health status reports website publishing as paused unless explicitly enabled", async () => {
  const res = responseRecorder();
  await handler({ method: "GET", query: {}, headers: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.websitePublishingEnabled, false);
  assert.equal(res.body.publishing, "website-publishing-paused-final-admin-yes-required-video-disabled");
});


test("database diagnostics accept a valid site-wide Admin session cookie", async () => {
  const tables = [];
  const session = createAdminSession();
  globalThis.fetch = async url => {
    tables.push(new URL(String(url)).pathname.split("/").pop());
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({
    method: "GET",
    query: { database: "check" },
    headers: { cookie: "acn_admin_access=" + session.token }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(tables.length, 8);
});

test("database diagnostics reject tampered Admin session cookies without querying Supabase", async () => {
  let calls = 0;
  const session = createAdminSession();
  const tampered = session.token.slice(0, -1) + (session.token.endsWith("a") ? "b" : "a");
  globalThis.fetch = async () => { calls++; return new Response("[]", { status: 200 }); };
  const res = responseRecorder();
  await handler({
    method: "GET",
    query: { database: "check" },
    headers: { cookie: "acn_admin_access=" + tampered }
  }, res);
  assert.equal(res.statusCode, 401);
  assert.equal(calls, 0);
});
