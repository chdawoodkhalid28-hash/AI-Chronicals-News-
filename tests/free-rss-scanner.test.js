import test from "node:test";
import assert from "node:assert/strict";
import { parseRss, scanFeeds } from "../lib/free-rss-scanner.js";

const feedA = { id: "a", label: "Feed A", url: "https://feed.example/a" };
const feedB = { id: "b", label: "Feed B", url: "https://feed.example/b" };
const rss = (title, link) => `<rss><channel><item><title>${title}</title><link>${link}</link><pubDate>Sat, 05 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>`;

test("parses only HTTPS RSS items and labels them unverified", () => {
  const items = parseRss(rss("Pakistan update", "https://news.example/story"), feedA);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Pakistan update");
  assert.equal(items[0].status, "candidate_unverified");
  assert.equal(items[0].feedId, "a");
  assert.equal(parseRss(rss("Unsafe", "http://news.example/story"), feedA).length, 0);
});

test("scans feeds concurrently and deduplicates identical story URLs", async () => {
  let active = 0;
  let maxActive = 0;
  const report = await scanFeeds({
    feeds: [feedA, feedB],
    fetchImpl: async url => {
      active++;
      maxActive = Math.max(maxActive, active);
      await Promise.resolve();
      active--;
      return new Response(rss("Same story", "https://news.example/shared"), { status: 200 });
    }
  });
  assert.equal(maxActive, 2);
  assert.equal(report.feedCount, 2);
  assert.equal(report.candidateCount, 1);
  assert.equal(report.candidates[0].status, "candidate_unverified");
  assert.equal(report.errors.length, 0);
});

test("retains successful feeds when another feed fails", async () => {
  const report = await scanFeeds({
    feeds: [feedA, feedB],
    fetchImpl: async url => {
      if (url.endsWith("/a")) return new Response(rss("Valid story", "https://news.example/valid"), { status: 200 });
      return new Response("unavailable", { status: 503 });
    }
  });
  assert.equal(report.candidateCount, 1);
  assert.equal(report.errors.length, 1);
  assert.equal(report.errors[0].feedId, "b");
});

test("rejects oversized RSS payloads", async () => {
  const report = await scanFeeds({
    feeds: [feedA],
    fetchImpl: async () => new Response("x".repeat(1_000_001), { status: 200 })
  });
  assert.equal(report.candidateCount, 0);
  assert.match(report.errors[0].message, /size limit/);
});
