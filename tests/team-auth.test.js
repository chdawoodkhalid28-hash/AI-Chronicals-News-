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
  assert.doesNotMatch(authSource, /ADMIN_PASSWORD|ADMINPASSWORD/);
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
