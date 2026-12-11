import { isSafeHttpsUrl } from "./url-validation.js";
import { isAdminRequest } from "./admin-session.js";
import { timingSafeEqual } from "node:crypto";
import { del, get } from "@vercel/blob";
import { supabaseRequest } from "./supabase-rest.js";
import { saveUploadedMedia } from "./media-upload.js";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function adminOnly(req) {
  return isAdminRequest(req);
}



export function createMediaHandler(adapters = {}) {
  const list = adapters.list || (query => supabaseRequest("media_assets", { query }));
  const find = adapters.find || (id => supabaseRequest("media_assets", {
    query: new URLSearchParams({ select: "*", id: "eq." + id, limit: "1" }).toString()
  }));
  const update = adapters.update || ((id, body) => supabaseRequest("media_assets", {
    method: "PATCH", query: new URLSearchParams({ id: "eq." + id }).toString(), body
  }));
  const removeRecord = adapters.removeRecord || (id => supabaseRequest("media_assets", {
    method: "DELETE", query: new URLSearchParams({ id: "eq." + id }).toString(), prefer: "return=minimal"
  }));
  const getBlob = adapters.getBlob || get;
  const delBlob = adapters.delBlob || del;

  return async function handler(req, res) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (!adminOnly(req)) return res.status(401).json({ ok: false, error: "Admin authentication failed" });

    if (req.method === "GET") {
      if (!process.env.BLOB_READ_WRITE_TOKEN || !process.env.SUPABASE_URL ||
          !(process.env.SUPABASE_SERVICE_ROLE_KEY1 || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
        return res.status(503).json({ error: "Private media storage is not configured" });
      }
      const id = typeof req.query?.id === "string" ? req.query.id : "";
      try {
        if (!id) {
          const items = await list(new URLSearchParams({
            select: "id,media_type,alt_text,source_url,source_credit,ai_generated,rights_status,article_id,created_at",
            order: "created_at.desc", limit: "50"
          }).toString());
          return res.status(200).json({ ok: true, items: items || [], publication: "DISABLED" });
        }
        if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: "Valid media asset ID required" });
        const rows = await find(id);
        const asset = rows?.[0];
        if (!asset) return res.status(404).json({ error: "Media asset not found" });
        const blob = await getBlob(asset.blob_pathname, { access: "private", useCache: false });
        if (!blob || blob.statusCode !== 200 || !blob.stream) return res.status(404).json({ error: "Private media object not found" });
        const bytes = Buffer.from(await new Response(blob.stream).arrayBuffer());
        const mime = asset.media_type === "video" ? (asset.blob_pathname.endsWith(".webm") ? "video/webm" : "video/mp4")
          : asset.blob_pathname.endsWith(".jpg") ? "image/jpeg"
          : asset.blob_pathname.endsWith(".webp") ? "image/webp"
          : asset.blob_pathname.endsWith(".gif") ? "image/gif"
          : asset.blob_pathname.endsWith(".svg") ? "image/svg+xml" : "image/png";
        res.setHeader("Content-Type", mime);
        res.setHeader("Content-Disposition", 'inline; filename="newsroom-media"');
        res.setHeader("Cache-Control", "private, no-store");
        return res.status(200).send(bytes);
      } catch (error) {
        return res.status(error.statusCode || 502).json({ error: "Media library request failed", detail: error.message });
      }
    }

    if (req.method === "POST") {
      try {
        const asset = await (adapters.save || saveUploadedMedia)(req.body || {}, adapters.storage || {});
        return res.status(201).json({ ok: true, asset, aiGenerated: req.body?.aiGenerated === true, aiLabel: req.body?.aiGenerated === true ? "AI-GENERATED" : null, publication: "DISABLED" });
      } catch (error) {
        return res.status(error.statusCode || 502).json({ error: error.message, code: error.code || "MEDIA_UPLOAD_FAILED" });
      }
    }

    if (req.method === "PATCH") {
      const id = req.body?.id;
      if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: "Valid media asset ID required" });
      const patch = {};
      if (typeof req.body.altText === "string") patch.alt_text = req.body.altText.slice(0, 500);
      if (typeof req.body.sourceUrl === "string") {
        if (req.body.sourceUrl && !isSafeHttpsUrl(req.body.sourceUrl)) return res.status(400).json({ error: "Source URL must be a valid HTTPS URL without embedded credentials" });
        patch.source_url = req.body.sourceUrl.slice(0, 2000);
      }
      if (typeof req.body.sourceCredit === "string") patch.source_credit = req.body.sourceCredit.slice(0, 500);
      if (["pending_review","licensed","public_domain","permission_granted","rejected"].includes(req.body.rightsStatus)) patch.rights_status = req.body.rightsStatus;
      if (req.body.articleId === null || (typeof req.body.articleId === "string" && /^[0-9a-f-]{36}$/i.test(req.body.articleId))) {
        if (req.body.articleId) {
          const articles = await supabaseRequest("news_articles", { query: new URLSearchParams({ select: "id", id: "eq." + req.body.articleId, limit: "1" }).toString() });
          if (!articles?.length) return res.status(404).json({ error: "Associated article was not found" });
        }
        patch.article_id = req.body.articleId;
      }
      if (!Object.keys(patch).length) return res.status(400).json({ error: "No valid media metadata fields supplied" });
      try {
        await update(id, patch);
        return res.status(200).json({ ok: true, id, updated: Object.keys(patch), publication: "DISABLED" });
      } catch (error) {
        return res.status(error.statusCode || 502).json({ error: "Media metadata update failed", detail: error.message });
      }
    }

    if (req.method === "DELETE") {
      const id = typeof req.query?.id === "string" ? req.query.id : req.body?.id;
      if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return res.status(400).json({ error: "Valid media asset ID required" });
      try {
        const rows = await find(id);
        const asset = rows?.[0];
        if (!asset) return res.status(404).json({ error: "Media asset not found" });
        if (typeof asset.deletion_pending !== "boolean" || !("blob_deleted_at" in asset)) {
          return res.status(503).json({ error: "Retryable media deletion migration is required before deletion" });
        }
        // Persist a retryable tombstone before touching private storage. If a later
        // step fails, the asset remains discoverable and the next DELETE can resume.
        if (!asset.deletion_pending) await update(id, { deletion_pending: true });
        if (!asset.blob_deleted_at) {
          await delBlob(asset.blob_pathname, { access: "private" });
          await update(id, { blob_deleted_at: new Date().toISOString() });
        }
        await removeRecord(id);
        return res.status(200).json({ ok: true, deleted: id, publication: "DISABLED" });
      } catch (error) {
        return res.status(error.statusCode || 502).json({ error: "Media deletion failed; check storage and metadata consistency", detail: error.message });
      }
    }

    res.setHeader("Allow", "GET, POST, PATCH, DELETE");
    return res.status(405).json({ error: "Method not allowed" });
  };
}

export default createMediaHandler();
