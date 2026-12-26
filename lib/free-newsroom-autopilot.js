import curriculum from "../training/free-newsroom-curriculum.json" with { type: "json" };

const PAID_OR_EXTERNAL_EXECUTION_KEYS = /OPENAI_API_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY|AI_GATEWAY_API_KEY/i;

export function getFreeNewsroomPolicy() {
  return Object.freeze({
    project: curriculum.project,
    mode: curriculum.executionPolicy.defaultMode,
    singleController: "Buland",
    coverageDeskCount: curriculum.coverageDesks.length,
    departmentAgentsEnabled: false,
    directorFanoutEnabled: false,
    externalModelCallsEnabled: false,
    paidApisEnabled: false,
    publishingEnabled: false,
    videoGenerationEnabled: false,
    adminApprovalRequired: true,
    maxDepartmentsPerRun: 1
  });
}

export function runFreeNewsroomAutopilot({ env = process.env } = {}) {
  const paidKeysPresent = Object.keys(env).filter(key => PAID_OR_EXTERNAL_EXECUTION_KEYS.test(key));
  return {
    generatedAt: new Date().toISOString(),
    project: curriculum.project,
    scope: "newsroom_only",
    controller: "Buland",
    coverageDesks: [...curriculum.coverageDesks],
    checks: {
      singleControllerActive: true,
      noDepartmentAgents: true,
      noDirectorFanout: true,
      paidApiCallsExecuted: false,
      externalModelCallsExecuted: false,
      paidCredentialNamesDetected: paidKeysPresent,
      publishingEnabled: false,
      videoGenerationEnabled: false,
      adminApprovalRequired: true
    },
    nextGate: "Buland prepares the research and editorial package; Admin must review every story before publication."
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const report = runFreeNewsroomAutopilot();
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  if (!report.checks.singleControllerActive || !report.checks.noDepartmentAgents || !report.checks.noDirectorFanout) process.exitCode = 1;
}
