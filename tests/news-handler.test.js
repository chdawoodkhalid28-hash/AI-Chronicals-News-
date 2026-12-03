import test from "node:test";
import assert from "node:assert/strict";
import { handleNewsRequest } from "../lib/news-handler.js";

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

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;
const ARTICLE_ID = "123e4567-e89b-12d3-a456-426614174000";

function setDatabaseConfig() {
  process.env.SUPABASE_URL = "https://test-project.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY1 = "test-only-secret";
}

function mockDatabase(resolver) {
  const calls = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const call = {
      table: parsed.pathname.split("/").pop(),
      method: options.method || "GET",
      query: parsed.searchParams,
      body: options.body ? JSON.parse(options.body) : undefined,
      headers: options.headers || {}
    };
    calls.push(call);
    const result = await resolver(call, calls.length - 1);
    return new Response(JSON.stringify(result.data ?? result), {
      status: result.status || 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  return calls;
}

function articleInput(overrides = {}) {
  return {
    headline: "A sufficiently detailed test headline",
    summary: "Synthetic summary",
    body: "Synthetic article body",
    language: "en",
    category: "Technology",
    assignedDesk: "technology_ai_desk",
    sources: [
      { url: "https://one.example/story", title: "Source One", publisher: "one.example" },
      { url: "https://two.example/story", title: "Source Two", publisher: "two.example" }
    ],
    ...overrides
  };
}

test.beforeEach(() => { setDatabaseConfig(); process.env.NEWS_PUBLISHING_ENABLED = "false"; });
test.afterEach(() => {
  process.env = { ...originalEnv };
  globalThis.fetch = originalFetch;
});

test("GET returns newsroom articles with their source records", async () => {
  const article = { id: ARTICLE_ID, headline: "Stored headline", editorial_status: "pending_verification", publication_status: "disabled" };
  const calls = mockDatabase(({ table }) => table === "news_articles"
    ? [article]
    : [{ article_id: ARTICLE_ID, source_url: "https://one.example/story", publisher: "one.example" }]);
  const res = responseRecorder();

  await handleNewsRequest({ method: "GET", query: {} }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].sources.length, 1);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(calls.length, 2);
  assert.equal(calls.every(call => call.method === "GET"), true);
  assert.equal(calls.every(call => call.headers.apikey === "test-only-secret"), true);
});

test("POST creates a pending article, its sources and an editorial event", async () => {
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "POST") {
      assert.equal(body.publication_status, "disabled");
      assert.equal(body.editorial_status, "pending_verification");
      return { data: [{ id: ARTICLE_ID, ...body }] };
    }
    return { data: [] };
  });
  const res = responseRecorder();

  await handleNewsRequest({ method: "POST", body: { article: articleInput() } }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.item.id, ARTICLE_ID);
  assert.equal(res.body.item.sources.length, 2);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(calls.length, 3);
  assert.equal(calls[1].table, "news_sources");
  assert.equal(calls[1].body.every(source => source.article_id === ARTICLE_ID), true);
  assert.equal(calls[2].table, "editorial_events");
});

test("POST saves a source-less draft without inserting empty source rows", async () => {
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "POST") {
      assert.equal(body.editorial_status, "pending_verification");
      assert.equal(body.publication_status, "disabled");
      return { data: [{ id: ARTICLE_ID, ...body }] };
    }
    return { data: [] };
  });
  const res = responseRecorder();

  await handleNewsRequest({
    method: "POST",
    body: { article: articleInput({ sources: [] }) }
  }, res);

  assert.equal(res.statusCode, 201);
  assert.equal(res.body.item.sources.length, 0);
  assert.equal(res.body.item.editorial_status, "pending_verification");
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.deepEqual(calls.map(call => call.table), ["news_articles", "editorial_events"]);
});

test("POST rejects an invalid article before any database write", async () => {
  let calls = 0;
  globalThis.fetch = async () => { calls++; throw new Error("unexpected database call"); };
  const res = responseRecorder();

  await handleNewsRequest({ method: "POST", body: { article: { headline: "Short", sources: [] } } }, res);

  assert.equal(res.statusCode, 400);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(calls, 0);
});

test("PATCH refuses verification without two independent publishers or one official source", async () => {
  const calls = mockDatabase(({ table, method }) => {
    if (table === "news_articles" && method === "GET") {
      return [{ id: ARTICLE_ID, editorial_status: "pending_verification" }];
    }
    if (table === "news_sources") return [{ publisher: "same.example", is_official: true, source_url: "https://untrusted.example/story" }];
    return [];
  });
  const res = responseRecorder();

  await handleNewsRequest({
    method: "PATCH",
    query: {},
    body: { id: ARTICLE_ID, editorialStatus: "verified", note: "Synthetic test" }
  }, res);

  assert.equal(res.statusCode, 409);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(calls.some(call => call.method === "PATCH"), false);
});

test("PATCH completes verification without publishing even when publishing is enabled", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "true";
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "GET") {
      return [{ id: ARTICLE_ID, editorial_status: "pending_verification", publication_status: "disabled" }];
    }
    if (table === "news_sources") return [
      { source_url: "https://one.example/story" },
      { source_url: "https://two.example/story" }
    ];
    if (table === "news_articles" && method === "PATCH") {
      assert.equal(body.editorial_status, "verified");
      assert.equal(body.publication_status, "disabled");
      return [{ id: ARTICLE_ID, ...body }];
    }
    return [];
  });
  const res = responseRecorder();
  await handleNewsRequest({
    method: "PATCH",
    body: { id: ARTICLE_ID, editorialStatus: "verified", note: "Buland completed source verification" }
  }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(res.body.item.editorial_status, "verified");
  assert.equal(res.body.item.publication_status, "disabled");
  assert.equal(calls.some(call => call.table === "editorial_events" && call.method === "POST" && call.body.new_status === "verified"), true);
  assert.equal(calls.some(call => call.table === "news_articles" && call.method === "PATCH" && call.body.publication_status === "published"), false);
});

test("PATCH does not auto-publish after verification while the feature flag is disabled", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "false";
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "GET") return [{ id: ARTICLE_ID, editorial_status: "pending_verification", publication_status: "disabled" }];
    if (table === "news_sources") return [
      { source_url: "https://one.example/story" },
      { source_url: "https://two.example/story" }
    ];
    if (table === "news_articles" && method === "PATCH") {
      assert.equal(body.editorial_status, "verified");
      assert.equal(body.publication_status, "disabled");
      return [{ id: ARTICLE_ID, ...body }];
    }
    return [];
  });
  const res = responseRecorder();
  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "verified" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(res.body.item.publication_status, "disabled");
  assert.equal(calls.some(call => call.table === "editorial_events" && call.method === "POST"), true);
});

test("PATCH rolls back verification if the verification audit event fails", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "true";
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "GET") return [{ id: ARTICLE_ID, editorial_status: "pending_verification", publication_status: "disabled", verification_notes: "old" }];
    if (table === "news_sources") return [
      { source_url: "https://one.example/story" },
      { source_url: "https://two.example/story" }
    ];
    if (table === "news_articles" && method === "PATCH" && body.editorial_status) return [{ id: ARTICLE_ID, ...body }];
    if (table === "editorial_events" && method === "POST") return { status: 500, data: { message: "audit insert failed" } };
    return [];
  });
  const res = responseRecorder();
  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "verified" } }, res);
  assert.equal(res.statusCode, 502);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  const rollback = calls.find(call => call.table === "news_articles" && call.method === "PATCH" && call.body.editorial_status === "pending_verification");
  assert.ok(rollback);
  assert.equal(rollback.body.publication_status, "disabled");
});

test("PATCH automatically publishes a verified article when admin approves it", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "true";
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "GET") return [{ id: ARTICLE_ID, editorial_status: "verified", publication_status: "disabled" }];
    if (table === "news_sources") return [
      { publisher: "one.example", is_official: false, source_url: "https://one.example/story" },
      { publisher: "two.example", is_official: false, source_url: "https://two.example/story" }
    ];
    if (table === "news_articles" && method === "PATCH") {
      assert.equal(body.editorial_status, "approved_not_published");
      assert.equal(body.publication_status, "published");
      return [{ id: ARTICLE_ID, ...body }];
    }
    return [];
  });
  const res = responseRecorder();
  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "approved_not_published", note: "Approved after verification" } }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.publication, "PUBLISHED");
  assert.equal(res.body.item.publication_status, "published");
  assert.equal(calls.some(call => call.table === "editorial_events" && call.method === "POST"), true);
});

test("PATCH refuses stale approval if another editor changed the article concurrently", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "true";
  const calls = mockDatabase(({ table, method }) => {
    if (table === "news_articles" && method === "GET") return [{ id: ARTICLE_ID, editorial_status: "verified" }];
    if (table === "news_sources") return [
      { source_url: "https://one.example/story" },
      { source_url: "https://two.example/story" }
    ];
    if (table === "news_articles" && method === "PATCH") return [];
    return [];
  });
  const res = responseRecorder();
  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "approved_not_published" } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  const approvalWrite = calls.find(call => call.table === "news_articles" && call.method === "PATCH");
  assert.equal(approvalWrite.query.get("editorial_status"), "eq.verified");
  assert.equal(calls.some(call => call.table === "editorial_events" && call.method === "POST"), false);
});

test("PATCH rejects admin approval and auto-publication if source evidence is insufficient", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "true";
  let writes = 0;
  mockDatabase(({ table, method }) => {
    if (table === "news_articles" && method === "GET") return [{ id: ARTICLE_ID, editorial_status: "verified" }];
    if (table === "news_sources") return [{ publisher: "same.example", source_url: "https://one.example/story" }];
    if (method === "PATCH" || method === "POST") writes++;
    return [];
  });
  const res = responseRecorder();
  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "approved_not_published" } }, res);
  assert.equal(res.statusCode, 409);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(writes, 0);
});

test("DELETE requires explicit confirmation and checks that the article exists", async () => {
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return new Response(JSON.stringify([{ id: ARTICLE_ID }]), { status: 200 });
  };
  const rejected = responseRecorder();
  await handleNewsRequest({ method: "DELETE", body: { id: ARTICLE_ID, confirmDelete: false } }, rejected);
  assert.equal(rejected.statusCode, 400);
  assert.equal(calls, 0);

  const sequence = [];
  globalThis.fetch = async (_url, options = {}) => {
    sequence.push(options.method || "GET");
    return new Response(JSON.stringify([]), { status: 200 });
  };
  const accepted = responseRecorder();
  await handleNewsRequest({ method: "DELETE", body: { id: ARTICLE_ID, confirmDelete: true } }, accepted);
  assert.equal(accepted.statusCode, 404);
  assert.deepEqual(sequence, ["GET"]);
});

test("DELETE removes only an existing article after explicit confirmation", async () => {
  const sequence = [];
  globalThis.fetch = async (_url, options = {}) => {
    sequence.push(options.method || "GET");
    return new Response(JSON.stringify([{ id: ARTICLE_ID }]), { status: 200 });
  };
  const res = responseRecorder();

  await handleNewsRequest({ method: "DELETE", body: { id: ARTICLE_ID, confirmDelete: true } }, res);

  assert.equal(res.statusCode, 200);
  assert.equal(res.body.deletedId, ARTICLE_ID);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.deepEqual(sequence, ["GET", "DELETE"]);
});

test("PATCH blocks admin approval while publication is frozen", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "false";
  let writes = 0;
  mockDatabase(({ table, method }) => {
    if (table === "news_articles" && method === "GET") return [{ id: ARTICLE_ID, editorial_status: "verified" }];
    if (table === "news_sources") return [
      { source_url: "https://one.example/story" },
      { source_url: "https://two.example/story" }
    ];
    if (method === "PATCH" || method === "POST") writes++;
    return [];
  });
  const res = responseRecorder();
  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "approved_not_published" } }, res);
  assert.equal(res.statusCode, 423);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.equal(writes, 0);
});

test("database error details are logged server-side, not returned to the client", async () => {
  mockDatabase(() => ({
    status: 409,
    data: { message: 'duplicate key value violates unique constraint "news_articles_pkey"', hint: "internal" }
  }));
  const res = responseRecorder();
  await handleNewsRequest({ method: "GET", query: {} }, res);
  assert.ok(res.statusCode >= 400);
  const serialized = JSON.stringify(res.body);
  assert.equal(serialized.includes("news_articles_pkey"), false);
  assert.equal(serialized.includes("internal"), false);
  assert.equal(res.body.detail, undefined);
});


test("POST compensates article and source writes when editorial audit insertion fails", async () => {
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "POST") return { data: [{ id: ARTICLE_ID, ...body }] };
    if (table === "editorial_events" && method === "POST") return { status: 500, data: { message: "synthetic audit failure" } };
    return { data: [] };
  });
  const res = responseRecorder();

  await handleNewsRequest({ method: "POST", body: { article: articleInput() } }, res);

  assert.equal(res.statusCode, 502);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  assert.deepEqual(calls.map(call => [call.table, call.method]), [
    ["news_articles", "POST"],
    ["news_sources", "POST"],
    ["editorial_events", "POST"],
    ["news_sources", "DELETE"],
    ["news_articles", "DELETE"]
  ]);
});

test("PATCH reverts publication if editorial approval audit insertion fails", async () => {
  process.env.NEWS_PUBLISHING_ENABLED = "true";
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "GET") {
      return [{ id: ARTICLE_ID, editorial_status: "verified", publication_status: "disabled", verification_notes: "prior notes" }];
    }
    if (table === "news_sources" && method === "GET") return [
      { publisher: "one.example", is_official: false, source_url: "https://one.example/story" },
      { publisher: "two.example", is_official: false, source_url: "https://two.example/story" }
    ];
    if (table === "news_articles" && method === "PATCH" && body.publication_status === "published") {
      return [{ id: ARTICLE_ID, ...body }];
    }
    if (table === "editorial_events" && method === "POST") return { status: 500, data: { message: "synthetic audit failure" } };
    return [];
  });
  const res = responseRecorder();

  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "approved_not_published", note: "Approval test" } }, res);

  assert.equal(res.statusCode, 502);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  const rollback = calls.find(call => call.table === "news_articles" && call.method === "PATCH" && call.body.publication_status === "disabled");
  assert.ok(rollback);
  assert.equal(rollback.body.editorial_status, "verified");
  assert.equal(rollback.body.verification_notes, "prior notes");
});


test("PATCH restores editorial status when its audit event cannot be stored", async () => {
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "GET") {
      return [{ id: ARTICLE_ID, editorial_status: "pending_verification", publication_status: "disabled", verification_notes: "old note" }];
    }
    if (table === "news_sources" && method === "GET") return [
      { publisher: "one.example", is_official: false, source_url: "https://one.example/story" },
      { publisher: "two.example", is_official: false, source_url: "https://two.example/story" }
    ];
    if (table === "news_articles" && method === "PATCH" && body.editorial_status === "verified") {
      return [{ id: ARTICLE_ID, ...body }];
    }
    if (table === "editorial_events" && method === "POST") return { status: 500, data: { message: "synthetic audit failure" } };
    return [];
  });
  const res = responseRecorder();

  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, editorialStatus: "verified", note: "Verified test" } }, res);

  assert.equal(res.statusCode, 502);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  const rollback = calls.find(call => call.table === "news_articles" && call.method === "PATCH" && call.body.editorial_status === "pending_verification");
  assert.ok(rollback);
  assert.equal(rollback.query.get("editorial_status"), "eq.verified");
  assert.equal(rollback.body.verification_notes, "old note");
});


test("PATCH restores the previous article and source records when an edit audit write fails", async () => {
  const previousSources = [
    { id: "old-source-1", article_id: ARTICLE_ID, source_url: "https://old-one.example/story", source_title: "Old one", publisher: "old-one.example", source_type: "independent", is_official: false },
    { id: "old-source-2", article_id: ARTICLE_ID, source_url: "https://old-two.example/story", source_title: "Old two", publisher: "old-two.example", source_type: "independent", is_official: false }
  ];
  const calls = mockDatabase(({ table, method, body }) => {
    if (table === "news_articles" && method === "GET") {
      return [{ id: ARTICLE_ID, headline: "Previous valid headline", summary: "Previous summary", body: "Previous article body", language: "en", category: "Technology", assigned_desk: "technology_ai_desk", editorial_status: "verified", publication_status: "disabled", verification_notes: "Previous verification" }];
    }
    if (table === "news_sources" && method === "GET") return previousSources;
    if (table === "news_articles" && method === "PATCH") return [{ id: ARTICLE_ID, ...body }];
    if (table === "editorial_events" && method === "POST") return { status: 500, data: { message: "synthetic edit audit failure" } };
    return { data: [] };
  });
  const res = responseRecorder();

  await handleNewsRequest({ method: "PATCH", body: { id: ARTICLE_ID, article: articleInput({ headline: "Changed headline for regression test" }) } }, res);

  assert.equal(res.statusCode, 502);
  assert.equal(res.body.publication, "NOT_PUBLISHED");
  const sourceWrites = calls.filter(call => call.table === "news_sources" && call.method === "POST");
  assert.equal(sourceWrites.length, 2);
  assert.deepEqual(sourceWrites[0].body.map(source => source.publisher), ["one.example", "two.example"]);
  assert.deepEqual(sourceWrites[1].body.map(source => source.publisher), ["old-one.example", "old-two.example"]);
  const articleRollback = calls.find(call => call.table === "news_articles" && call.method === "PATCH" && call.body.headline === "Previous valid headline");
  assert.ok(articleRollback);
  assert.equal(articleRollback.body.editorial_status, "verified");
  assert.equal(articleRollback.body.verification_notes, "Previous verification");
  assert.equal(articleRollback.body.publication_status, "disabled");
});
