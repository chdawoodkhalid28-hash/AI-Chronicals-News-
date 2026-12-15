import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../media-library.html", import.meta.url), "utf8");

test("private media library supports approved image and video formats with a bounded upload size", () => {
  assert.match(html, /image\/jpeg,image\/png,image\/webp,image\/gif,image\/svg\+xml,video\/mp4,video\/webm/);
  assert.match(html, /3 \* 1024 \* 1024/);
  assert.match(html, /File exceeds the 3 MB upload limit/);
});

test("private media library uses the authenticated private media API", () => {
  assert.match(html, /api\/admin\/graphics\?resource=media/);
  assert.match(html, /credentials:\s*"same-origin"/);
  assert.match(html, /method:\s*"POST"/);
  assert.match(html, /method:\s*"PATCH"/);
  assert.match(html, /method:\s*"DELETE"/);
});

test("private media library previews videos and images without public URLs", () => {
  assert.match(html, /createElement\("video"\)/);
  assert.match(html, /createElement\("img"\)/);
  assert.match(html, /URL\.createObjectURL/);
  assert.match(html, /URL\.revokeObjectURL/);
  assert.match(html, /preload\s*=\s*"metadata"/);
});

test("private media library exposes rights, source attribution, alt text and AI illustration labels", () => {
  for (const value of ["pending_review", "licensed", "public_domain", "permission_granted", "rejected"]) {
    assert.ok(html.includes(value), "missing rights status: " + value);
  }
  assert.match(html, /altText/);
  assert.match(html, /sourceUrl/);
  assert.match(html, /sourceCredit/);
  assert.match(html, /aiGenerated/);
  assert.match(html, /AI-generated illustration/);
});

test("private media library warns before deletion and preserves the publication lock", () => {
  assert.match(html, /confirm\(/);
  assert.match(html, /not been published/);
  assert.match(html, /Public publishing remains disabled/);
  assert.match(html, /retryable storage cleanup workflow/);
});

test("private media library writes user-provided content through text-safe DOM APIs", () => {
  assert.match(html, /textContent/);
  assert.doesNotMatch(html, /innerHTML\s*=/);
  assert.doesNotMatch(html, /eval\s*\(/);
});
