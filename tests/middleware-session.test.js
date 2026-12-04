import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import middleware from "../middleware.js";

const originalPassword = process.env.ADMIN_PASSWORD;

function requestWithCookie(token) {
  return {
    url: "https://example.vercel.app/connectors.html",
    cookies: { get: name => name === "acn_admin_access" ? { value: token } : undefined }
  };
}

test.afterEach(() => {
  if (originalPassword === undefined) delete process.env.ADMIN_PASSWORD;
  else process.env.ADMIN_PASSWORD = originalPassword;
});

test("middleware accepts a valid signed admin session", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expiresAt = String(Date.now() + 10 * 60 * 1000);
  const signature = createHmac("sha256", process.env.ADMIN_PASSWORD)
    .update(expiresAt)
    .digest("base64url");

  const result = await middleware(requestWithCookie(expiresAt + "." + signature));
  assert.equal(result, undefined);
});

test("middleware redirects for invalid and expired admin sessions", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expiredAt = String(Date.now() - 1000);
  const expiredSignature = createHmac("sha256", process.env.ADMIN_PASSWORD)
    .update(expiredAt)
    .digest("base64url");

  for (const token of [
    expiredAt + "." + expiredSignature,
    String(Date.now() + 10 * 60 * 1000) + ".invalid",
    "not-a-session"
  ]) {
    const result = await middleware(requestWithCookie(token));
    assert.equal(result.status, 302);
    assert.equal(result.headers.get("location"), "https://example.vercel.app/admin.html#assignmentPanel");
  }
});
