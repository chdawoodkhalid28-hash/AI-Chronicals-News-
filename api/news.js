import { supabaseRequest } from "../lib/supabase-rest.js";

export default async function handler(req, res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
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
    return res.status(200).json({
      ok: true,
      items: rows.map(row => ({ ...row, sources: grouped.get(row.id) || [] })),
      publication: "WEBSITE_ENABLED_VIDEO_DISABLED"
    });
  } catch {
    return res.status(503).json({ ok: false, error: "Published news is temporarily unavailable" });
  }
}
