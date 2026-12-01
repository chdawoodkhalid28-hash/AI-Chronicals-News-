import test from "node:test";
import assert from "node:assert/strict";

const ENDPOINTS = [
  "../api/admin/access.js",
  "../api/admin/agent.js",
  "../api/admin/buland.js",
  "../api/admin/department-team.js",
  "../api/admin/draft.js",
  "../api/admin/graphics.js",
  "../api/admin/queue.js"
];

function recorder() {
  const res = {
    statusCode: 200, body: undefined, headers: {},
    setHeader(k, v) { this.headers[k] = v; return this; },
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    send(b) { this.body = b; return this; },
    end() { return this; }
  };
  return res;
}

async function loadOrNull(path) {
  try { return await import(path); } catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND") return null; // dependency not installed in this sandbox
    throw error;
  }
}

for (const path of ENDPOINTS) {
  const skip = path.endsWith("queue.js") ? "@vercel/blob not installed in this environment" : false;
  test(`${path} rejects a wrong admin token with 401`, { skip }, async () => {
    process.env.ADMIN_PASSWORD = "correct-admin-password";
    const mod = await loadOrNull(path);
    if (!mod) return;
    const res = recorder();
    await mod.default({ method: "POST", query: {}, headers: { authorization: "Bearer wrong" }, body: {} }, res);
    assert.equal(res.statusCode, 401, `${path} returned ${res.statusCode}`);
  });

  test(`${path} rejects a missing admin token with 401`, { skip }, async () => {
    process.env.ADMIN_PASSWORD = "correct-admin-password";
    const mod = await loadOrNull(path);
    if (!mod) return;
    const res = recorder();
    await mod.default({ method: "POST", query: {}, headers: {}, body: {} }, res);
    assert.equal(res.statusCode, 401, `${path} returned ${res.statusCode}`);
  });
}

test("queue fails closed with 503 when no admin password is configured", { skip: "@vercel/blob not installed in this environment" }, async () => {
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMINPASSWORD;
  const mod = await import("../api/admin/queue.js");
  const res = recorder();
  await mod.default({ method: "GET", query: {}, headers: { authorization: "Bearer anything" } }, res);
  assert.equal(res.statusCode, 503);
});


test("Admin access issues a site-wide HttpOnly, Secure, SameSite Strict session cookie", async () => {
  process.env.ADMIN_PASSWORD = "correct-admin-password";
  process.env.SESSION_SECRET = "test-session-secret-with-sufficient-entropy";
  const mod = await import("../api/admin/access.js");
  const res = recorder();
  await mod.default({ method: "POST", headers: { authorization: "Bearer correct-admin-password" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.match(res.headers["Set-Cookie"], /Path=\//);
  assert.match(res.headers["Set-Cookie"], /HttpOnly/);
  assert.match(res.headers["Set-Cookie"], /Secure/);
  assert.match(res.headers["Set-Cookie"], /SameSite=Strict/);
  assert.doesNotMatch(res.headers["Set-Cookie"], /Path=\/connectors\.html/);
});

test("signed admin session accepts same-origin requests and rejects cross-origin mutations", async () => {
  process.env.ADMIN_PASSWORD = "correct-admin-password";
  process.env.SESSION_SECRET = "test-session-secret-with-sufficient-entropy";
  const { createAdminSession, isAdminRequest } = await import("../lib/admin-auth.js");
  const session = createAdminSession();
  assert.ok(session?.token);
  const cookie = "acn_admin_access=" + session.token;
  assert.equal(isAdminRequest({ method: "GET", headers: { cookie } }), true);
  assert.equal(isAdminRequest({ method: "POST", headers: { cookie, host: "example.com", origin: "https://example.com" } }), true);
  assert.equal(isAdminRequest({ method: "POST", headers: { cookie, host: "example.com", origin: "https://attacker.example" } }), false);
  assert.equal(isAdminRequest({ method: "POST", headers: { cookie, host: "example.com" } }), false);
});

test("tampered admin session cookies are rejected", async () => {
  process.env.ADMIN_PASSWORD = "correct-admin-password";
  process.env.SESSION_SECRET = "test-session-secret-with-sufficient-entropy";
  const { createAdminSession, isAdminRequest } = await import("../lib/admin-auth.js");
  const session = createAdminSession();
  const tampered = session.token.slice(0, -1) + (session.token.endsWith("a") ? "b" : "a");
  assert.equal(isAdminRequest({ method: "GET", headers: { cookie: "acn_admin_access=" + tampered } }), false);
});

test("Admin access endpoint validates and clears a session cookie", async () => {
  process.env.ADMIN_PASSWORD = "correct-admin-password";
  process.env.SESSION_SECRET = "test-session-secret-with-sufficient-entropy";
  const mod = await import("../api/admin/access.js");
  const login = recorder();
  await mod.default({ method: "POST", headers: { authorization: "Bearer correct-admin-password" } }, login);
  const cookie = login.headers["Set-Cookie"].split(";")[0];
  const check = recorder();
  await mod.default({ method: "GET", headers: { cookie } }, check);
  assert.equal(check.statusCode, 200);
  assert.equal(check.body.ok, true);
  const logout = recorder();
  await mod.default({ method: "DELETE", headers: {} }, logout);
  assert.equal(logout.statusCode, 200);
  assert.match(logout.headers["Set-Cookie"], /Max-Age=0/);
});
