import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/admin/access.js";

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("admin access creates a site-wide HttpOnly session cookie", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const res = responseRecorder();
  await handler({ method: "POST", headers: { authorization: "Bearer test-admin-password" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.match(res.headers["set-cookie"], /Path=\//);
  assert.match(res.headers["set-cookie"], /HttpOnly/);
  assert.match(res.headers["set-cookie"], /Secure/);
  assert.match(res.headers["set-cookie"], /SameSite=Strict/);
  assert.doesNotMatch(res.headers["set-cookie"], /Path=\/connectors\.html/);
});

test("admin access restores a valid session after page refresh", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  const login = responseRecorder();
  await handler({ method: "POST", headers: { authorization: "Bearer test-admin-password" } }, login);
  const cookie = login.headers["set-cookie"].split(";")[0];
  const status = responseRecorder();
  await handler({ method: "GET", headers: { cookie } }, status);
  assert.equal(status.statusCode, 200);
  assert.deepEqual(status.body, { ok: true, role: "ADMIN", session: "active" });
});

test("admin access rejects forged, expired and malformed sessions", async () => {
  process.env.ADMIN_PASSWORD = "test-admin-password";
  for (const cookie of [
    "acn_admin_access=1234567890123.invalid",
    "acn_admin_access=not-a-session",
    "acn_admin_access=9999999999999.invalid"
  ]) {
    const res = responseRecorder();
    await handler({ method: "GET", headers: { cookie } }, res);
    assert.equal(res.statusCode, 401);
    assert.equal(res.body.ok, false);
  }
});

test("admin access logout expires the site-wide session cookie", async () => {
  const res = responseRecorder();
  await handler({ method: "DELETE", headers: {} }, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.headers["set-cookie"], /Path=\//);
  assert.match(res.headers["set-cookie"], /Max-Age=0/);
});
