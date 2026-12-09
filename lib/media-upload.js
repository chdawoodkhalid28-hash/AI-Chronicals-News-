import { isSafeHttpsUrl } from "./url-validation.js";
import { randomUUID } from "node:crypto";
import { del, put } from "@vercel/blob";
import { supabaseRequest } from "./supabase-rest.js";

const MAX_BYTES = 3 * 1024 * 1024;
const TYPES = new Map([
  ["image/jpeg", { ext: "jpg", mediaType: "image" }],
  ["image/png", { ext: "png", mediaType: "image" }],
  ["image/webp", { ext: "webp", mediaType: "image" }],
  ["image/gif", { ext: "gif", mediaType: "image" }],
  ["image/svg+xml", { ext: "svg", mediaType: "image" }],
  ["video/mp4", { ext: "mp4", mediaType: "video" }],
  ["video/webm", { ext: "webm", mediaType: "video" }]
]);

function fail(message, statusCode = 400, code = "MEDIA_UPLOAD_INVALID") {
  const error = new Error(message);
  error.statusCode = statusCode;
  error.code = code;
  return error;
}

function validateSvg(bytes) {
  const svg = bytes.toString("utf8");
  if (svg.length > MAX_BYTES || !/^\s*<svg\b/i.test(svg) || !/<\/svg>\s*$/i.test(svg)) return false;
  if (/<!DOCTYPE|<!ENTITY|<\?|<!--|<\s*(script|foreignObject|iframe|object|embed|style)\b|\bon[a-z]+\s*=|javascript:|data:/i.test(svg)) return false;
  const allowedTags = new Set(["svg","g","path","rect","circle","ellipse","line","polyline","polygon","text","tspan","title","desc","defs","linearGradient","radialGradient","stop"]);
  const allowedAttrs = new Set(["xmlns","width","height","viewBox","role","aria-labelledby","id","x","y","x1","y1","x2","y2","cx","cy","r","rx","ry","d","points","fill","fill-opacity","stroke","stroke-width","stroke-dasharray","stroke-linecap","stroke-linejoin","stroke-opacity","opacity","font-family","font-size","font-weight","font-style","letter-spacing","text-anchor","offset","stop-color","stop-opacity","transform"]);
  const tokens = svg.match(/<[^>]*>/g) || [];
  if (!tokens.length) return false;
  const stack = [];
  for (const token of tokens) {
    if (/^<\//.test(token)) {
      if (!/^<\/([A-Za-z][\w-]*)\s*>$/.test(token)) return false;
      const tag = token.match(/^<\/([A-Za-z][\w-]*)/)[1];
      if (!allowedTags.has(tag) || stack.pop() !== tag) return false;
      continue;
    }
    const match = token.match(/^<([A-Za-z][\w-]*)([\s\S]*?)\s*\/?>(?:)$/);
    if (!match || !allowedTags.has(match[1])) return false;
    const attrs = match[2];
    const attrPattern = /([A-Za-z_:][\w:.-]*)\s*=\s*("[^"]*"|'[^']*')/g;
    let attr;
    while ((attr = attrPattern.exec(attrs))) {
      if (!allowedAttrs.has(attr[1])) return false;
      const value = attr[2].slice(1,-1);
      if (/[<>]|javascript:|data:/i.test(value)) return false;
      if (/url\s*\(/i.test(value) && !(attr[1] === "fill" && /^url\(#[A-Za-z][\w-]*\)$/.test(value))) return false;
    }
    if (attrs.replace(attrPattern, "").trim()) return false;
    if (!/\/>$/.test(token)) stack.push(match[1]);
  }
  return stack.length === 0;
}

function matchesSignature(bytes, mime) {
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
  if (mime === "image/gif") return bytes.subarray(0, 6).toString("ascii").match(/^GIF8[79]a$/);
  if (mime === "image/svg+xml") return validateSvg(bytes);
  if (mime === "image/webp") return bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP";
  if (mime === "video/mp4") return bytes.length >= 12 && bytes.toString("ascii", 4, 8) === "ftyp";
  if (mime === "video/webm") return bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a,0x45,0xdf,0xa3]));
  return false;
}



function configured() {
  if (!process.env.BLOB_READ_WRITE_TOKEN) throw fail("Private Blob storage is not configured", 503, "BLOB_NOT_CONFIGURED");
  if (!process.env.SUPABASE_URL || !(process.env.SUPABASE_SERVICE_ROLE_KEY1 || process.env.SUPABASE_SERVICE_ROLE_KEY)) {
    throw fail("Supabase media metadata storage is not configured", 503, "SUPABASE_NOT_CONFIGURED");
  }
}

export async function saveUploadedMedia(input, adapters = {}) {
  configured();
  if (!input || typeof input.data !== "string" || !input.data.trim()) throw fail("Base64 media data is required");
  const mime = String(input.mimeType || "").toLowerCase();
  const type = TYPES.get(mime);
  if (!type) throw fail("Only JPEG, PNG, WebP, GIF, safe SVG, MP4 and WebM files are supported");
  const encoded = input.data.replace(/^data:[^,]+,/, "");
  if (encoded.length > Math.ceil(MAX_BYTES * 4 / 3) + 8) throw fail("Media exceeds the 3 MB upload limit", 413, "MEDIA_TOO_LARGE");
  const bytes = Buffer.from(encoded, "base64");
  if (!bytes.length || bytes.length > MAX_BYTES) throw fail("Media must be between 1 byte and 3 MB", 413, "MEDIA_TOO_LARGE");
  if (!matchesSignature(bytes, mime)) throw fail("File contents do not match the declared media type");
  const sourceUrl = String(input.sourceUrl || "").trim();
  if (sourceUrl && !isSafeHttpsUrl(sourceUrl)) throw fail("Source URL must be a valid HTTPS URL without embedded credentials");
  const articleId = typeof input.articleId === "string" && input.articleId ? input.articleId : null;
  if (articleId && !/^[0-9a-f-]{36}$/i.test(articleId)) throw fail("A valid article ID is required");
  if (articleId) {
    const articles = await (adapters.findArticle || (id => supabaseRequest("news_articles", {
      query: new URLSearchParams({ select: "id", id: "eq." + id, limit: "1" }).toString()
    })))(articleId);
    if (!articles || !articles.length) throw fail("Associated article was not found", 404, "ARTICLE_NOT_FOUND");
  }
  const pathname = "newsroom-media/" + Date.now() + "-" + randomUUID() + "." + type.ext;
  const upload = adapters.upload || ((path, data, options) => put(path, data, options));
  const remove = adapters.remove || (path => del(path, { access: "private" }));
  const insert = adapters.insert || (record => supabaseRequest("media_assets", { method: "POST", body: record }));
  let uploadedPath = "";
  try {
    const result = await upload(pathname, bytes, {
      access: "private",
      addRandomSuffix: false,
      contentType: mime,
      cacheControlMaxAge: 60
    });
    uploadedPath = result?.pathname || pathname;
    const record = {
      blob_pathname: uploadedPath,
      media_type: type.mediaType,
      alt_text: String(input.altText || "").trim().slice(0, 500),
      source_url: sourceUrl.slice(0, 2000),
      source_credit: String(input.sourceCredit || "").trim().slice(0, 500),
      ai_generated: input.aiGenerated === true,
      rights_status: ["licensed","public_domain","permission_granted","rejected"].includes(input.rightsStatus)
        ? input.rightsStatus : "pending_review",
      ...(articleId ? { article_id: articleId } : {})
    };
    const saved = await insert(record);
    const asset = Array.isArray(saved) ? saved[0] : saved;
    if (!asset?.id) throw new Error("Supabase did not return a media asset ID");
    return { id: asset.id, mediaType: type.mediaType, mimeType: mime, bytes: bytes.length, rightsStatus: record.rights_status, associated: Boolean(articleId) };
  } catch (error) {
    if (uploadedPath) {
      try { await remove(uploadedPath); } catch { /* Preserve the original failure. */ }
    }
    throw error;
  }
}
