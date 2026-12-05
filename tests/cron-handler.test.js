import test from "node:test";
import assert from "node:assert/strict";
import { handleCronRun } from "../lib/cron-handler.js";

const originalEnv = { ...process.env };

function response() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test.afterEach(() => { process.env = { ...originalEnv }; });

test("cron execution rejects GET requests and advertises POST only", async () => {
  process.env.ACN_CRON_SECRET = "x".repeat(40);
  const res = response();
  await handleCronRun({ method: "GET", headers: {} }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "POST");
  assert.equal(res.body.error, "Method not allowed");
});

test("cron execution rejects missing and invalid bearer credentials", async () => {
  process.env.ACN_CRON_SECRET = "x".repeat(40);
  const missing = response();
  await handleCronRun({ method: "POST", headers: {} }, missing);
  assert.equal(missing.statusCode, 401);

  const invalid = response();
  await handleCronRun({ method: "POST", headers: { authorization: "Bearer wrong" } }, invalid);
  assert.equal(invalid.statusCode, 401);
});
