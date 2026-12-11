import test from "node:test";
import assert from "node:assert/strict";
import { hasMediaStorageConfig } from "../lib/media-storage-config.js";

test("accepts canonical Supabase credentials", () => {
  assert.equal(hasMediaStorageConfig({
    BLOB_READ_WRITE_TOKEN: "blob",
    SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY1: "secret"
  }), true);
});

test("accepts ACN-prefixed Supabase credentials", () => {
  assert.equal(hasMediaStorageConfig({
    BLOB_READ_WRITE_TOKEN: "blob",
    ACN_SUPABASE_URL: "https://example.supabase.co",
    ACN_SUPABASE_SERVICE_ROLE_KEY: "secret"
  }), true);
});

test("rejects incomplete storage configuration", () => {
  assert.equal(hasMediaStorageConfig({ BLOB_READ_WRITE_TOKEN: "blob" }), false);
  assert.equal(hasMediaStorageConfig({
    BLOB_READ_WRITE_TOKEN: "blob",
    ACN_SUPABASE_URL: "https://example.supabase.co"
  }), false);
  assert.equal(hasMediaStorageConfig({
    ACN_SUPABASE_URL: "https://example.supabase.co",
    ACN_SUPABASE_SERVICE_ROLE_KEY: "secret"
  }), false);
});
