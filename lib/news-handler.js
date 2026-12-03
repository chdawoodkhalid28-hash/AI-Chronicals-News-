import { supabaseRequest } from "./supabase-rest.js";
import { EDITORIAL_STATUSES, validateArticleInput, canMarkVerified } from "./news-validation.js";

function responseError(res, error) {
  const status = Number.isInteger(error.statusCode) ? error.statusCode : 502;
  // Database messages can name tables, constraints or columns; keep them server-side only.
  if (status !== 503) console.error("news-handler database error", { status, message: error.message });
  return res.status(status).json({
    error: status === 503 ? error.message : "News database operation failed",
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
        await supabaseRequest("editorial_events", {
          method: "POST",
          body: { article_id: article.id, new_status: "pending_verification", note: "Article created; publication remains disabled.", actor: "admin" }
        });
      } catch (error) {
        const sourceRollback = new URLSearchParams({ article_id: "eq." + article.id });
        const articleRollback = new URLSearchParams({ id: "eq." + article.id });
        await supabaseRequest("news_sources", { method: "DELETE", query: sourceRollback.toString(), prefer: "return=minimal" }).catch(() => {});
        await supabaseRequest("news_articles", { method: "DELETE", query: articleRollback.toString(), prefer: "return=minimal" }).catch(() => {});
        throw error;
      }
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
        const existingSourceRows = await supabaseRequest("news_sources", {
          query: new URLSearchParams({ select: "*", article_id: "eq." + id }).toString()
        }) || [];
        const updatedRows = await supabaseRequest("news_articles", {
          method: "PATCH",
          query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq." + current.editorial_status }).toString(),
          body: { ...validated.article, editorial_status: "pending_verification", publication_status: "disabled" }
        });
        const article = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
        if (!article) {
          return res.status(409).json({ error: "Article changed while being edited; refresh and retry", publication: "NOT_PUBLISHED" });
        }
        let sourcesChanged = false;
        try {
          await supabaseRequest("news_sources", {
            method: "DELETE",
            query: new URLSearchParams({ article_id: "eq." + id }).toString(),
            prefer: "return=minimal"
          });
          sourcesChanged = true;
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
        } catch (error) {
          if (sourcesChanged) {
            await supabaseRequest("news_sources", {
              method: "DELETE",
              query: new URLSearchParams({ article_id: "eq." + id }).toString(),
              prefer: "return=minimal"
            }).catch(rollbackError => console.error("source cleanup rollback failed", { articleId: id, message: rollbackError.message }));
            if (existingSourceRows.length) {
              await supabaseRequest("news_sources", {
                method: "POST",
                body: existingSourceRows.map(({ id: sourceId, created_at, updated_at, ...source }) => source)
              }).catch(rollbackError => console.error("source restore rollback failed", { articleId: id, message: rollbackError.message }));
            }
          }
          await supabaseRequest("news_articles", {
            method: "PATCH",
            query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq.pending_verification" }).toString(),
            body: {
              headline: current.headline,
              summary: current.summary,
              body: current.body,
              language: current.language,
              category: current.category,
              assigned_desk: current.assigned_desk,
              editorial_status: current.editorial_status,
              verification_notes: current.verification_notes || null,
              publication_status: "disabled"
            }
          }).catch(rollbackError => console.error("article edit rollback failed", { articleId: id, message: rollbackError.message }));
          throw error;
        }
        return res.status(200).json({ ok: true, item: { ...article, sources: validated.sources }, publication: "NOT_PUBLISHED" });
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
      if (nextStatus === "verified" && process.env.NEWS_PUBLISHING_ENABLED === "true") {
        const updatedRows = await supabaseRequest("news_articles", {
          method: "PATCH",
          query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq." + current.editorial_status }).toString(),
          body: { editorial_status: "verified", verification_notes: note, publication_status: "published" }
        });
        const item = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
        if (!item) {
          return res.status(409).json({ error: "Article changed during verification; refresh and retry", publication: "NOT_PUBLISHED" });
        }
        try {
          await supabaseRequest("editorial_events", {
            method: "POST",
            body: {
              article_id: id,
              previous_status: current.editorial_status,
              new_status: "published",
              note: "Admin verified the article and source checks passed; automatically published to the website. Video remains disabled.",
              actor: "admin"
            }
          });
        } catch (error) {
          await supabaseRequest("news_articles", {
            method: "PATCH",
            query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq.verified", publication_status: "eq.published" }).toString(),
            body: {
              editorial_status: current.editorial_status,
              verification_notes: current.verification_notes || null,
              publication_status: "disabled"
            }
          }).catch(rollbackError => console.error("verification publication rollback failed", { articleId: id, message: rollbackError.message }));
          throw error;
        }
        return res.status(200).json({ ok: true, item, publication: "PUBLISHED" });
      }
      if (nextStatus === "approved_not_published" && process.env.NEWS_PUBLISHING_ENABLED !== "true") {
        return res.status(423).json({ error: "Website publishing is temporarily frozen by configuration", publication: "NOT_PUBLISHED" });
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
          query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq.verified" }).toString(),
          body: { editorial_status: "approved_not_published", verification_notes: note, publication_status: "published" }
        });
        const item = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
        if (!item) {
          return res.status(409).json({
            error: "Article changed during approval; refresh the newsroom and review it again",
            publication: "NOT_PUBLISHED"
          });
        }
        try {
          await supabaseRequest("editorial_events", {
            method: "POST",
            body: { article_id: id, previous_status: current.editorial_status, new_status: "approved_not_published", note: "Admin approved; automatically published to website. Video remains disabled.", actor: "admin" }
          });
        } catch (error) {
          // Compensate if the audit write fails: never leave an article published without its approval event.
          await supabaseRequest("news_articles", {
            method: "PATCH",
            query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq.approved_not_published" }).toString(),
            body: {
              editorial_status: current.editorial_status,
              verification_notes: current.verification_notes || null,
              publication_status: "disabled"
            }
          }).catch(rollbackError => console.error("approval rollback failed", { articleId: id, message: rollbackError.message }));
          throw error;
        }
        return res.status(200).json({ ok: true, item, publication: "PUBLISHED" });
      }
      const updatedRows = await supabaseRequest("news_articles", {
        method: "PATCH",
        query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq." + current.editorial_status }).toString(),
        body: { editorial_status: nextStatus, verification_notes: note, publication_status: "disabled" }
      });
      const updatedItem = Array.isArray(updatedRows) ? updatedRows[0] : updatedRows;
      if (!updatedItem) {
        return res.status(409).json({ error: "Article changed during review; refresh and retry", publication: "NOT_PUBLISHED" });
      }
      try {
        await supabaseRequest("editorial_events", {
          method: "POST",
          body: { article_id: id, previous_status: current.editorial_status, new_status: nextStatus, note, actor: "admin" }
        });
      } catch (error) {
        await supabaseRequest("news_articles", {
          method: "PATCH",
          query: new URLSearchParams({ id: "eq." + id, editorial_status: "eq." + nextStatus }).toString(),
          body: {
            editorial_status: current.editorial_status,
            verification_notes: current.verification_notes || null,
            publication_status: "disabled"
          }
        }).catch(rollbackError => console.error("editorial status rollback failed", { articleId: id, message: rollbackError.message }));
        throw error;
      }
      return res.status(200).json({
        ok: true,
        item: updatedItem,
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
