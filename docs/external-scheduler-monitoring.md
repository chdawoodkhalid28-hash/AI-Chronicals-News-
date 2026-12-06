# External Scheduler and Monitoring

## Schedule (Pakistan Standard Time, UTC+5)

| Job | PKT | GitHub Actions cron (UTC) |
| --- | --- | --- |
| Engineering and quality | 04:00 daily | 23:00 daily (previous PKT date) |
| Newsroom research | 08:00 daily | 03:00 daily |
| Production readiness | 19:00 daily | 14:00 daily |

GitHub Actions scheduled workflows are best-effort and can be delayed. They run only when the workflow files exist on the repository's default branch. The schedule definitions are merged to the repository default branch (`main`). Those workflows check out the runtime implementation from `ai-newsroom-foundation`. The first daily executions still need to be observed and their reports inspected.

## Execution model — independent of Vercel

The three scheduled workflows execute locally on GitHub-hosted runners. They do not call Vercel, so Vercel's daily deployment/build quota does not stop scheduled execution once these workflows are merged to the default branch.

- **Newsroom:** scans the free RSS feeds concurrently, routes unverified candidate headlines to suggested desks, and saves a top-10 candidate preview in a 14-day GitHub Actions artifact. It does not generate articles or publish.
- **Engineering:** runs `npm test`, checks the 26-director structure, and generates a read-only report for the eight core Supabase tables.
- **Production readiness:** performs read-only Supabase connectivity checks only. It does not deploy, alter DNS, publish, or enable publishing.

Each run writes a JSON report under `reports/` and uploads it as a GitHub Actions artifact. GitHub Actions run history and artifacts provide scheduler monitoring. The job's `succeeded` status means the check ran and recorded a report; inspect the report's `readiness` field for `ready` versus `needs_attention`.

## Optional GitHub Actions secrets

- `ACN_SUPABASE_URL`: existing Supabase project URL.
- `ACN_SUPABASE_SERVICE_ROLE_KEY`: Supabase service-role key, stored only as a protected GitHub Actions secret. If these are not configured, engineering and production reports clearly mark the database as `not_configured`; the free RSS newsroom run still works.

Do not put secrets in repository files, workflow text, artifacts, or chat. The workflows do not print secret values.

## Optional Vercel monitoring API

`api/cron/run.js` remains available for external callers after that route is deployed. It authenticates with `CRON_SECRET`, validates the three job names, creates idempotent `automation_runs` records, atomically claims queued jobs, and stores execution summaries. This endpoint is optional for the built-in GitHub Actions schedules and is not required for their execution.

For that API only:
- Vercel environment variable `CRON_SECRET`: a long random secret of at least 32 bytes.
- Supabase `SUPABASE_URL` and server-only `SUPABASE_SERVICE_ROLE_KEY` (or `SUPABASE_SERVICE_ROLE_KEY1`).
- Apply `supabase/migrations/202612040002_automation_runs.sql` to enable persistent API queue history.

## Safety boundaries

- RSS items remain `candidate_unverified`; routing is suggested only.
- No article generation, AI model calls, or automatic publishing occurs in the scheduled newsroom job.
- Production workflow is read-only.
- Publishing remains disabled pending explicit Admin approval.
- The scheduler never modifies source code, secrets, permissions, DNS, or production deployments.

## Activation

1. Scheduler runtime is merged to `ai-newsroom-foundation`; schedule definitions are merged to `main`.
2. Add the two Supabase GitHub Actions secrets for live database readiness reports. Without them, readiness is reported as `not_configured`.
3. Verify the first daily schedule executions and inspect each JSON artifact.

The optional Vercel API migration and secrets are separate; they are not prerequisites for GitHub Actions to execute the local scheduled jobs.
