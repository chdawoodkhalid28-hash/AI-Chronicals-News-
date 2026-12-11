import test from "node:test";
import assert from "node:assert/strict";
import { createAdminSessionToken, isAdminRequest } from "../lib/admin-session.js";

test("admin session rejects a password bearer without second factor", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  assert.equal(isAdminRequest({ headers: { authorization: "Bearer test-admin-password" } }), false);
});

test("admin session accepts a signed unexpired TOTP-era HttpOnly cookie", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expiresAt = Date.now() + 10 * 60 * 1000;
  const req = { headers: { cookie: "acn_admin_access=" + createAdminSessionToken(expiresAt, process.env.ADMIN_PASSWORD) } };
  assert.equal(isAdminRequest(req), true);
});

test("admin session rejects forged, expired and overlong cookie sessions", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const expired = Date.now() - 1000;
  const future = Date.now() + 60 * 60 * 1000;
  for (const token of [
    "1234567890123.invalid",
    createAdminSessionToken(expired, process.env.ADMIN_PASSWORD),
    createAdminSessionToken(future, process.env.ADMIN_PASSWORD),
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
