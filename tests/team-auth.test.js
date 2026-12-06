import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

test("team authorization rejects requests without credentials", async () => {
  const source = await readFile(new URL("../lib/admin/team-auth.js", import.meta.url), "utf8");
  assert.match(source, /Authentication required/);
  assert.match(source, /Your team role does not permit this action/);
  assert.match(source, /status !== "active"/);
});

test("team authorization validates Supabase users server-side", async () => {
  const source = await readFile(new URL("../lib/admin/team-auth.js", import.meta.url), "utf8");
  assert.match(source, /\/auth\/v1\/user/);
  assert.match(source, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(source, /acn_team_members/);
  assert.match(source, /user.email_confirmed_at/);
  assert.match(source, /SUPABASE_SERVICE_ROLE_KEY1/);
});

test("legacy Admin password cannot bypass Supabase team authentication", async () => {
  const authSource = await readFile(new URL("../lib/admin/team-auth.js", import.meta.url), "utf8");
  const routeSource = await readFile(new URL("../api/admin/team.js", import.meta.url), "utf8");
  assert.match(authSource, /TEAM_MANAGEMENT_ENABLED/);
  assert.match(authSource, /ADMIN_PASSWORD|ADMINPASSWORD/);
  assert.doesNotMatch(routeSource, /ADMIN_PASSWORD|ADMINPASSWORD/);
  assert.match(routeSource, /user\.email_confirmed_at/);
});

test("Supabase Auth requires a public API key instead of falling back to service role", async () => {
  const authSource = await readFile(new URL("../lib/admin/team-auth.js", import.meta.url), "utf8");
  const routeSource = await readFile(new URL("../api/admin/team.js", import.meta.url), "utf8");
  assert.match(authSource, /SUPABASE_ANON_KEY/);
  assert.doesNotMatch(authSource, /SUPABASE_PUBLISHABLE_KEY \|\| serviceKey/);
  assert.match(routeSource, /SUPABASE_SERVICE_ROLE_KEY1/);
});


import { authorizeTeamRequest } from "../lib/admin/team-auth.js";

const originalFetch = globalThis.fetch;
const savedEnv = Object.fromEntries([
  "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_ROLE_KEY1",
  "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY", "TEAM_OWNER_EMAIL",
  "TEAM_MANAGEMENT_ENABLED", "ADMIN_PASSWORD", "ADMINPASSWORD"
].map(key => [key, process.env[key]]));

function setTeamEnv() {
  process.env.TEAM_MANAGEMENT_ENABLED = "true";
  process.env.SUPABASE_URL = "https://project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  process.env.SUPABASE_ANON_KEY = "public-anon-test";
  process.env.TEAM_OWNER_EMAIL = "owner@example.com";
}

function jsonResponse(value, status = 200) {
  return new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});


test("legacy owner password remains available until team management is explicitly enabled", async () => {
  process.env.TEAM_MANAGEMENT_ENABLED = "false";
  process.env.ADMIN_PASSWORD = "legacy-owner-secret";
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls++; throw new Error("Supabase must not be called in legacy mode"); };

  const allowed = await authorizeTeamRequest(
    { headers: { authorization: "Bearer legacy-owner-secret" } },
    ["owner", "admin"]
  );
  assert.equal(allowed.ok, true);
  assert.equal(allowed.actor.role, "owner");
  assert.equal(allowed.actor.authMode, "legacy-admin-password");
  assert.equal(networkCalls, 0);

  const denied = await authorizeTeamRequest(
    { headers: { authorization: "Bearer wrong-secret" } },
    ["owner", "admin"]
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 401);
  assert.equal(networkCalls, 0);
});

test("enabling team management disables legacy password authentication", async () => {
  setTeamEnv();
  process.env.ADMIN_PASSWORD = "legacy-owner-secret";
  let calls = 0;
  globalThis.fetch = async () => { calls++; return jsonResponse({ message: "invalid JWT" }, 401); };
  const result = await authorizeTeamRequest(
    { headers: { authorization: "Bearer legacy-owner-secret" } },
    ["owner", "admin"]
  );
  assert.equal(result.ok, false);
  assert.equal(result.status, 401);
  assert.equal(calls, 1);
});

test("authorization rejects missing credentials without contacting Supabase", async () => {
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("unexpected network call"); };
  const result = await authorizeTeamRequest({ headers: {} }, ["owner"]);
  assert.deepEqual(result, { ok: false, status: 401, error: "Authentication required" });
  assert.equal(called, false);
});

test("authorization rejects unverified email before looking up membership", async () => {
  setTeamEnv();
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return jsonResponse({ id: "user-1", email: "reporter@example.com", email_confirmed_at: null });
  };
  const result = await authorizeTeamRequest({ headers: { authorization: "Bearer valid-session" } });
  assert.equal(result.ok, false);
  assert.equal(result.status, 403);
  assert.equal(calls, 1);
});

test("authorization enforces active membership and the endpoint role allowlist", async () => {
  setTeamEnv();
  globalThis.fetch = async url => {
    if (String(url).endsWith("/auth/v1/user")) {
      return jsonResponse({ id: "user-2", email: "reporter@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" });
    }
    return jsonResponse([{ id: "member-1", email: "reporter@example.com", role: "reporter", status: "active" }]);
  };
  const denied = await authorizeTeamRequest(
    { headers: { authorization: "Bearer valid-session" } },
    ["owner", "admin"]
  );
  assert.equal(denied.ok, false);
  assert.equal(denied.status, 403);

  globalThis.fetch = async url => {
    if (String(url).endsWith("/auth/v1/user")) {
      return jsonResponse({ id: "user-2", email: "reporter@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" });
    }
    return jsonResponse([{ id: "member-1", email: "reporter@example.com", role: "reporter", status: "suspended" }]);
  };
  const suspended = await authorizeTeamRequest(
    { headers: { authorization: "Bearer valid-session" } },
    ["owner", "admin", "editor", "reporter"]
  );
  assert.equal(suspended.ok, false);
  assert.equal(suspended.status, 403);
});

test("configured owner receives owner access only through verified Supabase identity", async () => {
  setTeamEnv();
  let upsert = false;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).endsWith("/auth/v1/user")) {
      return jsonResponse({ id: "owner-user", email: "OWNER@example.com", email_confirmed_at: "2026-12-01T00:00:00Z" });
    }
    upsert = options.method === "POST" && String(url).includes("on_conflict=email");
    return new Response(null, { status: 201 });
  };
  const result = await authorizeTeamRequest(
    { headers: { authorization: "Bearer owner-session" } },
    ["owner", "admin"]
  );
  assert.equal(result.ok, true);
  assert.equal(result.actor.role, "owner");
  assert.equal(upsert, true);
});

test("every protected API imports the shared team-auth helper from lib", async () => {
  const routes = ["access", "agent", "buland", "department-team", "draft", "graphics", "queue"];
  for (const route of routes) {
    const source = await readFile(new URL("../api/admin/" + route + ".js", import.meta.url), "utf8");
    assert.match(source, /from ["']\.\.\/\.\.\/lib\/admin\/team-auth\.js["']/);
    assert.doesNotMatch(source, /from ["']\.\/team-auth\.js["']/);
  }
});
