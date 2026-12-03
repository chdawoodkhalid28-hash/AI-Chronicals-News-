import { randomUUID } from "node:crypto";
import { handleUpload } from "@vercel/blob/client";
import { supabaseRequest } from "../../lib/supabase-rest.js";
import { isAdminRequest } from "../../lib/admin-auth.js";
import { ALLOWED_RIGHTS_STATUS, isValidSourceUrl } from "../../lib/media-validation.js";

export const config = { api: { bodyParser: { sizeLimit: "1mb" } } };

const VIDEO_TYPES = Object.freeze({ "video/mp4": "mp4", "video/webm": "webm" });
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fail(res, status, error) {
  return res.status(status).json({ ok: false, error });
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return fail(res, 405, "Method not allowed");
  }

  try {
    const result = await handleUpload({
      request: req,
      body: req.body,
      onBeforeGenerateToken: async (_pathname, clientPayload) => {
        if (!isAdminRequest(req)) throw new Error("Admin authentication required");
        let metadata;
        try { metadata = JSON.parse(clientPayload || "{}"); } catch { throw new Error("Invalid upload metadata"); }
        const contentType = typeof metadata.contentType === "string" ? metadata.contentType.toLowerCase() : "";
        const extension = VIDEO_TYPES[contentType];
        const altText = typeof metadata.altText === "string" ? metadata.altText.trim() : "";
        const rightsStatus = typeof metadata.rightsStatus === "string" ? metadata.rightsStatus : "pending_review";
        const sourceUrl = typeof metadata.sourceUrl === "string" ? metadata.sourceUrl.trim() : "";
        const articleId = typeof metadata.articleId === "string" && metadata.articleId ? metadata.articleId : null;
        if (!extension) throw new Error("Only MP4 and WebM videos are allowed");
        if (altText.length > 500) throw new Error("Alt text must be 500 characters or fewer");
        if (!ALLOWED_RIGHTS_STATUS.includes(rightsStatus)) throw new Error("Invalid media rights status");
        if (!isValidSourceUrl(sourceUrl)) throw new Error("Source URL must be HTTPS and valid");
        if (articleId && !UUID.test(articleId)) throw new Error("Invalid article ID");
        if (articleId) {
          const articles = await supabaseRequest("news_articles", {
            query: new URLSearchParams({ select: "id", id: "eq." + articleId, limit: "1" }).toString()
          });
          if (!articles?.length) throw new Error("Selected news article was not found");
        }
        const id = randomUUID();
        return {
          pathname: "news-media/" + id + "." + extension,
          addRandomSuffix: false,
          allowedContentTypes: [contentType],
          maximumSizeInBytes: MAX_VIDEO_BYTES,
          multipart: true,
          tokenPayload: JSON.stringify({ id, altText, rightsStatus, sourceUrl, articleId, contentType })
        };
      },
      onUploadCompleted: async ({ blob, tokenPayload }) => {
        const metadata = JSON.parse(tokenPayload);
        if (!VIDEO_TYPES[metadata.contentType] || blob.contentType !== metadata.contentType || !String(blob.pathname || "").startsWith("news-media/")) {
          throw new Error("Uploaded video metadata failed validation");
        }
        const existing = await supabaseRequest("media_assets", {
          query: new URLSearchParams({ select: "id", id: "eq." + metadata.id, limit: "1" }).toString()
        });
        if (existing?.length) return;
        await supabaseRequest("media_assets", {
          method: "POST",
          body: {
            id: metadata.id,
            article_id: metadata.articleId,
            blob_pathname: blob.pathname,
            media_type: "other",
            alt_text: metadata.altText,
            source_url: metadata.sourceUrl,
            rights_status: metadata.rightsStatus,
            created_at: new Date().toISOString()
          }
        });
      }
    });
    return res.status(200).json(result);
  } catch (error) {
    console.error("admin video upload failed", { message: error.message });
    const status = /authentication|required/i.test(error.message) ? 401 : 400;
    return fail(res, status, error.message || "Video upload failed");
  }
}
