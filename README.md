# AI CHRONICALS NEWS

Official website and AI newsroom foundation for AI Chronicals News.

## Hosting and branches
- Repository: `chdawoodkhalid28-hash/AI-Chronicals-News-`
- Production branch: `main`
- Development / preview branch: `ai-newsroom-foundation`
- All current newsroom development is kept on the preview branch. Do not merge to `main` or enable production publishing without explicit admin authorization.

## Main application files
- `index.html`: public Urdu news homepage.
- `admin.html`: password-protected admin newsroom dashboard.
- `api/health.js`: public safe configuration status plus authenticated read-only checks for the eight newsroom tables.
- `api/cron/health.js`: CRON_SECRET-protected, read-only Buland scheduled database monitor; it does not generate, verify, approve or publish stories.
- `.github/workflows/buland-health-monitor.yml`: scheduled GitHub Actions monitor (15-minute cadence) with manual dispatch.
- `api/admin/buland.js`: authenticated central Buland research and assignment brief.
- `api/admin/department-team.js`: authenticated independent department Search & Research plus Director-coordinated newsroom package pipeline.
- `api/admin/agent.js`: original 26-director review endpoint retained for specialist review workflows.
- `api/admin/draft.js`: legacy draft endpoint; not used by the current department-team dashboard.
- `api/admin/queue.js`: authenticated private Blob approval-queue API (list, save, update admin decision, delete).

## Newsroom hierarchy
Buland is the central AI coordinator and is not counted among the 26 department directors. Each director owns a dedicated department workflow:
1. Newsroom / Editor-in-Chief
2. Assignment Desk
3. Pakistan
4. Provincial & Local
5. Politics
6. World
7. Crime & Public Safety
8. Courts & Legal Affairs
9. Business & Economy
10. Finance & Markets
11. Sports
12. Technology & AI
13. Science & Health
14. Climate & Environment
15. Education
16. Agriculture & Rural Affairs
17. Research
18. Open-Source Verification
19. Fact-Check
20. Urdu & English
21. Copy Editing
22. Photo & Visuals
23. Audience & Social Media
24. SEO & Distribution
25. Ethics & Standards
26. Security & Privacy

## Department team workflow
For each admin assignment:
1. Buland researches the overall instruction and creates a central assignment brief with cited HTTPS links.
2. The dashboard calls all 26 department team endpoints in small batches.
3. Each department makes its own independent web-search request focused on its remit; it does not simply reuse Buland's central brief.
4. Each Director coordinates one independent Search request and five separate specialist model invocations: Research, Storyline, Evidence Audit, Graphics, and Presentation.
5. Each department returns an unpublished package containing its research dossier, source links, key facts, timeline/context, claims needing verification, headline, article, social caption, graphics creative brief/image prompt/caption/alt text, presentation order, social variants, SEO metadata, findings, action plan, and recommendation.
6. The dashboard gathers successes and failures, displays readable department report cards with source links, retains raw JSON details, and offers JSON exports for the admin.

The five specialist roles are separate model invocations coordinated by the department Director; they are not persistent background services. This is a meaningful separation of AI tasks, but not five long-running agents with their own hosting or memory. Graphics briefs include a prompt. An admin can optionally generate an actual image on demand from each department report using the authenticated `api/admin/graphics` endpoint (`gpt-image-1`, medium quality, 1024×1024); images are returned to the browser for review/download and are not automatically published or stored in Blob. Image generation may incur API usage costs. The system does not grant image licensing or factual authenticity.

## Editorial safeguards and known limitations
- Every result is marked `PENDING_ADMIN_APPROVAL`; publication is disabled.
- A model's web-search citations do not prove that every linked page was opened or independently authenticated. Claims needing verification must remain visible.
- AI assessments are not external human verification. Primary-source review and real-world confirmation may still be required.
- The admin dashboard stores completed run records and review decisions in a private Vercel Blob store (`ai-chronicals-news-private-persistence`, region `bom1`, access `private`) through the authenticated `/api/admin/queue` endpoint. The browser localStorage queue remains as a local fallback and JSON import/export backup; use the admin Sync control to load and merge records across devices.
- Queue API access requires the admin bearer password. Queue records are private and are never exposed as public Blob URLs. The API supports list, save, update decision, and delete. Admin approval is a review state only; it does not publish a story. All queue records are forced to `PENDING_ADMIN_APPROVAL` and `publication: DISABLED` when saved.
- The older public Blob store (`ai-chronicals-news-media`, region `bom1`) is retained as a legacy store and must not be used for private newsroom drafts or approval decisions.
- The admin browser tab must remain open until the run completes.
- A full run can consume substantial model API usage because it performs central research plus 26 department search and package workflows. Department runs are throttled in batches of two, with a short pause between batches; transient upstream failures receive one retry and requests have a timeout. These safeguards reduce but do not eliminate rate-limit failures.
- The legacy public Blob store is not used for draft persistence.
- Website publishing is controlled by the fail-closed `NEWS_PUBLISHING_ENABLED=true` environment flag. Editorial verification never publishes. A verified story can be published only after the Editor-in-Chief explicitly selects the final YES action (`approved_not_published`); the server rechecks two independent HTTPS publisher hosts or one server-allowlisted official source. NO returns the story to revision. Drafts and edits remain unpublished until reverified and separately approved. Video publishing remains disabled.

## Graphics and department TemplateFlyers
- Ten distinct department master flyers: [Open the 10 Department Master TemplateFlyers](/graphics/department-templateflyers.html).
- Director-to-template routing rules: `graphics/templateflyer-routing.json`.
- The ten masters are reusable by all 26 director workflows; cross-functional teams inherit the story's assigned beat. Unclear beats are held for Assignment Desk.
- TemplateFlyers are preview assets; using a template never verifies or publishes a story.

## Required Vercel environment variables
- `ADMIN_PASSWORD` (or legacy `ADMINPASSWORD`) and `SESSION_SECRET` — authenticated Admin sessions; keep server-side only.
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY1` (or `SUPABASE_SERVICE_ROLE_KEY`) — server-side database access.
- `BLOB_READ_WRITE_TOKEN` — private newsroom queue and media storage.
- `GEMINI_API_KEY` — Gemini newsroom research and department fallback.
- `OFFICIAL_SOURCE_DOMAINS` — comma-separated allowlist of official source hostnames; one official source qualifies only when its hostname matches this server-side list.
- `NEWS_PUBLISHING_ENABLED=true` — enables the final-YES publication endpoint. Keep Production disabled until release gates pass; a YES action is still required for every story.
- `BULAND_CRON_SECRET` — separate high-entropy secret for the scheduled read-only monitor endpoint; never reuse the Admin password.
- `OPENAI_API_KEY` — optional for image generation only; may incur API usage costs.

Never put secrets in source files, commits, browser code, logs, or chat messages.

## Operational reliability improvements
- The admin dashboard now shows a live per-department state (queued, running, successful, failed) during a newsroom run.
- Department requests receive one client-side retry for network, rate-limit, and server errors; authentication and validation errors are not retried.
- If a run stops after some departments have completed, the dashboard renders and attempts to save a clearly marked partial report. Missing departments can be retried from the report; successful retries update the same local queue record. Missing departments must be completed before editorial assessment.
- The public health endpoint is surfaced through a safe admin diagnostics panel. It reports only whether required environment variables are present; it never returns secret values.
- Department PASS status is now gated on a valid evidence-audit structure, at least one claim check, a recognized audit status, and no declared verification gaps. Malformed or incomplete audits are HOLD, not PASS.
- All six JavaScript API handlers are configured as ES modules; every `require()` call was removed from the API source and Node crypto uses the native `node:crypto` import. The latest preview deployment passed live health and API method-guard checks, with no runtime error logs in the checked 30-minute window. A full live 26-department run, real upstream OpenAI calls, and cross-device persistence have not yet been verified.

## Graphics review and newsroom UI
- Public homepage visual system: dark broadcast newsroom theme with HUD styling, cinematic accents, departmental desk overview, and a design-only Breaking News lower-third preview.
- Admin Graphics & Presentation panel links to the three separate review drafts under `graphics/drafts/`.
- Review drafts are not production approvals. Verified story copy, image rights, sources and administrator sign-off are required before publication.
- Development changes are held on feature branches. Promote only after CI, database, authenticated Admin, mobile/accessibility and publication-flow release gates pass.

## Buland scheduled monitoring and autonomy boundary
- The scheduled monitor performs read-only connectivity checks against all eight configured Supabase tables and returns sanitized status only. It cannot create, verify, approve or publish a story.
- GitHub Actions runs the monitor every 15 minutes after this workflow is present on the repository's default branch; GitHub scheduled workflows do not run from feature branches. Manual dispatch can be used on a branch for acceptance testing.
- Configure the Vercel environment variable `BULAND_CRON_SECRET` and matching GitHub Actions secret `BULAND_CRON_SECRET`. Configure the GitHub Actions repository variable `BULAND_MONITOR_URL` to the deployed HTTPS URL ending in `/api/cron/health`. Do not put the secret in a URL or source file.
- The monitor is an operational watchdog, not a persistent AI production worker. Autonomous assignment, durable task claiming/leases, retries, 26-department execution and failure recovery require a dedicated task schema and worker implementation. They are not represented as complete by this health monitor.
- GitHub scheduled workflows are best-effort and can be delayed. This monitor alone is not a 24/7 availability guarantee.


## Buland durable task queue (migration 004)
- `supabase/migrations/004_create_buland_task_queue.sql` creates an isolated `buland_tasks` table with row-level security, service-role-only access, atomic `FOR UPDATE SKIP LOCKED` claiming, 90-second worker leases, bounded retries and worker ownership checks.
- Apply migration 004 in the Supabase SQL Editor before using the task endpoints. This migration is additive and does not alter the existing eight newsroom tables.
- Admin task API: `/api/admin/buland-tasks` (Admin session required). It currently accepts only `database_health_check` tasks; unsupported task types are rejected rather than silently queued.
- Worker API: `POST /api/cron/buland-worker`, protected by a separate `BULAND_WORKER_SECRET`. It claims and executes at most one durable health-check task per request.
- Configure Vercel `BULAND_WORKER_SECRET`, GitHub Actions secret `BULAND_WORKER_SECRET`, and GitHub Actions variable `BULAND_WORKER_URL` (the deployed HTTPS worker endpoint). The scheduled workflow runs every five minutes after it is present on the default branch.
- This first worker slice proves durable task persistence, atomic claiming, lease recovery and bounded retries for database health checks only. It does not yet run Buland research, the 26 department teams, media production or autonomous publishing. Each newsroom task executor must be implemented and tested before that task type is enabled.
- All newsroom publication remains blocked until the Editor-in-Chief's separate final YES.
