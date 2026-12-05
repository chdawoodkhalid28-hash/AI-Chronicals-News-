# External Scheduler and Monitoring

## Schedule (Pakistan Standard Time, UTC+5)

| Job | PKT | GitHub Actions cron (UTC) |
| --- | --- | --- |
| Newsroom | 04:00 daily | 23:00 daily (previous PKT date) |
| Content production | 08:00 daily | 03:00 daily |
| Engineering monitoring | 19:00 daily | 14:00 daily |

GitHub Actions scheduled workflows are best-effort and can be delayed. Scheduled workflows run only when the workflow files exist on the repository's default branch. These files are initially proposed on the preview branch and will not become active until separately reviewed and merged to the default branch.

## Required GitHub Actions secrets

- `ACN_BASE_URL`: the canonical deployed origin, without a trailing slash.
- `ACN_CRON_SECRET`: a long random secret (at least 32 random bytes).

## Required Vercel environment variables

- `CRON_SECRET`: exactly the same value as GitHub's `ACN_CRON_SECRET`.
- `SUPABASE_URL`: existing Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY`: Supabase service-role key; server-side only, never expose it in browser code or GitHub workflow logs.

## Database

Apply `supabase/migrations/202612040002_automation_runs.sql` in the intended Supabase project's SQL Editor.

## Current implementation boundary

The cron endpoint authenticates callers, accepts only three allow-listed job names, deduplicates scheduled runs, and returns the latest 50 entries on authenticated GET requests. It remains a single Vercel API function.

When a scheduled workflow sends `execute: true`, the endpoint atomically claims the queued row (`status=queued` → `running`), executes the safe job handler, and stores its result in `automation_runs`:

- **Newsroom:** scans the configured free RSS feeds, routes candidate headlines to suggested desks, stores a top-10 unverified candidate preview in the run's metadata, and records 26-director training/readiness status. It does not create article drafts or maintain a full candidate archive.
- **Engineering:** checks the 26-director structure and performs read-only connectivity probes for the eight core Supabase tables. Actual source tests remain in GitHub Actions CI.
- **Production:** performs only read-only Supabase readiness checks. It does not deploy, alter DNS, publish, or enable publishing.

Retries use the same scheduled timestamp and idempotency key. Only one worker can claim a queued run; already-claimed or completed runs are not executed again. Results are recorded as `succeeded` or `failed`. Publishing remains disabled pending explicit Admin approval.

## Monitoring

Authenticated GET `/api/cron/run` returns the latest queue/run records; POST `/api/cron/run` queues an allow-listed job and, when `execute: true` is supplied, runs its safe handler immediately. Use an Authorization Bearer token with the cron secret. Do not paste the secret into chat or commit it to Git.

## Activation constraints

1. Merge to the default branch only after review and explicit owner approval.
2. Add the GitHub Actions secrets and Vercel environment variables.
3. Apply the Supabase migration.
4. Redeploy the Vercel project after setting environment variables.
5. Only then enable scheduled execution. Do not manually run workflow_dispatch until the owner authorizes operational testing.
