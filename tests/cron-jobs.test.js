import test from "node:test";
import assert from "node:assert/strict";
import { CORE_TABLES, executeScheduledJob, persistNewsroomCandidates, probeCoreDatabase } from "../lib/cron-jobs.js";

const readiness = () => ({
  coverageDesks: Array.from({ length: 10 }, (_, index) => ({ name: "desk-" + index })),
  checks: { singleControllerActive: true, noDepartmentAgents: true, noDirectorFanout: true }
});
const storedArchive = async () => ({ ok: true, status: "stored", runId: "test-run", archivedCandidates: 2 });

test("newsroom job scans, routes and persists candidates without generating or publishing articles", async () => {
  const result = await executeScheduledJob("newsroom", {
    scanFeeds: async () => ({
      feedCount: 2,
      candidateCount: 2,
      errors: [],
      candidates: [{ title: "Pakistan economy", url: "https://example.com/1" }, { title: "Cricket", url: "https://example.com/2" }]
    }),
    routeCandidates: items => items.map(item => ({ ...item, routingStatus: "suggested_only" })),
    runFreeNewsroomAutopilot: readiness,
    persistNewsroomCandidates: storedArchive
  });
  assert.equal(result.status, "succeeded");
  assert.equal(result.summary.candidatesRouted, 2);
  assert.equal(result.summary.candidatePersistence, "stored");
  assert.equal(result.summary.fullCandidateArchive, "supabase_department_outputs");
  assert.equal(result.summary.archiveRunId, "test-run");
  assert.equal(result.summary.archiveCount, 2);
  assert.equal(result.summary.candidatePreview.length, 2);
  assert.equal(result.summary.candidatePreview[0].status, "candidate_unverified");
  assert.equal(result.summary.coverageDeskCount, 10);
  assert.equal(result.summary.articleGeneration, "not_run");
  assert.equal(result.summary.publishing, "disabled_pending_admin_approval");
});

test("newsroom job fails when every configured RSS feed fails", async () => {
  const result = await executeScheduledJob("newsroom", {
    scanFeeds: async () => ({ feedCount: 2, candidateCount: 0, errors: [{ feedId: "a" }, { feedId: "b" }], candidates: [] }),
    routeCandidates: items => items,
    runFreeNewsroomAutopilot: readiness,
    persistNewsroomCandidates: storedArchive
  });
  assert.equal(result.status, "failed");
  assert.equal(result.summary.feedErrors, 2);
});

test("candidate archive is saved as unverified research output and scheduler run history", async () => {
  const calls = [];
  const result = await persistNewsroomCandidates({
    rss: { feedCount: 1, candidateCount: 1, errors: [], emptyFeeds: [], generatedAt: "2026-12-15T08:00:00.000Z" },
    candidates: [{
      title: "Pakistan economy update",
      url: "https://example.com/story",
      feedId: "test-feed",
      feedName: "Test Feed",
      departmentTargets: ["research", "verification"],
      status: "candidate_unverified",
      routingStatus: "suggested_only"
    }],
    env: {
      SUPABASE_URL: "https://db.example",
      SUPABASE_SERVICE_ROLE_KEY: "test-service-key",
      GITHUB_RUN_ID: "12345",
      GITHUB_RUN_ATTEMPT: "1"
    },
    runId: "newsroom-test-12345",
    supabaseRequestImpl: async (table, options) => {
      calls.push({ table, options });
      if (table === "department_outputs" && options.method === "GET") return [];
      return [];
    }
  });

  assert.equal(result.ok, true);
  assert.equal(result.status, "stored");
  assert.equal(result.runId, "newsroom-test-12345");
  assert.equal(result.archivedCandidates, 1);
  assert.equal(calls.length, 4);
  assert.equal(calls[0].table, "automation_runs");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[1].table, "department_outputs");
  assert.equal(calls[1].options.method, "GET");
  assert.equal(calls[2].table, "department_outputs");
  assert.equal(calls[2].options.method, "POST");
  const archive = calls[2].options.body[0];
  assert.equal(archive.department_key, "rss-discovery");
  assert.equal(archive.output_type, "research");
  assert.equal(archive.editorial_status, "pending_admin_review");
  assert.equal(archive.publication_status, "disabled");
  assert.equal(archive.content.candidates[0].status, "candidate_unverified");
  assert.equal(archive.content.candidates[0].routingStatus, "suggested_only");
  assert.equal(calls[3].table, "automation_runs");
  assert.equal(calls[3].options.method, "PATCH");
  assert.equal(calls[3].options.body.status, "succeeded");
});

test("scheduler retries reuse a stable newsroom archive idempotency key", async () => {
  const keys = [];
  const persist = () => persistNewsroomCandidates({
    rss: { feedCount: 0, errors: [], emptyFeeds: [] },
    candidates: [],
    env: {
      SUPABASE_URL: "https://db.example",
      SUPABASE_SERVICE_ROLE_KEY: "test",
      GITHUB_RUN_ID: "run-777",
      GITHUB_RUN_ATTEMPT: "2"
    },
    supabaseRequestImpl: async (table, options) => {
      if (table === "automation_runs" && options.method === "POST") keys.push(options.body[0].idempotency_key);
      if (table === "department_outputs" && options.method === "GET") return [];
      return [];
    }
  });
  await persist();
  await persist();
  assert.equal(keys.length, 2);
  assert.equal(keys[0], "newsroom-run-777-2");
  assert.equal(keys[1], keys[0]);
});

test("all-feed failures remain failed in persistent scheduler history", async () => {
  let finalRunStatus = "";
  const result = await persistNewsroomCandidates({
    rss: { feedCount: 2, candidateCount: 0, errors: [{ feedId: "a" }, { feedId: "b" }], emptyFeeds: [] },
    candidates: [],
    env: { SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "test" },
    runId: "newsroom-all-feeds-failed",
    supabaseRequestImpl: async (table, options) => {
      if (table === "department_outputs" && options.method === "GET") return [];
      if (table === "automation_runs" && options.method === "PATCH") finalRunStatus = options.body.status;
      return [];
    }
  });
  assert.equal(result.ok, true);
  assert.equal(finalRunStatus, "failed");
});

test("candidate archive fails closed when scheduler database credentials are missing", async () => {
  let called = false;
  const result = await persistNewsroomCandidates({
    rss: { feedCount: 0, errors: [], emptyFeeds: [] },
    candidates: [],
    env: {},
    supabaseRequestImpl: async () => { called = true; return []; }
  });
  assert.equal(result.ok, false);
  assert.equal(result.status, "not_configured");
  assert.equal(called, false);
});

test("candidate archive rejects unsafe URLs and does not mark any candidate verified", async () => {
  let saved;
  const result = await persistNewsroomCandidates({
    rss: { feedCount: 1, errors: [], emptyFeeds: [] },
    candidates: [
      { title: "Safe candidate", url: "https://example.com/safe", status: "verified" },
      { title: "Unsafe candidate", url: "http://example.com/unsafe", status: "verified" }
    ],
    env: { SUPABASE_URL: "https://db.example", SUPABASE_SERVICE_ROLE_KEY: "test" },
    runId: "newsroom-safe-url-test",
    supabaseRequestImpl: async (table, options) => {
      if (table === "department_outputs" && options.method === "POST") saved = options.body[0];
      if (table === "department_outputs" && options.method === "GET") return [];
      return [];
    }
  });
  assert.equal(result.ok, true);
  assert.equal(saved.content.candidates.length, 1);
  assert.equal(saved.content.candidates[0].status, "candidate_unverified");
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
