import test from "node:test";
import assert from "node:assert/strict";
import handler from "../api/news.js";

function responseRecorder() {
  return {
    statusCode: 200, headers: {}, body: null,
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; }
  };
}

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;
test.beforeEach(() => {
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-only-secret";
});
test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("public news API returns only published and approved articles with source attribution", async () => {
  const calls = [];
  globalThis.fetch = async (url) => {
    const parsed = new URL(String(url));
    calls.push(parsed);
    if (parsed.pathname.endsWith("/news_articles")) {
      assert.equal(parsed.searchParams.get("publication_status"), "eq.published");
      assert.equal(parsed.searchParams.get("editorial_status"), "eq.approved_not_published");
      return new Response(JSON.stringify([{
        id: "123e4567-e89b-12d3-a456-426614174000",
        headline: "Published test headline",
        publication_status: "published",
        editorial_status: "approved_not_published"
      }]), { status: 200 });
    }
    return new Response(JSON.stringify([{
      article_id: "123e4567-e89b-12d3-a456-426614174000",
      source_url: "https://source.example/article"
    }]), { status: 200 });
  };
  const res = responseRecorder();
  await handler({ method: "GET" }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].sources.length, 1);
  assert.equal(res.body.publication, "WEBSITE_ENABLED_VIDEO_DISABLED");
  assert.equal(res.headers["Cache-Control"].includes("s-maxage=30"), true);
  assert.equal(calls.length, 2);
});

test("public news API rejects non-GET methods", async () => {
  const res = responseRecorder();
  await handler({ method: "POST" }, res);
  assert.equal(res.statusCode, 405);
  assert.equal(res.headers.Allow, "GET");
});
