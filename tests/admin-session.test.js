import test from "node:test";
import assert from "node:assert/strict";
import { createAdminSessionToken, validAdminSession, isAdminRequest } from "../lib/admin-session.js";

 test("admin session rejects legacy bearer-password authentication", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  assert.equal(isAdminRequest({ headers: { authorization: "Bearer test-admin-password" } }), false);
});

test("admin session accepts a signed unexpired HttpOnly cookie", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const token = createAdminSessionToken(expiresAt, process.env.ADMIN_PASSWORD);
  const req = { headers: { cookie: "acn_admin_access=" + token } };
  assert.equal(validAdminSession(token, process.env.ADMIN_PASSWORD), true);
  assert.equal(isAdminRequest(req), true);
});

test("admin session rejects forged, expired and overlong cookie sessions", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expired = String(Date.now() - 1000);
  const future = String(Date.now() + 60 * 60 * 1000);
  for (const token of [
    "1234567890123.invalid",
    expired + ".invalid",
    future + ".invalid",
    "not-a-token"
  ]) {
    assert.equal(isAdminRequest({ headers: { cookie: "acn_admin_access=" + token } }), false);
  }
});

test("admin session fails closed when no password is configured", () => {
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMINPASSWORD;
  assert.equal(isAdminRequest({ headers: { cookie: "acn_admin_access=anything" } }), false);
});
