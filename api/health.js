import { generateGeminiText, DEFAULT_MODEL } from "../lib/gemini.js";
import { supabaseRequest } from "../lib/supabase-rest.js";
import { handleCronRun } from "../lib/cron-handler.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "GET" && !(req.method === "POST" && req.query?.cron === "run")) {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }

  if (req.query?.cron === "run") return handleCronRun(req, res);

  const hasAdminPassword = Boolean(
    process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD
  );

  const capabilities = {
    adminPasswordConfigured: hasAdminPassword,
    openAIKeyConfigured: Boolean(process.env.OPENAI_API_KEY),
    geminiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    geminiProvider: DEFAULT_MODEL,
    blobTokenConfigured: Boolean(process.env.BLOB_READ_WRITE_TOKEN),
    supabaseConfigured: Boolean((process.env.SUPABASE_URL || process.env.ACN_SUPABASE_URL) && (process.env.SUPABASE_SERVICE_ROLE_KEY1 || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.ACN_SUPABASE_SERVICE_ROLE_KEY)),
    approvalQueuePersistence: process.env.BLOB_READ_WRITE_TOKEN ? "private-vercel-blob-configured-unverified" : "browser-local-only"
  };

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
      return res.status(503).json({ error: "Published news is temporarily unavailable" });
    }
  }

  if (req.query?.supabase === "all") {
    if (!capabilities.supabaseConfigured) {
      return res.status(503).json({
        service: "AI Chronicals News",
        ok: false,
        provider: "supabase",
        status: "not_configured",
        probe: "read_only_select_all_tables",
        tables: [],
        capabilities
      });
    }
    const tableNames = [
      "news_articles",
      "news_sources",
      "news_verification_checks",
      "editorial_events",
      "department_outputs",
      "media_assets",
      "approval_queue",
      "department_knowledge",
      "automation_runs"
    ];
    const tables = await Promise.all(tableNames.map(async (table) => {
      try {
        await supabaseRequest(table, {
          query: new URLSearchParams({ select: "id", limit: "1" }).toString()
        });
        return { table, status: "connected" };
      } catch (error) {
        const upstreamStatus = Number.isInteger(error.statusCode) ? error.statusCode : null;
        const status = upstreamStatus === 404
          ? "schema_not_ready"
          : upstreamStatus === 401 || upstreamStatus === 403
            ? "credentials_rejected"
            : error.code === "SUPABASE_URL_INVALID" || error.code === "SUPABASE_URL_HTTPS_REQUIRED"
              ? "invalid_configuration"
              : error.code === "SUPABASE_NETWORK_ERROR"
                ? "network_error"
                : "database_unavailable";
        return { table, status, upstreamStatus, reasonCode: error.code || (upstreamStatus ? "SUPABASE_HTTP_" + upstreamStatus : "SUPABASE_REQUEST_FAILED") };
      }
    }));
    const connected = tables.filter((item) => item.status === "connected").length;
    const mediaColumns = ["media_type", "source_credit", "ai_generated", "article_id", "deletion_pending", "blob_deleted_at"];
    const mediaColumnChecks = await Promise.all(mediaColumns.map(async column => {
      try {
        await supabaseRequest("media_assets", {
          query: new URLSearchParams({ select: column, limit: "1" }).toString()
        });
        return { column, status: "ready" };
      } catch (error) {
        const upstreamStatus = Number.isInteger(error.statusCode) ? error.statusCode : null;
        return {
          column,
          status: upstreamStatus === 400 || upstreamStatus === 404 ? "missing" : "unavailable",
          reasonCode: error.code || (upstreamStatus ? "SUPABASE_HTTP_" + upstreamStatus : "SUPABASE_REQUEST_FAILED")
        };
      }
    }));
    const missingMediaColumns = mediaColumnChecks.filter(item => item.status === "missing").map(item => item.column);
    const unavailableMediaColumns = mediaColumnChecks.filter(item => item.status === "unavailable");
    const mediaSchema = {
      status: missingMediaColumns.length ? "migration_required" : unavailableMediaColumns.length ? "unavailable" : "ready",
      missingColumns: missingMediaColumns,
      unavailableColumns: unavailableMediaColumns.map(item => item.column)
    };
    const mediaSchemaReady = mediaSchema.status === "ready";
    const allReady = connected === tableNames.length && mediaSchemaReady;
    return res.status(200).json({
      service: "AI Chronicals News",
      ok: allReady,
      provider: "supabase",
      status: allReady ? "all_tables_and_media_schema_ready" : "partial_schema_or_access",
      probe: "read_only_select_all_tables_and_media_columns",
      connectedTables: connected,
      totalTables: tableNames.length,
      mediaSchema,
      tables,
      capabilities
    });
  }

  if (req.query?.supabase === "1") {
    if (!capabilities.supabaseConfigured) {
      return res.status(503).json({
        service: "AI Chronicals News",
        ok: false,
        provider: "supabase",
        status: "not_configured",
        probe: "read_only_select",
        capabilities
      });
    }
    try {
      await supabaseRequest("news_articles", {
        query: new URLSearchParams({ select: "id", limit: "1" }).toString()
      });
      return res.status(200).json({
        service: "AI Chronicals News",
        ok: true,
        provider: "supabase",
        status: "connected",
        probe: "read_only_select",
        table: "news_articles",
        capabilities
      });
    } catch (error) {
      const upstreamStatus = Number.isInteger(error.statusCode) ? error.statusCode : null;
      const status = upstreamStatus === 404
        ? "schema_not_ready"
        : upstreamStatus === 401 || upstreamStatus === 403
          ? "credentials_rejected"
          : error.code === "SUPABASE_URL_INVALID" || error.code === "SUPABASE_URL_HTTPS_REQUIRED"
            ? "invalid_configuration"
            : error.code === "SUPABASE_NETWORK_ERROR"
              ? "network_error"
              : "database_unavailable";
      return res.status(503).json({
        service: "AI Chronicals News",
        ok: false,
        provider: "supabase",
        status,
        upstreamStatus,
        reasonCode: error.code || (upstreamStatus ? "SUPABASE_HTTP_" + upstreamStatus : "SUPABASE_REQUEST_FAILED"),
        probe: "read_only_select",
        capabilities
      });
    }
  }

  if (req.query?.gemini === "1") {
    if (!process.env.GEMINI_API_KEY) {
      return res.status(503).json({ service: "AI Chronicals News", ok: false, provider: "gemini", status: "not_configured", capabilities });
    }
    try {
      const result = await generateGeminiText(
        "Reply with exactly: GEMINI_CONNECTION_OK",
        { maxOutputTokens: 256 }
      );
      const passed = result.text.includes("GEMINI_CONNECTION_OK");
      return res.status(passed ? 200 : 502).json({
        service: "AI Chronicals News",
        ok: passed,
        provider: "gemini",
        model: result.model,
        status: passed ? "connected" : "unexpected_response",
        test: "minimal_generate_content",
        usage: result.usage,
        capabilities
      });
    } catch (error) {
      const status = error.status === 401 || error.status === 403 ? 502 : 503;
      return res.status(status).json({
        service: "AI Chronicals News",
        ok: false,
        provider: "gemini",
        model: DEFAULT_MODEL,
        status: error.status === 401 || error.status === 403
          ? "key_rejected_or_access_denied"
          : error.code === "GEMINI_EMPTY_RESPONSE"
            ? (error.finishReason === "SAFETY" || error.finishReason === "BLOCKLIST" || error.promptBlockReason
              ? "response_blocked"
              : "empty_response")
            : "request_failed",
        diagnostic: error.code === "GEMINI_EMPTY_RESPONSE"
          ? { finishReason: error.finishReason, promptBlockReason: error.promptBlockReason }
          : undefined,
        error: error.message,
        capabilities
      });
    }
  }

  return res.status(200).json({
    service: "AI Chronicals News",
    status: "online",
    mode: "foundation",
    capabilities,
    publishing: "locked-pending-final-user-approval",
    checkedAt: new Date().toISOString()
  });
}
