import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../admin-news.html", import.meta.url), "utf8");

test("News Management separates verification from the final YES or NO publication decision", () => {
  assert.match(html, /\["verified","Verified — Final YES\/NO کا انتظار"\]/);
  assert.match(html, /\["approved_not_published","YES — Final Approval اور Publish"\]/);
  assert.match(html, /\["needs_revision","NO — نظرثانی درکار"\]/);
  assert.match(html, /value==="approved_not_published"/);
  assert.match(html, /FINAL YES:/);
  assert.match(html, /دو آزاد ذرائع یا ایک allowlisted سرکاری ذریعہ/);
  assert.match(html, /ویڈیو private رہے گی/);
});

test("News Management does not present publication as automatic on draft creation or editing", () => {
  assert.match(html, /محفوظ کرنے پر دوبارہ verification درکار ہوگی/);
  assert.match(html, /Draft کو PostgreSQL میں محفوظ کریں/);
});
