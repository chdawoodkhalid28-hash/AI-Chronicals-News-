import { timingSafeEqual } from "node:crypto";
import { scanFeeds } from "../../lib/free-rss-scanner.js";
import { routeCandidates } from "../../lib/newsroom-routing.js";
import { runFreeNewsroomAutopilot } from "../../lib/free-newsroom-autopilot.js";

function isAuthorized(req, secret) {
  const authorization = req.headers?.authorization;
  if (typeof authorization !== "string" || !authorization.startsWith("Bearer ")) return false;
  const supplied = Buffer.from(authorization.slice(7), "utf8");
  const expected = Buffer.from(secret, "utf8");
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");

  if (req.method !== "GET" && req.method !== "POST") {
    res.setHeader("Allow", "GET, POST");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  const secret = process.env.ACN_CRON_SECRET;
  if (typeof secret !== "string" || secret.length < 32) {
    return res.status(503).json({ ok: false, error: "Cron authentication is not configured" });
  }
  if (!isAuthorized(req, secret)) {
    return res.status(401).json({ ok: false, error: "Unauthorized" });
  }

  try {
    const rss = await scanFeeds();
    rss.candidates = routeCandidates(rss.candidates);
    const newsroom = runFreeNewsroomAutopilot();
    const allFeedsFailed = rss.feedCount > 0 && rss.errors.length === rss.feedCount;

    const payload = {
      ok: !allFeedsFailed,
      service: "AI Chronicals News external scheduler",
      generatedAt: new Date().toISOString(),
      rss,
      newsroom,
      execution: {
        candidatePersistence: "not_configured",
        articleGeneration: "not_run",
        publicPublishing: "disabled",
        adminApprovalRequired: true,
        videoGeneration: "disabled"
      }
    };

    return res.status(allFeedsFailed ? 502 : 200).json(payload);
  } catch {
    return res.status(500).json({
      ok: false,
      service: "AI Chronicals News external scheduler",
      error: "Scheduled newsroom scan failed"
    });
  }
}
