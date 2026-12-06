import { isAdminRequest } from "../../lib/admin-auth.js";
import { supabaseRequest } from "../../lib/supabase-rest.js";
import { publicBulandTask, validateBulandTaskRequest } from "../../lib/buland-task-core.js";

const TASK_COLUMNS = "id,task_type,status,attempts,max_attempts,available_at,created_at,updated_at,finished_at,last_error,result";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Cookie, Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!isAdminRequest(req)) return res.status(401).json({ ok: false, error: "Admin authentication failed" });

  try {
    if (req.method === "GET") {
      const rows = await supabaseRequest("buland_tasks", {
        query: new URLSearchParams({ select: TASK_COLUMNS, order: "created_at.desc", limit: "50" }).toString()
      });
      return res.status(200).json({ ok: true, items: (rows || []).map(publicBulandTask) });
    }

    if (req.method === "POST") {
      const task = validateBulandTaskRequest(req.body);
      if (!task) return res.status(400).json({ ok: false, error: "Unsupported task type or invalid task payload" });
      const rows = await supabaseRequest("buland_tasks", { method: "POST", body: task });
      return res.status(201).json({ ok: true, item: publicBulandTask(Array.isArray(rows) ? rows[0] : rows) });
    }

    if (req.method === "PATCH") {
      const id = typeof req.body?.id === "string" ? req.body.id : "";
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id) || req.body?.action !== "cancel") {
        return res.status(400).json({ ok: false, error: "A valid task ID and cancel action are required" });
      }
      const rows = await supabaseRequest("buland_tasks", {
        method: "PATCH",
        query: new URLSearchParams({ id: "eq." + id, status: "eq.queued" }).toString(),
        body: { status: "cancelled", updated_at: new Date().toISOString(), finished_at: new Date().toISOString() }
      });
      if (!Array.isArray(rows) || !rows.length) return res.status(409).json({ ok: false, error: "Task is not queued or was already claimed" });
      return res.status(200).json({ ok: true, item: publicBulandTask(rows[0]) });
    }

    res.setHeader("Allow", "GET, POST, PATCH");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  } catch (error) {
    const status = Number.isInteger(error.statusCode) ? error.statusCode : 502;
    console.error("Buland task admin API failed", { status, message: error.message });
    return res.status(status).json({ ok: false, error: status === 503 ? error.message : "Buland task operation failed" });
  }
}
