import test from "node:test";
import assert from "node:assert/strict";
import handler, { createGraphicsHandler } from "../api/admin/graphics.js";
import { adminSessionHeaders } from "./admin-session-fixture.js";

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    sent: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
    send(value) { this.sent = value; return this; }
  };
}

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("private graphics library rejects unauthenticated reads before database access", async () => {
  process.env.ADMIN_PASSWORD = "graphics-test-password";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("database must not be called"); };
  const res = responseRecorder();

  await handler({ method: "GET", headers: {}, query: {} }, res);

  assert.equal(res.statusCode, 401);
  assert.equal(calls, 0);
});

test("private graphics library returns metadata without public Blob URLs", async () => {
  process.env.ADMIN_PASSWORD = "graphics-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-db-key";
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /\/rest\/v1\/media_assets\?/);
    assert.equal(options.method || "GET", "GET");
    return new Response(JSON.stringify([{
      id: "123e4567-e89b-12d3-a456-426614174000",
      media_type: "image",
      alt_text: "Synthetic graphic",
      rights_status: "pending_review",
      created_at: "2026-11-19T00:00:00Z"
    }]), { status: 200, headers: { "Content-Type": "application/json" } });
  };
  const res = responseRecorder();

  await handler({
    method: "GET",
    headers: adminSessionHeaders("graphics-test-password"),
    query: {}
  }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.storage, "private");
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].rights_status, "pending_review");
  assert.equal("url" in res.body.items[0], false);
});

test("graphics generation refuses to incur image-generation cost if private storage is missing", async () => {
  process.env.ADMIN_PASSWORD = "graphics-test-password";
  process.env.OPENAI_API_KEY = "test-openai-key";
  process.env.BLOB_READ_WRITE_TOKEN = "";
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-db-key";
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("image generation must not run"); };
  const res = responseRecorder();

  await handler({
    method: "POST",
    headers: adminSessionHeaders("graphics-test-password"),
    body: { prompt: "A sufficiently long synthetic graphics prompt", director: "Buland", assignedDesk: "Politics & Government", storyBeat: "Politics & Government" }
  }, res);

  assert.equal(res.statusCode, 503);
  assert.equal(calls, 0);
});


test("private graphics library reads bytes through the private Blob path", async () => {
  process.env.ADMIN_PASSWORD = "graphics-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-db-key";
  const calls = [];
  const privateBytes = new Uint8Array([137, 80, 78, 71]);
  const readHandler = createGraphicsHandler({
    findMediaAsset: async id => {
      calls.push(["database", id]);
      return [{ id, blob_pathname: "newsroom-graphics/test.png", media_type: "image", rights_status: "pending_review" }];
    },
    getPrivateBlob: async (pathname, options) => {
      calls.push(["blob", pathname, options]);
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(privateBytes);
          controller.close();
        }
      });
      return { statusCode: 200, stream };
    }
  });
  const res = responseRecorder();

  await readHandler({
    method: "GET",
    headers: adminSessionHeaders("graphics-test-password"),
    query: { id: "123e4567-e89b-12d3-a456-426614174000" }
  }, res);

  assert.equal(res.statusCode, 200);
  assert.deepEqual([...res.sent], [...privateBytes]);
  assert.equal(res.headers["Content-Type"], "image/png");
  assert.equal(res.headers["Cache-Control"], "private, no-store");
  assert.equal(calls[0][0], "database");
  assert.equal(calls[1][0], "blob");
  assert.deepEqual(calls[1][2], { access: "private", useCache: false });
});

test("graphics generation uses local SVG TemplateFlyers by default without a paid image API", async () => {
  process.env.ADMIN_PASSWORD = "graphics-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-db-key";
  delete process.env.OPENAI_API_KEY;
  delete process.env.ALLOW_PAID_GRAPHICS_API;
  let saved;
  let externalCalls = 0;
  globalThis.fetch = async () => { externalCalls++; throw new Error("paid image API must not be called"); };
  const localHandler = createGraphicsHandler({
    saveTemplate: async input => {
      saved = input;
      return { id: "22222222-2222-4222-8222-222222222222", mediaType: "image", rightsStatus: input.rightsStatus };
    }
  });
  const res = responseRecorder();
  await localHandler({
    method: "POST",
    headers: adminSessionHeaders("graphics-test-password"),
    body: {
      prompt: "Create a polished editorial graphic for a verified politics update",
      headline: "Verified politics update",
      altText: "Editorial politics update graphic",
      director: "Buland",
      assignedDesk: "Politics & Government",
      storyBeat: "Politics & Government"
    }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.generation, "local-template-svg");
  assert.equal(res.body.mimeType, "image/svg+xml");
  assert.match(Buffer.from(res.body.imageData, "base64").toString("utf8"), /LOWER THIRD/);
  assert.match(Buffer.from(res.body.imageData, "base64").toString("utf8"), /NEWS TICKER/);
  assert.equal(saved.mimeType, "image/svg+xml");
  assert.equal(saved.aiGenerated, true);
  assert.equal(saved.rightsStatus, "pending_review");
  assert.equal(externalCalls, 0);
});

test("local SVG TemplateFlyer output passes the real media upload validator and is persisted privately", async () => {
  process.env.ADMIN_PASSWORD = "graphics-test-password";
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob-token";
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-db-key";
  delete process.env.OPENAI_API_KEY;
  delete process.env.ALLOW_PAID_GRAPHICS_API;
  let uploaded;
  let inserted;
  let externalCalls = 0;
  globalThis.fetch = async () => { externalCalls++; throw new Error("external image API must not be called"); };
  const localHandler = createGraphicsHandler({
    storage: {
      upload: async (path, bytes, options) => {
        uploaded = { path, bytes, options };
        return { pathname: path };
      },
      insert: async record => {
        inserted = record;
        return { id: "33333333-3333-4333-8333-333333333333" };
      },
      remove: async () => {}
    }
  });
  const res = responseRecorder();
  await localHandler({
    method: "POST",
    headers: adminSessionHeaders("graphics-test-password"),
    body: {
      prompt: "Create a polished editorial graphic for a verified politics update",
      headline: "Verified politics update",
      altText: "Editorial politics update graphic",
      director: "Buland",
      assignedDesk: "Politics & Government",
      storyBeat: "Politics & Government"
    }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.mimeType, "image/svg+xml");
  assert.equal(uploaded.options.contentType, "image/svg+xml");
  assert.equal(inserted.media_type, "image");
  assert.equal(inserted.ai_generated, true);
  assert.equal(inserted.rights_status, "pending_review");
  assert.match(uploaded.bytes.toString("utf8"), /LOWER THIRD/);
  assert.equal(externalCalls, 0);
});
