import test from "node:test";
import assert from "node:assert/strict";
import { isSafeHttpsUrl } from "../lib/url-validation.js";

test("accepts normal HTTPS source URLs", () => {
  assert.equal(isSafeHttpsUrl("https://example.com/news?id=1"), true);
  assert.equal(isSafeHttpsUrl("HTTPS://example.com/path"), true);
});

test("rejects malformed, non-HTTPS, credential-bearing and whitespace URLs", () => {
  for (const value of [
    "http://example.com",
    "https://",
    "https:///example.com",
    "https://user:pass@example.com/news",
    "https://example.com\\\\@evil.test/path",
    " https://example.com/news",
    "https://example.com\\n/path"
  ]) assert.equal(isSafeHttpsUrl(value), false, value);
});
