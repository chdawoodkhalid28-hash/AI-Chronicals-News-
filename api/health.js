import { supabaseRequest } from "../lib/supabase-rest.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (req.query?.news === "published") {
    try {
      const query = new URLSearchParams({
        select: "id,headline,summary,body,language,category,assigned_desk,created_at,updated_at",
        publication_status: "eq.published",
        editorial_status: "eq.approved_not_published",
        order: "created_at.desc",
        limit: "50"
      });
      const rows = await supabaseRequest("news_articles", { query: query.toString() }) || [];
      const ids = rows.map(row => row.id);
      let sources = [];
      if (ids.length) {
        const sourceQuery = new URLSearchParams({
          select: "article_id,source_url,source_title,publisher,source_type",
          article_id: "in.(" + ids.join(",") + ")",
          order: "created_at.asc"
        });
        sources = await supabaseRequest("news_sources", { query: sourceQuery.toString() }) || [];
      }
      const grouped = new Map();
      for (const source of sources) {
        if (!grouped.has(source.article_id)) grouped.set(source.article_id, []);
        grouped.get(source.article_id).push(source);
      }
      res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
      return res.status(200).json({
        ok: true,
        items: rows.map(row => ({ ...row, sources: grouped.get(row.id) || [] })),
        publication: "WEBSITE_ENABLED_VIDEO_DISABLED"
      });
    } catch {
      return res.status(503).json({ ok: false, error: "Published news is temporarily unavailable" });
    }
  }

  const hasAdminPassword = Boolean(process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD);

  return res.status(200).json({
    service: "AI Chronicals News",
    status: "online",
    mode: "foundation",
    capabilities: {
      adminPasswordConfigured: hasAdminPassword,
      openAIKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
      geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
      bulandResearchFallback: "openai-search-then-gemini-google-search",
      blobTokenConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
      approvalQueuePersistence: process.env.BLOB_READ_WRITE_TOKEN ? "private-vercel-blob-configured-unverified" : "browser-local-only",
      approvalQueueStorageConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN)
    },
    publishing: "website-enabled-admin-approval-required-video-disabled",
    checkedAt: new Date().toISOString()
  });
}
