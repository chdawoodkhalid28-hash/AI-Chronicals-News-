import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolveTemplate } from "../lib/admin/templateflyer-routing.js";

const [html, routingText, admin] = await Promise.all([
  readFile(new URL("../graphics/department-templateflyers.html", import.meta.url), "utf8"),
  readFile(new URL("../graphics/templateflyer-routing.json", import.meta.url), "utf8"),
  readFile(new URL("../admin.html", import.meta.url), "utf8")
]);
const routing = JSON.parse(routingText);
const flyerTitles = [...html.matchAll(/<div class="num">MASTER FLYER \d+<\/div><h2>([^<]+)<\/h2>/g)].map(match => match[1]);

test("exactly ten named master flyers match the approved routing masters", () => {
  assert.equal((html.match(/class="dept"/g) || []).length, 10);
  assert.deepEqual(flyerTitles, routing.masters);
  assert.equal(new Set(flyerTitles).size, 10);
});

test("Buland is the only controller and ten master categories replace director routing", () => {
  const names = routing.directors.map(item => item.director);
  assert.equal(names.length, 11);
  assert.equal(names[0], "Buland");
  assert.deepEqual(names.slice(1), routing.masters);
  assert.ok(routing.directors.every(item => typeof item.template === "string" && item.template.trim()));
});

test("Buland can route each approved master template without a director team", async () => {
  for (const master of routing.masters) {
    const result = await resolveTemplate("Buland", master, { assignedDesk: master });
    assert.equal(result.status, "ROUTED", master);
    assert.equal(result.template, master, master);
  }
});

test("each master flyer has a credited reference image and rights links", () => {
  assert.equal((html.match(/class="editorial-photo"/g) || []).length, 10);
  assert.equal((html.match(/class="photo-credit"/g) || []).length, 10);
  assert.ok((html.match(/class="license"/g) || []).length >= 10);
  assert.ok((html.match(/https:\/\/commons\.wikimedia\.org\/wiki\/File:/g) || []).length >= 10);
});

test("flyer copy is editable and includes all required output formats", () => {
  assert.ok((html.match(/contenteditable="true"/g) || []).length >= 40);
  for (const ratio of ["16:9", "1:1", "9:16"]) {
    assert.ok((html.match(new RegExp(ratio.replace(":", "\\:"), "g")) || []).length >= 10, "missing repeated format guidance: " + ratio);
  }
  assert.match(html, /VERIFIED • SOURCED • REVIEWED/);
});

test("print and responsive layout controls are present", () => {
  assert.match(html, /id="print-flyers"/);
  assert.match(html, /addEventListener\("click",\(\)=>window\.print\(\)\)/);
  assert.match(html, /@media\(max-width:820px\)/);
  assert.match(html, /@media\(max-width:480px\)/);
});

test("Admin Buland graphics workspace generates and saves an SVG using a selected master", () => {
  assert.match(admin, /id="bulandGraphicsGenerator"/);
  assert.match(admin, /id="graphicsDesk"/);
  assert.match(admin, /id="generateBulandGraphic"/);
  assert.match(admin, /fetch\("\/api\/admin\/graphics"/);
  assert.match(admin, /director:"Buland",assignedDesk:desk,storyBeat:desk/);
  assert.match(admin, /Rights: /);
  assert.match(admin, /loadGraphicsLibrary/);
  assert.match(admin, /href="\/graphics\/department-templateflyers\.html"/);
});

test("legacy department and director fan-out are not active in the Admin interface", () => {
  assert.doesNotMatch(admin, /callDepartmentTeam\(/);
  assert.doesNotMatch(admin, /const departments=\[/);
  assert.doesNotMatch(admin, /teamRosterPanel/);
  assert.ok(!html.includes("26 DIRECTOR WORKFLOWS ROUTED"));
});

test("department flyer page uses globally unique IDs and valid in-page links", () => {
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map(match => match[1]);
  assert.equal(new Set(ids).size, ids.length, "duplicate HTML/SVG id found");
  const targets = [...html.matchAll(/href=["']#([^"']+)["']/g)].map(match => match[1]);
  for (const target of targets) assert.ok(ids.includes(target), "broken flyer anchor: " + target);
  assert.ok(html.includes('id="gradient-politics"'));
  assert.ok(!html.includes('url(#p1)'));
});

test("flyer library and VFX suite links are present from the department gallery", () => {
  assert.ok(html.includes('href="/graphics/ready-made-flyer-library.html"'));
  assert.ok(admin.includes('href="/graphics/broadcast-vfx-template-suite.html"'));
});
