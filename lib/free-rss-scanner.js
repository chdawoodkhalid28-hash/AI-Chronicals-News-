const FEEDS = [
  { id: "dawn-pakistan", label: "Dawn Pakistan", url: "https://www.dawn.com/feeds/pakistan/" },
  { id: "dawn-business", label: "Dawn Business", url: "https://www.dawn.com/feeds/business" },
  { id: "express-tribune", label: "The Express Tribune", url: "https://tribune.com.pk/feed/home" },
  { id: "the-news-pakistan", label: "The News International Pakistan", url: "https://www.thenews.com.pk/rss/1/1" },
  { id: "the-nation", label: "The Nation Top Stories", url: "https://nation.com.pk/rss/top-stories" },
  { id: "jang-pakistan", label: "Daily Jang", url: "https://jang.com.pk/rss/1/1" },
  { id: "urdupoint", label: "UrduPoint", url: "https://www.urdupoint.com/rss/urdupoint.rss" },
  { id: "express-urdu", label: "Express Urdu", url: "https://www.express.pk/feed/" },
  { id: "bbc-world", label: "BBC News World", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { id: "al-jazeera", label: "Al Jazeera English", url: "https://www.aljazeera.com/xml/rss/all.xml" },
  { id: "guardian-world", label: "The Guardian World", url: "https://www.theguardian.com/world/rss" },
  { id: "dw-top", label: "Deutsche Welle Top Stories", url: "https://rss.dw.com/rdf/rss-en-top" }
];

const MAX_FEED_BYTES = 1_000_000;
const MAX_ITEMS_PER_FEED = 40;
const FETCH_TIMEOUT_MS = 8_000;

function decodeEntities(value = "") {
  return value
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(?:x([\da-f]+)|(\d+));/gi, (entity, hex, decimal) => {
      const codePoint = Number.parseInt(hex || decimal, hex ? 16 : 10);
      if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff ||
          (codePoint >= 0xd800 && codePoint <= 0xdfff)) return entity;
      return String.fromCodePoint(codePoint);
    });
}
function stripTags(value = "") {
  return decodeEntities(value.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}
function getTag(item, tag) {
  const match = item.match(new RegExp("<" + tag + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + tag + ">", "i"));
  return match ? stripTags(match[1]) : "";
}
function isSafeArticleUrl(value) {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}
export function parseRss(xml, feed) {
  const entries = xml.match(/<item(?:\s[^>]*)?>[\s\S]*?<\/item>/gi) || [];
  return entries.slice(0, MAX_ITEMS_PER_FEED).map(item => {
    const link = getTag(item, "link");
    const title = getTag(item, "title");
    const date = getTag(item, "pubDate");
    if (!title || !isSafeArticleUrl(link)) return null;
    return { title, url: link.trim(), publishedAt: date || null, feedId: feed.id, feedName: feed.label, status: "candidate_unverified", discoveredAt: new Date().toISOString() };
  }).filter(Boolean);
}
async function fetchFeed(feed, fetchImpl = fetch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetchImpl(feed.url, { signal: controller.signal, headers: { "User-Agent": "AIChronicalsNews-RSSCandidateScanner/1.0", accept: "application/rss+xml, application/xml, text/xml" } });
    if (!response.ok) throw new Error("HTTP " + response.status + " from " + feed.id);
    const text = await response.text();
    if (text.length > MAX_FEED_BYTES) throw new Error("Feed exceeded size limit: " + feed.id);
    return parseRss(text, feed);
  } finally { clearTimeout(timeout); }
}
export async function scanFeeds({ feeds = FEEDS, fetchImpl = fetch } = {}) {
  const batches = await Promise.all(feeds.map(async feed => {
    try { return { items: await fetchFeed(feed, fetchImpl), error: null, feedId: feed.id }; }
    catch (error) { return { items: [], error: String(error?.message || error), feedId: feed.id }; }
  }));
  const results = batches.flatMap(batch => batch.items);
  const errors = batches.filter(batch => batch.error).map(batch => ({ feedId: batch.feedId, message: batch.error }));
  const emptyFeeds = batches.filter(batch => !batch.error && batch.items.length === 0).map(batch => batch.feedId);
  const seen = new Set();
  const candidates = results.filter(item => {
    const url = item.url.trim();
    if (seen.has(url)) return false;
    seen.add(url); return true;
  });
  return { generatedAt: new Date().toISOString(), feedCount: feeds.length, candidateCount: candidates.length, errors, emptyFeeds, candidates };
}
export { FEEDS };
