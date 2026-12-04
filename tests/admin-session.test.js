import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { isAdminRequest } from "../lib/admin-session.js";

test("admin session accepts the configured bearer password", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  assert.equal(isAdminRequest({ headers: { authorization: "Bearer test-admin-password" } }), true);
});

test("admin session accepts a signed unexpired HttpOnly cookie", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expiresAt = String(Date.now() + 10 * 60 * 1000);
  const signature = createHmac("sha256", process.env.ADMIN_PASSWORD).update(expiresAt).digest("base64url");
  const req = { headers: { cookie: "acn_admin_access=" + expiresAt + "." + signature } };
  assert.equal(isAdminRequest(req), true);
});

test("admin session rejects forged, expired and overlong cookie sessions", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expired = String(Date.now() - 1000);
  const expiredSignature = createHmac("sha256", process.env.ADMIN_PASSWORD).update(expired).digest("base64url");
  const future = String(Date.now() + 60 * 60 * 1000);
  const futureSignature = createHmac("sha256", process.env.ADMIN_PASSWORD).update(future).digest("base64url");
  for (const token of [
    "1234567890123.invalid",
    expired + "." + expiredSignature,
    future + "." + futureSignature,
    "not-a-token"
  ]) {
    assert.equal(isAdminRequest({ headers: { cookie: "acn_admin_access=" + token } }), false);
  }
});

test("admin session fails closed when no password is configured", () => {
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMINPASSWORD;
  assert.equal(isAdminRequest({ headers: { authorization: "Bearer anything" } }), false);
});
