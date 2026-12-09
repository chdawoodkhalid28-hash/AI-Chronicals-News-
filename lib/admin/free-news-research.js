const MAX_ITEMS = 8;
const CURATED_FEEDS = [
  { name: "Dawn Pakistan", url: "https://www.dawn.com/feeds/pakistan/", sourceUrl: "https://www.dawn.com" },
  { name: "Dawn Business", url: "https://www.dawn.com/feeds/business", sourceUrl: "https://www.dawn.com" },
  { name: "The Express Tribune", url: "https://tribune.com.pk/feed/home", sourceUrl: "https://tribune.com.pk" },
  { name: "The News International", url: "https://www.thenews.com.pk/rss/1/1", sourceUrl: "https://www.thenews.com.pk" },
  { name: "BBC News World", url: "https://feeds.bbci.co.uk/news/world/rss.xml", sourceUrl: "https://www.bbc.com/news" },
  { name: "Al Jazeera English", url: "https://www.aljazeera.com/xml/rss/all.xml", sourceUrl: "https://www.aljazeera.com" },
  { name: "Deutsche Welle", url: "https://rss.dw.com/rdf/rss-en-top", sourceUrl: "https://www.dw.com" }
];

function decodeXml(value = "") {
  return String(value).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}

export function parseNewsRss(xml, { feedUrl, retrievedAt = new Date().toISOString(), sourceName: fallbackSourceName = "Google News RSS", sourceUrl: fallbackSourceUrl = null, searchScope = "keyword-rss-search" } = {}) {
  if (typeof xml !== "string" || xml.length > 2_000_000) return [];
  const entries = [...xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)].slice(0, MAX_ITEMS);
  return entries.map(match => {
    const block = match[1];
    const read = tag => decodeXml((block.match(new RegExp("<" + tag + "(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/" + tag + ">", "i")) || [,""])[1]);
    const title = read("title").slice(0, 300);
    const url = read("link");
    const publishedAt = read("pubDate");
    const sourceMatch = block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i);
    const sourceUrlMatch = block.match(/<source\b[^>]*\burl=["']([^"']+)["']/i);
    const sourceName = sourceMatch ? decodeXml(sourceMatch[1]).slice(0, 160) : fallbackSourceName;
    const date = publishedAt && !Number.isNaN(Date.parse(publishedAt)) ? new Date(publishedAt).toISOString() : null;
    if (!title || !/^https:\/\//i.test(url)) return null;
    return {
      title, url, sourceName, searchScope,
      sourceUrl: sourceUrlMatch ? decodeXml(sourceUrlMatch[1]) : fallbackSourceUrl,
      publishedAt: date, retrievedAt, feedUrl,
      evidenceStatus: "UNVERIFIED_RSS_LEAD",
      verificationNote: "RSS metadata only. Original article content has not been independently opened or verified."
    };
  }).filter(Boolean);
}

export async function searchFreeNewsRss(query, { language = "ur", limit = 8 } = {}) {
  const cleanQuery = String(query || "").replace(/[\r\n]+/g, " ").trim().slice(0, 220);
  if (cleanQuery.length < 2) throw new Error("A meaningful search query is required for RSS fallback.");
  const hl = language === "en" ? "en-US" : "ur";
  const gl = language === "en" ? "US" : "PK";
  const ceid = language === "en" ? "US:en" : "PK:ur";
  const googleFeedUrl = "https://news.google.com/rss/search?q=" + encodeURIComponent(cleanQuery) +
    "&hl=" + encodeURIComponent(hl) + "&gl=" + gl + "&ceid=" + ceid;
  const retrievedAt = new Date().toISOString();
  const officialQueries = [
    { label: "Pakistan official sources search", query: "site:gov.pk OR site:pid.gov.pk OR site:na.gov.pk OR site:senate.gov.pk OR site:supremecourt.gov.pk " + cleanQuery },
    { label: "Pakistan public agencies search", query: "site:sbp.org.pk OR site:pbs.gov.pk OR site:finance.gov.pk OR site:ndma.gov.pk OR site:pmd.gov.pk " + cleanQuery },
    { label: "International institutions search", query: "site:un.org OR site:who.int OR site:imf.org OR site:worldbank.org " + cleanQuery }
  ];
  const googleSearch = async (searchQuery, label, scope) => {
    const url = "https://news.google.com/rss/search?q=" + encodeURIComponent(searchQuery) +
      "&hl=" + encodeURIComponent(hl) + "&gl=" + gl + "&ceid=" + ceid;
    const response = await fetch(url, {
      headers: { "Accept": "application/rss+xml, application/xml, text/xml" },
      signal: AbortSignal.timeout(9000)
    });
    if (!response.ok) throw new Error(label + " returned HTTP " + response.status);
    return parseNewsRss(await response.text(), {
      feedUrl: url, retrievedAt, sourceName: label, searchScope: scope
    });
  };
  const requests = [
    googleSearch(cleanQuery, "Google News RSS", "keyword-rss-search"),
    ...officialQueries.map(item => googleSearch(item.query, item.label, "official-domain-search")),
    ...CURATED_FEEDS.map(async feed => {
      const response = await fetch(feed.url, {
        headers: { "Accept": "application/rss+xml, application/xml, text/xml", "User-Agent": "AIChronicalsNews-RSSFallback/1.0" },
        signal: AbortSignal.timeout(7000)
      });
      if (!response.ok) throw new Error(feed.name + " RSS returned HTTP " + response.status);
      return parseNewsRss(await response.text(), {
        feedUrl: feed.url, retrievedAt, sourceName: feed.name, sourceUrl: feed.sourceUrl, searchScope: "curated-publisher-feed"
      });
    })
  ];
  const settled = await Promise.allSettled(requests);
  const items = settled.flatMap(result => result.status === "fulfilled" ? result.value : []);
  if (!items.length) {
    const errors = settled.filter(result => result.status === "rejected").map(result => String(result.reason?.message || result.reason));
    throw new Error("All free RSS feeds failed or returned no usable items. " + errors.slice(0, 3).join("; "));
  }
  const stopWords = new Set(["the","and","for","with","from","that","this","today","latest","news","report","update","about","into","پاکستان","آج","کی","کے","کا","میں","اور","سے","اہم","خبریں","خبر"]);
  const tokens = (cleanQuery.toLowerCase().match(/[a-z0-9\u0600-\u06ff]{3,}/g) || [])
    .filter(token => !stopWords.has(token));
  const scored = items.map(item => {
    const haystack = (item.title + " " + item.sourceName).toLowerCase();
    const score = tokens.reduce((sum, token) => sum + (haystack.includes(token) ? 1 : 0), 0);
    return { item, score };
  });
  const officialItems = scored.filter(x => x.item.searchScope === "official-domain-search").sort((a,b) => b.score-a.score).slice(0, 3);
  const keywordItems = scored.filter(x => x.item.searchScope === "keyword-rss-search").sort((a,b) => b.score-a.score).slice(0, 3);
  const relevantCurated = scored.filter(x => x.item.searchScope === "curated-publisher-feed" && (tokens.length === 0 || x.score > 0)).sort((a,b) => b.score-a.score).slice(0, 4);
  const merged = [...officialItems, ...keywordItems, ...relevantCurated];
  const seen = new Set();
  return merged.map(x => x.item).filter(item => {
    if (seen.has(item.url)) return false;
    seen.add(item.url); return true;
  }).slice(0, Math.max(1, Math.min(8, limit)));
}

export function makeRssOnlyDepartmentResult({ department, title, instruction, items }) {
  const sources = items.map(item => ({
    title: item.title, url: item.url, sourceName: item.sourceName, searchScope: item.searchScope,
    sourceUrl: item.sourceUrl, publishedAt: item.publishedAt,
    retrievedAt: item.retrievedAt, feedUrl: item.feedUrl,
    evidenceStatus: item.evidenceStatus, verificationNote: item.verificationNote
  }));
  const first = items[0];
  const status = "HOLD";
  const summary = items.length
    ? "RSS سے " + items.length + " ممکنہ خبر کے سراغ ملے؛ اصل مضامین کی تصدیق باقی ہے۔"
    : "RSS تلاش سے کوئی قابلِ استعمال خبر کا سراغ نہیں ملا۔";
  return {
    fallbackMode: true, provider: "google-news-rss",
    department, directorTitle: "Director " + title, status,
    executiveSummary: summary,
    searchTeam: { searchFocus: title + " — free RSS fallback", sources },
    researchTeam: {
      keyFacts: [], timeline: items.map(x => ({ title: x.title, publishedAt: x.publishedAt, source: x.sourceName })),
      context: "صرف RSS metadata دستیاب ہے؛ اصل مضمون کا متن حاصل یا تصدیق نہیں کیا گیا۔",
      claimsNeedingVerification: items.map(x => x.title),
      sourceLimitations: ["RSS headlines are leads, not verified facts.", "Open and inspect original source pages before editorial approval."]
    },
    storylineTeam: {
      headline: first ? first.title : "خبر کے سراغ دستیاب نہیں",
      dek: summary,
      category: department,
      article: "یہ خودکار RSS fallback کا ابتدائی سراغ ہے، مکمل خبر نہیں۔ اصل ماخذ کا مضمون کھول کر دعووں کی آزادانہ تصدیق کیے بغیر اشاعت نہ کریں۔",
      socialCaption: "ابتدائی خبر کا سراغ — تصدیق جاری ہے۔"
    },
    factCheckTeam: {
      overallStatus: "HOLD", claimChecks: [],
      missingEvidence: items.length ? ["اصل مضمون کا متن", "کم از کم ایک بنیادی/سرکاری ماخذ یا دو آزاد معتبر ذرائع", "دعویٰ بہ دعویٰ ثبوت"] : ["قابلِ استعمال RSS نتائج"],
      riskNotes: ["RSS headline alone does not establish truth."]
    },
    graphicsTeam: {
      visualConcept: "اصل ماخذ کی تصدیق کے بعد متعلقہ خبر کے مطابق گرافک تیار کریں۔",
      imagePrompt: "", rightsAndAuthenticityChecks: ["No image generated; no image rights verified."]
    },
    presentationTeam: {
      contentOrder: ["HOLD — verification required"],
      websitePresentation: "Do not display as a published story.",
      socialVariants: [], seoTitle: "", metaDescription: "", keywords: []
    },
    directorFindings: ["Free RSS fallback used because AI search quota/provider was unavailable.", "No AI-generated factual claims were added."],
    actionPlan: ["Open each RSS result's original source", "Record the original article publication/update time", "Verify key claims against primary sources or two independent credible sources"],
    issues: ["RSS-only fallback is not publication-ready."],
    directorRecommendation: "HOLD — source inspection and independent verification required.",
    editorialStatus: "PENDING_ADMIN_APPROVAL", publication: "DISABLED",
    searchResearch: {
      independentSearchPerformed: true, fallbackProvider: "google-news-rss",
      sourceCount: sources.length, sources, dossier: summary
    },
    executionModel: {
      search: "Google News RSS; no paid model/API call",
      specialistRoles: 0,
      note: "Structured conservative fallback output; not AI-authored or independently fact-checked."
    }
  };
}
