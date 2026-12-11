const FEEDS = [
  { name: "Dawn Pakistan", url: "https://www.dawn.com/feeds/pakistan/" },
  { name: "Express Tribune", url: "https://tribune.com.pk/feed/home" },
  { name: "BBC World", url: "https://feeds.bbci.co.uk/news/world/rss.xml" },
  { name: "Al Jazeera", url: "https://www.aljazeera.com/xml/rss/all.xml" }
];
const ALLOWED_HOSTS = new Set([
  "news.google.com", "dawn.com", "www.dawn.com", "tribune.com.pk", "www.thenews.com.pk",
  "thenews.com.pk", "bbc.com", "www.bbc.com", "bbc.co.uk", "www.bbc.co.uk",
  "aljazeera.com", "www.aljazeera.com", "dw.com", "www.dw.com"
]);
const decode = value => String(value || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
function tag(block, name) {
  return decode((block.match(new RegExp("<" + name + "(?:\\s+[^>]*)?>([\\s\\S]*?)</" + name + ">", "i")) || [, ""])[1]);
}
export function parseNewsRss(xml, { feedUrl = "", sourceName = "RSS source", retrievedAt = new Date().toISOString() } = {}) {
  if (typeof xml !== "string" || xml.length > 2_000_000) return [];
  return [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0, 12).map(match => {
    const block = match[1], title = tag(block, "title").slice(0, 300), url = tag(block, "link");
    const pubDate = tag(block, "pubDate");
    const source = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i);
    const sourceUrl = block.match(/<source\b[^>]*\burl=["']([^"']+)["']/i);
    if (!title || !/^https:\/\//i.test(url)) return null;
    return { title, url, sourceName: source ? decode(source[1]).slice(0, 160) : sourceName,
      sourceUrl: sourceUrl ? decode(sourceUrl[1]) : null,
      publishedAt: pubDate && !Number.isNaN(Date.parse(pubDate)) ? new Date(pubDate).toISOString() : null,
      retrievedAt, feedUrl, evidenceStatus: "UNVERIFIED_RSS_LEAD" };
  }).filter(Boolean);
}
function stripHtml(html) {
  return decode(html.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<\/(p|div|article|h[1-6]|li|br)>/gi, "\n")
    .replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).slice(0, 12000);
}
export async function openOriginalArticle(item) {
  let current;
  try { current = new URL(item.url); } catch {
    return { ...item, articleFetchStatus: "INVALID_ARTICLE_URL", articleText: "" };
  }
  for (let redirects = 0; redirects <= 4; redirects++) {
    if (current.protocol !== "https:" || !ALLOWED_HOSTS.has(current.hostname)) {
      return { ...item, articleFetchStatus: "BLOCKED_UNTRUSTED_HOST", articleText: "" };
    }
    try {
      const response = await fetch(current.href, {
        headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "AIChronicalsNewsResearch/1.0" },
        redirect: "manual", signal: AbortSignal.timeout(9000)
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || redirects === 4) {
          return { ...item, articleFetchStatus: "REDIRECT_LIMIT_OR_MISSING_LOCATION", articleText: "" };
        }
        current = new URL(location, current);
        continue;
      }
      if (!response.ok) return { ...item, articleFetchStatus: "HTTP_" + response.status, articleText: "" };
      const type = response.headers.get("content-type") || "";
      if (!/text\\/html|application\\/xhtml\\+xml/i.test(type)) {
        return { ...item, articleFetchStatus: "NON_HTML_OR_UNSUPPORTED", articleText: "" };
      }
      const text = stripHtml(await response.text());
      return { ...item, url: current.href,
        articleFetchStatus: text.length >= 300 ? "CONTENT_EXTRACTED" : "INSUFFICIENT_ARTICLE_TEXT",
        articleText: text.slice(0, 6000), articleTextLength: text.length };
    } catch (error) {
      return { ...item, articleFetchStatus: "FETCH_ERROR",
        articleFetchError: String(error.message || error).slice(0, 180), articleText: "" };
    }
  }
  return { ...item, articleFetchStatus: "REDIRECT_LIMIT", articleText: "" };
}
export async function searchFreeNewsRss(query, { language = "ur", limit = 8 } = {}) {
  const clean = String(query || "").replace(/[\r\n]+/g, " ").trim().slice(0, 220);
  if (clean.length < 2) throw new Error("A meaningful search query is required.");
  const hl = language === "en" ? "en-US" : "ur", gl = language === "en" ? "US" : "PK", ceid = language === "en" ? "US:en" : "PK:ur";
  const googleUrl = "https://news.google.com/rss/search?q=" + encodeURIComponent(clean) + "&hl=" + hl + "&gl=" + gl + "&ceid=" + ceid;
  const feeds = [{ name: "Google News RSS", url: googleUrl }, ...FEEDS];
  const settled = await Promise.allSettled(feeds.map(async feed => {
    const response = await fetch(feed.url, { headers: { Accept: "application/rss+xml, application/xml, text/xml" }, signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(feed.name + " HTTP " + response.status);
    return parseNewsRss(await response.text(), { feedUrl: feed.url, sourceName: feed.name });
  }));
  const items = settled.flatMap(x => x.status === "fulfilled" ? x.value : []);
  const unique = [...new Map(items.map(item => [item.url, item])).values()].slice(0, Math.max(1, Math.min(8, limit)));
  if (!unique.length) throw new Error("Free RSS feeds returned no usable leads.");
  return Promise.all(unique.map(openOriginalArticle));
}
export function makeRssOnlyDepartmentResult({ department, title, instruction, items }) {
  const sources = items.map(item => ({
    title: item.title, url: item.url, sourceName: item.sourceName, sourceUrl: item.sourceUrl,
    publishedAt: item.publishedAt, retrievedAt: item.retrievedAt, feedUrl: item.feedUrl,
    evidenceStatus: item.evidenceStatus, articleFetchStatus: item.articleFetchStatus || "NOT_ATTEMPTED",
    articleTextLength: item.articleTextLength || 0, articleText: item.articleText || "",
    articleFetchError: item.articleFetchError || null
  }));
  const extracted = sources.filter(item => item.articleFetchStatus === "CONTENT_EXTRACTED").length;
  return {
    fallbackMode: true, provider: "google-news-rss", department, directorTitle: "Director " + title, status: "HOLD",
    executiveSummary: "RSS سے " + items.length + " خبر کے سراغ ملے؛ " + extracted + " اصل مضامین سے متن حاصل ہوا۔ آزادانہ دعویٰ تصدیق ابھی باقی ہے۔",
    searchTeam: { searchFocus: title + " — free RSS fallback", sources },
    researchTeam: { keyFacts: [], timeline: items.map(x => ({ title: x.title, publishedAt: x.publishedAt, source: x.sourceName })),
      context: "RSS سرخیاں صرف سراغ ہیں۔ اصل مضمون کا متن جہاں دستیاب تھا حاصل کیا گیا؛ اس سے دعوے خود بخود ثابت نہیں ہوتے۔",
      claimsNeedingVerification: items.map(x => x.title),
      sourceLimitations: ["RSS metadata is not evidence of truth.", "Extracted article text must be checked against primary sources or two independent credible sources."] },
    storylineTeam: { headline: items[0]?.title || "خبر کا سراغ", dek: "ابتدائی تحقیق؛ تصدیق جاری ہے۔", category: department,
      article: "یہ اشاعتی خبر نہیں۔ دعووں کی بنیادی یا آزاد ذرائع سے تصدیق باقی ہے۔", socialCaption: "تصدیق جاری ہے۔" },
    factCheckTeam: { overallStatus: "HOLD", claimChecks: [], missingEvidence: [
      "دعویٰ بہ دعویٰ تصدیق", "کم از کم ایک بنیادی/سرکاری ماخذ یا دو آزاد معتبر ذرائع"
    ], riskNotes: ["RSS lead or extracted article text alone does not establish truth."] },
    graphicsTeam: { visualConcept: "تصدیق مکمل ہونے کے بعد خبر کے مطابق گرافک تیار کریں۔", imagePrompt: "", rightsAndAuthenticityChecks: ["No image rights verified."] },
    presentationTeam: { contentOrder: ["HOLD — verification required"], websitePresentation: "Do not publish or display as a verified story.", socialVariants: [], seoTitle: "", metaDescription: "", keywords: [] },
    directorFindings: ["Free RSS fallback executed.", "Original article fetch attempted for each lead; fetch status retained per source."],
    actionPlan: ["Verify each material claim against a primary source or two independent credible sources.", "Keep inaccessible or incomplete article text on HOLD."],
    issues: ["RSS-only research is not publication-ready."], directorRecommendation: "HOLD — independent evidence audit required.",
    editorialStatus: "PENDING_ADMIN_APPROVAL", publication: "DISABLED",
    searchResearch: { independentSearchPerformed: true, fallbackProvider: "google-news-rss", sourceCount: sources.length, sources },
    executionModel: { search: "free RSS plus bounded original-article extraction", specialistRoles: 0 }
  };
}
