import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/health.js";

const envKeys = [
  "ADMIN_PASSWORD", "ADMINPASSWORD", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY1", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY",
  "TEAM_MANAGEMENT_ENABLED", "TEAM_OWNER_EMAIL"
];
const originalEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));

function responseRecorder() {
  return {
    code: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.code = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

test.afterEach(() => {
  for (const key of envKeys) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test("health reports the supported Supabase service-role key alias without enabling team management", () => {
  for (const key of envKeys) delete process.env[key];
  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "server-only-test";
  process.env.SUPABASE_ANON_KEY = "public-test";
  process.env.TEAM_MANAGEMENT_ENABLED = "false";

  const res = responseRecorder();
  handler({ method: "GET" }, res);

  assert.equal(res.code, 200);
  assert.equal(res.body.capabilities.teamManagementConfigured, true);
  assert.equal(res.body.capabilities.teamManagementEnabled, false);
  assert.equal(res.body.capabilities.teamManagementReady, false);
});

test("health does not report team management ready until owner identity and feature flag exist", () => {
  for (const key of envKeys) delete process.env[key];
  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "server-only-test";
  process.env.SUPABASE_PUBLISHABLE_KEY = "public-test";
  process.env.TEAM_MANAGEMENT_ENABLED = "true";

  const res = responseRecorder();
  handler({ method: "GET" }, res);

  assert.equal(res.body.capabilities.teamManagementConfigured, true);
  assert.equal(res.body.capabilities.teamManagementEnabled, true);
  assert.equal(res.body.capabilities.teamOwnerEmailConfigured, false);
  assert.equal(res.body.capabilities.teamManagementReady, false);
});

test("health rejects non-GET requests", () => {
  const res = responseRecorder();
  handler({ method: "POST" }, res);
  assert.equal(res.code, 405);
  assert.equal(res.headers.Allow, "GET");
});
