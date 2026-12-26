import test from "node:test";
import assert from "node:assert/strict";
import { resolveTemplate } from "../lib/admin/templateflyer-routing.js";

const masters = [
  "Politics & Government","Courts & Judiciary","Crime & Public Safety","Business & Economy",
  "Weather & Disasters","Health & Science","Education","Sports","Entertainment & Culture","World & Foreign Affairs"
];

test("Buland routes each approved master to its own TemplateFlyer", async () => {
  for (const master of masters) {
    const result = await resolveTemplate("Buland", master, { assignedDesk: master });
    assert.equal(result.status, "ROUTED", master);
    assert.equal(result.template, master);
  }
});

test("Buland requires a story beat or selected master before graphics routing", async () => {
  const result = await resolveTemplate("Buland");
  assert.equal(result.status, "HOLD");
  assert.equal(result.reason, "story_beat_required");
});

test("Buland can route dynamic coverage from the story beat", async () => {
  const result = await resolveTemplate("Buland", "foreign affairs");
  assert.equal(result.status, "ROUTED");
  assert.equal(result.template, "World & Foreign Affairs");
});

test("unknown controllers and unmapped story beats are held", async () => {
  const unknown = await resolveTemplate("Imaginary Desk", "politics");
  const unmapped = await resolveTemplate("Buland", "miscellaneous");
  assert.equal(unknown.status, "HOLD");
  assert.equal(unknown.reason, "unknown_director");
  assert.equal(unmapped.status, "HOLD");
  assert.equal(unmapped.reason, "unmapped_story_beat");
});

test("agriculture and weather story beats map to the approved relevant masters", async () => {
  assert.equal((await resolveTemplate("Buland", "agriculture")).template, "Business & Economy");
  assert.equal((await resolveTemplate("Buland", "weather disaster")).template, "Weather & Disasters");
});
