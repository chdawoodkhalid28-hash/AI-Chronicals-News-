// Regression coverage for RSS fallback and guarded source extraction.
import test from "node:test";
import assert from "node:assert/strict";
import { parseNewsRss, openOriginalArticle, makeRssOnlyDepartmentResult } from "../lib/admin/free-news-research.js";

const xml = `<rss><channel><item><title><![CDATA[Pakistan announces public policy]]></title><link>https://www.dawn.com/news/123</link><pubDate>Fri, 11 Dec 2026 08:00:00 GMT</pubDate><source url="https://www.dawn.com">Dawn</source></item></channel></rss>`;

test("RSS parser preserves article URL, publisher and timestamps as unverified lead", () => {
  const [item] = parseNewsRss(xml, { feedUrl: "https://news.google.com/rss/search?q=test", retrievedAt: "2026-12-11T08:05:00.000Z" });
  assert.equal(item.title, "Pakistan announces public policy");
  assert.equal(item.url, "https://www.dawn.com/news/123");
  assert.equal(item.sourceName, "Dawn");
  assert.equal(item.publishedAt, "2026-12-11T08:00:00.000Z");
  assert.equal(item.evidenceStatus, "UNVERIFIED_RSS_LEAD");
});

test("original article extraction records readable text but does not mark it verified", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response("<html><body><article><p>" + "Verified source text ".repeat(30) + "</p></article></body></html>", {
      status: 200, headers: { "content-type": "text/html; charset=utf-8" }
    });
    const [item] = parseNewsRss(xml);
    const opened = await openOriginalArticle(item);
    assert.equal(opened.articleFetchStatus, "CONTENT_EXTRACTED");
    assert.ok(opened.articleTextLength >= 300);
    assert.equal(opened.evidenceStatus, "UNVERIFIED_RSS_LEAD");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("blocks untrusted article hosts before network access", async () => {
  const originalFetch = globalThis.fetch;
  try {
    let calls = 0;
    globalThis.fetch = async () => { calls++; throw new Error("must not fetch"); };
    const opened = await openOriginalArticle({ title: "Bad", url: "https://attacker.example/steal" });
    assert.equal(opened.articleFetchStatus, "BLOCKED_UNTRUSTED_HOST");
    assert.equal(calls, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("RSS fallback output remains HOLD and publication stays disabled even when article text exists", () => {
  const [item] = parseNewsRss(xml);
  const result = makeRssOnlyDepartmentResult({
    department: "research_desk", title: "Research", instruction: "Review policy",
    items: [{ ...item, articleFetchStatus: "CONTENT_EXTRACTED", articleText: "Article body" }]
  });
  assert.equal(result.status, "HOLD");
  assert.equal(result.factCheckTeam.overallStatus, "HOLD");
  assert.equal(result.publication, "DISABLED");
  assert.equal(result.searchResearch.sources[0].articleFetchStatus, "CONTENT_EXTRACTED");
});

test("blocks redirects to untrusted hosts before following them", async () => {
  const originalFetch = globalThis.fetch;
  try {
    const requested = [];
    globalThis.fetch = async url => {
      requested.push(String(url));
      return new Response("", { status: 302, headers: { location: "https://attacker.example/redirected" } });
    };
    const opened = await openOriginalArticle({ title: "Redirect test", url: "https://www.dawn.com/news/123" });
    assert.equal(opened.articleFetchStatus, "BLOCKED_UNTRUSTED_HOST");
    assert.equal(requested.length, 1, "the untrusted redirect target must never be fetched");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
