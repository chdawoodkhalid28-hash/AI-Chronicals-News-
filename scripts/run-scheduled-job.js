import { mkdir, writeFile } from "node:fs/promises";
import { executeScheduledJob } from "../lib/cron-jobs.js";

const job = process.argv[2];
if (!["newsroom", "engineering", "production"].includes(job)) {
  process.stderr.write("Usage: node scripts/run-scheduled-job.js <newsroom|engineering|production>\n");
  process.exit(2);
}

const result = await executeScheduledJob(job);
const report = {
  service: "AI Chronicals News",
  job,
  executedAt: new Date().toISOString(),
  ...result,
  publication: "DISABLED",
  adminApprovalRequired: true
};

await mkdir("reports", { recursive: true });
const safeTimestamp = report.executedAt.replace(/[:.]/g, "-");
const reportPath = "reports/scheduler-" + job + "-" + safeTimestamp + ".json";
await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
process.stdout.write(JSON.stringify({ ...report, reportPath }, null, 2) + "\n");

if (result.status === "failed") process.exitCode = 1;
