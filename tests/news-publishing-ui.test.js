import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../admin-news.html", import.meta.url), "utf8");

test("News Management exposes verification as the single website publication action", () => {
  assert.match(html, /\["verified","تصدیق کریں — ویب سائٹ پر خودکار اشاعت"\]/);
  assert.doesNotMatch(html, /\["approved_not_published"/);
  assert.doesNotMatch(html, /value==="approved_not_published"/);
  assert.match(html, /دو آزاد ذرائع یا ایک allowlisted سرکاری ذریعہ/);
  assert.match(html, /ویڈیو شائع نہیں ہوگی/);
});

test("News Management does not present publication as automatic on draft creation or editing", () => {
  assert.match(html, /محفوظ کرنے پر دوبارہ verification درکار ہوگی/);
  assert.match(html, /Draft کو PostgreSQL میں محفوظ کریں/);
});
