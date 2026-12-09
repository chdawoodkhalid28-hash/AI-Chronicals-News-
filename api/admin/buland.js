import { authorizeTeamRequest } from "../../lib/admin/team-auth.js";
import { isSafeHttpsUrl } from "../../lib/url-validation.js";
import { timingSafeEqual } from "node:crypto";
import { searchFreeNewsRss } from "../../lib/admin/free-news-research.js";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function isQuotaError(error) { return error?.status === 429 || /quota|rate.?limit|billing|resource_exhausted/i.test(String(error?.message || "")); }

function uniqueSources(items, brief) {
  const seen = new Set();
  return items.filter(item => item?.url && isSafeHttpsUrl(item.url))
    .map(item => ({ title: String(item.title || "Web source").slice(0, 240), url: item.url, excerpt: brief.slice(0, 5000) }))
    .filter(item => { if (seen.has(item.url)) return false; seen.add(item.url); return true; })
    .slice(0, 8);
}

async function researchWithOpenAI(instruction, language) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: process.env.OPENAI_SEARCH_MODEL || "gpt-5-search-api",
      web_search_options: { search_context_size: "high" },
      temperature: 0.2,
      messages: [
        { role: "system", content: "You are Buland, research agent for AI Chronicals News. Use live web search; prioritize primary and official sources. Write in " + (language === "en" ? "English" : "clear Pakistani Urdu") + ". Separate confirmed facts, attributed claims and unknowns. Include dates. Never invent facts, quotes, titles or URLs. Return a research brief, not a publishable article." },
        { role: "user", content: instruction }
      ]
    }),
    signal: AbortSignal.timeout(45000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || "OpenAI search service error");
    error.status = response.status;
    throw error;
  }
  const message = data.choices?.[0]?.message;
  const brief = typeof message?.content === "string" ? message.content.trim() : "";
  if (!brief) throw new Error("OpenAI returned an empty research brief");
  const citations = (message.annotations || []).filter(x => x?.url_citation).map(x => ({
    title: x.url_citation.title, url: x.url_citation.url
  }));
  return { brief, sources: uniqueSources(citations, brief), provider: "openai" };
}

async function researchWithGemini(instruction, language) {
  const key = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  if (!key) {
    const error = new Error("Gemini fallback is not configured. Add GEMINI_API_KEY to Vercel Environment Variables.");
    error.status = 503;
    throw error;
  }

  // The retired 2.5 default is remapped so a stale Vercel variable cannot break fallback.
  const configuredModel = (process.env.GEMINI_MODEL || "").trim();
  const model = !configuredModel || configuredModel === "gemini-2.5-flash"
    ? "gemini-3.8-flash"
    : configuredModel;
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key
    },
    body: JSON.stringify({
      model,
      store: false,
      input: [
        "You are Buland, research agent for AI Chronicals News. Use Google Search grounding. Prioritize primary and official sources. Write in " +
        (language === "en" ? "English" : "clear Pakistani Urdu") +
        ". Separate confirmed facts, attributed claims and unknowns. Include dates. Never invent facts, quotations, source titles or URLs. Return a concise research brief, not a publishable article.",
        "",
        "Research request:",
        instruction
      ].join("\n"),
      tools: [{ type: "google_search" }]
    }),
    signal: AbortSignal.timeout(60000)
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || "Gemini Interactions API search service error");
    error.status = response.status;
    throw error;
  }

  const outputSteps = Array.isArray(data.steps) ? data.steps.filter(step => step?.type === "model_output") : [];
  const textBlocks = outputSteps.flatMap(step => Array.isArray(step.content) ? step.content : [])
    .filter(block => block?.type === "text" && typeof block.text === "string");
  const brief = textBlocks.map(block => block.text).join("\n").trim();
  const citations = textBlocks.flatMap(block => Array.isArray(block.annotations) ? block.annotations : [])
    .filter(annotation => annotation?.type === "url_citation")
    .map(annotation => ({ title: annotation.title, url: annotation.url }));

  if (data.status && data.status !== "completed") {
    throw new Error("Gemini interaction did not complete (status: " + data.status + ")");
  }
  if (!brief) throw new Error("Gemini Interactions API returned an empty research brief");
  return { brief, sources: uniqueSources(citations, brief), provider: "gemini" };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const auth = await authorizeTeamRequest(req, ["owner", "admin", "editor", "reporter"]);
  if (!auth.ok) return res.status(auth.status).json({ error: auth.error });

  const body = req.body || {};
  const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
  const language = body.language === "en" ? "en" : "ur";
  if (instruction.length < 8 || instruction.length > 3000) return res.status(400).json({ error: "Instruction must contain 8 to 3000 characters" });

  let result = null;
  let openAIError = null;
  if (process.env.OPENAI_API_KEY) {
    try {
      const openAIResult = await researchWithOpenAI(instruction, language);
      if (openAIResult.sources.length) {
        result = openAIResult;
      } else {
        openAIError = new Error("OpenAI returned no verifiable HTTPS citations");
      }
    } catch (error) {
      openAIError = error;
    }
  }

  // Do not retry a provider after a quota/rate-limit response. Move directly to free RSS.
  let geminiError = null;
  if (!result && !isQuotaError(openAIError)) {
    try {
      result = await researchWithGemini(instruction, language);
    } catch (error) {
      geminiError = error;
    }
  }

  if (result && result.sources.length) {
    return res.status(200).json({
      ok: true, agent: "Buland", provider: result.provider, fallbackUsed: result.provider === "gemini",
      fallbackMode: false, researchBrief: result.brief, sources: result.sources, sourceCount: result.sources.length,
      nextStep: "26 department agents can now prepare and review an unpublished draft."
    });
  }

  // Free, non-AI fallback. RSS items are explicitly leads, never verified stories.
  try {
    const rssItems = await searchFreeNewsRss(instruction, { language, limit: 8 });
    const retrievedAt = new Date().toISOString();
    const sources = rssItems.map(item => ({ ...item, retrievedAt }));
    const researchBrief = rssItems.length
      ? (language === "en"
        ? "Free RSS fallback returned " + rssItems.length + " news leads. These are unverified headlines; open original sources and verify claims before editorial approval. Retrieved at " + retrievedAt + "."
        : "مفت RSS متبادل طریقے سے " + rssItems.length + " ممکنہ خبری سراغ ملے۔ یہ غیر تصدیق شدہ سرخیاں ہیں؛ ادارتی منظوری سے پہلے اصل ماخذ کھولیں اور دعووں کی تصدیق کریں۔ حصول کا وقت: " + retrievedAt)
      : (language === "en" ? "No usable RSS leads were returned." : "RSS سے کوئی قابلِ استعمال خبر کا سراغ نہیں ملا۔");
    return res.status(200).json({
      ok: true, agent: "Buland", provider: "google-news-rss", fallbackUsed: true, fallbackMode: true,
      researchBrief, sources, sourceCount: sources.length, retrievedAt,
      providerFailures: {
        openAI: openAIError ? String(openAIError.message).slice(0, 500) : "not configured",
        gemini: geminiError ? String(geminiError.message).slice(0, 500) : (isQuotaError(openAIError) ? "skipped after quota/rate-limit response" : "not attempted")
      },
      verificationStatus: "UNVERIFIED_RSS_LEADS",
      nextStep: "Department teams must treat RSS entries as leads and hold all stories pending original-source verification."
    });
  } catch (rssError) {
    return res.status(503).json({
      error: "All research providers and free RSS fallback are unavailable.",
      detail: String(rssError.message || rssError).slice(0, 500),
      openAI: openAIError ? "failed" : "not configured",
      gemini: geminiError ? "failed" : (isQuotaError(openAIError) ? "skipped after quota/rate-limit response" : "not attempted"),
      fallbackProvider: "google-news-rss"
    });
  }
}
