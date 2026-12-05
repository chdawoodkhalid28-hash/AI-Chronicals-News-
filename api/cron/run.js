import { createHash, timingSafeEqual } from "node:crypto";
import { executeScheduledJob } from "../../lib/cron-jobs.js";

const JOBS = new Set(["newsroom", "production", "engineering"]);

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function response(res, status, body) {
  return res.status(status).json(body);
}

async function readRun(database, idempotencyKey) {
  const url = database.url + "/rest/v1/automation_runs?select=id,job_name,status,metadata,idempotency_key&idempotency_key=eq." +
    encodeURIComponent(idempotencyKey) + "&limit=1";
  const result = await fetch(url, {
    headers: databaseHeaders(database.serviceKey),
    cache: "no-store",
    signal: AbortSignal.timeout(10000)
  });
  if (!result.ok) throw new Error("Could not read existing scheduler run");
  const rows = await result.json();
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function updateRun(database, runId, values, expectedStatus = null) {
  const statusFilter = expectedStatus ? "&status=eq." + encodeURIComponent(expectedStatus) : "";
  const result = await fetch(database.url + "/rest/v1/automation_runs?id=eq." + encodeURIComponent(runId) + statusFilter, {
    method: "PATCH",
    headers: {
      ...databaseHeaders(database.serviceKey, { "Content-Type": "application/json", Prefer: "return=representation" })
    },
    body: JSON.stringify(values),
    signal: AbortSignal.timeout(12000)
  });
  if (!result.ok) throw new Error("Could not update scheduler run");
  return result.json();
}

async function executeRun(database, run) {
  let claimed;
  try {
    claimed = await updateRun(database, run.id, {
      status: "running",
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString()
    }, "queued");
  } catch {
    return { ok: false, runId: run.id, status: "queued", error: "Could not claim scheduled job" };
  }
  if (!Array.isArray(claimed) || !claimed.length) {
    const current = run.idempotency_key ? await readRun(database, run.idempotency_key).catch(() => null) : null;
    return { ok: true, duplicate: true, runId: run.id, status: current?.status || "already_claimed" };
  }

  try {
    const execution = await executeScheduledJob(run.job_name);
    const finishedAt = new Date().toISOString();
    const updated = await updateRun(database, run.id, {
      status: execution.status,
      finished_at: finishedAt,
      updated_at: finishedAt,
      error_message: execution.status === "failed" ? "Scheduled job reported an incomplete or failed check" : null,
      metadata: {
        publishing: "disabled_pending_admin_approval",
        execution: execution.summary
      }
    });
    const saved = Array.isArray(updated) ? updated[0] : null;
    return {
      ok: execution.status !== "failed",
      executed: true,
      runId: run.id,
      status: saved?.status || execution.status,
      execution: execution.summary,
      publishing: "disabled_pending_admin_approval"
    };
  } catch {
    const finishedAt = new Date().toISOString();
    await updateRun(database, run.id, {
      status: "failed",
      finished_at: finishedAt,
      updated_at: finishedAt,
      error_message: "Scheduled job execution failed",
      metadata: { publishing: "disabled_pending_admin_approval", execution: { error: "handler_failed" } }
    }).catch(() => []);
    return { ok: false, executed: true, runId: run.id, status: "failed", error: "Scheduled job execution failed" };
  }
}

function getDatabaseConfig() {
  const rawUrl = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY1 || "";
  if (!rawUrl || !serviceKey) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.search || parsed.hash) return null;
    return { url: parsed.origin, serviceKey };
  } catch { return null; }
}

function databaseHeaders(serviceKey, extra = {}) {
  return {
    apikey: serviceKey,
    ...(serviceKey.startsWith("sb_secret_") ? {} : { Authorization: "Bearer " + serviceKey }),
    ...extra
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return response(res, 405, { ok: false, error: "Method not allowed" });
  }

  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  const cronSecret = process.env.CRON_SECRET;
  if (typeof cronSecret !== "string" || cronSecret.length < 32) {
    return response(res, 503, { ok: false, error: "Cron authentication is not configured" });
  }
  if (!safeEqual(supplied, cronSecret)) {
    return response(res, 401, { ok: false, error: "Cron authentication failed" });
  }

  const database = getDatabaseConfig();
  if (!database) {
    return response(res, 503, { ok: false, error: "Scheduler database is not configured" });
  }

  if (req.method === "GET") {
    try {
      const dbResponse = await fetch(
        database.url + "/rest/v1/automation_runs?select=id,job_name,status,scheduled_at,started_at,finished_at,error_message,metadata,created_at&order=created_at.desc&limit=50",
        {
          headers: {
            ...databaseHeaders(database.serviceKey)
          },
          signal: AbortSignal.timeout(10000)
        }
      );
      if (!dbResponse.ok) {
        console.error("cron_status_read_failed", { status: dbResponse.status });
        return response(res, 502, { ok: false, error: "Could not read monitoring history" });
      }
      const runs = await dbResponse.json();
      return response(res, 200, {
        ok: true,
        count: runs.length,
        runs,
        note: "Scheduled jobs execute through the authenticated worker path; publishing remains disabled."
      });
    } catch {
      return response(res, 502, { ok: false, error: "Monitoring database request failed" });
    }
  }

  const body = req.body && typeof req.body === "object" ? req.body : {};
  const job = typeof body.job === "string" ? body.job : "";
  if (!JOBS.has(job)) {
    return response(res, 400, { ok: false, error: "Unsupported job" });
  }

  const scheduledAt = typeof body.scheduled_at === "string" ? body.scheduled_at : "";
  const parsedDate = new Date(scheduledAt);
  const timestampMatch = scheduledAt.match(/^(\d{4})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])T([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/);
  const year = timestampMatch ? Number(timestampMatch[1]) : 0;
  const month = timestampMatch ? Number(timestampMatch[2]) : 0;
  const day = timestampMatch ? Number(timestampMatch[3]) : 0;
  const leapYear = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leapYear ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (!timestampMatch || day > daysInMonth[month - 1] || Number.isNaN(parsedDate.getTime())) {
    return response(res, 400, { ok: false, error: "A valid scheduled_at ISO timestamp is required" });
  }

  const normalizedTime = parsedDate.toISOString();
  const idempotencyKey = createHash("sha256")
    .update("ai-chronicals-news:" + job + ":" + normalizedTime)
    .digest("hex");

  const payload = {
    job_name: job,
    status: "queued",
    scheduled_at: normalizedTime,
    idempotency_key: idempotencyKey,
    source: "github-actions",
    metadata: { publishing: "disabled_pending_admin_approval" }
  };

  let dbResponse;
  try {
    dbResponse = await fetch(database.url + "/rest/v1/automation_runs", {
      method: "POST",
      headers: {
        ...databaseHeaders(database.serviceKey, { "Content-Type": "application/json", Prefer: "return=representation" })
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000)
    });
  } catch {
    return response(res, 502, { ok: false, error: "Scheduler database request failed" });
  }

  let run;
  if (dbResponse.status === 409) {
    try { run = await readRun(database, idempotencyKey); }
    catch { return response(res, 502, { ok: false, error: "Could not read existing scheduler run" }); }
    if (!run) return response(res, 409, { ok: false, error: "Duplicate scheduler run could not be resolved" });
  } else {
    const dbBody = await dbResponse.json().catch(() => null);
    if (!dbResponse.ok) {
      console.error("cron_queue_insert_failed", { status: dbResponse.status, code: dbBody?.code });
      return response(res, 502, { ok: false, error: "Could not queue scheduled job" });
    }
    run = Array.isArray(dbBody) ? dbBody[0] : null;
  }

  if (!run?.id) return response(res, 502, { ok: false, error: "Scheduler did not return a run ID" });
  if (body.execute === true) {
    const result = await executeRun(database, run);
    return response(res, result.ok ? 200 : 502, { job, ...result });
  }

  return response(res, dbResponse.status === 409 ? 200 : 202, {
    ok: true,
    queued: true,
    duplicate: dbResponse.status === 409,
    job,
    runId: run.id,
    status: run.status,
    publishing: "disabled_pending_admin_approval"
  });
}
