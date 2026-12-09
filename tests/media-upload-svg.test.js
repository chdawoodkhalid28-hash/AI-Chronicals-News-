import test from "node:test";
import assert from "node:assert/strict";
import { saveUploadedMedia } from "../lib/media-upload.js";

const originalEnv = {
  blob: process.env.BLOB_READ_WRITE_TOKEN,
  url: process.env.SUPABASE_URL,
  key: process.env.SUPABASE_SERVICE_ROLE_KEY
};

test("accepts safe SVG and stores it with image/svg+xml", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = "test";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80" viewBox="0 0 120 80"><defs><linearGradient id="g"><stop offset="0" stop-color="#123456"/><stop offset="1" stop-color="#abcdef"/></linearGradient></defs><rect width="120" height="80" fill="url(#g)"/><text x="8" y="40" font-size="12" fill="#ffffff">News &amp; Updates</text></svg>';
  let uploaded;
  const result = await saveUploadedMedia({ data: Buffer.from(svg).toString("base64"), mimeType: "image/svg+xml" }, {
    upload: async (path, bytes, options) => { uploaded = { path, bytes: bytes.toString("utf8"), options }; return { pathname: path }; },
    insert: async record => [{ id: "33333333-3333-4333-8333-333333333333", ...record }]
  });
  assert.equal(result.mimeType, "image/svg+xml");
  assert.match(uploaded.path, /\.svg$/);
  assert.match(uploaded.bytes, /<svg/);
  assert.equal(uploaded.options.contentType, "image/svg+xml");
});

test("rejects executable SVG content", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = "test";
  process.env.SUPABASE_URL = "https://example.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>';
  await assert.rejects(
    saveUploadedMedia({ data: Buffer.from(svg).toString("base64"), mimeType: "image/svg+xml" }, {
      upload: async () => { throw new Error("must not upload unsafe SVG"); }
    }),
    /File contents do not match/
  );
});

test.after(() => {
  if (originalEnv.blob === undefined) delete process.env.BLOB_READ_WRITE_TOKEN; else process.env.BLOB_READ_WRITE_TOKEN = originalEnv.blob;
  if (originalEnv.url === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = originalEnv.url;
  if (originalEnv.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = originalEnv.key;
});
