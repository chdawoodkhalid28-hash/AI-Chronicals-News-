import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import { del, get, put } from "@vercel/blob";
import { supabaseRequest } from "../../lib/supabase-rest.js";
import { isAdminRequest } from "../../lib/admin-auth.js";
import { ALLOWED_IMAGE_TYPES, ALLOWED_RIGHTS_STATUS, isValidSourceUrl, validateImageBuffer } from "../../lib/media-validation.js";

export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(res, status, error) {
  return res.status(status).json({ ok: false, error });
}

function mediaUrl(req, id) {
  return "/api/admin/media?id=" + encodeURIComponent(id);
}

async function getMedia(id) {
  const rows = await supabaseRequest("media_assets", {
    query: new URLSearchParams({ select: "*", id: "eq." + id, limit: "1" }).toString()
  });
  return rows?.[0] || null;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Vary", "Cookie, Authorization");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");

  const admin = isAdminRequest(req);
  const requestedImageId = typeof req.query?.id === "string" ? req.query.id : "";
  if (!admin && !(req.method === "GET" && requestedImageId)) return fail(res, 401, "Admin authentication required");
  if (!process.env.BLOB_READ_WRITE_TOKEN) return fail(res, 503, "Private Blob storage is not configured");

  try {
    if (req.method === "GET") {
      const id = typeof req.query?.id === "string" ? req.query.id : "";
      if (id) {
        if (!UUID.test(id)) return fail(res, 400, "Invalid media ID");
        const item = await getMedia(id);
        if (!item || !["image", "other"].includes(item.media_type) || item.rights_status === "rejected") return fail(res, 404, "Media not found");
        if (!admin && item.media_type !== "image") return fail(res, 404, "Published image not found");
        if (!admin) {
          if (!item.article_id || !["licensed", "public_domain", "permission_granted"].includes(item.rights_status)) {
            return fail(res, 404, "Published image not found");
          }
          const articles = await supabaseRequest("news_articles", {
            query: new URLSearchParams({ select: "publication_status", id: "eq." + item.article_id, limit: "1" }).toString()
          });
          if (!articles?.[0] || articles[0].publication_status !== "published") {
            return fail(res, 404, "Published image not found");
          }
        }
        const extension = String(item.blob_pathname || "").split(".").pop().toLowerCase();
        const contentType = ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", mp4: "video/mp4", webm: "video/webm" })[extension];
        const expectedType = item.media_type === "image" ? contentType?.startsWith("image/") : contentType?.startsWith("video/");
        if (!contentType || !expectedType) return fail(res, 415, "Unsupported media format");
        const blob = await get(item.blob_pathname, { access: "private", useCache: false });
        if (!blob || blob.statusCode !== 200 || !blob.stream) return fail(res, 404, "Image file not found");
        res.setHeader("Content-Type", contentType);
        res.setHeader("Content-Disposition", item.media_type === "other" ? "inline; filename=\"news-video\"" : "inline; filename=\"news-image\"");
        res.setHeader("Accept-Ranges", "none");
        return Readable.fromWeb(blob.stream).pipe(res);
      }

      const articleId = typeof req.query?.articleId === "string" ? req.query.articleId : "";
      const query = new URLSearchParams({ select: "*", order: "created_at.desc", limit: "100" });
      if (articleId) {
        if (!UUID.test(articleId)) return fail(res, 400, "Invalid article ID");
        query.set("article_id", "eq." + articleId);
      }
      const items = await supabaseRequest("media_assets", { query: query.toString() }) || [];
      return res.status(200).json({ ok: true, items: items.map(item => ({
        ...item,
        image_url: item.media_type === "image" ? mediaUrl(req, item.id) : null, media_url: mediaUrl(req, item.id)
      })) });
    }

    if (req.method === "POST") {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const altText = typeof body.altText === "string" ? body.altText.trim() : "";
      const rightsStatus = typeof body.rightsStatus === "string" ? body.rightsStatus : "pending_review";
      const sourceUrl = typeof body.sourceUrl === "string" ? body.sourceUrl.trim() : "";
      const articleId = typeof body.articleId === "string" && body.articleId ? body.articleId : null;
      const contentType = typeof body.contentType === "string" ? body.contentType.toLowerCase() : "";
      const encoded = typeof body.fileBase64 === "string" ? body.fileBase64 : "";

      if (!Object.hasOwn(ALLOWED_IMAGE_TYPES, contentType)) return fail(res, 415, "Only JPEG, PNG, WebP and GIF images are allowed");
      if (altText.length > 500) return fail(res, 400, "Alt text must be 500 characters or fewer");
      if (!ALLOWED_RIGHTS_STATUS.includes(rightsStatus)) return fail(res, 400, "Invalid image rights status");
      if (!isValidSourceUrl(sourceUrl)) return fail(res, 400, "Original source URL must be a valid HTTPS URL without embedded credentials and 2048 characters or fewer");
      if (articleId && !UUID.test(articleId)) return fail(res, 400, "Invalid article ID");
      if (!/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return fail(res, 400, "A valid image file is required");

      const buffer = Buffer.from(encoded, "base64");
      if (buffer.toString("base64") !== encoded) return fail(res, 400, "Invalid base64 image data");
      if (!validateImageBuffer(buffer, contentType)) return fail(res, 415, "Image content does not match its declared format or exceeds 2.5 MB");
      if (articleId) {
        const articleRows = await supabaseRequest("news_articles", {
          query: new URLSearchParams({ select: "id", id: "eq." + articleId, limit: "1" }).toString()
        });
        if (!articleRows?.length) return fail(res, 404, "Selected news article was not found");
      }

      const id = randomUUID();
      const extension = ALLOWED_IMAGE_TYPES[contentType];
      const pathname = "news-media/" + id + "." + extension;
      const blob = await put(pathname, buffer, {
        access: "private",
        addRandomSuffix: false,
        contentType,
        cacheControlMaxAge: 31536000
      });

      try {
        const row = {
          id,
          article_id: articleId,
          blob_pathname: blob.pathname,
          media_type: "image",
          alt_text: altText,
          source_url: sourceUrl,
          rights_status: rightsStatus,
          created_at: new Date().toISOString()
        };
        const inserted = await supabaseRequest("media_assets", { method: "POST", body: row });
        const item = Array.isArray(inserted) ? inserted[0] : inserted;
        return res.status(201).json({ ok: true, item: { ...item, image_url: mediaUrl(req, id) } });
      } catch (error) {
        await del(blob.pathname, { access: "private" }).catch(cleanupError => {
          console.error("orphan media cleanup failed", { pathname: blob.pathname, message: cleanupError.message });
        });
        throw error;
      }
    }

    if (req.method === "DELETE") {
      const id = typeof req.body?.id === "string" ? req.body.id : "";
      if (!UUID.test(id) || req.body?.confirmDelete !== true) {
        return fail(res, 400, "Valid media ID and confirmDelete=true are required");
      }
      const item = await getMedia(id);
      if (!item) return fail(res, 404, "Image not found");
      await supabaseRequest("media_assets", {
        method: "DELETE",
        query: new URLSearchParams({ id: "eq." + id }).toString(),
        prefer: "return=minimal"
      });
      let storageCleanup = "complete";
      try {
        await del(item.blob_pathname, { access: "private" });
      } catch (cleanupError) {
        storageCleanup = "pending";
        console.error("deleted media row but Blob cleanup failed", { mediaId: id, message: cleanupError.message });
      }
      return res.status(200).json({ ok: true, deletedId: id, storageCleanup });
    }

    res.setHeader("Allow", "GET, POST, DELETE");
    return fail(res, 405, "Method not allowed");
  } catch (error) {
    const status = Number.isInteger(error.statusCode) ? error.statusCode : 502;
    console.error("admin media operation failed", { status, message: error.message });
    return fail(res, status, status === 503 ? error.message : "Image storage or database operation failed");
  }
}
