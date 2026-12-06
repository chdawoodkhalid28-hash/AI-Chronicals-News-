# AI Chronicals News — Team Management setup

This feature is staged on `feature/team-management`. It is not active on production until the pull request is reviewed/merged and the existing Supabase/Vercel project is configured.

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
| `TEAM_OWNER_EMAIL` | Email address of the site owner account |
| `TEAM_INVITE_REDIRECT_URL` | `https://ai-chronicals-news.vercel.app/team-management.html` |

Never put `SUPABASE_SERVICE_ROLE_KEY` in HTML, client-side environment variables, GitHub, or chat.

## 3. Configure Supabase Auth

In **Authentication → URL Configuration**, add this exact redirect URL to the allowed redirect URLs:

`https://ai-chronicals-news.vercel.app/team-management.html`

Configure a working SMTP provider in **Authentication → SMTP Settings** so invitations and sign-in links can be delivered reliably.

## 4. Invite the first member

After the migration and environment variables are in place:
1. Open `/team-management.html`.
2. The Owner must use the configured Owner email and a verified Supabase Auth sign-in link. Legacy Admin-password access is not accepted by Team Management.
3. Invite the member using their email and role.
4. The invited person opens the Supabase email link, then signs in with the same email.
5. The first authenticated session activates the invitation. Their role is checked by the server on every protected newsroom API request.

## 5. Role policy

- **Owner:** can grant Admin, Editor and Reporter; can suspend or remove any non-owner member.
- **Admin:** can invite/manage Editor and Reporter; cannot grant Admin or remove/suspend another Admin.
- **Editor:** can prepare drafts and graphics; cannot manage members or approve/publish.
- **Reporter:** can research and submit drafts/queue items; cannot approve, remove queue items or manage members.

Editorial publication remains disabled pending the existing human approval gate.

## 6. Validation

The GitHub Actions backend workflow runs the unit tests and checks JavaScript syntax for every API route. The PR must pass those checks before merge. Vercel deployment may be blocked independently by the account's daily deployment quota; that is not a code test result.
