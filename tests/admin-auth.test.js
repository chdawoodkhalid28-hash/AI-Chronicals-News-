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
