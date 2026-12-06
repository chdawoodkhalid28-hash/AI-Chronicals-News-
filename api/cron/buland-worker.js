import { randomUUID } from "node:crypto";
import { safeEqual } from "../../lib/admin-auth.js";
import { supabaseRequest, supabaseRpc } from "../../lib/supabase-rest.js";

const HEALTH_TABLES = Object.freeze([
  "news_articles", "news_sources", "news_verification_checks", "editorial_events",
  "department_outputs", "media_assets", "approval_queue", "department_knowledge"
]);

function authorized(req) {
  const expected = process.env.BULAND_WORKER_SECRET || "";
  const supplied = String(req.headers?.authorization || "").replace(/^Bearer\\s+/i, "");
  return safeEqual(supplied, expected);
}

async function runTask(task) {
  if (task.task_type !== "database_health_check") throw new Error("Unsupported task executor");
  const checks = await Promise.all(HEALTH_TABLES.map(async table => {
    try {
      await supabaseRequest(table, { query: "select=*&limit=0" });
      return { table, ok: true };
    } catch (error) {
      return { table, ok: false, statusCode: Number.isInteger(error.statusCode) ? error.statusCode : 502 };
    }
  }));
  const healthy = checks.every(item => item.ok);
  if (!healthy) {
    const error = new Error("Database health check failed");
    error.result = { healthy: false, checks };
    throw error;
  }
  return { healthy: true, checks, publication: "FINAL_YES_REQUIRED" };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  if (!process.env.BULAND_WORKER_SECRET) return res.status(503).json({ ok: false, error: "Buland worker is not configured" });
  if (!authorized(req)) return res.status(401).json({ ok: false, error: "Unauthorized" });

  const workerId = randomUUID();
  try {
    const claimed = await supabaseRpc("claim_buland_task", { p_worker_id: workerId, p_lease_seconds: 90 });
    const task = Array.isArray(claimed) ? claimed[0] : null;
    if (!task) return res.status(200).json({ ok: true, idle: true, controller: "Buland" });

    try {
      const result = await runTask(task);
      const finished = await supabaseRpc("finish_buland_task", {
        p_task_id: task.id, p_worker_id: workerId, p_succeeded: true,
        p_result: result, p_error: null, p_retry: false
      });
      if (!Array.isArray(finished) || !finished.length) throw new Error("Task lease was lost before completion");
      return res.status(200).json({ ok: true, idle: false, task: { id: task.id, status: finished[0].status }, result });
    } catch (taskError) {
      const finished = await supabaseRpc("finish_buland_task", {
        p_task_id: task.id, p_worker_id: workerId, p_succeeded: false,
        p_result: taskError.result || null, p_error: taskError.message, p_retry: true
      });
      if (!Array.isArray(finished) || !finished.length) throw new Error("Task lease was lost before failure could be recorded");
      return res.status(503).json({ ok: false, task: { id: task.id, status: finished[0].status }, error: "Task failed; retry policy applied" });
    }
  } catch (error) {
    const status = Number.isInteger(error.statusCode) ? error.statusCode : 502;
    console.error("Buland worker execution failed", { status, message: error.message });
    return res.status(status).json({ ok: false, error: "Buland worker could not claim or finalize a task" });
  }
}
