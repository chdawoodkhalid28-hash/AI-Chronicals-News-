import test from "node:test";
import assert from "node:assert/strict";
import { CORE_TABLES, executeScheduledJob, probeCoreDatabase } from "../lib/cron-jobs.js";

const readiness = () => ({
  departments: Array.from({ length: 26 }, (_, index) => ({ name: "department-" + index })),
  checks: { all26DepartmentsIncluded: true, noDuplicateDepartments: true }
});

test("newsroom job scans and routes candidates without generating or publishing articles", async () => {
  const result = await executeScheduledJob("newsroom", {
    scanFeeds: async () => ({
      feedCount: 2,
      candidateCount: 2,
      errors: [],
      candidates: [{ title: "Pakistan economy", url: "https://example.com/1" }, { title: "Cricket", url: "https://example.com/2" }]
    }),
    routeCandidates: items => items.map(item => ({ ...item, routingStatus: "suggested_only" })),
    runFreeNewsroomAutopilot: readiness
  });
  assert.equal(result.status, "succeeded");
  assert.equal(result.summary.candidatesRouted, 2);
  assert.equal(result.summary.candidatePersistence, "github_actions_report_artifact_only");
  assert.equal(result.summary.fullCandidateArchive, "not_configured");
  assert.equal(result.summary.candidatePreview.length, 2);
  assert.equal(result.summary.candidatePreview[0].status, "candidate_unverified");
  assert.equal(result.summary.departmentCount, 26);
  assert.equal(result.summary.articleGeneration, "not_run");
  assert.equal(result.summary.publishing, "disabled_pending_admin_approval");
});

test("newsroom job fails when every configured RSS feed fails", async () => {
  const result = await executeScheduledJob("newsroom", {
    scanFeeds: async () => ({ feedCount: 2, candidateCount: 0, errors: [{ feedId: "a" }, { feedId: "b" }], candidates: [] }),
    routeCandidates: items => items,
    runFreeNewsroomAutopilot: readiness
  });
  assert.equal(result.status, "failed");
  assert.equal(result.summary.feedErrors, 2);
});

test("engineering job performs read-only core-table and department readiness checks", async () => {
  const result = await executeScheduledJob("engineering", {
    runFreeNewsroomAutopilot: readiness,
    probeCoreDatabase: async () => ({ configured: true, ok: true, tables: CORE_TABLES.map(table => ({ table, status: "connected" })) })
  });
  assert.equal(result.status, "succeeded");
  assert.equal(result.summary.database.tables.length, 9);
  assert.equal(result.summary.codeChangesApplied, false);
  assert.equal(result.summary.readiness, "ready");
  assert.equal(result.summary.publishing, "disabled");
});

test("production job never attempts publication and only runs read-only database checks", async () => {
  const result = await executeScheduledJob("production", {
    probeCoreDatabase: async () => ({ configured: true, ok: true, tables: [] })
  });
  assert.equal(result.status, "succeeded");
  assert.equal(result.summary.articlePublication, "not_attempted");
  assert.equal(result.summary.deploymentOrDnsChanges, false);
  assert.equal(result.summary.readiness, "ready");
  assert.equal(result.summary.publishing, "disabled_pending_admin_approval");
});

test("unknown scheduled jobs are rejected", async () => {
  await assert.rejects(() => executeScheduledJob("publish-all"), /Unsupported scheduled job/);
});

test("core database probe fails closed when credentials are missing", async () => {
  const result = await probeCoreDatabase({ env: {}, fetchImpl: async () => { throw new Error("must not call fetch"); } });
  assert.equal(result.ok, false);
  assert.equal(result.configured, false);
  assert.equal(result.tables.length, 9);
});

test("core database probe uses read-only requests for every allow-listed table", async () => {
  const requests = [];
  const result = await probeCoreDatabase({
    env: { SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "service-role" },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response("[]", { status: 200 });
    }
  });
  assert.equal(result.ok, true);
  assert.equal(requests.length, 9);
  assert.ok(requests.every(request => request.options.method === undefined));
  assert.ok(requests.every(request => request.url.includes("?select=*&limit=0")));
});

test("core database probe omits Authorization for Supabase secret API keys", async () => {
  let captured;
  await probeCoreDatabase({
    env: { SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "sb_secret_example" },
    fetchImpl: async (url, options) => {
      captured = options;
      return new Response("[]", { status: 200 });
    }
  });
  assert.equal(captured.headers.apikey, "sb_secret_example");
  assert.equal(Object.hasOwn(captured.headers, "Authorization"), false);
});


test("core database probe accepts the ACN-prefixed secrets configured by scheduled workflows", async () => {
  const requests = [];
  const result = await probeCoreDatabase({
    env: { ACN_SUPABASE_URL: "https://db.example", ACN_SUPABASE_SERVICE_ROLE_KEY: "sb_secret_acn_example" },
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response("[]", { status: 200 });
    }
  });
  assert.equal(result.configured, true);
  assert.equal(result.ok, true);
  assert.equal(requests.length, 9);
  assert.equal(requests[0].options.headers.apikey, "sb_secret_acn_example");
  assert.equal(Object.hasOwn(requests[0].options.headers, "Authorization"), false);
});

test("engineering readiness reports database configuration gaps without hiding them", async () => {
  const result = await executeScheduledJob("engineering", {
    runFreeNewsroomAutopilot: readiness,
    probeCoreDatabase: async () => ({ configured: false, ok: false, tables: CORE_TABLES.map(table => ({ table, status: "not_configured" })) })
  });
  assert.equal(result.status, "failed");
  assert.equal(result.summary.readiness, "needs_attention");
  assert.equal(result.summary.database.configured, false);
});

test("production readiness fails when the read-only database probe is not connected", async () => {
  const result = await executeScheduledJob("production", {
    probeCoreDatabase: async () => ({ configured: false, ok: false, tables: CORE_TABLES.map(table => ({ table, status: "not_configured" })) })
  });
  assert.equal(result.status, "failed");
  assert.equal(result.summary.readiness, "needs_attention");
  assert.equal(result.summary.articlePublication, "not_attempted");
  assert.equal(result.summary.publishing, "disabled_pending_admin_approval");
});
