import test from "node:test";
import assert from "node:assert/strict";
import { createVerifiedStoryGraphic } from "../lib/verified-story-graphics.js";

test("creates a mapped SVG flyer with broadcast lower third and ticker and attaches it to the article", async () => {
  let saved;
  const result = await createVerifiedStoryGraphic({
    id: "11111111-1111-4111-8111-111111111111",
    headline: "Court & public safety <update> — verified",
    summary: "A confirmed development & source details.",
    category: "courts",
    language: "en",
    sources: [{ source_url: "https://example.gov.pk" }]
  }, {
    resolveTemplate: async (director, beat) => {
      assert.equal(director, "Courts & Legal Affairs");
      assert.equal(beat, "courts");
      return { status: "ROUTED", template: "Courts & Judiciary", director };
    },
    save: async input => {
      saved = input;
      return { id: "22222222-2222-4222-8222-222222222222", rightsStatus: input.rightsStatus };
    }
  });

  assert.equal(saved.mimeType, "image/svg+xml");
  assert.equal(saved.articleId, "11111111-1111-4111-8111-111111111111");
  assert.equal(saved.aiGenerated, true);
  assert.match(Buffer.from(saved.data, "base64").toString("utf8"), /LOWER THIRD/);
  assert.match(Buffer.from(saved.data, "base64").toString("utf8"), /NEWS TICKER/);
  assert.match(Buffer.from(saved.data, "base64").toString("utf8"), /&lt;update&gt;/);
  assert.equal(result.template, "Courts & Judiciary");
  assert.equal(result.publication, "NOT_PUBLISHED");
});

test("holds a verified story when no approved TemplateFlyer mapping exists", async () => {
  await assert.rejects(
    createVerifiedStoryGraphic({ id: "11111111-1111-4111-8111-111111111111", headline: "Unmapped story", category: "general" }, {
      resolveTemplate: async () => ({ status: "HOLD", reason: "unmapped_story_beat" }),
      save: async () => { throw new Error("must not save"); }
    }),
    error => error.code === "TEMPLATE_ROUTE_HOLD"
  );
});

test("routes entertainment and culture through the dynamic newsroom director", async () => {
  let saved;
  const result = await createVerifiedStoryGraphic({
    id: "11111111-1111-4111-8111-111111111111",
    headline: "Culture desk update",
    summary: "A confirmed arts and culture development.",
    category: "entertainment"
  }, {
    resolveTemplate: async (director, beat) => {
      assert.equal(director, "Newsroom / Editor-in-Chief");
      assert.equal(beat, "entertainment");
      return { status: "ROUTED", template: "Entertainment & Culture", director };
    },
    save: async input => { saved = input; return { id: "55555555-5555-4555-8555-555555555555" }; }
  });
  assert.equal(saved.mimeType, "image/svg+xml");
  assert.equal(result.template, "Entertainment & Culture");
});
