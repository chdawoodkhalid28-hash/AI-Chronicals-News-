import { isAdminRequest } from "../../lib/admin-session.js";
import { knowledgeStore } from "../../lib/knowledge-store.js";
import { searchFreeNewsRss, makeRssOnlyDepartmentResult } from "../../lib/admin/free-news-research.js";

const DEPARTMENTS = {
  newsroom: "Newsroom / Editor-in-Chief",
  assignment_desk: "Assignment Desk",
  pakistan_desk: "Pakistan",
  provincial_local_desk: "Provincial & Local",
  politics_desk: "Politics",
  world_desk: "World",
  crime_desk: "Crime & Public Safety",
  courts_legal_desk: "Courts & Legal Affairs",
  business_economy_desk: "Business & Economy",
  finance_markets_desk: "Finance & Markets",
  sports_desk: "Sports",
  technology_ai_desk: "Technology & AI",
  science_health_desk: "Science & Health",
  climate_environment_desk: "Climate & Environment",
  education_desk: "Education",
  agriculture_desk: "Agriculture & Rural Affairs",
  research_desk: "Research",
  open_source_verification_desk: "Open-Source Verification",
  fact_check_desk: "Fact-Check",
  urdu_english_desk: "Urdu & English",
  copy_editing_desk: "Copy Editing",
  photo_visuals_desk: "Photo & Visuals",
  audience_social_desk: "Audience & Social Media",
  seo_distribution_desk: "SEO & Distribution",
  ethics_standards_desk: "Ethics & Standards",
  security_privacy_desk: "Security & Privacy"
};

const FOCUS = {
  newsroom: "editorial balance, coherence, corrections and publication readiness",
  assignment_desk: "newsworthiness, urgency, prioritization and reporting plans",
  pakistan_desk: "federal institutions, national policy, geography and citizen impact",
  provincial_local_desk: "province, district and tehsil accuracy, local authorities and community impact",
  politics_desk: "political neutrality, party and policy claims, election context and attribution",
  world_desk: "country and institution accuracy, dates, diplomacy and competing accounts",
  crime_desk: "presumption of innocence, victim and minor privacy, official attribution and public risk",
  courts_legal_desk: "exact court orders, case status, due process and appeal status",
  business_economy_desk: "company and sector data, trade, jobs, inflation, units and causal limits",
  finance_markets_desk: "timestamped market data, currency, rates, risk and units",
  sports_desk: "official results, competition rules, player attribution and statistics",
  technology_ai_desk: "product/version claims, technical documentation, benchmarks and security",
  science_health_desk: "peer-reviewed evidence, study design, limitations and medical uncertainty",
  climate_environment_desk: "weather versus climate, measurement periods, geography and official alerts",
  education_desk: "institution accuracy, calendars, policy status and exam records",
  agriculture_desk: "crop, season, location, official advisories, input units and farmer impact",
  research_desk: "method transparency, evidence synthesis and source-quality comparison",
  open_source_verification_desk: "provenance, geolocation, time checks and confidence limits",
  fact_check_desk: "atomic claims, evidence sufficiency, contradictions and PASS/REVISE/HOLD",
  urdu_english_desk: "meaning-preserving translation, names and bilingual consistency",
  copy_editing_desk: "grammar, clarity and style without factual alteration",
  photo_visuals_desk: "image provenance, rights, captions, accessibility and non-misleading crops",
  audience_social_desk: "audience clarity, platform fit, safety and context",
  seo_distribution_desk: "search intent, metadata, canonical links and distribution checklist",
  ethics_standards_desk: "fairness, harm minimization, conflicts, corrections and privacy",
  security_privacy_desk: "data minimization, source protection, access boundaries and incident escalation"
};

function uniqueHttpsSources(annotations) {
  const seen = new Set();
  return (Array.isArray(annotations) ? annotations : [])
    .filter(item => item?.url_citation?.url && /^https:\/\//i.test(item.url_citation.url))
    .map(item => ({ title: String(item.url_citation.title || "Web source").slice(0, 240), url: item.url_citation.url }))
    .filter(item => !seen.has(item.url) && seen.add(item.url))
    .slice(0, 8);
}

async function requestOpenAI(body) {
  let lastError;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: "Bearer " + process.env.OPENAI_API_KEY, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(55000)
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const error = new Error(data?.error?.message || "AI provider request failed");
        error.status = response.status;
        if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
          await new Promise(resolve => setTimeout(resolve, 900));
          lastError = error;
          continue;
        }
        throw error;
      }
      const message = data?.choices?.[0]?.message;
      if (!message || typeof message.content !== "string" || !message.content.trim()) {
        const error = new Error("AI provider returned an empty response");
        error.status = 502;
        throw error;
      }
      return message;
    } catch (error) {
      lastError = error;
      if (attempt === 0 && (!error.status || error.status >= 500)) {
        await new Promise(resolve => setTimeout(resolve, 900));
        continue;
      }
      break;
    }
  }

  if (process.env.GEMINI_API_KEY) {
    const { generateGeminiText } = await import("../../lib/gemini.js");
    const prompt = (body.messages || []).map(message =>
      String(message.role || "user").toUpperCase() + ": " + String(message.content || "")
    ).join("\n\n").slice(0, 16000);
    const fallback = await generateGeminiText(
      "You are a careful newsroom specialist. Follow the requested output schema. Never invent sources or citations; mark uncertain claims HOLD.\n\n" + prompt,
      {
        googleSearch: Boolean(body.web_search_options),
        maxOutputTokens: 3500,
        responseMimeType: body.response_format?.type === "json_object" ? "application/json" : undefined
      }
    );
    return {
      role: "assistant",
      content: fallback.text,
      annotations: (fallback.grounding || []).filter(chunk => chunk?.web?.uri).map(chunk => ({
        url_citation: { url: chunk.web.uri, title: chunk.web.title || "Google Search source" }
      })),
      fallbackProvider: "gemini",
      fallbackModel: fallback.model
    };
  }
  throw lastError || new Error("No AI provider is available");
}

function parseJson(content, label) {
  try {
    const value = JSON.parse(content);
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
    return value;
  } catch {
    const error = new Error(label + " returned invalid structured JSON");
    error.status = 502;
    throw error;
  }
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (!isAdminRequest(req)) return res.status(401).json({ error: "Admin authentication failed" });
  if (!process.env.OPENAI_API_KEY && !process.env.GEMINI_API_KEY) {
    return res.status(503).json({ error: "Configure an AI provider before running newsroom research" });
  }

  const body = req.body || {};
  const department = body.department;
  const title = DEPARTMENTS[department];
  const instruction = typeof body.instruction === "string" ? body.instruction.trim() : "";
  const centralBrief = typeof body.centralBrief === "string" ? body.centralBrief.trim().slice(0, 9000) : "";
  const language = body.language === "en" ? "English" : "clear Pakistani Urdu";
  if (!title) return res.status(400).json({ error: "Unknown department" });
  if (instruction.length < 8 || instruction.length > 3000) {
    return res.status(400).json({ error: "Instruction must contain 8 to 3000 characters" });
  }

  try {
    let retrievedKnowledge = [];
    let memoryRetrievalStatus = process.env.BLOB_READ_WRITE_TOKEN ? "AVAILABLE" : "NOT_CONFIGURED";
    if (process.env.BLOB_READ_WRITE_TOKEN) {
      try {
        retrievedKnowledge = await knowledgeStore.search({ department, query: instruction + " " + centralBrief, limit: 5 });
      } catch {
        memoryRetrievalStatus = "TEMPORARILY_UNAVAILABLE";
      }
    }
    const knowledgeContext = retrievedKnowledge.length
      ? JSON.stringify(retrievedKnowledge.map(item => ({
          title: item.title, department: item.department, content: String(item.content || "").slice(0, 1500),
          sourceUrl: item.sourceUrl, createdAt: item.createdAt
        })))
      : "No matching Admin-approved internal knowledge records were retrieved.";

    const searchMessage = await requestOpenAI({
      model: "gpt-5-search-api",
      web_search_options: { search_context_size: "high" },
      temperature: 0.2,
      messages: [
        {
          role: "system",
          content: "You are the dedicated Search & Research unit for " + title + " at AI Chronicals News. Focus: " + FOCUS[department] +
            ". Independently research current relevant information. Prioritize primary documents, official agencies, original datasets and reputable newsrooms. Separate confirmed facts, attributed claims, context and unknowns. Include dates and precise locations. Never invent facts, quotations, source titles or URLs. Return a concise structured research dossier in " + language + "."
        },
        {
          role: "user",
          content: "Assignment: " + instruction + "\nDepartment: " + title +
            "\nBuland central context (background only; not proof): " + centralBrief +
            "\nAdmin-approved internal knowledge (historical context only; not proof): " + knowledgeContext
        }
      ]
    });
    const sources = uniqueHttpsSources(searchMessage.annotations);
    const researchBrief = searchMessage.content.trim();
    if (!researchBrief || sources.length === 0) {
      return res.status(422).json({
        error: "Independent department search returned no research brief with citable HTTPS sources. This department is HOLD.",
        department, status: "HOLD", sourceCount: sources.length
      });
    }

    // One consolidated structured handoff replaces five specialist calls plus a separate Director call.
    // Independent web search remains a separate call; this cuts each department from seven calls to two.
    const packageMessage = await requestOpenAI({
      model: "gpt-4.1-mini",
      temperature: 0.1,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: "You are the Department Director for " + title + " at AI Chronicals News. Specialist focus: " + FOCUS[department] +
            ". In one response, perform and clearly separate these six handoffs: researchTeam, storylineTeam, factCheckTeam, graphicsTeam, presentationTeam, directorReview. " +
            "Return a single valid JSON object with those exact keys. researchTeam must include keyFacts, timeline, context, claimsNeedingVerification, sourceLimitations. " +
            "storylineTeam must include headline, dek, category, article, socialCaption. factCheckTeam must include overallStatus (PASS/REVISE/HOLD), claimChecks (non-empty array with claim/evidence/status), missingEvidence (array), riskNotes (array). " +
            "graphicsTeam must include visualConcept, layoutBrief, infographicData, imagePrompt, caption, altText, rightsAndAuthenticityChecks. " +
            "presentationTeam must include contentOrder, websitePresentation, socialVariants, seoTitle, metaDescription, keywords. " +
            "directorReview must include directorSummary, handoffChecks (array), unresolvedIssues (array), nextActions (array), recommendation (PASS/REVISE/HOLD). " +
            "Review all five specialist workstreams as Director; do not hide disagreements or evidence gaps. Never invent facts, quotes, sources, URLs, dates, locations, figures, image provenance, licensing or publication. " +
            "A search citation does not prove a page was opened or independently authenticated. PASS only when the supplied dossier supports every material claim and no material evidence gap remains. " +
            "Protect privacy, minors, victims and confidential sources; apply presumption of innocence. Return unpublished editorial work only. Output valid JSON only in " + language + "."
        },
        {
          role: "user",
          content: JSON.stringify({ department, title, instruction, researchBrief, sources, adminApprovedInternalKnowledge: retrievedKnowledge })
        }
      ]
    });
    const handoff = parseJson(packageMessage.content, "Department Director");
    const required = ["researchTeam", "storylineTeam", "factCheckTeam", "graphicsTeam", "presentationTeam", "directorReview"];
    for (const key of required) {
      if (!handoff[key] || typeof handoff[key] !== "object" || Array.isArray(handoff[key])) {
        const error = new Error("Department Director omitted required handoff: " + key);
        error.status = 502;
        throw error;
      }
    }

    const fact = handoff.factCheckTeam;
    const review = handoff.directorReview;
    const factStatus = String(fact.overallStatus || "HOLD").toUpperCase();
    const directorStatus = String(review.recommendation || "HOLD").toUpperCase();
    const hasValidAudit = Array.isArray(fact.claimChecks) && fact.claimChecks.length > 0 &&
      Array.isArray(fact.missingEvidence) && Array.isArray(fact.riskNotes) &&
      ["PASS", "REVISE", "HOLD"].includes(factStatus);
    const claimGaps = Array.isArray(handoff.researchTeam.claimsNeedingVerification) && handoff.researchTeam.claimsNeedingVerification.length > 0;
    const evidenceGaps = Array.isArray(fact.missingEvidence) && fact.missingEvidence.length > 0;
    const reviewGaps = Array.isArray(review.unresolvedIssues) && review.unresolvedIssues.length > 0;
    const hasGaps = claimGaps || evidenceGaps || reviewGaps;
    const status = !hasValidAudit || factStatus === "HOLD" || directorStatus === "HOLD" ? "HOLD" :
      factStatus === "PASS" && directorStatus === "PASS" && !hasGaps ? "PASS" : "REVISE";

    const result = {
      department,
      directorTitle: "Director " + title,
      status,
      executiveSummary: handoff.storylineTeam.dek || handoff.researchTeam.executiveNote || "Department package prepared for editorial review.",
      searchTeam: { searchFocus: title + " independent web search", sources },
      researchTeam: handoff.researchTeam,
      storylineTeam: handoff.storylineTeam,
      factCheckTeam: fact,
      graphicsTeam: handoff.graphicsTeam,
      presentationTeam: handoff.presentationTeam,
      directorReview: review,
      directorFindings: [
        "Independent web search completed for this department.",
        "Five specialist handoffs and Director review were consolidated into one structured model response to reduce provider calls.",
        ...(Array.isArray(review.handoffChecks) ? review.handoffChecks : [])
      ],
      actionPlan: [
        ...(Array.isArray(handoff.researchTeam.claimsNeedingVerification) ? handoff.researchTeam.claimsNeedingVerification : []),
        ...(Array.isArray(fact.missingEvidence) ? fact.missingEvidence : [])
      ],
      issues: Array.isArray(fact.riskNotes) ? fact.riskNotes : [],
      directorRecommendation: status === "PASS" ? "Ready for human editorial review; not published." :
        "Do not publish until listed evidence gaps and editorial issues are resolved.",
      editorialStatus: "PENDING_ADMIN_APPROVAL",
      publication: "DISABLED",
      memoryRetrieval: {
        status: memoryRetrievalStatus, mode: "private-blob-keyword-rag", vectorEmbeddings: false,
        recordsRetrieved: retrievedKnowledge.length, recordIds: retrievedKnowledge.map(item => item.id)
      },
      searchResearch: { independentSearchPerformed: true, sourceCount: sources.length, sources, dossier: researchBrief },
      executionModel: {
        independentSearchInvocations: 1,
        consolidatedSpecialistAndDirectorInvocations: 1,
        totalModelInvocations: 2,
        specialistRoles: 5,
        directorRole: "one distinct consolidated Director review",
        note: "One independent web-search call and one structured response containing five specialist handoffs plus Director review. These are task-scoped calls, not persistent background services."
      },
      provider: packageMessage.fallbackProvider || "openai",
      fallbackModel: packageMessage.fallbackModel || null
    };
    return res.status(200).json({ ok: true, department, directorTitle: result.directorTitle, status, result });
  } catch (error) {
    // Provider quota/outage must not terminate the desk: use free RSS plus bounded
    // original-article extraction. The fallback remains HOLD and never publishes.
    try {
      const rssItems = await searchFreeNewsRss(title + " " + instruction, { language: language === "English" ? "en" : "ur", limit: 8 });
      const result = makeRssOnlyDepartmentResult({ department, title, instruction, items: rssItems });
      return res.status(200).json({
        ok: true, department, directorTitle: result.directorTitle, status: "HOLD",
        fallbackMode: true, provider: "google-news-rss",
        providerError: String(error.message || error).slice(0, 400), result
      });
    } catch (rssError) {
      return res.status(error.status || 503).json({
        error: "Department research and free RSS fallback both failed",
        detail: String(error.message || error).slice(0, 400),
        fallbackDetail: String(rssError.message || rssError).slice(0, 400),
        department, status: "HOLD", publication: "DISABLED",
        retryable: !error.status || error.status === 429 || error.status >= 500
      });
    }
  }
}
