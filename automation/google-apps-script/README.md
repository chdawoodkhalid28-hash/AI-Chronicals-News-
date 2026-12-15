# Free external scheduler setup

This Google Apps Script trigger dispatches the repository's existing GitHub Actions workflows on the Preview branch. It is required because GitHub scheduled events run only from the repository's default branch; the production branch is main, while development is kept on ai-newsroom-foundation.

## Pakistan-time jobs

| Pakistan time | Workflow | Purpose |
|---|---|---|
| 04:00 | cron-engineering.yml | Unit/safety tests and read-only database readiness |
| 08:00 | cron-newsroom.yml | Free RSS discovery and candidate triage |
| 19:00 | cron-production.yml | Read-only database/production readiness report |

The script checks every five minutes and dispatches each job once inside a 15-minute window. Google time triggers are approximate, not exact-to-the-minute. The script uses Asia/Karachi explicitly and stores dispatch results in Script Properties.

## 1. Create the Apps Script project

1. Open https://script.google.com/home/projects/create while signed in to the Google account that should own the scheduler.
2. Replace all starter content in Code.gs with the complete contents of automation/google-apps-script/Code.gs in this repository.
3. Save the project.

## 2. Create a narrowly scoped GitHub token

1. Open https://github.com/settings/personal-access-tokens/new.
2. Create a fine-grained token for only chdawoodkhalid28-hash/AI-Chronicals-News-.
3. Grant repository permission Actions: Read and write. No other repository permissions are needed for workflow dispatch.
4. Copy the token once. Never paste it into chat, source code, or a public issue.

## 3. Store the token privately

In Apps Script, open Project Settings → Script Properties → Add script property:

- Property: GITHUB_TOKEN
- Value: your fine-grained GitHub token

Save the property. Never put this token in Code.gs or GitHub repository files.

## 4. Install and authorize

1. Select installScheduler in the function selector.
2. Click Run and complete Google's authorization prompts.
3. Confirm that the execution succeeds and installs exactly one trigger.

The installer does not immediately dispatch a newsroom run. To test the token and workflow permissions, select testNewsroomDispatch and run it manually. A successful GitHub workflow dispatch returns HTTP 204 (accepted); inspect GitHub Actions to confirm the workflow itself completed successfully.

## 5. Verify scheduler status

Run schedulerStatus. Expected values:

- triggerCount: 1
- tokenConfigured: true
- timeZone: Asia/Karachi
- Each job's lastStatus changes to success after GitHub accepts its dispatch.

Also inspect Apps Script → Executions and GitHub → Actions for the run result. HTTP 204 confirms dispatch acceptance only, not RSS success, database readiness, or article publication.

## Stop the scheduler

Run removeScheduler. This removes only the trigger created for triggerNewsroom.

## Important limitations and safety

- The Google account owner must paste/save the code, store the token, and authorize Apps Script in their own browser. These account actions cannot be completed from a GitHub commit.
- GitHub workflow dispatch runs on the named Preview branch; no merge to main or Vercel Production deployment is performed.
- All three workflows require repository Actions secrets ACN_SUPABASE_URL and ACN_SUPABASE_SERVICE_ROLE_KEY. The newsroom workflow stores RSS candidates and run metadata in the private Supabase department_outputs and automation_runs tables. Configure secrets privately in GitHub repository Settings → Secrets and variables → Actions. Never reveal secret values.
- Apply the migration supabase/migrations/202612040002_automation_runs.sql in the Supabase SQL Editor before enabling the scheduler, then confirm the automation_runs table exists. The newsroom job fails closed if the private archive cannot be stored.
- The newsroom workflow performs free RSS discovery, triage and candidate archiving only. It does not generate full articles, independently verify claims, or publish news.
- RSS candidates are unverified leads. Every claim requires primary-source review or two independent credible sources before editorial approval.
- AI publication remains disabled. No scheduler job publishes stories or changes website source.