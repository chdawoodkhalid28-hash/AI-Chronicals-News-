import { supabaseRequest } from "./supabase-rest.js";
import { EDITORIAL_STATUSES, validateArticleInput, canMarkVerified } from "./news-validation.js";

function responseError(res, error) {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 502;
  return res.status(status).json({
    error: status === 503 ? error.message : "News database operation failed",
    detail: status === 503 ? undefined : error.message,
    publication: "NOT_PUBLISHED"
  });
}

const validId = value => typeof value === "string" && /^[0-9a-f-]{36}$/i.test(value);

export async function handleNewsRequest(req, res) {
  try {
    if (req.method === "GET") {
      const params = new URLSearchParams({ select: "*", order: "created_at.desc", limit: "100" });
      const status = typeof req.query?.status === "string" ? req.query.status : "";
      if (status && EDITORIAL_STATUSES.has(status)) params.set("editorial_status", "eq." + status);
      const rows = await supabaseRequest("news_articles", { query: params.toString() }) || [];
      const ids = rows.map(row => row.id);
      let sources = [];
      if (ids.length) {
        const sourceParams = new URLSearchParams({ select: "*", article_id: "in.(" + ids.join(",") + ")", order: "created_at.asc" });
        sources = await supabaseRequest("news_sources", { query: sourceParams.toString() }) || [];
      }
      const grouped = new Map();
      for (const source of sources) {
        if (!grouped.has(source.article_id)) grouped.set(source.article_id, []);
        grouped.get(source.article_id).push(source);
      }
      return res.status(200).json({
        ok: true,
        items: rows.map(row => ({ ...row, sources: grouped.get(row.id) || [] })),
        publication: "NOT_PUBLISHED"
      });
    }

    if (req.method === "POST") {
      const validated = validateArticleInput(req.body && req.body.article);
      if (!validated.ok) return res.status(400).json({ error: validated.error, publication: "NOT_PUBLISHED" });
      const inserted = await supabaseRequest("news_articles", { method: "POST", body: validated.article });
      const article = Array.isArray(inserted) ? inserted[0] : inserted;
      if (!article?.id) throw new Error("Database did not return the created article ID");
      try {
        if (validated.sources.length) {
          await supabaseRequest("news_sources", {
            method: "POST",
            body: validated.sources.map(source => ({ ...source, article_id: article.id }))
          });
        }
      } catch (error) {
        const rollback = new URLSearchParams({ id: "eq." + article.id });
        await supabaseRequest("news_articles", { method: "DELETE", query: rollback.toString(), prefer: "return=minimal" }).catch(() => {});
        throw error;
      }
      await supabaseRequest("editorial_events", {
        method: "POST",
        body: { article_id: article.id, new_status: "pending_verification", note: "Article created; publication remains disabled.", actor: "admin" }
      });
      return res.status(201).json({ ok: true, item: { ...article, sources: validated.sources }, publication: "NOT_PUBLISHED" });
    }

    if (req.method === "PATCH") {
      const id = typeof req.body?.id === "string" ? req.body.id : "";
      if (!validId(id)) return res.status(400).json({ error: "Valid article ID is required", publication: "NOT_PUBLISHED" });
      const currentRows = await supabaseRequest("news_articles", {
        query: new URLSearchParams({ select: "*", id: "eq." + id, limit: "1" }).toString()
      });
      const current = currentRows && currentRows[0];
      if (!current) return res.status(404).json({ error: "Article not found", publication: "NOT_PUBLISHED" });

      if (req.body?.article && typeof req.body.article === "object") {
        const validated = validateArticleInput(req.body.article);
        if (!validated.ok) return res.status(400).json({ error: validated.error, publication: "NOT_PUBLISHED" });
        const updatedRows = await supabaseRequest("news_articles", {
          method: "PATCH",
          query: new URLSearchParams({ id: "eq." + id }).toString(),
          body: { ...validated.article, editorial_status: "pending_verification", publication_status: "disabled" }
        });
        await supabaseRequest("news_sources", {
          method: "DELETE",
          query: new URLSearchParams({ article_id: "eq." + id }).toString(),
          prefer: "return=minimal"
        });
        if (validated.sources.length) {
          await supabaseRequest("news_sources", {
            method: "POST",
            body: validated.sources.map(source => ({ ...source, article_id: id }))
          });
        }
        await supabaseRequest("editorial_events", {
          method: "POST",
          body: { article_id: id, previous_status: current.editorial_status, new_status: "pending_verification", note: "Article content or sources edited; verification must be repeated.", actor: "admin" }
        });
        const article = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
        return res.status(200).json({ ok: true, item: { ...article, sources: validated.sources }, publication: "NOT_PUBLISHED" });
      }

      if (req.body?.publish === true) {
        if (current.editorial_status !== "approved_not_published") {
          return res.status(409).json({ error: "Only an admin-approved article can be published", publication: "NOT_PUBLISHED" });
        }
        const publishSources = await supabaseRequest("news_sources", {
          query: new URLSearchParams({ select: "*", article_id: "eq." + id }).toString()
        }) || [];
        if (!canMarkVerified(publishSources)) {
          return res.status(409).json({ error: "Publishing requires two independent sources or one official source", publication: "NOT_PUBLISHED" });
        }
        const updatedRows = await supabaseRequest("news_articles", {
          method: "PATCH",
          query: new URLSearchParams({ id: "eq." + id }).toString(),
          body: { publication_status: "published" }
        });
        await supabaseRequest("editorial_events", {
          method: "POST",
          body: { article_id: id, previous_status: current.editorial_status, new_status: "published", note: "Explicit admin website publication", actor: "admin" }
        });
        return res.status(200).json({
          ok: true,
          item: Array.isArray(updatedRows) ? updatedRows[0] : updatedRows,
          publication: "PUBLISHED"
        });
      }

      const nextStatus = typeof req.body?.editorialStatus === "string" ? req.body.editorialStatus : "";
      const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 3000) : "";
      if (!EDITORIAL_STATUSES.has(nextStatus)) {
        return res.status(400).json({ error: "A valid editorial status or article update is required", publication: "NOT_PUBLISHED" });
      }
      const sourceRows = await supabaseRequest("news_sources", {
        query: new URLSearchParams({ select: "*", article_id: "eq." + id }).toString()
      }) || [];
      if (nextStatus === "verified" && !canMarkVerified(sourceRows)) {
        return res.status(409).json({ error: "Verification requires two independent sources or one official source", publication: "NOT_PUBLISHED" });
      }
      if (nextStatus === "verified") {
        const updatedRows = await supabaseRequest("news_articles", {
          method: "PATCH",
          query: new URLSearchParams({ id: "eq." + id }).toString(),
          body: { editorial_status: "verified", verification_notes: note, publication_status: "published" }
        });
        await supabaseRequest("editorial_events", {
          method: "POST",
          body: {
            article_id: id,
            previous_status: current.editorial_status,
            new_status: "published",
            note: "Admin completed verification; article automatically published to the website. Video remains disabled.",
            actor: "admin"
          }
        });
        const item = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
        return res.status(200).json({ ok: true, item, publication: "PUBLISHED" });
      }
      if (nextStatus === "approved_not_published" && current.editorial_status !== "verified") {
        return res.status(409).json({ error: "Only a verified article can be approved", publication: "NOT_PUBLISHED" });
      }
      if (nextStatus === "approved_not_published") {
        if (!canMarkVerified(sourceRows)) {
          return res.status(409).json({ error: "Approval and automatic publication require two independent sources or one official source", publication: "NOT_PUBLISHED" });
        }
        const updatedRows = await supabaseRequest("news_articles", {
          method: "PATCH",
          query: new URLSearchParams({ id: "eq." + id }).toString(),
          body: { editorial_status: "approved_not_published", verification_notes: note, publication_status: "published" }
        });
        await supabaseRequest("editorial_events", {
          method: "POST",
          body: { article_id: id, previous_status: current.editorial_status, new_status: "approved_not_published", note: "Admin approved; automatically published to website. Video remains disabled.", actor: "admin" }
        });
        const item = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
        return res.status(200).json({ ok: true, item, publication: "PUBLISHED" });
      }
      const updatedRows = await supabaseRequest("news_articles", {
        method: "PATCH",
        query: new URLSearchParams({ id: "eq." + id }).toString(),
        body: { editorial_status: nextStatus, verification_notes: note, publication_status: "disabled" }
      });
      await supabaseRequest("editorial_events", {
        method: "POST",
        body: { article_id: id, previous_status: current.editorial_status, new_status: nextStatus, note, actor: "admin" }
      });
      return res.status(200).json({
        ok: true,
        item: Array.isArray(updatedRows) ? updatedRows[0] : updatedRows,
        publication: "NOT_PUBLISHED"
      });
    }

    if (req.method === "DELETE") {
      const id = typeof req.body?.id === "string" ? req.body.id : "";
      if (!validId(id) || req.body?.confirmDelete !== true) {
        return res.status(400).json({ error: "Valid article ID and confirmDelete=true are required", publication: "NOT_PUBLISHED" });
      }
      const rows = await supabaseRequest("news_articles", {
        query: new URLSearchParams({ select: "id", id: "eq." + id, limit: "1" }).toString()
      });
      if (!rows?.length) return res.status(404).json({ error: "Article not found", publication: "NOT_PUBLISHED" });
      await supabaseRequest("news_articles", {
        method: "DELETE",
        query: new URLSearchParams({ id: "eq." + id }).toString(),
        prefer: "return=minimal"
      });
      return res.status(200).json({ ok: true, deletedId: id, publication: "NOT_PUBLISHED" });
    }

    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return res.status(405).json({ error: "Method not allowed", publication: "NOT_PUBLISHED" });
  } catch (error) {
    return responseError(res, error);
  }
}
