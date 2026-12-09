const MAX_ITEMS = 8;

function decodeXml(value = "") {
  return String(value).replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
}

export function parseNewsRss(xml, { feedUrl, retrievedAt = new Date().toISOString() } = {}) {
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
    const sourceName = sourceMatch ? decodeXml(sourceMatch[1]).slice(0, 160) : "Google News RSS";
    const date = publishedAt && !Number.isNaN(Date.parse(publishedAt)) ? new Date(publishedAt).toISOString() : null;
    if (!title || !/^https:\/\//i.test(url)) return null;
    return {
      title, url, sourceName,
      sourceUrl: sourceUrlMatch ? decodeXml(sourceUrlMatch[1]) : null,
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
  const feedUrl = "https://news.google.com/rss/search?q=" + encodeURIComponent(cleanQuery) +
    "&hl=" + encodeURIComponent(hl) + "&gl=" + gl + "&ceid=" + ceid;
  const response = await fetch(feedUrl, {
    headers: { "Accept": "application/rss+xml, application/xml, text/xml" },
    signal: AbortSignal.timeout(12000)
  });
  if (!response.ok) throw new Error("Google News RSS returned HTTP " + response.status);
  const xml = await response.text();
  const retrievedAt = new Date().toISOString();
  return parseNewsRss(xml, { feedUrl, retrievedAt }).slice(0, Math.max(1, Math.min(8, limit)));
}

export function makeRssOnlyDepartmentResult({ department, title, instruction, items }) {
  const sources = items.map(item => ({
    title: item.title, url: item.url, sourceName: item.sourceName,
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
