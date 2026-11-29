import test from "node:test";
import assert from "node:assert/strict";
import { supabaseRequest } from "../lib/supabase-rest.js";

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("maps the Postgres approval queue capacity guard to HTTP 409", async () => {
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "sb_secret_test-key";
  globalThis.fetch = async () => new Response(JSON.stringify({
    code: "P0001",
    message: "Approval queue is full (maximum 20 records)"
  }), { status: 400, headers: { "Content-Type": "application/json" } });

  await assert.rejects(
    () => supabaseRequest("approval_queue", {
      method: "POST",
      body: { id: "run-new", saved_at: new Date().toISOString(), record: {} }
    }),
    error => error.code === "P0001" &&
      error.statusCode === 409 &&
      /maximum 20 records/.test(error.message)
  );
});

test("rejects unapproved table names before network access", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected network request"); };
  await assert.rejects(() => supabaseRequest("users"), /Unsupported database table/);
  assert.equal(calls, 0);
});
