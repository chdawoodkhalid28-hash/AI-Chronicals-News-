# Free external scheduler setup

This scheduler runs the repository's `newsroom-free-autopilot.yml` GitHub Actions workflow every 15 minutes from a Google Apps Script project.

## 1. Create the Apps Script project

1. Open https://script.google.com/home/projects/create while signed in to the Google account that should own the scheduler.
2. Replace the starter code in `Code.gs` with the contents of this folder's `Code.gs`.
3. Save the project.

## 2. Create a narrowly scoped GitHub token

1. Open https://github.com/settings/personal-access-tokens/new.
2. Create a fine-grained token for **only** `chdawoodkhalid28-hash/AI-Chronicals-News-`.
3. Grant repository permission **Actions: Read and write**. No other repository permissions are needed for workflow dispatch.
4. Copy the token once. Never paste it into chat, source code, or a public issue.

## 3. Store the token privately

In Apps Script, open **Project Settings → Script Properties → Add script property**:

- Property: `GITHUB_TOKEN`
- Value: your fine-grained GitHub token

Save the property.

## 4. Install and authorize

1. Select `installScheduler` in the function selector.
2. Click **Run**.
3. Complete Google's authorization prompts.
4. The function installs a 15-minute time trigger and immediately sends one test workflow dispatch.

A successful dispatch returns HTTP 204. It means GitHub accepted the workflow request; it does not mean every newsroom job passed.

## 5. Check status

Run `schedulerStatus`. Expected healthy values:

- `triggerCount: 1`
- `tokenConfigured: true`
- `lastDispatchStatus: "success"`

For execution details, open **Apps Script → Executions** and **GitHub → Actions → AI Chronicals News — Free Autopilot**.

## Stop the scheduler

Run `removeScheduler`. This removes only the trigger created for `triggerNewsroom`.

## Important limits

- Google authorization and Script Properties must be completed by the account owner in their browser; a GitHub commit cannot grant Google account access.
- This triggers GitHub Actions, not the Vercel cron endpoint.
- The current workflow performs tests, RSS candidate scanning and readiness reporting. It does not persist articles to Supabase, generate full articles, or publish news.
- Public publishing remains disabled and admin approval is required.
