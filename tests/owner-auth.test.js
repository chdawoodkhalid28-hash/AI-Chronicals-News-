import test from "node:test";
import assert from "node:assert/strict";
import {
  generateTotp, verifyTotp, createOwnerStepUpToken,
  verifyOwnerStepUpToken, OWNER_STEP_UP_MS
} from "../lib/admin/owner-auth.js";
import { createAdminSessionToken } from "../lib/admin-session.js";
import ownerAuthorization from "../api/admin/access.js";

const originalEnv = { ...process.env };
const PASSWORD = "owner-test-password";
const SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

function responseRecorder() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}
function adminCookie() {
  const token = createAdminSessionToken(Date.now() + 10 * 60 * 1000, PASSWORD);
  return "acn_admin_access=" + token;
}
test.beforeEach(() => {
  process.env.ADMIN_PASSWORD = PASSWORD;
  process.env.ADMIN_TOTP_SECRET = SECRET;
});
test.afterEach(() => { process.env = { ...originalEnv }; });

test("TOTP validation rejects malformed codes and missing configuration", () => {
  assert.equal(verifyTotp("", "123456"), false);
  assert.equal(verifyTotp("invalid", "abc123"), false);
});

test("owner step-up token rejects absent, malformed and expired credentials", () => {
  assert.equal(verifyOwnerStepUpToken("", PASSWORD, SECRET), false);
  assert.equal(verifyOwnerStepUpToken("not-a-token", PASSWORD, SECRET), false);
  const expired = createOwnerStepUpToken(PASSWORD, SECRET, Date.now() - OWNER_STEP_UP_MS - 1000);
  assert.equal(verifyOwnerStepUpToken(expired, PASSWORD, SECRET), false);
});

test("owner authorization requires an authenticated Admin session and same-origin TOTP", async () => {
  const denied = responseRecorder();
  await ownerAuthorization({ method: "POST", headers: {}, query: { owner: "step-up" }, body: { code: generateTotp(SECRET) } }, denied);
  assert.equal(denied.statusCode, 401);

  const crossOrigin = responseRecorder();
  await ownerAuthorization({
    method: "POST",
    headers: { cookie: adminCookie(), host: "preview.example", origin: "https://attacker.example" },
    query: { owner: "step-up" }, body: { code: generateTotp(SECRET) }
  }, crossOrigin);
  assert.equal(crossOrigin.statusCode, 403);

  const success = responseRecorder();
  await ownerAuthorization({
    method: "POST",
    headers: { cookie: adminCookie(), host: "preview.example", origin: "https://preview.example" },
    query: { owner: "step-up" }, body: { code: generateTotp(SECRET) }
  }, success);
  assert.equal(success.statusCode, 200);
  assert.equal(success.body.role, "OWNER");
  assert.match(success.headers["Set-Cookie"], /HttpOnly/);
  assert.match(success.headers["Set-Cookie"], /Secure/);
  assert.match(success.headers["Set-Cookie"], /SameSite=Strict/);

  const ownerCookie = success.headers["Set-Cookie"].split(";")[0];
  const status = responseRecorder();
  await ownerAuthorization({
    method: "GET",
    headers: { cookie: adminCookie() + "; " + ownerCookie }, query: { owner: "step-up" }
  }, status);
  assert.equal(status.statusCode, 200);
  assert.equal(status.body.authorization, "active");
});
