import { createHash, timingSafeEqual } from "node:crypto";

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

function getDatabaseConfig() {
  const url = (process.env.SUPABASE_URL || "").replace(/\/$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
  return url && serviceKey ? { url, serviceKey } : null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (!["GET", "POST"].includes(req.method)) {
    res.setHeader("Allow", "GET, POST");
    return response(res, 405, { ok: false, error: "Method not allowed" });
  }

  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!safeEqual(supplied, process.env.CRON_SECRET)) {
    return response(res, 401, { ok: false, error: "Cron authentication failed" });
  }

  const database = getDatabaseConfig();
  if (!database) {
    return response(res, 503, { ok: false, error: "Scheduler database is not configured" });
  }

  if (req.method === "GET") {
    try {
      const dbResponse = await fetch(
        database.url + "/rest/v1/automation_runs?select=id,job_name,status,scheduled_at,started_at,finished_at,error_message,created_at&order=created_at.desc&limit=50",
        {
          headers: {
            apikey: database.serviceKey,
            Authorization: "Bearer " + database.serviceKey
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
        note: "Queued jobs are recorded for monitoring. A separate worker is required to execute them."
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
  if (!scheduledAt || Number.isNaN(parsedDate.getTime())) {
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
        apikey: database.serviceKey,
        Authorization: "Bearer " + database.serviceKey,
        "Content-Type": "application/json",
        Prefer: "return=representation"
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(12000)
    });
  } catch {
    return response(res, 502, { ok: false, error: "Scheduler database request failed" });
  }

  if (dbResponse.status === 409) {
    return response(res, 200, { ok: true, duplicate: true, job, idempotencyKey });
  }

  const dbBody = await dbResponse.json().catch(() => null);
  if (!dbResponse.ok) {
    console.error("cron_queue_insert_failed", { status: dbResponse.status, code: dbBody?.code });
    return response(res, 502, { ok: false, error: "Could not queue scheduled job" });
  }

  return response(res, 202, {
    ok: true,
    queued: true,
    job,
    runId: Array.isArray(dbBody) ? dbBody[0]?.id || null : null,
    publishing: "disabled_pending_admin_approval"
  });
}
