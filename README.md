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
- `api/health.js`: safe configuration health check; reports configuration presence only.
- `api/admin/buland.js`: authenticated central Buland research and assignment brief.
- `api/admin/department-team.js`: authenticated independent department Search & Research plus Director-coordinated newsroom package pipeline.
- `api/admin/agent.js`: original 26-director review endpoint retained for specialist review workflows.
- `api/admin/draft.js`: legacy draft endpoint; not used by the current department-team dashboard.
- `api/admin/queue.js`: authenticated private Blob approval-queue API (list, save, update admin decision, delete); also routes authenticated News Management requests to PostgreSQL.
- `admin-news.html`: News Management screen for creating, editing, reviewing and deleting article drafts. Source URLs are optional at initial draft stage; a source-less item remains `pending_verification` and cannot be marked verified.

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

The five specialist roles are separate model invocations coordinated by the department Director; they are not persistent background services. This is a meaningful separation of AI tasks, but not five long-running agents with their own hosting or memory. Graphics briefs include a prompt. An admin can optionally generate an actual image on demand from each department report using the authenticated `api/admin/graphics` endpoint (`gpt-image-1`, medium quality, 1024×1024). Generated images are saved to private Vercel Blob storage and their metadata is saved in Supabase `media_assets`; the API also returns a review copy to the browser. Each asset is marked `pending_review` for rights review. Generation may incur API usage costs. Storage does not grant image licensing or factual authenticity.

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
- Source URLs may be omitted when initially saving an unpublished draft. Such records are displayed as `Draft — Sources Pending`; source requirements remain enforced before verification (two distinct publisher hosts or one source whose hostname matches the server-side `OFFICIAL_SOURCE_DOMAINS` allowlist; client-supplied official flags are ignored). Editing an article resets it to `pending_verification`.
- Public publication remains locked until the owner gives a separate final explicit YES outside the automated workflow. Marking a story `verified` only completes editorial verification and keeps `publication_status=disabled`. The `approved_not_published` state places a verified story in the final release queue but still does not publish it. A request with `publish=true` is rejected with HTTP 423 until the separate owner authorization mechanism is implemented and explicitly invoked. Draft creation and edits reset publication to disabled. Video publishing remains disabled.

## Graphics and department TemplateFlyers
- Ten distinct department master flyers: [Open the 10 Department Master TemplateFlyers](/graphics/department-templateflyers.html).
- Director-to-template routing rules: `graphics/templateflyer-routing.json`.
- The ten masters are reusable by all 26 director workflows; cross-functional teams inherit the story's assigned beat. Unclear beats are held for Assignment Desk.
- TemplateFlyers remain preview assets; using a template never verifies or publishes a story.

## Required Vercel environment variables
- `ADMIN_PASSWORD` (or legacy `ADMINPASSWORD`) — required for authenticated Admin APIs.
- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY1` (or `SUPABASE_SERVICE_ROLE_KEY`) — required for News Management and media metadata persistence. Keep service-role keys server-side only.
- `BLOB_READ_WRITE_TOKEN` — required for private approval-queue and generated-graphics storage.
- `OPENAI_API_KEY` — required only when generating graphics; this action may incur API usage costs.
- `OFFICIAL_SOURCE_DOMAINS` — optional comma-separated trusted official publisher hostnames (for example, `gov.pk,example.gov`); only server-configured domains can qualify for the one-official-source verification path.
- `GEMINI_API_KEY` — required for Gemini-powered research/department workflows.

`/api/health` reports configuration presence without exposing values. `/api/health?supabase=all` performs read-only connectivity checks against all eight core newsroom tables and four media columns. `/api/health?gemini=1` makes a minimal live Gemini request and may incur API usage.

Never put secrets in source files, commits, browser code, logs, or chat messages.

## Operational reliability improvements
- The admin dashboard now shows a live per-department state (queued, running, successful, failed) during a newsroom run.
- Department requests receive one client-side retry for network, rate-limit, and server errors; authentication and validation errors are not retried.
- If a run stops after some departments have completed, the dashboard renders and attempts to save a clearly marked partial report. Missing departments can be retried from the report; successful retries update the same local queue record. Missing departments must be completed before editorial assessment.
- The public health endpoint is surfaced through a safe admin diagnostics panel. It reports only whether required environment variables are present; it never returns secret values.
- Department PASS status is now gated on a valid evidence-audit structure, at least one claim check, a recognized audit status, and no declared verification gaps. Malformed or incomplete audits are HOLD, not PASS.
- All six JavaScript API handlers are configured as ES modules; every `require()` call was removed from the API source and Node crypto uses the native `node:crypto` import. The latest Preview branch has a READY deployment and public health plus all-six-table Supabase read-only checks have passed. The Vercel runtime-error query returned no errors in its selected 24-hour window. Authenticated News CRUD, private Blob round-trip, full live 26-department run, real upstream OpenAI graphics generation, and cross-device persistence still require an authenticated end-to-end test. Vercel Hobby runtime-log retention can prevent longer log-window queries.

## Graphics review and newsroom UI
- Public homepage visual system: dark broadcast newsroom theme with HUD styling, cinematic accents, departmental desk overview, and a design-only Breaking News lower-third preview.
- Admin Graphics & Presentation panel links to the three separate review drafts under `graphics/drafts/`.
- Review drafts are not production approvals. Verified story copy, image rights, sources and administrator sign-off are required before publication.
- Development changes are held on `ai-newsroom-foundation`. Promote to Production only after the preview release passes application, database, publishing and security checks.


## Free-first AI Chronicals News automation (separate from AI Workforce Enterprise)
- The newsroom has its own independent free-first automation in `lib/free-newsroom-autopilot.js`, curriculum in `training/free-newsroom-curriculum.json`, and tests in `test/free-newsroom-autopilot.test.js`.
- The workflow `.github/workflows/newsroom-free-autopilot.yml` can run manually or daily at 08:00 Pakistan time. It runs repository tests and produces a downloadable training-readiness report; it does not call paid AI APIs, publish stories, generate videos, or modify production.
- All 26 newsroom directors receive the same auditable training modules for verification, writing, visual rights, Urdu/English quality, and security/privacy. Department plans are static training plans, not autonomous background model agents.
- Google News and RSS are discovery resources only. A source must still be opened, attributed, checked for date/context, and independently verified before an editor can mark a claim verified. Wikimedia Commons and Openverse assets require license/attribution review at the original source.
- GitHub Actions, Vercel, Supabase, and storage free tiers have quotas and changing terms. This workflow uses GitHub Actions only; it does not promise unlimited free compute or AI inference. Free AI inference is not enabled by default.
- The existing research/team endpoints may still require `GEMINI_API_KEY` and may incur usage. Graphics generation may require `OPENAI_API_KEY` and may incur usage. The new autopilot does not call either endpoint. Do not run a full 26-department AI package or generate images until the user explicitly authorizes possible usage.
- This workflow is a first automation foundation, not proof that the complete public website, admin CRUD, private Blob persistence, or external social distribution are fully operational. Those require separate authenticated integration tests.


## Autonomous newsroom operations & bounded self-healing
- Operations config: `config/newsroom-autonomous-operations.json`. It maps discovery, assignment, research, verification, writing, editorial review, graphics, approval, publishing, monitoring, and repair stages.
- Monitoring/recovery helpers: `lib/newsroom-operations.js`. It classifies common failures and only plans bounded retries (2), malformed-item quarantine, or diagnostic reports.
- Guardrails deliberately prevent autonomous source-code edits, secret/permission changes, publication during repair, or deletion of user content.
- Scheduled workflow creates both free training and operations readiness reports. Publishing remains disabled; real RSS ingestion, model-backed writing, database persistence, external social distribution, and complete self-healing need separate integration work and cannot be claimed operational yet.


## Preview owner step-up authorization
- Added `POST/GET/DELETE /api/admin/owner-authorization` as a second-factor owner step-up for the existing Admin browser session.
- Configure `ADMIN_TOTP_SECRET` in the Vercel Preview environment only; keep the existing `ADMIN_PASSWORD` unchanged. The endpoint fails closed when either is absent.
- A successful same-origin TOTP check issues a five-minute HttpOnly, Secure, SameSite=Strict owner cookie scoped to `/api/admin`. A bearer password alone cannot complete owner step-up.
- This authorization endpoint is not a publication endpoint and is not yet wired to release. Public publication remains blocked. See `docs/OWNER-AUTHORIZATION.md` for setup and remaining security work.
- Known limitations: durable TOTP replay prevention and distributed rate limiting are not implemented; complete automated tests and Preview end-to-end verification are still required before Production use.
