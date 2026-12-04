import test from "node:test";
import assert from "node:assert/strict";
import { saveUploadedMedia } from "../lib/media-upload.js";

const originalEnv = { ...process.env };
const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);

function configure() {
  process.env.BLOB_READ_WRITE_TOKEN = "test-blob";
  process.env.SUPABASE_URL = "https://test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-service";
}

test.afterEach(() => { process.env = { ...originalEnv }; });

test("upload accepts a valid HTTPS source URL", async () => {
  configure();
  let saved;
  await saveUploadedMedia({
    data: png.toString("base64"),
    mimeType: "image/png",
    sourceUrl: "https://example.com/photo"
  }, {
    upload: async path => ({ pathname: path }),
    insert: async record => { saved = record; return [{ id: "asset-1" }]; }
  });
  assert.equal(saved.source_url, "https://example.com/photo");
});

test("upload rejects malformed and credential-bearing source URLs before storage", async () => {
  configure();
  let uploads = 0;
  for (const sourceUrl of [
    "https://",
    "https:///example.com",
    "https://user:password@example.com/photo",
    "http://example.com/photo"
  ]) {
    await assert.rejects(
      () => saveUploadedMedia({ data: png.toString("base64"), mimeType: "image/png", sourceUrl }, {
        upload: async () => { uploads++; },
        insert: async () => [{ id: "asset-1" }]
      }),
      /valid HTTPS URL/
    );
  }
  assert.equal(uploads, 0);
});
