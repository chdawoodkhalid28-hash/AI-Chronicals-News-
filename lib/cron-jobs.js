import { randomUUID } from "node:crypto";
import { supabaseRequest } from "./supabase-rest.js";
import { scanFeeds } from "./free-rss-scanner.js";
import { routeCandidates } from "./newsroom-routing.js";
import { runFreeNewsroomAutopilot } from "./free-newsroom-autopilot.js";

export const CORE_TABLES = Object.freeze([
  "news_articles",
  "news_sources",
  "news_verification_checks",
  "editorial_events",
  "department_outputs",
  "media_assets",
  "approval_queue",
  "department_knowledge",
  "automation_runs"
]);

function hasSupabaseCredentials(env = process.env) {
  return Boolean(
    (env.SUPABASE_URL || env.ACN_SUPABASE_URL) &&
    (env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY1 || env.ACN_SUPABASE_SERVICE_ROLE_KEY)
  );
}

function safeCandidateArchive(candidates = []) {
  return candidates.map(item => {
    const title = String(item?.title || "").trim().slice(0, 240);
    let url = "";
    try {
      const parsed = new URL(String(item?.url || ""));
      if (parsed.protocol === "https:" && !parsed.username && !parsed.password) url = parsed.toString();
    } catch {}
    if (!title || !url) return null;
    return {
      title,
      url,
      publishedAt: typeof item.publishedAt === "string" ? item.publishedAt.slice(0, 120) : null,
      feedId: String(item.feedId || "").slice(0, 100),
      feedName: String(item.feedName || "").slice(0, 160),
      departmentTargets: Array.isArray(item.departmentTargets)
        ? item.departmentTargets.slice(0, 30).map(value => String(value).slice(0, 64))
        : ["research", "verification", "assignment-desk"],
      status: "candidate_unverified",
      routingStatus: "suggested_only",
      discoveredAt: typeof item.discoveredAt === "string" ? item.discoveredAt.slice(0, 80) : new Date().toISOString()
    };
  }).filter(Boolean);
}

export async function persistNewsroomCandidates({
  rss,
  candidates,
  env = process.env,
  supabaseRequestImpl = supabaseRequest,
  runId
} = {}) {
  if (!hasSupabaseCredentials(env)) {
    return { ok: false, status: "not_configured", error: "Scheduler database credentials are missing." };
  }

  const fallbackId = env.GITHUB_RUN_ID
    ? "newsroom-" + String(env.GITHUB_RUN_ID) + "-" + String(env.GITHUB_RUN_ATTEMPT || "1")
    : "newsroom-local-" + randomUUID();
  const executionId = String(runId || fallbackId).slice(0, 180);
  const startedAt = new Date().toISOString();
  const archivedCandidates = safeCandidateArchive(candidates);
  const feedErrors = Array.isArray(rss?.errors) ? rss.errors.slice(0, 50) : [];
  const emptyFeeds = Array.isArray(rss?.emptyFeeds) ? rss.emptyFeeds.slice(0, 50) : [];
  const allFeedsFailed = Number(rss?.feedCount || 0) > 0 && feedErrors.length === Number(rss.feedCount);
  let runCreated = false;

  try {
    await supabaseRequestImpl("automation_runs", {
      method: "POST",
      query: "on_conflict=idempotency_key",
      body: [{
        job_name: "newsroom",
        status: "running",
        scheduled_at: startedAt,
        started_at: startedAt,
        idempotency_key: executionId,
        source: "github-actions",
        metadata: {
          feedCount: Number(rss?.feedCount || 0),
          candidateCount: archivedCandidates.length,
          archiveTable: "department_outputs",
          archiveStatus: "writing"
        }
      }],
      prefer: "resolution=merge-duplicates,return=representation"
    });
    runCreated = true;

    const archiveContent = {
      schemaVersion: 1,
      generatedAt: typeof rss?.generatedAt === "string" ? rss.generatedAt : startedAt,
      feedCount: Number(rss?.feedCount || 0),
      candidateCount: archivedCandidates.length,
      feedErrors,
      emptyFeeds,
      candidates: archivedCandidates
    };
    const lookup = await supabaseRequestImpl("department_outputs", {
      method: "GET",
      query: "select=id&run_id=eq." + encodeURIComponent(executionId) +
        "&department_key=eq.rss-discovery&output_type=eq.research&limit=1"
    });
    const existing = Array.isArray(lookup) ? lookup[0] : null;
    const output = {
      run_id: executionId,
      department_key: "rss-discovery",
      output_type: "research",
      content: archiveContent,
      editorial_status: "pending_admin_review",
      publication_status: "disabled"
    };

    if (existing?.id) {
      await supabaseRequestImpl("department_outputs", {
        method: "PATCH",
        query: "id=eq." + encodeURIComponent(existing.id),
        body: output,
        prefer: "return=minimal"
      });
    } else {
      await supabaseRequestImpl("department_outputs", {
        method: "POST",
        body: [output],
        prefer: "return=minimal"
      });
    }

    await supabaseRequestImpl("automation_runs", {
      method: "PATCH",
      query: "idempotency_key=eq." + encodeURIComponent(executionId),
      body: {
        status: allFeedsFailed ? "failed" : "succeeded",
        finished_at: new Date().toISOString(),
        metadata: {
          feedCount: Number(rss?.feedCount || 0),
          candidateCount: archivedCandidates.length,
          feedErrors: feedErrors.length,
          archiveTable: "department_outputs",
          archiveStatus: "stored",
          newsroomStatus: allFeedsFailed ? "all_feeds_failed" : "candidate_discovery_complete",
          editorialStatus: "pending_admin_review",
          publicationStatus: "disabled"
        }
      },
      prefer: "return=minimal"
    });

    return { ok: true, status: "stored", runId: executionId, archivedCandidates: archivedCandidates.length };
  } catch {
    if (runCreated) {
      try {
        await supabaseRequestImpl("automation_runs", {
          method: "PATCH",
          query: "idempotency_key=eq." + encodeURIComponent(executionId),
          body: {
            status: "failed",
            finished_at: new Date().toISOString(),
            error_message: "Newsroom candidate archive persistence failed.",
            metadata: {
              candidateCount: archivedCandidates.length,
              archiveTable: "department_outputs",
              archiveStatus: "failed"
            }
          },
          prefer: "return=minimal"
        });
      } catch {}
    }
    return { ok: false, status: "failed", runId: executionId, error: "Newsroom candidate archive could not be saved to Supabase." };
  }
}

export async function probeCoreDatabase({ env = process.env, fetchImpl = fetch } = {}) {
  const base = String(env.SUPABASE_URL || env.ACN_SUPABASE_URL || "").replace(/\/$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_ROLE_KEY1 || env.ACN_SUPABASE_SERVICE_ROLE_KEY || "";
  if (!base || !key) {
    return { configured: false, ok: false, tables: CORE_TABLES.map(table => ({ table, status: "not_configured" })) };
  }

  let parsed;
  try { parsed = new URL(base); } catch {
    return { configured: false, ok: false, tables: CORE_TABLES.map(table => ({ table, status: "invalid_url" })) };
  }
  if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { configured: false, ok: false, tables: CORE_TABLES.map(table => ({ table, status: "invalid_url" })) };
  }

  const tables = await Promise.all(CORE_TABLES.map(async table => {
    try {
      const response = await fetchImpl(parsed.origin + "/rest/v1/" + table + "?select=*&limit=0", {
        headers: { apikey: key, ...(key.startsWith("sb_secret_") ? {} : { Authorization: "Bearer " + key }), Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(8000)
      });
      return { table, status: response.ok ? "connected" : response.status === 404 ? "missing" : response.status === 401 || response.status === 403 ? "credentials_rejected" : "request_failed" };
    } catch {
      return { table, status: "network_error" };
    }
  }));
  return { configured: true, ok: tables.every(item => item.status === "connected"), tables };
}

export async function executeScheduledJob(job, dependencies = {}) {
  const scan = dependencies.scanFeeds || scanFeeds;
  const route = dependencies.routeCandidates || routeCandidates;
  const autopilot = dependencies.runFreeNewsroomAutopilot || runFreeNewsroomAutopilot;
  const probe = dependencies.probeCoreDatabase || probeCoreDatabase;

  if (job === "newsroom") {
    const rss = await scan();
    const candidates = route(rss.candidates || []);
    const readiness = autopilot({ env: dependencies.env || process.env });
    const persist = dependencies.persistNewsroomCandidates || persistNewsroomCandidates;
    const archive = await persist({
      rss,
      candidates,
      env: dependencies.env || process.env,
      supabaseRequestImpl: dependencies.supabaseRequestImpl || supabaseRequest,
      runId: dependencies.runId
    });
    const allFeedsFailed = rss.feedCount > 0 && rss.errors.length === rss.feedCount;
    return {
      status: allFeedsFailed || !archive.ok ? "failed" : "succeeded",
      summary: {
        mode: "free_rss_discovery_triage_and_persistent_archive",
        feedsChecked: rss.feedCount,
        candidatesDiscovered: rss.candidateCount,
        candidatesRouted: candidates.length,
        candidatePreview: candidates.slice(0, 10).map(item => ({ title: String(item.title || "").slice(0, 240), url: item.url, feedId: item.feedId, departmentTargets: item.departmentTargets, status: "candidate_unverified" })),
        feedErrors: rss.errors.length,
        coverageDeskCount: readiness.coverageDesks.length,
        singleControllerActive: readiness.checks.singleControllerActive,
        externalModelCalls: "not_used",
        articleGeneration: "not_run",
        candidatePersistence: archive.status,
        fullCandidateArchive: archive.ok ? "supabase_department_outputs" : "not_saved",
        archiveRunId: archive.runId || null,
        archiveCount: archive.archivedCandidates ?? 0,
        archiveError: archive.ok ? null : archive.error,
        publishing: "disabled_pending_admin_approval",
        adminApprovalRequired: true
      }
    };
  }

  if (job === "engineering") {
    const readiness = autopilot({ env: dependencies.env || process.env });
    const database = await probe({ env: dependencies.env || process.env, fetchImpl: dependencies.fetchImpl || fetch });
    const ok = readiness.checks.singleControllerActive && readiness.checks.noDepartmentAgents && readiness.checks.noDirectorFanout && database.ok;
    return {
      status: ok ? "succeeded" : "failed",
      summary: {
        mode: "read_only_system_readiness",
        readiness: ok ? "ready" : "needs_attention",
        coverageDeskCount: readiness.coverageDesks.length,
        singleControllerActive: readiness.checks.singleControllerActive,
        noDepartmentAgents: readiness.checks.noDepartmentAgents,
        noDirectorFanout: readiness.checks.noDirectorFanout,
        database,
        automatedSourceTests: "run_by_github_actions",
        codeChangesApplied: false,
        publishing: "disabled"
      }
    };
  }

  if (job === "production") {
    const database = await probe({ env: dependencies.env || process.env, fetchImpl: dependencies.fetchImpl || fetch });
    return {
      status: database.ok ? "succeeded" : "failed",
      summary: {
        mode: "read_only_production_readiness",
        readiness: database.ok ? "ready" : "needs_attention",
        database,
        deploymentOrDnsChanges: false,
        articlePublication: "not_attempted",
        publishing: "disabled_pending_admin_approval",
        adminApprovalRequired: true
      }
    };
  }

  throw new Error("Unsupported scheduled job");
}
