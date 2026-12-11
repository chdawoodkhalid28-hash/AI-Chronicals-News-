import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/admin/department-team.js";
import { adminSessionHeaders } from "./admin-session-fixture.js";

function responseRecorder() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}
function request({ method = "POST", authorization = null, body = {} } = {}) {
  return { method, headers: authorization ? { authorization } : adminSessionHeaders("pilot-admin"), body };
}
const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

test.beforeEach(() => { process.env.ADMIN_PASSWORD = "pilot-admin"; process.env.OPENAI_API_KEY = "pilot-test-key"; });
test.afterEach(() => { process.env = { ...originalEnv }; globalThis.fetch = originalFetch; });

function packageOutput(status = "REVISE") {
  return {
    researchTeam: { keyFacts: [], timeline: [], context: "Synthetic only", claimsNeedingVerification: ["Test claim"], sourceLimitations: [] },
    storylineTeam: { headline: "Synthetic headline", dek: "Synthetic test only", category: "Test", article: "Not for publication.", socialCaption: "Test" },
    factCheckTeam: { overallStatus: status, claimChecks: [{ claim: "Test claim", evidence: "Synthetic only", status: "NOT_CHECKABLE" }], missingEvidence: ["No real evidence"], riskNotes: [] },
    graphicsTeam: { visualConcept: "Test graphic", layoutBrief: "No real data", infographicData: [], imagePrompt: "Synthetic", caption: "Test", altText: "Test", rightsAndAuthenticityChecks: [] },
    presentationTeam: { contentOrder: [], websitePresentation: "Draft only", socialVariants: [], seoTitle: "Test", metaDescription: "Test", keywords: [] },
    directorReview: { directorSummary: "Synthetic Director review.", handoffChecks: ["All five synthetic handoffs received."], unresolvedIssues: [], nextActions: ["Continue controlled testing."], recommendation: status }
  };
}
function mockProvider({ noSources = false, status = "REVISE" } = {}) {
  const calls = [];
  globalThis.fetch = async (_url, options) => {
    const payload = JSON.parse(options.body);
    calls.push(payload);
    if (payload.model === "gpt-5-search-api") {
      return new Response(JSON.stringify({ choices: [{ message: {
        content: "Synthetic research dossier. No real-world claim is asserted.",
        annotations: noSources ? [] : [{ url_citation: { title: "Synthetic source", url: "https://example.com/pilot-source" } }]
      } }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(packageOutput(status)) } }] }), { status: 200 });
  };
  return calls;
}

test("rejects non-POST requests without calling AI", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected fetch"); };
  const res = responseRecorder();
  await handler(request({ method: "GET" }), res);
  assert.equal(res.statusCode, 405);
  assert.equal(calls, 0);
});

test("rejects unauthenticated requests", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected fetch"); };
  const res = responseRecorder();
  await handler(request({ authorization: "Bearer wrong" }), res);
  assert.equal(res.statusCode, 401);
  assert.equal(calls, 0);
});

test("rejects unknown departments and short instructions before AI calls", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected fetch"); };
  const unknown = responseRecorder();
  await handler(request({ body: { department: "not_a_department", instruction: "Research this topic" } }), unknown);
  assert.equal(unknown.statusCode, 400);
  const short = responseRecorder();
  await handler(request({ body: { department: "newsroom", instruction: "short" } }), short);
  assert.equal(short.statusCode, 400);
  assert.equal(calls, 0);
});

test("holds the package when search has no citable HTTPS source", async () => {
  const calls = mockProvider({ noSources: true });
  const res = responseRecorder();
  await handler(request({ body: { department: "newsroom", instruction: "Review a synthetic public policy scenario" } }), res);
  assert.equal(res.statusCode, 422);
  assert.equal(res.body.status, "HOLD");
  assert.equal(calls.length, 1);
});

test("consolidates five specialist handoffs and Director review into one structured call", async () => {
  const calls = mockProvider({ status: "REVISE" });
  const res = responseRecorder();
  await handler(request({ body: {
    department: "newsroom",
    instruction: "Run the synthetic newsroom pilot and report evidence limitations",
    centralBrief: "Synthetic context only",
    language: "en"
  } }), res);
  assert.equal(res.statusCode, 200);
  assert.equal(calls.length, 2, "one independent search plus one consolidated specialist/Director response");
  assert.equal(res.body.ok, true);
  assert.equal(res.body.status, "REVISE", "declared verification gaps must prevent PASS");
  assert.equal(res.body.result.editorialStatus, "PENDING_ADMIN_APPROVAL");
  assert.equal(res.body.result.publication, "DISABLED");
  assert.equal(res.body.result.executionModel.specialistRoles, 5);
  assert.equal(res.body.result.executionModel.totalModelInvocations, 2);
  assert.equal(res.body.result.directorReview.recommendation, "REVISE");
  assert.equal(calls[1].response_format.type, "json_object");
});

test("routes all 26 departments with two provider calls each and publication disabled", async () => {
  const keys = [
    "newsroom", "assignment_desk", "pakistan_desk", "provincial_local_desk", "politics_desk",
    "world_desk", "crime_desk", "courts_legal_desk", "business_economy_desk", "finance_markets_desk",
    "sports_desk", "technology_ai_desk", "science_health_desk", "climate_environment_desk",
    "education_desk", "agriculture_desk", "research_desk", "open_source_verification_desk",
    "fact_check_desk", "urdu_english_desk", "copy_editing_desk", "photo_visuals_desk",
    "audience_social_desk", "seo_distribution_desk", "ethics_standards_desk", "security_privacy_desk"
  ];
  const calls = mockProvider({ status: "REVISE" });
  for (const department of keys) {
    const res = responseRecorder();
    await handler(request({ body: { department, instruction: "Run a synthetic department routing and safeguard test", language: "en" } }), res);
    assert.equal(res.statusCode, 200, department + " should be accepted");
    assert.match(res.body.directorTitle, /^Director /);
    assert.equal(res.body.result.executionModel.specialistRoles, 5);
    assert.equal(res.body.result.executionModel.totalModelInvocations, 2);
    assert.equal(res.body.result.directorReview.recommendation, "REVISE");
    assert.equal(res.body.result.editorialStatus, "PENDING_ADMIN_APPROVAL");
    assert.equal(res.body.result.publication, "DISABLED");
  }
  assert.equal(calls.length, 26 * 2);
});
