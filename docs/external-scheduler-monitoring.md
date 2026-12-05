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

The cron endpoint authenticates callers, accepts only three allow-listed job names, deduplicates scheduled runs, and records queue entries. The same endpoint returns the latest 50 entries on authenticated GET requests, keeping the deployment to one cron API function. This phase does **not** execute AI agents or publish news. A separately reviewed worker is required to claim and execute queued jobs. Publishing remains disabled pending explicit admin approval.

## Monitoring

Authenticated GET `/api/cron/run` returns the latest queue/run records; POST `/api/cron/run` queues an allow-listed job. Use an Authorization Bearer token with the cron secret. Do not paste the secret into chat or commit it to Git.

## Activation constraints

1. Merge to the default branch only after review and explicit owner approval.
2. Add the GitHub Actions secrets and Vercel environment variables.
3. Apply the Supabase migration.
4. Redeploy the Vercel project after setting environment variables.
5. Only then enable scheduled execution. Do not manually run workflow_dispatch until the owner authorizes operational testing.
