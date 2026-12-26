import { isSafeHttpsUrl } from "../../lib/url-validation.js";
import { isAdminRequest } from "../../lib/admin-session.js";
import { timingSafeEqual } from "node:crypto";
import { generateGeminiText } from "../../lib/gemini.js";

const systemPrompt = (language) =>
  "You are Buland, AI Chronicals News' research desk. Research the user's instruction using live web search. Prefer primary/official sources and reputable newsrooms. Write a concise factual brief in " +
  (language === "en" ? "English" : "Pakistani Urdu") +
  ". Separate confirmed facts, attributed claims, and uncertainty. Include relevant dates. Never invent quotes, facts, source names, or URLs. This is research only, not a publishable article.";

function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a) return false;
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

function dedupeSources(items) {
  const seen = new Set();
  return items.filter(item => item && isSafeHttpsUrl(item.url || "") && !seen.has(item.url) && seen.add(item.url))
    .slice(0, 8);
}

async function researchOpenAI(instruction, language) {
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "gpt-5-search-api",
      web_search_options: { search_context_size: "high" },
      temperature: 0.2,
      messages: [{ role: "system", content: systemPrompt(language) }, { role: "user", content: instruction }]
    }),
    signal: AbortSignal.timeout(55000)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.error?.message || "OpenAI search service failed");
    error.status = response.status;
    throw error;
  }
  const message = data.choices?.[0]?.message;
  const brief = typeof message?.content === "string" ? message.content.trim() : "";
  const sources = dedupeSources((message?.annotations || [])
    .filter(item => item?.url_citation?.url)
    .map(item => ({ title: String(item.url_citation.title || "Web source").slice(0, 240), url: item.url_citation.url })));
  if (!brief || !sources.length) throw new Error("OpenAI returned no brief or source citations");
  return { brief, sources, provider: "openai" };
}

async function researchGemini(instruction, language) {
  const result = await generateGeminiText(
    systemPrompt(language) + "\n\nResearch request:\n" + instruction +
    "\n\nReturn a source-backed brief. Do not fabricate sources. Google Search grounding must be used; list source URLs at the end of the brief only if they are present in the grounding results.",
    { googleSearch: true, maxOutputTokens: 1800, model: process.env.GEMINI_SEARCH_MODEL || "gemini-2.5-flash" }
  );
  const sources = dedupeSources((result.grounding || [])
    .map(chunk => chunk?.web ? { title: String(chunk.web.title || "Google Search source").slice(0, 240), url: chunk.web.uri } : null));
  if (!result.text || !sources.length) {
    const error = new Error("Gemini Search grounding returned no citable HTTPS sources");
    error.code = "GEMINI_GROUNDING_MISSING";
    throw error;
  }
  return { brief: result.text, sources, provider: "gemini", model: result.model };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const expected = process.env.ADMIN_PASSWORD || process.env.ADMINPASSWORD;
  const supplied = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  if (!isAdminRequest(req)) return res.status(401).json({ error: "Admin authentication failed" });

  const body = req.body || {};
  const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
  const language = body.language === "en" ? "en" : "ur";
  if (instruction.length < 8 || instruction.length > 3000) {
    return res.status(400).json({ error: "Instruction must contain 8 to 3000 characters" });
  }

  let openAIError = null;
  if (process.env.OPENAI_API_KEY) {
    try {
      const result = await researchOpenAI(instruction, language);
      return res.status(200).json({
        ok: true, agent: "Buland", provider: result.provider, researchBrief: result.brief,
        sources: result.sources, sourceCount: result.sources.length,
        nextStep: "Buland is the single active newsroom controller; verify original source pages before any editorial decision."
      });
    } catch (error) {
      openAIError = error.message;
    }
  }

  if (process.env.GEMINI_API_KEY) {
    try {
      const result = await researchGemini(instruction, language);
      return res.status(200).json({
        ok: true, agent: "Buland", provider: result.provider, model: result.model,
        fallbackUsed: Boolean(openAIError || !process.env.OPENAI_API_KEY),
        fallbackReason: openAIError || (!process.env.OPENAI_API_KEY ? "OpenAI key not configured" : undefined),
        researchBrief: result.brief, sources: result.sources, sourceCount: result.sources.length,
        nextStep: "Buland is the single active newsroom controller; verify original source pages before any editorial decision."
      });
    } catch (error) {
      return res.status(502).json({
        error: "Buland web research failed on both configured providers",
        openAIFailure: openAIError || (process.env.OPENAI_API_KEY ? undefined : "OpenAI key not configured"),
        geminiFailure: error.message,
        code: error.code || "GEMINI_RESEARCH_FAILED"
      });
    }
  }
  return res.status(503).json({
    error: "Buland web research providers are unavailable",
    detail: openAIError || "Configure OPENAI_API_KEY or GEMINI_API_KEY"
  });
}
