import test from "node:test";
import assert from "node:assert/strict";
import { getFreeNewsroomPolicy, runFreeNewsroomAutopilot } from "../lib/free-newsroom-autopilot.js";
import curriculum from "../training/free-newsroom-curriculum.json" with { type: "json" };

test("newsroom curriculum uses Buland and exactly ten coverage desks", () => {
  assert.equal(curriculum.executionPolicy.singleController, "Buland");
  assert.equal(curriculum.coverageDesks.length, 10);
  assert.equal(curriculum.directors, undefined);
});

test("free-first policy disables department agents, director fan-out and publication", () => {
  const policy = getFreeNewsroomPolicy();
  assert.equal(policy.singleController, "Buland");
  assert.equal(policy.coverageDeskCount, 10);
  assert.equal(policy.departmentAgentsEnabled, false);
  assert.equal(policy.directorFanoutEnabled, false);
  assert.equal(policy.externalModelCallsEnabled, false);
  assert.equal(policy.paidApisEnabled, false);
  assert.equal(policy.publishingEnabled, false);
  assert.equal(policy.videoGenerationEnabled, false);
  assert.equal(policy.adminApprovalRequired, true);
  assert.equal(policy.maxDepartmentsPerRun, 1);
});

test("Buland readiness report contains no autonomous department workers", () => {
  const report = runFreeNewsroomAutopilot({ env: { OPENAI_API_KEY: "placeholder" } });
  assert.equal(report.controller, "Buland");
  assert.equal(report.coverageDesks.length, 10);
  assert.equal(report.checks.singleControllerActive, true);
  assert.equal(report.checks.noDepartmentAgents, true);
  assert.equal(report.checks.noDirectorFanout, true);
  assert.equal(report.checks.paidApiCallsExecuted, false);
  assert.equal(report.checks.externalModelCallsExecuted, false);
  assert.equal(report.checks.publishingEnabled, false);
  assert.deepEqual(report.checks.paidCredentialNamesDetected, ["OPENAI_API_KEY"]);
});
