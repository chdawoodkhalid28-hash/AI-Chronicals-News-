# AI Chronicals News — Team Management setup

Team Management is implemented behind a rollout flag. It must remain disabled until the existing Supabase project has the migration, verified Owner identity, and server-side environment variables configured.

## Safe rollout sequence

1. Keep `TEAM_MANAGEMENT_ENABLED` unset or `false`. The existing Admin password remains the owner-only compatibility login, so the current newsroom admin panel does not lose access.
2. Apply the database migration below.
3. Configure all Vercel environment variables.
4. Create/verify the Owner's Supabase Auth account and test the sign-in link.
5. Only then set `TEAM_MANAGEMENT_ENABLED=true` in Vercel and redeploy. This switches protected newsroom APIs to Supabase JWT + active database membership and disables the legacy Admin password on those APIs.

**Do not enable the flag before steps 2–4 are complete.** Once enabled, legacy Admin-password authentication is intentionally rejected.

## 1. Apply the database migration

In the existing Supabase project, open **SQL Editor** and run:

`supabase/migrations/202612040001_team_management.sql`

This creates:
- `public.acn_team_members` — one record per invited human member and their role/status.
- `public.acn_team_audit_log` — server-side record of membership changes.

Both tables have RLS enabled. Browser roles have no direct table access; server-side API calls use the service-role key.

## 2. Configure Vercel environment variables

Add these to the existing AI Chronicals News Vercel project (Production, Preview and Development as appropriate):

| Variable | Purpose |
| --- | --- |
| `SUPABASE_URL` | Existing Supabase project URL |
| `SUPABASE_ANON_KEY` | Supabase public anon/publishable key |
| `SUPABASE_SERVICE_ROLE_KEY` | **Secret** server-only service role key |
| `TEAM_OWNER_EMAIL` | Verified Supabase Auth email for the site Owner |
| `TEAM_INVITE_REDIRECT_URL` | `https://ai-chronicals-news.vercel.app/team-management.html` |
| `TEAM_MANAGEMENT_ENABLED` | Leave unset/`false` until the migration and Owner sign-in are tested; then set `true` |

Never put `SUPABASE_SERVICE_ROLE_KEY` in HTML, client-side environment variables, GitHub, or chat.

## 3. Configure Supabase Auth and Owner

In **Authentication → URL Configuration**, add this exact redirect URL to the allowed redirect URLs:

`https://ai-chronicals-news.vercel.app/team-management.html`

Configure a working SMTP provider in **Authentication → SMTP Settings** so invitations and sign-in links can be delivered reliably.

Create or invite the Owner identity in Supabase **Authentication → Users** using the exact `TEAM_OWNER_EMAIL` value and ensure the email is verified. The Owner must be able to receive and use a one-time sign-in link before enabling Team Management.

## 4. Enable and invite the first member

After the migration, environment variables, and Owner identity are ready:

1. Set `TEAM_MANAGEMENT_ENABLED=true` in Vercel and redeploy.
2. Open `/team-management.html`.
3. Sign in using the configured Owner email and its verified Supabase Auth link.
4. Invite the team member by email and assign the least-privilege role required.
5. The invited person opens the Supabase email link, then signs in with the same email.
6. The server checks verified identity, active membership and role on every protected newsroom API request.

## 5. Role policy

- **Owner:** can grant Admin, Editor and Reporter; can suspend or remove any non-owner member.
- **Admin:** can invite/manage Editor and Reporter; cannot grant Admin or remove/suspend another Admin.
- **Editor:** can prepare drafts and graphics; cannot manage members or approve/publish.
- **Reporter:** can research and submit drafts/queue items; cannot approve, remove queue items or manage members.

Editorial publication remains disabled pending the existing human approval gate.

## 6. Scheduler database secrets

For GitHub Actions read-only database readiness checks, separately add repository Actions secrets:
- `ACN_SUPABASE_URL`
- `ACN_SUPABASE_SERVICE_ROLE_KEY`

These are not committed to the repository and are distinct from Vercel environment variables.

## 7. Validation

The GitHub Actions backend workflow runs the unit tests and checks JavaScript syntax for every API route. The Vercel preview build also checks the serverless-function count. The team-management code moves non-route helpers out of `api/` to stay within the Hobby plan's 12-function ceiling.

No migration is applied and no team member is invited automatically by merging this code.
