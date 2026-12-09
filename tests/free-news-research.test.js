import test from "node:test";
import assert from "node:assert/strict";
import { parseNewsRss, makeRssOnlyDepartmentResult } from "../lib/admin/free-news-research.js";

const sample = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[Pakistan announces new public policy]]></title>
<link>https://news.google.com/rss/articles/example</link>
<pubDate>Tue, 08 Dec 2026 10:15:00 GMT</pubDate>
<source url="https://www.dawn.com">Dawn</source></item>
<item><title>Unsafe link</title><link>javascript:alert(1)</link></item>
</channel></rss>`;

test("RSS parser keeps source, article link and publication/retrieval timestamps", () => {
  const items = parseNewsRss(sample, {
    feedUrl: "https://news.google.com/rss/search?q=Pakistan",
    retrievedAt: "2026-12-09T01:00:00.000Z"
  });
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Pakistan announces new public policy");
  assert.equal(items[0].url, "https://news.google.com/rss/articles/example");
  assert.equal(items[0].sourceName, "Dawn");
  assert.equal(items[0].sourceUrl, "https://www.dawn.com");
  assert.equal(items[0].publishedAt, "2026-12-08T10:15:00.000Z");
  assert.equal(items[0].retrievedAt, "2026-12-09T01:00:00.000Z");
  assert.equal(items[0].evidenceStatus, "UNVERIFIED_RSS_LEAD");
});

test("RSS-only newsroom result is always HOLD and never publishable", () => {
  const items = parseNewsRss(sample, { retrievedAt: "2026-12-09T01:00:00.000Z" });
  const result = makeRssOnlyDepartmentResult({
    department: "research_desk",
    title: "Research",
    instruction: "Pakistan latest public news",
    items
  });
  assert.equal(result.fallbackMode, true);
  assert.equal(result.status, "HOLD");
  assert.equal(result.publication, "DISABLED");
  assert.equal(result.editorialStatus, "PENDING_ADMIN_APPROVAL");
  assert.equal(result.searchResearch.sources.length, 1);
  assert.equal(result.factCheckTeam.overallStatus, "HOLD");
});

test("malformed XML and non-HTTPS article links are ignored", () => {
  assert.deepEqual(parseNewsRss("<rss><channel><item><title>bad"), []);
  assert.deepEqual(parseNewsRss("<rss><channel><item><title>Bad</title><link>http://example.com</link></item></channel></rss>"), []);
});

test("curated publisher RSS entries retain direct article links and publisher metadata", () => {
  const xml = "<rss><channel><item><title>Regional update</title><link>https://publisher.example/news/123</link><pubDate>Wed, 09 Dec 2026 01:00:00 GMT</pubDate></item></channel></rss>";
  const items = parseNewsRss(xml, {
    feedUrl: "https://publisher.example/rss",
    retrievedAt: "2026-12-09T01:05:00.000Z",
    sourceName: "Publisher Example",
    sourceUrl: "https://publisher.example",
    searchScope: "curated-publisher-feed"
  });
  assert.equal(items[0].sourceName, "Publisher Example");
  assert.equal(items[0].sourceUrl, "https://publisher.example");
  assert.equal(items[0].url, "https://publisher.example/news/123");
  assert.equal(items[0].searchScope, "curated-publisher-feed");
});
