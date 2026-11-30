import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/admin/department-team.js";

function responseRecorder() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

test("department workflow falls back to Gemini grounded search and specialist JSON when OpenAI quota is exhausted", async () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.OPENAI_API_KEY = "exhausted-openai-key";
  process.env.GEMINI_API_KEY = "test-gemini-key";
  process.env.GEMINI_MODEL = "gemini-3.8-flash";

  const geminiInputs = [];
  let openAiCalls = 0;
  globalThis.fetch = async (url, options = {}) => {
    if (String(url).includes("api.openai.com")) {
      openAiCalls++;
      return new Response(JSON.stringify({ error: { message: "insufficient_quota" } }), {
        status: 429,
        headers: { "Content-Type": "application/json" }
      });
    }

    assert.equal(String(url), "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(options.headers["x-goog-api-key"], "test-gemini-key");
    const request = JSON.parse(options.body);
    geminiInputs.push(request);
    const input = String(request.input);

    let text;
    let annotations = [];
    if (input.includes("dedicated Search & Research unit")) {
      assert.deepEqual(request.tools, [{ type: "google_search" }]);
      text = "Official policy update found. Facts remain attributed to the cited source.";
      annotations = [{
        type: "url_citation",
        title: "Official policy notice",
        url: "https://official.example/policy-notice"
      }];
    } else if (input.includes("Research Specialist")) {
      text = JSON.stringify({ keyFacts: ["A sourced policy update"], timeline: [], context: "Context", claimsNeedingVerification: [], sourceLimitations: [] });
    } else if (input.includes("Storyline Editor")) {
      text = JSON.stringify({ headline: "A sourced policy update", dek: "Official notice reviewed", article: "Draft for editorial review", socialCaption: "Policy update" });
    } else if (input.includes("Evidence Audit Specialist")) {
      text = JSON.stringify({ overallStatus: "PASS", claimChecks: [{ claim: "Policy update", evidence: "Official policy notice", status: "PASS" }], missingEvidence: [], riskNotes: [] });
    } else if (input.includes("Graphics & Visuals Designer")) {
      text = JSON.stringify({ visualConcept: "Policy explainer", layoutBrief: "Headline and source credit", infographicData: [], imagePrompt: "Editorial graphic", caption: "Policy update", altText: "Policy explainer", rightsAndAuthenticityChecks: ["Use licensed imagery"] });
    } else if (input.includes("Presentation & Distribution Producer")) {
      text = JSON.stringify({ contentOrder: ["headline", "summary", "source"], websitePresentation: "News article", socialVariants: [], seoTitle: "Policy update", metaDescription: "Official policy update", keywords: ["policy"] });
    } else {
      throw new Error("Unexpected Gemini prompt: " + input.slice(0, 180));
    }

    return new Response(JSON.stringify({
      status: "completed",
      steps: [{ type: "model_output", content: [{ type: "text", text, annotations }] }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const res = responseRecorder();
    await handler({
      method: "POST",
      headers: { authorization: "Bearer test-admin-password" },
      body: {
        department: "politics_desk",
        instruction: "Research this specific official policy update",
        language: "en"
      }
    }, res);

    assert.equal(res.statusCode, 200);
    assert.equal(res.body.ok, true);
    assert.equal(res.body.result.status, "PASS");
    assert.deepEqual(res.body.result.executionModel.providersUsed, ["gemini"]);
    assert.equal(res.body.result.searchTeam.sources[0].url, "https://official.example/policy-notice");
    assert.equal(geminiInputs.length, 6);
    assert.equal(geminiInputs.filter(item => Array.isArray(item.tools)).length, 1);
    assert.equal(openAiCalls, 12);
  } finally {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  }
});


test("department workflow attempts Gemini directly when OpenAI is not configured", async () => {
  const originalEnv = { ...process.env };
  const originalFetch = globalThis.fetch;
  delete process.env.OPENAI_API_KEY;
  process.env.ADMIN_PASSWORD = "test-admin-password";
  process.env.GEMINI_API_KEY = "test-gemini-key";

  let geminiCalled = false;
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(String(url), "https://generativelanguage.googleapis.com/v1beta/interactions");
    assert.equal(options.headers["x-goog-api-key"], "test-gemini-key");
    geminiCalled = true;
    return new Response(JSON.stringify({
      status: "completed",
      steps: [{ type: "model_output", content: [{ type: "text", text: "Research notes without citable URLs." }] }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  try {
    const res = responseRecorder();
    await handler({
      method: "POST",
      headers: { authorization: "Bearer test-admin-password" },
      body: {
        department: "politics_desk",
        instruction: "Research this specific official policy update",
        language: "en"
      }
    }, res);

    assert.equal(geminiCalled, true);
    assert.equal(res.statusCode, 422);
    assert.match(res.body.error, /citable HTTPS sources/);
  } finally {
    process.env = { ...originalEnv };
    globalThis.fetch = originalFetch;
  }
});
