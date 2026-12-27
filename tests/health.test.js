import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/health.js";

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

test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("health endpoint reports configured capabilities without exposing secrets", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  const res = responseRecorder();
  await handler({ method: "GET", query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.capabilities.supabaseConfigured, true);
  assert.equal(JSON.stringify(res.body).includes("test-service-role"), false);
});

test("health recognizes ACN-prefixed Supabase settings", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.ACN_SUPABASE_URL = "https://example.supabase.co";
  process.env.ACN_SUPABASE_SERVICE_ROLE_KEY = "sb_secret_acn_test";
  const res = responseRecorder();
  await handler({ method: "GET", query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.capabilities.supabaseConfigured, true);
  assert.equal(JSON.stringify(res.body).includes("sb_secret_acn_test"), false);
});

test("health does not claim Blob queue persistence is verified from token presence alone", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  const res = responseRecorder();
  await handler({ method: "GET", query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.capabilities.approvalQueuePersistence, "private-vercel-blob-configured-unverified");
  assert.equal(JSON.stringify(res.body).includes("test-blob-token"), false);
});

test("health reports public release locked pending final user approval", async () => {
  const res = responseRecorder();
  await handler({ method: "GET", query: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.publishing, "admin-approved-verified-only");
});

test("public feed returns only published and admin-approved articles with source attribution", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  let callCount = 0;
  globalThis.fetch = async (url) => {
    callCount++;
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith("/news_articles")) {
      assert.equal(parsed.searchParams.get("publication_status"), "eq.published");
      assert.equal(parsed.searchParams.get("editorial_status"), "eq.approved_not_published");
      assert.equal(parsed.searchParams.has("or"), false);
      return new Response(JSON.stringify([{ id: "123e4567-e89b-12d3-a456-426614174000", headline: "Published headline" }]), { status: 200 });
    }
    return new Response(JSON.stringify([{ article_id: "123e4567-e89b-12d3-a456-426614174000", source_url: "https://source.example/story" }]), { status: 200 });
  };
  const res = responseRecorder();
  await handler({ method: "GET", query: { news: "published" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].sources.length, 1);
  assert.equal(res.body.publication, "WEBSITE_ENABLED_VIDEO_DISABLED");
  assert.match(res.headers["Cache-Control"], /s-maxage=30/);
  assert.equal(callCount, 2);
});

test("Supabase probe refuses to run when database credentials are missing", async () => {
  delete process.env.SUPABASE_URL;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "1" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, "not_configured");
});

test("Supabase probe confirms a read-only table query without returning records", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  let requestedUrl = "";
  globalThis.fetch = async (url, options) => {
    requestedUrl = String(url);
    assert.equal(options.method, "GET");
    assert.equal(options.headers.Authorization, "Bearer test-service-role");
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "1" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.status, "connected");
  assert.equal(res.body.probe, "read_only_select");
  assert.match(requestedUrl, /news_articles\?select=id&limit=1$/);
  assert.equal("records" in res.body, false);
});

test("Supabase probe reports an unapplied schema without leaking database details", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "relation does not exist" }), {
    status: 404,
    headers: { "Content-Type": "application/json" }
  });
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "1" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, "schema_not_ready");
  assert.equal(JSON.stringify(res.body).includes("relation does not exist"), false);
});

test("Supabase probe identifies rejected credentials by status only", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "secret provider detail" }), {
    status: 401,
    headers: { "Content-Type": "application/json" }
  });
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "1" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, "credentials_rejected");
  assert.equal(res.body.upstreamStatus, 401);
  assert.equal(JSON.stringify(res.body).includes("secret provider detail"), false);
});

test("Supabase probe classifies network failures without exposing provider errors", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  globalThis.fetch = async () => { throw new Error("private network diagnostic"); };
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "1" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, "network_error");
  assert.equal(JSON.stringify(res.body).includes("private network diagnostic"), false);
});

test("Supabase probe classifies invalid project URL configuration", async () => {
  process.env.SUPABASE_URL = "not-a-url";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "1" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, "invalid_configuration");
});

test("Supabase probe distinguishes an HTTP URL from a secure project URL", async () => {
  process.env.SUPABASE_URL = "http://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "1" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, "invalid_configuration");
  assert.equal(res.body.reasonCode, "SUPABASE_URL_HTTPS_REQUIRED");
});

test("Gemini health probe classifies empty candidate responses without exposing payloads", async () => {
  process.env.GEMINI_API_KEY = "test-gemini-key";
  globalThis.fetch = async () => new Response(JSON.stringify({
    candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [] } }]
  }), { status: 200, headers: { "Content-Type": "application/json" } });
  const res = responseRecorder();
  await handler({ method: "GET", query: { gemini: "1" } }, res);
  assert.equal(res.statusCode, 503);
  assert.equal(res.body.status, "empty_response");
  assert.equal(res.body.diagnostic.finishReason, "MAX_TOKENS");
  assert.equal(JSON.stringify(res.body).includes("test-gemini-key"), false);
});

test("Supabase all-table probe checks all nine newsroom and scheduler tables with read-only selects", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  const requested = [];
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(String(url));
    requested.push({
      table: parsed.pathname.split("/").pop(),
      method: options.method,
      query: parsed.search
    });
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "all" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.connectedTables, 9);
  assert.equal(res.body.totalTables, 9);
  assert.deepEqual([...new Set(requested.map(item => item.table))].sort(), [
    "approval_queue", "automation_runs", "department_knowledge", "department_outputs", "editorial_events",
    "media_assets", "news_articles", "news_sources", "news_verification_checks"
  ]);
  assert.ok(requested.every(item => item.method === "GET"));
  const mediaColumnProbes = requested
    .filter(item => item.table === "media_assets")
    .map(item => new URLSearchParams(item.query).get("select"))
    .filter(column => ["media_type", "source_credit", "ai_generated", "article_id", "deletion_pending", "blob_deleted_at"].includes(column));
  assert.deepEqual(mediaColumnProbes.sort(), ["ai_generated", "article_id", "blob_deleted_at", "deletion_pending", "media_type", "source_credit"]);
  assert.equal(res.body.mediaSchema.status, "ready");
  assert.deepEqual(res.body.mediaSchema.missingColumns, []);
  assert.equal(res.body.status, "all_tables_and_media_schema_ready");
});


test("Supabase all-table probe flags a missing media migration column", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith("/media_assets") &&
        ["source_credit", "ai_generated"].includes(parsed.searchParams.get("select"))) {
      return new Response(JSON.stringify({ message: "column media_assets.ai_generated does not exist" }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "all" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.connectedTables, 9);
  assert.equal(res.body.mediaSchema.status, "migration_required");
  assert.deepEqual(res.body.mediaSchema.missingColumns, ["source_credit", "ai_generated"]);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.status, "partial_schema_or_access");
  assert.equal(JSON.stringify(res.body).includes("does not exist"), false);
});

test("Supabase all-table probe flags missing retryable media deletion migration columns", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith("/media_assets") &&
        ["deletion_pending", "blob_deleted_at"].includes(parsed.searchParams.get("select"))) {
      return new Response(JSON.stringify({ message: "column required for retryable deletion does not exist" }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "all" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.connectedTables, 9);
  assert.equal(res.body.mediaSchema.status, "migration_required");
  assert.deepEqual(res.body.mediaSchema.missingColumns, ["deletion_pending", "blob_deleted_at"]);
  assert.equal(res.body.ok, false);
  assert.equal(JSON.stringify(res.body).includes("does not exist"), false);
});

test("Supabase all-table probe reports a missing automation_runs scheduler table", async () => {
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-role";
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    if (parsed.pathname.endsWith("/automation_runs")) {
      return new Response(JSON.stringify({ message: "relation automation_runs does not exist" }), {
        status: 404,
        headers: { "Content-Type": "application/json" }
      });
    }
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();
  await handler({ method: "GET", query: { supabase: "all" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.connectedTables, 8);
  assert.equal(res.body.totalTables, 9);
  assert.equal(res.body.ok, false);
  assert.equal(res.body.status, "partial_schema_or_access");
  assert.deepEqual(res.body.tables.find(item => item.table === "automation_runs"), {
    table: "automation_runs",
    status: "schema_not_ready",
    upstreamStatus: 404,
    reasonCode: "SUPABASE_HTTP_404"
  });
  assert.equal(JSON.stringify(res.body).includes("does not exist"), false);
});
