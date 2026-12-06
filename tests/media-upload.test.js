import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  ALLOWED_IMAGE_TYPES,
  ALLOWED_RIGHTS_STATUS,
  MAX_IMAGE_BYTES,
  isValidSourceUrl,
  validateImageBuffer
} from "../lib/media-validation.js";

test("accepts matching JPEG, PNG, WebP and GIF signatures", () => {
  assert.equal(validateImageBuffer(Buffer.from([0xff, 0xd8, 0xff, 0x00]), "image/jpeg"), true);
  assert.equal(validateImageBuffer(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), "image/png"), true);
  assert.equal(validateImageBuffer(Buffer.from("RIFF0000WEBP", "ascii"), "image/webp"), true);
  assert.equal(validateImageBuffer(Buffer.from("GIF89a", "ascii"), "image/gif"), true);
});

test("rejects MIME spoofing and unsupported image formats", () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
  assert.equal(validateImageBuffer(jpeg, "image/png"), false);
  assert.equal(validateImageBuffer(Buffer.from("not an image"), "image/jpeg"), false);
  assert.equal(validateImageBuffer(Buffer.from("BM000000"), "image/bmp"), false);
});

test("rejects empty and oversized image buffers", () => {
  assert.equal(validateImageBuffer(Buffer.alloc(0), "image/jpeg"), false);
  assert.equal(validateImageBuffer(Buffer.alloc(MAX_IMAGE_BYTES + 1), "image/jpeg"), false);
  assert.equal(validateImageBuffer(null, "image/jpeg"), false);
});

test("exports only the database-approved media types and rights statuses", () => {
  assert.deepEqual(ALLOWED_IMAGE_TYPES, {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif"
  });
  assert.deepEqual(ALLOWED_RIGHTS_STATUS, [
    "pending_review", "licensed", "public_domain", "permission_granted", "rejected"
  ]);
});

test("News Management exposes image upload, preview, source attribution and article linking", async () => {
  const html = await readFile(new URL("../admin-news.html", import.meta.url), "utf8");
  assert.match(html, /id="mediaFile"/);
  assert.match(html, /id="mediaPreview"/);
  assert.match(html, /id="mediaSource"/);
  assert.match(html, /id="mediaArticle"/);
  assert.match(html, /id="mediaRights"/);
  assert.match(html, /id="uploadMedia"/);
  assert.match(html, /id="mediaItems"/);
  assert.match(html, /Alt text اختیاری ہے/);
  assert.match(html, /AI سے تیار کردہ تصاویر بھی upload ہو سکتی ہیں/);
  assert.match(html, /video\/mp4,video\/webm/);
  assert.match(html, /100 MB/);
  assert.match(html, /@vercel\/blob@2\.9\.0\/client/);
  assert.match(html, /multipart:true/);
  assert.doesNotMatch(html, /if\(!file\|\|!altText\)/);
  assert.match(html, /Blob cleanup is pending/);
});

test("public newsroom feed renders images only from the server-provided media list", async () => {
  const health = await readFile(new URL("../api/health.js", import.meta.url), "utf8");
  const home = await readFile(new URL("../index.html", import.meta.url), "utf8");
  assert.match(health, /rights_status: "in\.\(licensed,public_domain,permission_granted\)"/);
  assert.match(health, /media: mediaByArticle\.get\(row\.id\) \|\| \[\]/);
  assert.match(home, /const images=Array\.isArray\(item\.media\)\?item\.media:\[\]/);
  assert.match(home, /imageUrl\.origin===window\.location\.origin/);
});

test("media API enforces private Blob storage, authenticated writes and public rights gates", async () => {
  const api = await readFile(new URL("../api/admin/media.js", import.meta.url), "utf8");
  assert.match(api, /access: "private"/);
  assert.match(api, /isAdminRequest\(req\)/);
  assert.match(api, /validateImageBuffer\(buffer, contentType\)/);
  assert.match(api, /ALLOWED_RIGHTS_STATUS\.includes\(rightsStatus\)/);
  assert.match(api, /if \(altText\.length > 500\)/);
  assert.doesNotMatch(api, /!altText \|\| altText\.length/);
  assert.match(api, /publication_status !== "published"/);
  assert.match(api, /"licensed", "public_domain", "permission_granted"/);
  assert.match(api, /storageCleanup/);
  assert.match(api, /item\.media_type !== "image"/);
  assert.match(api, /media_url/);
  assert.match(api, /mp4: "video\/mp4", webm: "video\/webm"/);
  assert.match(api, /contentType\?\.startsWith\("video\/"\)/);

  const videoRoute = await readFile(new URL("../api/admin/media-upload.js", import.meta.url), "utf8");
  assert.ok(videoRoute.includes("video/mp4"));
  assert.match(videoRoute, /maximumSizeInBytes: MAX_VIDEO_BYTES/);
  assert.ok(videoRoute.includes("isAdminRequest(req)"));
  assert.match(videoRoute, /media_type: "other"/);
});

test("verification alone cannot publish news; final approval is a separate action", async () => {
  const handler = await readFile(new URL("../lib/news-handler.js", import.meta.url), "utf8");
  const ui = await readFile(new URL("../admin-news.html", import.meta.url), "utf8");
  const verificationStart = handler.indexOf('if (nextStatus === "verified"');
  const finalApprovalStart = handler.indexOf('if (nextStatus === "approved_not_published"');
  assert.ok(verificationStart >= 0 && finalApprovalStart > verificationStart);
  const verificationBlock = handler.slice(verificationStart, finalApprovalStart);
  assert.doesNotMatch(verificationBlock, /publication_status:\s*"published"/);
  assert.match(handler, /nextStatus === "approved_not_published"/);
  assert.match(ui, /Verified — Final YES\/NO کا انتظار/);
  assert.match(ui, /YES — Final Approval اور Publish/);
  assert.match(ui, /NO — نظرثانی درکار/);
  assert.match(ui, /Buland verification اور QA مکمل کرے گا/);
  assert.doesNotMatch(ui, /تصدیق مکمل کرے گا.*خودکار شائع ہوگی/);
});

test("private Blob SDK dependency is pinned to a release supporting private stores", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.match(pkg.dependencies["@vercel/blob"], /^\^2\.9\.0$/);
});

test("accepts optional HTTPS image source URLs and rejects unsafe or malformed URLs", () => {
  assert.equal(isValidSourceUrl(""), true);
  assert.equal(isValidSourceUrl("https://news.example/photo.jpg"), true);
  assert.equal(isValidSourceUrl("http://news.example/photo.jpg"), false);
  assert.equal(isValidSourceUrl("https://user:pass@news.example/photo.jpg"), false);
  assert.equal(isValidSourceUrl("https://"), false);
  assert.equal(isValidSourceUrl("x".repeat(2049)), false);
});
