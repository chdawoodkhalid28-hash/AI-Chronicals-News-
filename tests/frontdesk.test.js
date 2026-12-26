import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const english = await readFile(new URL("../en/index.html", import.meta.url), "utf8");
const admin = await readFile(new URL("../admin.html", import.meta.url), "utf8");

test("public front desks identify Buland as the single newsroom controller", () => {
  assert.match(html, /BULAND · واحد AI نیوز روم کنٹرولر/);
  assert.match(english, /BULAND · CENTRAL NEWSROOM CONTROLLER/);
  assert.doesNotMatch(html, /<article class="director-card"/);
  assert.doesNotMatch(english, /<article class="director-card"/);
  assert.doesNotMatch(html, /<section id="directors"/);
  assert.doesNotMatch(english, /<section id="directors"/);
});

test("both front desks retain exactly ten useful coverage categories", () => {
  assert.equal((html.match(/class="desk-card"/g) || []).length, 10);
  assert.equal((english.match(/class="desk-card"/g) || []).length, 10);
  for (const marker of ["Politics & Government","Courts & Judiciary","Crime & Public Safety","Business & Economy","Weather & Disasters","Health & Science","Education","Sports","Entertainment & Culture","World & Foreign Affairs"]) {
    assert.ok(english.includes(marker), "missing coverage desk: " + marker);
  }
});

test("editorial workflow preserves evidence review and human publication gate", () => {
  for (const marker of ["Search & Research","Storyline","Fact-check","Graphics & Visuals","Presentation & SEO","Admin Approval","PASS ≠ PUBLISH","PUBLISHING DISABLED"]) {
    assert.ok(html.includes(marker), "missing workflow/safety marker: " + marker);
    assert.ok(english.includes(marker) || marker === "PUBLISHING DISABLED", "missing English workflow marker: " + marker);
  }
  assert.match(html, /NO AUTO-PUBLISH/);
  assert.match(english, /NO AUTO-PUBLISH/);
});

test("public navigation connects Admin, News Management and graphics libraries", () => {
  for (const marker of ['href="/admin.html"','href="/admin-news.html"','href="/graphics/department-templateflyers.html"','href="/graphics/ready-made-flyer-library.html"']) {
    assert.ok(html.includes(marker), "missing Urdu front desk link: " + marker);
  }
  assert.ok(english.includes('href="/admin.html"'));
  assert.ok(admin.includes('id="assignmentPanel"'));
  assert.ok(admin.includes('id="graphicsPanel"'));
  assert.ok(admin.includes('id="queuePanel"'));
});

test("Admin executes one Buland request and no department fan-out", () => {
  assert.match(admin, /fetch\("\/api\/admin\/buland"/);
  assert.doesNotMatch(admin, /callDepartmentTeam\(/);
  assert.doesNotMatch(admin, /const departments=\[/);
  assert.doesNotMatch(admin, /teamRosterPanel/);
  assert.doesNotMatch(admin, /26 شعبہ جاتی ڈائریکٹرز/);
  assert.doesNotMatch(admin, /<details[^>]*>[\\s\\S]*?26/);
  assert.match(admin, /credentials:"same-origin"/);
});

test("public pages use the verified published feed and never auto-publish", () => {
  assert.ok(html.includes('id="latest-published"'));
  assert.ok(html.includes('id="publishedNews"'));
  assert.ok(html.includes('fetch("/api/health?news=published"'));
  assert.ok(english.includes('fetch(" /api/health?news=published"') === false);
  assert.ok(english.includes('fetch("/api/health?news=published"'));
  assert.ok(html.includes("VERIFIED · PUBLISHED"));
  assert.ok(english.includes("VERIFIED · PUBLISHED"));
  assert.ok(!html.includes("Website articles publish automatically"));
  assert.ok(!english.includes("Website articles publish automatically"));
});

test("all public in-page navigation targets resolve to unique IDs", () => {
  for (const page of [html, english]) {
    const ids = [...page.matchAll(/\bid="([^"]+)"/g)].map(match => match[1]);
    assert.equal(new Set(ids).size, ids.length, "duplicate HTML id found");
    const targets = [...page.matchAll(/href="#([^"]+)"/g)].map(match => match[1]);
    for (const target of targets) assert.ok(ids.includes(target), "broken navigation target: " + target);
  }
});
