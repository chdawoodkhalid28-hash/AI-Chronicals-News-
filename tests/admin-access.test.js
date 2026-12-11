import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import handler from "../api/admin/access.js";
import { createAdminSessionToken, validAdminSession, isAdminRequest } from "../lib/admin-session.js";
import { createOtpCookie, parseOtpCookie } from "../lib/admin-email-otp.js";

function responseRecorder() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("email OTP challenge cookie is signed, time-limited, and tamper resistant", () => {
  const password = "test-admin-password", now = 1_800_000_000_000;
  const id = "a12b34cd-5678-4abc-9def-0123456789ab";
  const token = createOtpCookie(id, now + 300_000, password);
  assert.deepEqual(parseOtpCookie(token, password, now), { id, expiresAt: now + 300_000 });
  assert.equal(parseOtpCookie(token, "wrong-password", now), null);
  assert.equal(parseOtpCookie(token + "x", password, now), null);
  assert.equal(parseOtpCookie(token, password, now + 300_001), null);
});

test("admin session signatures expire and reject changed passwords", () => {
  const password = "test-admin-password", now = 1_800_000_000_000;
  const token = createAdminSessionToken(now + 1_000_000, password);
  assert.equal(validAdminSession(token, password, now), true);
  assert.equal(validAdminSession(token, "wrong", now), false);
  assert.equal(validAdminSession(token, password, now + 1_000_001), false);
  const legacy = String(now + 1_000_000) + "." + createHmac("sha256", password).update("acn-admin-totp-v1:" + String(now + 1_000_000)).digest("base64url");
  assert.equal(validAdminSession(legacy, password, now), false);
});

test("admin login refuses a password without a valid email OTP challenge", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const denied = responseRecorder();
  await handler({
    method: "POST",
    headers: { authorization: "Bearer test-admin-password", "x-forwarded-for": "email-otp-no-challenge" },
    body: { otp: "123456" }
  }, denied);
  assert.equal(denied.statusCode, 401);
  assert.equal(denied.headers["set-cookie"], undefined);
});

test("admin access reports email as second factor and preserves signed sessions", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const now = Date.now();
  const token = createAdminSessionToken(now + 60_000, process.env.ADMIN_PASSWORD);
  const status = responseRecorder();
  await handler({ method: "GET", headers: { cookie: "acn_admin_access=" + token } }, status);
  assert.equal(status.statusCode, 200);
  assert.deepEqual(status.body, { ok: true, role: "ADMIN", session: "active", secondFactor: "email" });
  const logout = responseRecorder();
  await handler({ method: "DELETE", headers: {} }, logout);
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers["set-cookie"][0], /Max-Age=0/);
  assert.equal(isAdminRequest({ headers: { cookie: "acn_admin_access=" + token } }), true);
});
