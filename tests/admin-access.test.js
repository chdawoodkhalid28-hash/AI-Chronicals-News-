import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import handler from "../api/admin/access.js";
import { createAdminSessionToken, validAdminSession, verifyTotp, isAdminRequest } from "../lib/admin-session.js";

function responseRecorder() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}
function base32(buffer) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0, output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { output += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) output += alphabet[(value << (5 - bits)) & 31];
  return output;
}
function totp(secret, now) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0, value = 0; const bytes = [];
  for (const char of secret) {
    value = (value << 5) | alphabet.indexOf(char); bits += 5;
    if (bits >= 8) { bytes.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const digest = createHmac("sha1", Buffer.from(bytes)).update(counter).digest();
  const offset = digest[digest.length - 1] & 15;
  const n = (((digest[offset] & 127) << 24) | ((digest[offset+1]&255)<<16) | ((digest[offset+2]&255)<<8) | (digest[offset+3]&255)) % 1000000;
  return String(n).padStart(6, "0");
}

test("TOTP accepts current and adjacent time steps and rejects malformed codes", () => {
  const secret = base32(Buffer.from("01234567890123456789"));
  const now = 1_800_000_000_000;
  assert.equal(verifyTotp(secret, totp(secret, now), now), true);
  assert.equal(verifyTotp(secret, totp(secret, now - 30000), now), true);
  assert.equal(verifyTotp(secret, "12345", now), false);
  assert.equal(verifyTotp(secret, "abcdef", now), false);
  assert.equal(verifyTotp("not-a-valid-secret", "123456", now), false);
});

test("session signatures require TOTP-era signature domain and expire", () => {
  const password = "test-admin-password", now = 1_800_000_000_000;
  const token = createAdminSessionToken(now + 1_000_000, password);
  assert.equal(validAdminSession(token, password, now), true);
  assert.equal(validAdminSession(token, "wrong", now), false);
  assert.equal(validAdminSession(token, password, now + 1_000_001), false);
  const legacy = String(now + 1_000_000) + "." + createHmac("sha256", password).update(String(now + 1_000_000)).digest("base64url");
  assert.equal(validAdminSession(legacy, password, now), false);
});

test("admin login requires password and valid TOTP before issuing HttpOnly session", async () => {
  const now = Date.now();
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const secret = base32(Buffer.from("01234567890123456789"));
  process.env.ADMIN_TOTP_SECRET = secret;
  const denied = responseRecorder();
  await handler({ method: "POST", headers: { authorization: "Bearer test-admin-password", "x-forwarded-for": "test-otp-denied" }, body: { otp: "000000" } }, denied);
  assert.equal(denied.statusCode, 401);
  assert.equal(denied.headers["set-cookie"], undefined);

  const success = responseRecorder();
  await handler({ method: "POST", headers: { authorization: "Bearer test-admin-password", "x-forwarded-for": "test-otp-success" }, body: { otp: totp(secret, now) } }, success);
  assert.equal(success.statusCode, 200);
  assert.equal(success.body.secondFactor, "totp");
  assert.match(success.headers["set-cookie"], /HttpOnly/);
  assert.match(success.headers["set-cookie"], /Secure/);
  assert.match(success.headers["set-cookie"], /SameSite=Strict/);
  const cookie = success.headers["set-cookie"].split(";")[0];
  assert.equal(isAdminRequest({ headers: { cookie } }), true);
});

test("legacy password bearer alone no longer authenticates admin APIs", () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  assert.equal(isAdminRequest({ headers: { authorization: "Bearer test-admin-password" } }), false);
});

test("admin access restores and expires an authenticated session", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const now = Date.now();
  const token = createAdminSessionToken(now + 60_000, process.env.ADMIN_PASSWORD);
  const status = responseRecorder();
  await handler({ method: "GET", headers: { cookie: "acn_admin_access=" + token } }, status);
  assert.equal(status.statusCode, 200);
  assert.deepEqual(status.body, { ok: true, role: "ADMIN", session: "active", secondFactor: "totp" });
  const logout = responseRecorder();
  await handler({ method: "DELETE", headers: {} }, logout);
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers["set-cookie"], /Max-Age=0/);
});
