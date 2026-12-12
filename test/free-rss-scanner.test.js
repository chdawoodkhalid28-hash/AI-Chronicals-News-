import test from "node:test";
import assert from "node:assert/strict";
import { FEEDS, parseRss, scanFeeds } from "../lib/free-rss-scanner.js";

test("curated source list includes Pakistan and international HTTPS feeds without duplicates", () => {
  const urls = FEEDS.map(feed => feed.url);
  assert.ok(FEEDS.length >= 10);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(FEEDS.some(feed => feed.id === "dawn-pakistan"));
  assert.ok(FEEDS.some(feed => feed.id === "express-urdu"));
  assert.ok(FEEDS.some(feed => feed.id === "bbc-world"));
  assert.ok(urls.every(url => url.startsWith("https://")));
});

test("parses RSS entries as unverified candidates only", () => {
  const xml = '<rss><channel><item><title>Test &amp; story</title><link>https://example.org/a</link><pubDate>Mon, 01 Jan 2024 00:00:00 GMT</pubDate></item></channel></rss>';
  const rows = parseRss(xml, { id: "test", label: "Test Feed" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Test & story");
  assert.equal(rows[0].status, "candidate_unverified");
});

test("supports CDATA fields and hexadecimal character references", () => {
  const xml = '<rss><item><title><![CDATA[Pakistan &amp; world]]></title><link><![CDATA[https://example.org/story]]></link><description>&#x1F1F5;&#x1F1F0;</description></item></rss>';
  const rows = parseRss(xml, { id: "test", label: "Test Feed" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Pakistan & world");
  assert.equal(rows[0].url, "https://example.org/story");
});

test("malformed numeric entities cannot crash parsing", () => {
  const xml = '<rss><item><title>Safe &#999999999999999999999; title</title><link>https://example.org/story</link></item></rss>';
  const rows = parseRss(xml, { id: "test", label: "Test Feed" });
  assert.equal(rows.length, 1);
  assert.match(rows[0].title, /&#999999999999999999999;/);
});

test("rejects malformed HTTPS URLs and URLs containing credentials", () => {
  const xml = '<rss><item><title>Missing host</title><link>https://</link></item><item><title>Credentials</title><link>https://user:pass@example.org/story</link></item><item><title>Valid</title><link>https://example.org/ok</link></item></rss>';
  const rows = parseRss(xml, { id: "test", label: "Test Feed" });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Valid");
});

test("drops missing titles, non-HTTPS links and deduplicates URLs", async () => {
  const feeds = [{ id: "f1", label: "F1", url: "https://feed.test/rss" }, { id: "f2", label: "F2", url: "https://feed.test/rss2" }];
  const xml = '<rss><item><title>Good</title><link>https://example.org/x</link></item><item><title>Bad</title><link>http://example.org/y</link></item></rss>';
  const report = await scanFeeds({ feeds, fetchImpl: async () => ({ ok: true, status: 200, text: async () => xml }) });
  assert.equal(report.candidateCount, 1);
  assert.equal(report.candidates[0].status, "candidate_unverified");
});

test("empty successful feeds are reported separately from feed errors", async () => {
  const report = await scanFeeds({
    feeds: [{ id: "empty", label: "Empty", url: "https://feed.test/empty" }],
    fetchImpl: async () => ({ ok: true, status: 200, text: async () => "<rss><channel></channel></rss>" })
  });
  assert.deepEqual(report.emptyFeeds, ["empty"]);
  assert.deepEqual(report.errors, []);
});

test("feed failures are recorded without stopping other feeds", async () => {
  const feeds = [{ id: "bad", label: "Bad", url: "https://feed.test/bad" }, { id: "good", label: "Good", url: "https://feed.test/good" }];
  const report = await scanFeeds({ feeds, fetchImpl: async (url) => { if (url.endsWith("/bad")) throw new Error("network timeout"); return { ok: true, status: 200, text: async () => '<rss><item><title>ok</title><link>https://example.com</link></item></rss>' }; } });
  assert.equal(report.errors.length, 1);
  assert.equal(report.candidateCount, 1);
});
