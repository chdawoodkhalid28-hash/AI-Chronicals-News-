import { timingSafeEqual } from "node:crypto";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const expected = process.env.CRON_SECRET;
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!safeEqual(supplied, expected)) {
    return res.status(401).json({ ok: false, error: "Cron authentication failed" });
  }

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return res.status(503).json({ ok: false, error: "Monitoring database is not configured" });
  }

  try {
    const response = await fetch(
      url.replace(/\/$/, "") +
        "/rest/v1/automation_runs?select=id,job_name,status,scheduled_at,started_at,finished_at,error_message,created_at&order=created_at.desc&limit=50",
      {
        headers: {
          apikey: key,
          Authorization: "Bearer " + key
        },
        signal: AbortSignal.timeout(10000)
      }
    );

    if (!response.ok) {
      console.error("cron_status_read_failed", { status: response.status });
      return res.status(502).json({ ok: false, error: "Could not read monitoring history" });
    }

    const runs = await response.json();
    return res.status(200).json({
      ok: true,
      count: runs.length,
      runs,
      note: "Queued jobs are recorded for monitoring. A separate worker is required to execute them."
    });
  } catch {
    return res.status(502).json({ ok: false, error: "Monitoring database request failed" });
  }
}
