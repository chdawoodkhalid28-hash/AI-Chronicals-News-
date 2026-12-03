import { safeEqual } from "../../lib/admin-auth.js";
import { supabaseRequest } from "../../lib/supabase-rest.js";

const TABLES = Object.freeze([
  "news_articles",
  "news_sources",
  "news_verification_checks",
  "editorial_events",
  "department_outputs",
  "media_assets",
  "approval_queue",
  "department_knowledge"
]);

function authorized(req) {
  const expected = process.env.BULAND_CRON_SECRET || "";
  const supplied = String(req.headers?.authorization || "").replace(/^Bearer\\s+/i, "");
  return safeEqual(supplied, expected);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Vary", "Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  if (!process.env.BULAND_CRON_SECRET) {
    return res.status(503).json({ ok: false, error: "Scheduled monitoring is not configured" });
  }
  if (!authorized(req)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  const checks = await Promise.all(TABLES.map(async table => {
    try {
      await supabaseRequest(table, { query: "select=*&limit=0" });
      return { table, ok: true };
    } catch (error) {
      return {
        table,
        ok: false,
        statusCode: Number.isInteger(error.statusCode) ? error.statusCode : 502
      };
    }
  }));
  const healthy = checks.every(item => item.ok);
  const result = {
    ok: healthy,
    controller: "Buland",
    checkType: "read-only-database-connectivity",
    checks,
    checkedAt: new Date().toISOString(),
    publication: "FINAL_YES_REQUIRED",
    note: "Scheduled monitoring only. This check does not create, verify, approve, or publish news."
  };
  console.info("buland scheduled health check", {
    ok: healthy,
    failedTables: checks.filter(item => !item.ok).map(item => item.table)
  });
  return res.status(healthy ? 200 : 503).json(result);
}
