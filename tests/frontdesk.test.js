import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");

test("homepage is a simple Urdu news front page", () => {
  assert.match(html, /<html lang="ur" dir="rtl">/);
  assert.match(html, /<title>AI Chronicals News \| تازہ خبریں<\/title>/);
  assert.ok(html.includes("خبر، سادہ انداز میں۔"));
  assert.ok(html.includes("تازہ ترین خبریں"));
  assert.ok(html.includes("خبروں کے شعبے"));
});

test("homepage has clear news categories and bilingual navigation", () => {
  for (const marker of ['id="pakistan"', 'id="world"', 'id="business"', 'id="sports"', 'href="/en/"', 'href="/admin-news.html"']) {
    assert.ok(html.includes(marker), "missing category or navigation link: " + marker);
  }
  assert.equal((html.match(/class="card"/g) || []).length, 9, "six categories and three archive cards should be shown");
});

test("latest news area does not invent or mislabel unpublished stories", () => {
  assert.ok(html.includes("فی الحال کوئی نئی منظور شدہ خبر موجود نہیں۔"));
  assert.ok(html.includes("نئی خبریں ادارتی تصدیق کے بعد یہاں دکھائی جائیں گی۔"));
  assert.ok(html.includes("ماخذ کی جانچ اور انسانی منظوری کے بغیر کوئی خبر شائع نہیں ہوگی۔"));
  assert.ok(!html.includes("LIVE FEED NOT CONNECTED"));
  assert.ok(!html.includes("2 VERIFIED STORIES · PUBLISHED"));
  assert.ok(!html.includes("Website articles publish automatically"));
});

test("archived stories are explicitly labeled as archive content", () => {
  for (const path of [
    "/news/2026-11-17-pakistan-turkmenistan.html",
    "/news/2026-11-17-pakistan-daily-briefing.html",
    "/news/2026-11-17-arifwala-burewala-road-collision.html"
  ]) assert.ok(html.includes(path), "missing archive link: " + path);
  assert.equal((html.match(/آرکائیو/g) || []).length, 4, "archive heading and three cards must be labeled");
});

test("homepage uses a responsive layout and has no obsolete newsroom control tower", () => {
  assert.ok(html.includes("@media(max-width:650px)"));
  assert.ok(html.includes("viewport"));
  assert.ok(!html.includes("directorSearch"));
  assert.ok(!html.includes("26 DIRECTORS"));
  assert.ok(!html.includes("THE NEWSROOM CONTROL TOWER"));
});

test("all in-page navigation targets resolve to unique IDs", () => {
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate HTML id found");
  const targets = [...html.matchAll(/href="#([^"]+)"/g)].map(match => match[1]);
  for (const target of targets) assert.ok(ids.includes(target), "broken navigation target: " + target);
});
