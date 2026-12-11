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
    const allFeedsFailed = rss.feedCount > 0 && rss.errors.length === rss.feedCount;
    return {
      status: allFeedsFailed ? "failed" : "succeeded",
      summary: {
        mode: "free_rss_discovery_and_triage",
        feedsChecked: rss.feedCount,
        candidatesDiscovered: rss.candidateCount,
        candidatesRouted: candidates.length,
        candidatePreview: candidates.slice(0, 10).map(item => ({ title: String(item.title || "").slice(0, 240), url: item.url, feedId: item.feedId, departmentTargets: item.departmentTargets, status: "candidate_unverified" })),
        feedErrors: rss.errors.length,
        departmentCount: readiness.departments.length,
        all26DepartmentsIncluded: readiness.checks.all26DepartmentsIncluded,
        externalModelCalls: "not_used",
        articleGeneration: "not_run",
        candidatePersistence: "github_actions_report_artifact_only",
        fullCandidateArchive: "not_configured",
        publishing: "disabled_pending_admin_approval",
        adminApprovalRequired: true
      }
    };
  }

  if (job === "engineering") {
    const readiness = autopilot({ env: dependencies.env || process.env });
    const database = await probe({ env: dependencies.env || process.env, fetchImpl: dependencies.fetchImpl || fetch });
    const ok = readiness.checks.all26DepartmentsIncluded && readiness.checks.noDuplicateDepartments && database.ok;
    return {
      status: ok ? "succeeded" : "failed",
      summary: {
        mode: "read_only_system_readiness",
        readiness: ok ? "ready" : "needs_attention",
        departmentCount: readiness.departments.length,
        all26DepartmentsIncluded: readiness.checks.all26DepartmentsIncluded,
        noDuplicateDepartments: readiness.checks.noDuplicateDepartments,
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
