import test from "node:test";
import assert from "node:assert/strict";
import { createMediaHandler } from "../lib/media-handler.js";
import { adminSessionCookie } from "./admin-session-fixture.js";

const originalEnv = { ...process.env };
const ID = "123e4567-e89b-12d3-a456-426614174000";

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

function configure() {
  process.env.ADMIN_PASSWORD = "test-admin";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob";
  process.env.SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-service";
}

test.afterEach(() => { process.env = { ...originalEnv }; });

test("media metadata accepts valid HTTPS source URLs", async () => {
  configure();
  let saved;
  const handler = createMediaHandler({
    update: async (id, patch) => { saved = { id, patch }; return []; }
  });
  const res = response();

  await handler({
    method: "PATCH",
    headers: { cookie: adminSessionCookie("test-admin") },
    body: { id: ID, sourceUrl: "https://example.com/report?id=42" }
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(saved.id, ID);
  assert.equal(saved.patch.source_url, "https://example.com/report?id=42");
});

test("media metadata rejects HTTP, malformed and credential-bearing URLs", async () => {
  configure();
  let updates = 0;
  const handler = createMediaHandler({
    update: async () => { updates++; return []; }
  });

  for (const sourceUrl of [
    "http://example.com/report",
    "https://",
    "https:///example.com",
    "https://user:password@example.com/report"
  ]) {
    const res = response();
    await handler({
      method: "PATCH",
      headers: { cookie: adminSessionCookie("test-admin") },
      body: { id: ID, sourceUrl }
    }, res);
    assert.equal(res.statusCode, 400, sourceUrl);
  }

  assert.equal(updates, 0);
});
