import { supabaseRequest } from "../lib/supabase-rest.js";
import { isAdminRequest } from "../lib/admin-auth.js";

const DATABASE_TABLES = [
  "news_articles", "news_sources", "news_verification_checks",
  "editorial_events", "department_outputs", "media_assets",
  "approval_queue", "department_knowledge"
];


export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (req.query?.database === "check") {
    if (!isAdminRequest(req)) {
      return res.status(401).json({ ok: false, error: "Admin authentication failed" });
    }
    const checks = await Promise.all(DATABASE_TABLES.map(async table => {
      try {
        await supabaseRequest(table, { query: "select=*&limit=0" });
        return { table, ok: true };
      } catch (error) {
        return { table, ok: false, statusCode: Number.isInteger(error.statusCode) ? error.statusCode : 502 };
      }
    }));
    const allConnected = checks.every(item => item.ok);
    return res.status(allConnected ? 200 : 503).json({
      ok: allConnected,
      mode: "read-only",
      checks,
      checkedAt: new Date().toISOString(),
      note: "No rows were read or modified; no credentials or record contents are returned."
    });
  }

  if (req.query?.news === "published") {
    if (process.env.NEWS_PUBLISHING_ENABLED !== "true") {
      res.setHeader("Cache-Control", "no-store");
      return res.status(200).json({
        ok: true,
        items: [],
        publication: "PAUSED",
        note: "Website news publication is paused by configuration."
      });
    }
    try {
      const query = new URLSearchParams({
        select: "id,headline,summary,body,language,category,assigned_desk,created_at,updated_at",
        publication_status: "eq.published",
        or: "(editorial_status.eq.verified,editorial_status.eq.approved_not_published)",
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
      let media = [];
      if (ids.length) {
        const mediaQuery = new URLSearchParams({
          select: "id,article_id,alt_text,rights_status,media_type,created_at",
          article_id: "in.(" + ids.join(",") + ")",
          media_type: "eq.image",
          rights_status: "in.(licensed,public_domain,permission_granted)",
          order: "created_at.asc"
        });
        media = await supabaseRequest("media_assets", { query: mediaQuery.toString() }) || [];
      }
      const mediaByArticle = new Map();
      const host = String(req.headers?.host || "");
      const imageBase = /^[a-z0-9.-]+(?::\\d{1,5})?$/i.test(host) ? "https://" + host : "";
      for (const asset of media) {
        if (!mediaByArticle.has(asset.article_id)) mediaByArticle.set(asset.article_id, []);
        if (imageBase) mediaByArticle.get(asset.article_id).push({
          id: asset.id,
          alt_text: asset.alt_text,
          image_url: imageBase + "/api/admin/media?id=" + encodeURIComponent(asset.id)
        });
      }
      const grouped = new Map();
      for (const source of sources) {
        if (!grouped.has(source.article_id)) grouped.set(source.article_id, []);
        grouped.get(source.article_id).push(source);
      }
      res.setHeader("Cache-Control", "public, s-maxage=30, stale-while-revalidate=60");
      return res.status(200).json({
        ok: true,
        items: rows.map(row => ({ ...row, sources: grouped.get(row.id) || [], media: mediaByArticle.get(row.id) || [] })),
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
    websitePublishingEnabled: process.env.NEWS_PUBLISHING_ENABLED === "true",
    publishing: process.env.NEWS_PUBLISHING_ENABLED === "true"
      ? "website-auto-publish-after-admin-verification-video-disabled"
      : "website-publishing-paused-video-disabled",
    checkedAt: new Date().toISOString()
  });
}
