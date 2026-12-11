import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/cron/run.js";
import { readFile } from "node:fs/promises";

const TEST_SECRET = "a".repeat(40);

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

async function withEnv(values, run) {
  const previous = {};
  for (const [key, value] of Object.entries(values)) {
    previous[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  try { await run(); }
  finally {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
}

test("rejects unsupported methods and advertises allowed methods", async () => {
  const res = createResponse();
  await handler({ method: "PUT", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET, POST");
});

test("rejects missing or invalid cron bearer token", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const res = createResponse();
    await handler({ method: "POST", headers: {}, body: {} }, res);
    assert.equal(res.statusCode, 401);
  });
});

test("does not accept a request when scheduler database credentials are missing", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined }, async () => {
    const res = createResponse();
    await handler({ method: "POST", headers: { authorization: "Bearer " + TEST_SECRET }, body: { job: "newsroom", scheduled_at: "2026-12-05T00:00:00Z" } }, res);
    assert.equal(res.statusCode, 503);
  });
});

test("cron API accepts ACN-prefixed Supabase settings used by deployment configuration", async () => {
  await withEnv({
    CRON_SECRET: TEST_SECRET,
    SUPABASE_URL: undefined,
    SUPABASE_SERVICE_ROLE_KEY: undefined,
    SUPABASE_SERVICE_ROLE_KEY1: undefined,
    ACN_SUPABASE_URL: "https://db.example",
    ACN_SUPABASE_SERVICE_ROLE_KEY: "sb_secret_acn_test"
  }, async () => {
    const originalFetch = globalThis.fetch;
    let request;
    globalThis.fetch = async (url, options) => {
      request = { url: String(url), options };
      return new Response(JSON.stringify([{ id: "run-acn" }]), { status: 201 });
    };
    try {
      const res = createResponse();
      await handler({
        method: "POST",
        headers: { authorization: "Bearer " + TEST_SECRET },
        body: { job: "newsroom", scheduled_at: "2026-12-11T00:00:00Z" }
      }, res);
      assert.equal(res.statusCode, 202);
      assert.equal(res.body.runId, "run-acn");
      assert.equal(request.options.headers.apikey, "sb_secret_acn_test");
      assert.equal(Object.hasOwn(request.options.headers, "Authorization"), false);
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("rejects jobs outside the allow-list without contacting the database", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("fetch must not be called"); };
    try {
      const res = createResponse();
      await handler({ method: "POST", headers: { authorization: "Bearer " + TEST_SECRET }, body: { job: "publish-everything", scheduled_at: "2026-12-05T00:00:00Z" } }, res);
      assert.equal(res.statusCode, 400);
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("rejects invalid scheduled_at timestamps", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("fetch must not be called"); };
    try {
      const res = createResponse();
      await handler({ method: "POST", headers: { authorization: "Bearer " + TEST_SECRET }, body: { job: "newsroom", scheduled_at: "December 5, 2026" } }, res);
      assert.equal(res.statusCode, 400);
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("rejects impossible calendar dates before contacting Supabase", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("fetch must not be called"); };
    try {
      for (const scheduled_at of ["2026-02-29T00:00:00Z", "2026-04-31T12:00:00+05:00", "2026-13-01T00:00:00Z"]) {
        const res = createResponse();
        await handler({ method: "POST", headers: { authorization: "Bearer " + TEST_SECRET }, body: { job: "newsroom", scheduled_at } }, res);
        assert.equal(res.statusCode, 400, scheduled_at);
      }
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("queues a newsroom job with idempotency and admin-publishing guard", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "https://db.example/", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    let request;
    globalThis.fetch = async (url, options) => {
      request = { url, options };
      return new Response(JSON.stringify([{ id: "run-123" }]), { status: 201, headers: { "Content-Type": "application/json" } });
    };
    try {
      const res = createResponse();
      await handler({ method: "POST", headers: { authorization: "Bearer " + TEST_SECRET }, body: { job: "newsroom", scheduled_at: "2026-12-05T00:00:00Z" } }, res);
      assert.equal(res.statusCode, 202);
      assert.equal(res.body.runId, "run-123");
      assert.equal(res.body.publishing, "disabled_pending_admin_approval");
      assert.match(request.url, /automation_runs$/);
      const payload = JSON.parse(request.options.body);
      assert.equal(payload.status, "queued");
      assert.equal(payload.job_name, "newsroom");
      assert.equal(payload.metadata.publishing, "disabled_pending_admin_approval");
      assert.match(payload.idempotency_key, /^[a-f0-9]{64}$/);
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("returns monitoring history on authenticated GET", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify([{ id: "run-1", status: "queued" }]), { status: 200 });
    try {
      const res = createResponse();
      await handler({ method: "GET", headers: { authorization: "Bearer " + TEST_SECRET } }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.count, 1);
      assert.equal(res.body.runs[0].id, "run-1");
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("returns a safe error when Supabase rejects queue insertion", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => new Response(JSON.stringify({ code: "42501" }), { status: 403 });
    try {
      const res = createResponse();
      await handler({ method: "POST", headers: { authorization: "Bearer " + TEST_SECRET }, body: { job: "engineering", scheduled_at: "2026-12-05T00:00:00Z" } }, res);
      assert.equal(res.statusCode, 502);
      assert.equal(res.body.error, "Could not queue scheduled job");
      assert.equal(JSON.stringify(res.body).includes("42501"), false);
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("executes a queued engineering job with an atomic claim and records the result", async () => {
  await withEnv({
    CRON_SECRET: TEST_SECRET,
    SUPABASE_URL: "https://db.example",
    SUPABASE_SERVICE_ROLE_KEY: "service"
  }, async () => {
    const originalFetch = globalThis.fetch;
    const requests = [];
    globalThis.fetch = async (url, options = {}) => {
      requests.push({ url: String(url), options });
      if (options.method === "POST") {
        return new Response(JSON.stringify([{
          id: "run-exec",
          job_name: "engineering",
          status: "queued",
          idempotency_key: "a".repeat(64)
        }]), { status: 201 });
      }
      if (options.method === "PATCH" && String(url).includes("status=eq.queued")) {
        return new Response(JSON.stringify([{ id: "run-exec", status: "running" }]), { status: 200 });
      }
      if (options.method === "PATCH") {
        const payload = JSON.parse(options.body);
        assert.equal(payload.status, "succeeded");
        assert.equal(payload.metadata.publishing, "disabled_pending_admin_approval");
        return new Response(JSON.stringify([{ id: "run-exec", status: "succeeded" }]), { status: 200 });
      }
      if (String(url).includes("/rest/v1/") && String(url).includes("?select=*&limit=0")) {
        return new Response("[]", { status: 200 });
      }
      throw new Error("Unexpected scheduler request: " + url);
    };
    try {
      const res = createResponse();
      await handler({
        method: "POST",
        headers: { authorization: "Bearer " + TEST_SECRET },
        body: { job: "engineering", scheduled_at: "2026-12-05T00:00:00Z", execute: true }
      }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.executed, true);
      assert.equal(res.body.status, "succeeded");
      assert.equal(res.body.publishing, "disabled_pending_admin_approval");
      assert.ok(requests.some(item => item.options.method === "PATCH" && item.url.includes("status=eq.queued")));
      assert.equal(requests.filter(item => item.url.includes("?select=*&limit=0")).length, 9);
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("does not execute an unclaimed duplicate scheduler run twice", async () => {
  await withEnv({
    CRON_SECRET: TEST_SECRET,
    SUPABASE_URL: "https://db.example",
    SUPABASE_SERVICE_ROLE_KEY: "service"
  }, async () => {
    const originalFetch = globalThis.fetch;
    let executionProbeCalls = 0;
    globalThis.fetch = async (url, options = {}) => {
      if (options.method === "POST") {
        return new Response(JSON.stringify([{
          id: "run-duplicate",
          job_name: "engineering",
          status: "queued",
          idempotency_key: "b".repeat(64)
        }]), { status: 201 });
      }
      if (options.method === "PATCH" && String(url).includes("status=eq.queued")) return new Response("[]", { status: 200 });
      if (String(url).includes("idempotency_key=eq.")) {
        return new Response(JSON.stringify([{ id: "run-duplicate", job_name: "engineering", status: "running", idempotency_key: "b".repeat(64) }]), { status: 200 });
      }
      if (String(url).includes("?select=*&limit=0")) executionProbeCalls++;
      throw new Error("Unexpected request: " + url);
    };
    try {
      const res = createResponse();
      await handler({
        method: "POST",
        headers: { authorization: "Bearer " + TEST_SECRET },
        body: { job: "engineering", scheduled_at: "2026-12-05T00:00:00Z", execute: true }
      }, res);
      assert.equal(res.statusCode, 200);
      assert.equal(res.body.duplicate, true);
      assert.equal(res.body.status, "running");
      assert.equal(executionProbeCalls, 0);
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("rejects a weak cron secret before accessing Supabase", async () => {
  await withEnv({ CRON_SECRET: "too-short", SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("database must not be contacted"); };
    try {
      const res = createResponse();
      await handler({ method: "GET", headers: { authorization: "Bearer too-short" } }, res);
      assert.equal(res.statusCode, 503);
      assert.equal(res.body.error, "Cron authentication is not configured");
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("rejects non-HTTPS scheduler database URLs", async () => {
  await withEnv({ CRON_SECRET: TEST_SECRET, SUPABASE_URL: "http://db.example", SUPABASE_SERVICE_ROLE_KEY: "service" }, async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("database must not be contacted"); };
    try {
      const res = createResponse();
      await handler({ method: "GET", headers: { authorization: "Bearer " + TEST_SECRET } }, res);
      assert.equal(res.statusCode, 503);
      assert.equal(res.body.error, "Scheduler database is not configured");
    } finally { globalThis.fetch = originalFetch; }
  });
});

test("accepts ACN_CRON_SECRET on the database scheduler route for backward compatibility", async () => {
  await withEnv({ CRON_SECRET: undefined, ACN_CRON_SECRET: TEST_SECRET, SUPABASE_URL: undefined, SUPABASE_SERVICE_ROLE_KEY: undefined }, async () => {
    const res = createResponse();
    await handler({ method: "POST", headers: { authorization: "Bearer " + TEST_SECRET }, body: { job: "newsroom", scheduled_at: "2026-12-05T00:00:00Z" } }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.error, "Scheduler database is not configured");
  });
});

test("Vercel routing does not shadow the database-backed cron API with the legacy health handler", async () => {
  const config = JSON.parse(await readFile(new URL("../vercel.json", import.meta.url), "utf8"));
  const rewrites = Array.isArray(config.rewrites) ? config.rewrites : [];
  assert.equal(rewrites.some(rule => rule.source === "/api/cron/run" || rule.source === "/api/cron/run.js"), false);
});
