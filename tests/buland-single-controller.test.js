import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";

const [admin, configText, curriculumText] = await Promise.all([
  readFile(new URL("../admin.html", import.meta.url), "utf8"),
  readFile(new URL("../config/newsroom-autonomous-operations.json", import.meta.url), "utf8"),
  readFile(new URL("../training/free-newsroom-curriculum.json", import.meta.url), "utf8")
]);
const config = JSON.parse(configText);
const curriculum = JSON.parse(curriculumText);

test("Buland is the only active newsroom controller", () => {
  assert.equal(config.guardrails.singleActiveController, "Buland");
  assert.equal(config.guardrails.departmentAgents, false);
  assert.equal(config.guardrails.directorFanout, false);
  assert.match(admin, /fetch\("\/api\/admin\/buland"/);
  assert.doesNotMatch(admin, /fetch\("\/api\/admin\/department-team"/);
  assert.doesNotMatch(admin, /fetch\("\/api\/admin\/agent"/);
});

test("legacy department-agent API routes are removed", async () => {
  for (const path of ["../api/admin/agent.js", "../api/admin/department-team.js"]) {
    await assert.rejects(access(new URL(path, import.meta.url)));
  }
});

test("training configuration has one controller and ten coverage desks", () => {
  assert.equal(curriculum.executionPolicy.singleController, "Buland");
  assert.equal(curriculum.executionPolicy.departmentAgents, "disabled");
  assert.equal(curriculum.executionPolicy.directorFanout, "disabled");
  assert.equal(curriculum.coverageDesks.length, 10);
  assert.equal(curriculum.directors, undefined);
});
