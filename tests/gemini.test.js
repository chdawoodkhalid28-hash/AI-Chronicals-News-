import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MODEL, generateGeminiResearch, generateGeminiText } from "../lib/gemini.js";

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("Gemini defaults to the configured primary Flash model", () => {
  assert.equal(DEFAULT_MODEL, "gemini-3.8-flash");
});

test("Gemini generation calls the configured model without exposing the API key", async () => {
  process.env.GEMINI_API_KEY = "test-only-gemini-key";
  let requestUrl = "";
  let requestOptions;
  globalThis.fetch = async (url, options) => {
    requestUrl = String(url);
    requestOptions = options;
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "GEMINI_CONNECTION_OK" }] } }],
      usageMetadata: { totalTokenCount: 5 }
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const result = await generateGeminiText("Reply with a connection check", { maxOutputTokens: 32 });

  assert.ok(requestUrl.endsWith("/models/gemini-3.8-flash:generateContent"));
  assert.equal(requestOptions.headers["x-goog-api-key"], "test-only-gemini-key");
  assert.ok(requestOptions.signal);
  assert.equal(result.text, "GEMINI_CONNECTION_OK");
  assert.equal(result.model, "gemini-3.8-flash");
  assert.equal(JSON.stringify(result).includes("test-only-gemini-key"), false);
});

test("text-only Gemini generation falls back after a primary-model timeout", async () => {
  process.env.GEMINI_API_KEY = "test-only-gemini-key";
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(String(url));
    if (calls.length === 1) {
      const error = new Error("The operation was aborted due to timeout");
      error.name = "TimeoutError";
      throw error;
    }
    return new Response(JSON.stringify({
      candidates: [{ content: { parts: [{ text: "FALLBACK_OK" }] } }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const result = await generateGeminiText("test", { timeoutMs: 10, maxOutputTokens: 16 });

  assert.equal(calls.length, 2);
  assert.ok(calls[0].endsWith("/models/gemini-3.8-flash:generateContent"));
  assert.ok(calls[1].endsWith("/models/gemini-3.5-flash-lite:generateContent"));
  assert.equal(result.model, "gemini-3.5-flash-lite");
  assert.equal(result.text, "FALLBACK_OK");
});

test("grounded Gemini research retries on the fallback model with Google Search still enabled", async () => {
  process.env.GEMINI_API_KEY = "test-only-gemini-key";
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body) });
    if (calls.length === 1) {
      return new Response(JSON.stringify({ error: { message: "quota exceeded" } }), { status: 429 });
    }
    return new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: "Grounded research brief" }] },
        groundingMetadata: {
          groundingChunks: [{ web: { uri: "https://example.com/source", title: "Example source" } }]
        }
      }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  };

  const result = await generateGeminiResearch("research", { timeoutMs: 10 });

  assert.equal(calls.length, 2);
  assert.ok(calls[0].url.endsWith("/models/gemini-3.8-flash:generateContent"));
  assert.ok(calls[1].url.endsWith("/models/gemini-3.5-flash-lite:generateContent"));
  assert.deepEqual(calls[0].body.tools, [{ google_search: {} }]);
  assert.deepEqual(calls[1].body.tools, [{ google_search: {} }]);
  assert.equal(result.model, "gemini-3.5-flash-lite");
  assert.equal(result.text, "Grounded research brief");
  assert.deepEqual(result.sources, [{ title: "Example source", url: "https://example.com/source" }]);
});

test("Gemini fails safely when no API key is configured", async () => {
  delete process.env.GEMINI_API_KEY;
  await assert.rejects(
    () => generateGeminiText("test"),
    error => error.code === "GEMINI_KEY_MISSING"
  );
});
