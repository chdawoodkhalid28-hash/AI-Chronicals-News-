# AI Chronicals News — Operations Progress

Last updated: 2026-11-11
Repository: `chdawoodkhalid28-hash/AI-Chronicals-News-`
Working branch: `ai-newsroom-foundation`

## Safety and operating rules

- Publishing remains disabled. Every story stays pending explicit administrator approval.
- Do not deploy to Production or merge/promote to `main` without explicit owner authorization.
- Do not run the full 26-department AI workflow without explicit cost approval.
- Never place API keys, admin passwords, Blob tokens, or other secrets in source control or progress reports.
- AI agents may research and prepare content; the owner retains final editorial and publishing control.

## Completed and verified in source / CI

- Private Vercel Blob approval queue API at `/api/admin/queue` with authenticated GET, POST, PATCH, DELETE.
- Queue records are sanitized server-side; publication is forced to `DISABLED` and editorial state to `PENDING_ADMIN_APPROVAL`.
- Queue validation helpers and four automated tests in `tests/queue-core.test.js`.
- GitHub Actions workflow checks API syntax, dependency import, and queue tests.
- Buland coordinator endpoint and the 26-department team workflow are present in the working branch.
- Each department workflow includes search/research, storyline, evidence audit, graphics brief, and presentation/distribution workstreams.
- Admin dashboard has a private server queue panel, local browser fallback, JSON import/export, and manual server sync.
- 2026-11-11 update: fixed queue synchronization so manual Sync uploads newer local records to private server storage before merging; corrected stale copy that claimed queue was local-only.

## Current deployment baseline

- Latest previously verified Preview deployment: READY.
- Branch: `ai-newsroom-foundation`.
- Latest previously verified deployed commit before the 2026-11-11 queue-sync update: `9f9eb694cac62142bc7bb1824d040c2690c1d0eb`.
- Queue-sync source commit `246f1b66938d2b31b62a3e49319a8bee73a60c16` passed GitHub Actions and received a READY Preview deployment on 2026-11-11.
- Production remains untouched.

## Outstanding work

1. Verify authenticated positive-path queue GET/POST/PATCH/DELETE from the admin dashboard; this requires the owner to enter the admin password in their own browser.
2. Verify the new queue upload-and-merge sync behavior on Preview after CI/deployment.
3. Reconcile and implement the five-part newsroom layout: Main Dashboard, Assignment Center, Research & Fact-check, Graphics & Presentation, Editorial Approval.
4. Run a controlled, cost-approved end-to-end test of Buland and all 26 department teams. Estimated full-run scale from current orchestration: about 157 model requests; do not start without explicit approval.
5. Improve graphics asset persistence and verify source/licensing metadata.
6. Implement and test scheduled newsroom research/report automation; do not enable autonomous publishing.
7. Review outstanding Vercel environment-secret metadata warnings without exposing values or changing credentials without approval.
8. Complete final security, reliability, and operational acceptance tests.

## 2026-11-11 verification update

- GitHub Actions run #17 for the queue-sync code commit completed successfully: https://github.com/chdawoodkhalid28-hash/AI-Chronicals-News-/actions/runs/42993739815
- Preview deployment for commit `246f1b66938d2b31b62a3e49319a8bee73a60c16` is READY.
- Preview admin page was fetched successfully.
- Preview `/api/health` returned `status: online`, private Blob configured, admin password configured, OpenAI key configured, and `publishing: disabled-pending-admin-approval`.
- Unauthenticated `/api/admin/queue` returned HTTP 401 as expected. Authenticated positive-path queue operations still require owner testing in the dashboard.
- No runtime errors were found in the selected 60-minute Vercel window.

## Known limitations

- Department roles are coordinated model stages, not 26 permanently running hosted services.
- Search citations do not prove every linked page was opened or independently authenticated.
- Graphics briefs are produced by the team workflow; actual image generation is a separate admin-triggered action.
- Authenticated queue positive-path has not yet been tested by the owner.
- A successful CI run does not prove the full AI newsroom has completed a real API run.

## Change log

### 2026-11-11 — Private queue sync correction
- Updated `admin.html` so manual server sync uploads local records that are missing or newer on the private server, then reloads and merges server/local records.
- Added clearer status text for local-only fallback and failed server persistence.
- Removed the outdated localStorage-only limitation from the newsroom run report.
- Commit: `246f1b66938d2b31b62a3e49319a8bee73a60c16`.
- Verified after commit: CI passed and Preview deployment is READY; authenticated queue round-trip remains pending.


## 2026-11-11 — Five-area Newsroom Control Center

- Added a sticky five-section navigation to `admin.html`: Main Dashboard, Assignment Center (Buland), Research & Fact-check, Graphics & Presentation, and Editorial Approval.
- Separated the Buland assignment controls from the dashboard overview while preserving the existing API element IDs and workflow handlers.
- Moved the generated research report into the Research & Fact-check workspace.
- Added a Graphics & Presentation workspace explaining the admin-triggered image generation workflow and source/licensing checks; no autonomous image/video publishing is enabled.
- Kept the private Approval Queue panel and server sync controls in the Editorial Approval workspace.
- Static markup checks: all section tags balanced, no duplicate element IDs, no broken in-page navigation anchors.
- GitHub Actions run #21 passed for commit `bf04da0125475fc5602abddd2fdeb68202b04cb1`: https://github.com/chdawoodkhalid28-hash/AI-Chronicals-News-/actions/runs/42994393060
- Vercel Preview deployment is READY: https://ai-chronicals-news-r92iyxdvg-chdawoodkhalid28-5713.vercel.app/admin.html
- Preview page fetch confirmed all five sections. Preview health returned online with private Blob configured and publishing disabled. No runtime errors were found in the selected one-hour window.
- Owner confirmed the Preview website opened and manual server Sync completed successfully. Still not verified: individual queue decision PATCH and DELETE; actual Buland + 26 team run; graphics generation persistence; scheduled automatic news research. Full AI run remains gated due to cost.
- Production remains untouched; all stories remain pending admin approval.


## 2026-11-11 — Automated layout regression checks

- Added `tests/admin-layout.test.js` to verify all five newsroom navigation areas and their links, unique element IDs, balanced section markup, report placement inside Research & Fact-check, and visible publication-safety language.
- GitHub Actions run #25 passed for test commit `d458ac747ed08c58f27ea4e289a99d01b01f44e7`; approval-queue tests, newsroom layout tests, API syntax checks, and ES module/CommonJS guard all passed: https://github.com/chdawoodkhalid28-hash/AI-Chronicals-News-/actions/runs/42994582879
- Vercel Preview deployment for the test commit is READY: https://ai-chronicals-news-kbzygcvq3-chdawoodkhalid28-5713.vercel.app/admin.html
- The five-area UI itself was verified on the prior Preview deployment for the same dashboard source commit. No production deployment was made.


## 2026-11-11 — Newsroom graphics and layout draft
- Created `graphics/newsroom-templates.html` as a self-contained responsive, editable HTML draft (no image-generation credits required).
- Includes newsroom master control dashboard; breaking-news 16:9; anchor lower-third/ticker; square social news card; vertical mobile story cover; data explainer; and editorial decision slate.
- Text placeholders are editable in-browser and the page supports Print / Save PDF. No live claims or fabricated news data are included.
- Linked the draft from the Admin Graphics & Presentation workspace.
- Verified deployed Preview URL returns the graphics page and Admin page links to it: `https://ai-chronicals-news-l4cvkfyy3-chdawoodkhalid28-5713.vercel.app/graphics/newsroom-templates.html`.
- GitHub Actions run #29 passed for the Admin link commit `46f29e65b7bc0617f315a2e70d9989c5e825b08e`; Vercel Preview deployment reached READY.
- Canva design generation was blocked by exhausted credits; MagicPath project creation was blocked by exhausted API quota; fal image generation account balance is exhausted. The editable HTML template draft was built and deployed instead.
- Publication remains disabled; all designs are placeholders and require editorial verification and admin approval before any real content is used.


## 2026-11-11 — Vibrant digital newsroom visual refresh
- Updated `graphics/newsroom-templates.html` on the working branch `ai-newsroom-foundation` with a richer digital broadcast visual system: layered midnight-blue gradients, electric cyan/blue/violet/pink accents, subtle grid and orbital motifs, brighter headline hierarchy, glass-style control bar, gradient status treatments, upgraded cards, social templates, and responsive mobile spacing.
- Preserved all seven existing template/workspace concepts, editable placeholder copy, print/save-PDF behavior, and publication safety wording. No live news claims, licensed imagery assumptions, or auto-publishing behavior were introduced.
- Commit: `8694cf4c2eab184e87555cd83a47a32e2efd784b`.
- Pending verification: GitHub CI and Vercel Preview build/route fetch. Production remains untouched.


## 2026-11-11 — Owner-approved 10-department TemplateFlyer architecture

- Owner clarified that “AI Chronicals News — Cinematic News TemplateFlyer” is the finalized master visual direction, not a single universal flyer.
- Create 10 distinct department-specific TemplateFlyers, one owned by each of the 10 major departments. Each must retain the shared cinematic brand system while using department-appropriate visual hierarchy, imagery, colour accents, data/story modules, and formats.
- The remaining 16 department/agent workflows must reuse the approved TemplateFlyer system of the relevant major department rather than inventing an unrelated visual identity or requiring 16 additional master flyers.
- Treat the 10 major-department flyers as master templates; downstream 16 agents may populate approved layouts with their own verified story content, source credits, data, and graphics while preserving layout/brand constraints.
- Do not assume department names or map agents to departments until checked against the repository's authoritative 26-department configuration. Do not create or publish guessed department assignments.
- Workflow: department brief -> research/storyline -> evidence/fact-check -> matching master TemplateFlyer -> graphics/presentation QA -> editorial/admin approval. Publication remains disabled pending owner approval.
- This is an architecture/design requirement; the 10 department-specific flyer assets and agent-to-template mapping remain to be implemented and verified.


## 2026-11-11 — 10 Department Master TemplateFlyers implemented and verified

- Created `graphics/department-templateflyers.html`: 10 distinct department-specific master flyers with separate accent palettes, cinematic gradients, visual motifs, headline hierarchy, desk-specific editorial modules, verification/source footers, and 16:9 / 1:1 / 9:16 / data-explainer format guidance. Copy is editable in-browser and Print / Save PDF is supported.
- Master flyers: Politics & Government; Courts & Judiciary; Crime & Public Safety; Business & Economy; Weather & Disasters; Health & Science; Education; Sports; Entertainment & Culture; World & Foreign Affairs.
- Created `graphics/templateflyer-routing.json` to route all 26 directors to the appropriate master. Cross-functional directors inherit the assigned story beat; unclear beats are held for Assignment Desk. No 16 additional master identities are created.
- Linked the 10-master page from the Admin Graphics & Presentation workspace.
- Preview page: https://ai-chronicals-news-96fy2cuqy-chdawoodkhalid28-5713.vercel.app/graphics/department-templateflyers.html
- Routing commit: `50072f43fda4f4d1706558365cebf5b9675a8b11`; Vercel Preview deployment READY; GitHub combined status success. TinyFish verified the 10 flyer page and the Admin workspace link.
- Canva design generation, MagicPath project creation, and fal image generation were unavailable due to previously exhausted credits/quota/balance; connected GitHub + Vercel + TinyFish fallback delivered the editable HTML/CSS/SVG design system.
- Production remains untouched. Publishing remains disabled and every story remains pending admin approval.

## 2026-11-11 — Ten rights-checked editorial reference photos added

- Added one free-to-reuse reference photograph to each of the 10 department Master TemplateFlyers. Images are sourced from Wikimedia Commons and each card displays its creator/source and license link.
- Photo subjects: parliament building; courtroom gavel; police patrol car; historic stock-exchange trading floor; NOAA storm/lightning; U.S. Navy CPR training; classroom learning; football match action; live concert; NASA Apollo 17 Earth photograph.
- Added layered photo treatment to the flyers: full-bleed crop, saturated editorial grading, dark gradient overlay for legible headlines, retained original SVG motif foreground, and responsive image framing.
- Added graphics/image-credits.json with image file names, creators, source pages, license links, and modification notes.
- Photo licensing mix includes public-domain/CC0 and attribution-required Creative Commons licenses (CC BY 2.0, CC BY-SA 3.0, CC BY-SA 4.0). Follow the per-image attribution and share-alike requirements where applicable. These are reference photos, not current-event evidence; replace with a story-specific verified image before publication and check any model/property/trademark rights.
- GitHub image update commit: 5769c5d285d23fc2956e4e769b588a64edf4be68; image-credit register commit: 592d1cc24a5008e81d4bd90a5f366e0dc6afbcf3.
- Vercel Preview for the image update is READY: https://ai-chronicals-news-jtf4eflmi-chdawoodkhalid28-5713.vercel.app/graphics/department-templateflyers.html
- TinyFish browser QA verified all 10 reference photos visible and loaded, all source and license links present, and no broken images or desktop layout problems. Full narrow-mobile viewport test remains pending.
- Canva media-library imports were attempted for all 10 photos but failed because Canva returned HTTP non-200 on the public Wikimedia image URLs. MagicPath project listing was unavailable because its external API quota is exhausted. GitHub, Vercel, TinyFish and Dropbox were used as fallback connectors; the deployed website templates contain the photos successfully.
- Production remains untouched. Publishing remains disabled and all story publication requires administrator approval.

## 2026-11-11 — Ready-made editable Canva flyer collection
- Searched the connected Canva workspace and located existing AI Chronicals News designs for National News, Economy, Politics, Sports, Public Safety and Cyber Crime.
- Created six independent copies; original designs were left unchanged.
- Created Canva folder: https://www.canva.com/folder/FAHamtnXIIk
- Verified the folder listing contains all six copies and each has a one-page 940 × 788 canvas. Canva edit links are listed in `graphics/ready-made-flyer-library.html`.
- Added `graphics/ready-made-flyer-library.html`, a responsive, VFX-styled directory with direct Canva edit links and a visible note to check any Canva Pro assets before export. Added a link to this library from `graphics/department-templateflyers.html`.
- Canva copies are existing editable designs, not a claim that every embedded Canva element is free. Check Canva's asset licensing/Pro labels in the editor before using/exporting. No AI image or video generation was invoked.
- Vercel Preview build and route checks are pending for the latest commits. Production remains untouched; publishing remains disabled and requires administrator approval.


### 2026-11-11 — Weather / environment flyer added
- Added a seventh Canva working copy based on the existing Lahore air-quality news design (10 November 2026); the original remains unchanged.
- Labeled it as a story-specific Weather & Environment starter, not a live alert. Before reuse, replace its old date, location, AQI, claims and source with newly verified details.
- Canva folder now contains seven independent editable copies. The web library links to the stable Canva design ID route for each copy.
- Browser test of the canonical Canva editor URL redirects to Canva sign-in as expected; users must be signed into Canva to edit.

## 2026-11-11 — Website aligned to separate graphics review drafts

- Reworked `index.html` on `ai-newsroom-foundation` into a dark broadcast-newsroom visual system aligned with the separate Newsroom, Departmental and Breaking News review drafts: HUD/grid styling, cinematic light sweep, broadcast ticker, lower-third preview, 10 editorial desks, and explicit editorial verification/approval gates.
- Removed the old globe/orbit logo artwork from the public homepage; replaced it with a text-only wordmark.
- Added a clear design-only disclaimer to the Breaking News preview so it cannot be mistaken for a real live broadcast or current alert.
- Updated `admin.html` Graphics & Presentation panel with direct links to all three separate Final Review Drafts and the Broadcast VFX Template Suite.
- Homepage and admin changes are committed to `ai-newsroom-foundation`; no merge to `main`, production deployment, or auto-publishing was performed.
- QA status: source changes saved; live Vercel Preview/browser QA remains pending due the earlier Vercel API deployment quota restriction. All story/news content remains placeholder or empty until verified reporting is connected; no fabricated current news has been added.

- Preview deployment attempt for the latest source commit was rejected by Vercel with HTTP 402 `api-deployments-free-per-day` (daily API deployment limit; retry after 24 hours). No deployment was created. No CLI fallback was available in the connected environment. The source changes remain saved on the development branch only.


## 2026-11-11 — TemplateFlyer QA + latest Preview verification
- Rechecked the latest branch source and the authoritative director roster. `graphics/templateflyer-routing.json` contains 10 master flyer names and exactly 26 director entries; all 26 names match `api/admin/department-team.js` exactly, with no missing names or duplicates. Every director has a non-empty fixed or dynamic routing rule.
- Full source inspection found 10 distinct master flyer cards, 10 unique CSS colour palettes, 10 department-specific vector motifs, 10 reference images, 10 source-credit blocks, 10 license links, 50 editable text fields, repeated 16:9 / 1:1 / 9:16 guidance, DATA explainer labels, and a working Print / Save PDF control. Responsive CSS breakpoints are present at 820px and 480px.
- TinyFish browser QA on the prior READY Preview visually checked the desktop layout, all ten flyer titles, image loading/cropping, readable contrast, print control, and the Ready-made Library link. The browser did not resize its viewport to exactly 768px or 390px; those widths are supported by CSS but remain visually unverified. The browser reported no broken page assets or link destinations; the 20 source/license anchors are present, with sample destinations opened and the rest structurally inspected.
- Compared the routing badge with the 26-entry routing JSON and found an incorrect label, `16 DOWNSTREAM AGENTS REUSE`. Corrected it to `26 DIRECTOR WORKFLOWS ROUTED`.
- Added a direct link from Admin > Graphics & Presentation to `/graphics/department-templateflyers.html`.
- Added `tests/templateflyer.test.js` to check the ten master names, exact 26-director match against the authoritative API roster, reference-image credits/licence links, editable fields, format guidance, print control, responsive breakpoints and Admin link.
- GitHub commits on `ai-newsroom-foundation`: flyer badge correction `90e3bb4d6c68265c4c548b5fd47e62179988bcc4`; Admin Graphics link `5c2f611189543d26768dcf385b5cae639d9b099d`; regression tests `296876b598271cc050403aaba1590369de802c8d`.
- GitHub Actions run #76 completed successfully, including `npm test`, ES-module/API syntax checks and the no-CommonJS-`require` guard: https://github.com/chdawoodkhalid28-hash/AI-Chronicals-News-/actions/runs/43041720738
- Vercel Preview for the current branch-head commit `296876b598271cc050403aaba1590369de802c8d` is READY: https://ai-chronicals-news-2c6kgpb2t-chdawoodkhalid28-5713.vercel.app
- Post-fix TinyFish browser verification confirmed the Admin Graphics link, corrected routing badge and exactly ten visible master flyers on that Preview: https://agent.tinyfish.ai/runs/66e52f24-ca23-4f90-98c7-e6eddc047fb5
- The user-provided Preview URL `https://ai-chronicals-news-96fy2cuqy-chdawoodkhalid28-5713.vercel.app` still loads, but it is not the current branch-head deployment; use the READY Preview URL above for current review.
- Runtime error summary for the last 24 hours shows one historical `ReferenceError: require is not defined` on `/api/admin/buland`, last seen at 2026-11-11T07:46:07Z on older deployment `dpl_75vRqTSday3hxEAyEDqP4jmLtJ7r`. Current source uses ES-module imports and CI's no-`require` guard passes. The latest 50-minute Preview runtime-log query returned no error/fatal logs; the Hobby plan did not allow a 24-hour raw-log query.
- The TemplateFlyer page's reference photos are illustrative assets, not story-specific evidence; replace with verified, rights-cleared images and re-check attribution before publication. The Ready-made Canva library currently contains six editable copies, distinct from the ten web master flyers.
- No full 26-department AI run, AI video generation, public posting, or news publication was performed. Stories remain pending explicit Admin approval and publication remains disabled. No Production deployment, main-branch merge, secret change or environment-variable change was made.
- Remaining QA limitation: exact live visual checks at 768px and 390px are pending because the browser runner did not expose viewport resizing. Branch protection is currently disabled on `ai-newsroom-foundation`; Production was not touched.

- Additional integration boundary identified after source inspection: `graphics/templateflyer-routing.json` is a validated configuration map, but the current `api/admin/graphics.js` endpoint does not load or apply it. Therefore 26-director-to-10-master mappings are verified as data/configuration, not yet proven as automatic runtime routing. Wiring that map into graphics generation is pending and was not attempted because it would change workflow behavior/architecture.


## 2026-11-11 — GitHub production promotion record
- Owner authorized promotion of the newsroom foundation to `main`.
- Pull request #1 from `ai-newsroom-foundation` to `main` was squash-merged successfully; merge commit: `df927212ad354255a9e860c11ef54307a0c947c3`.
- The source branch-head commit `2b0893d3d9901b7bb179f5874deecee074870534` passed the Vercel Git commit status check and its Preview deployment reached READY: `https://ai-chronicals-news-hawfgqqwu-chdawoodkhalid28-5713.vercel.app`.
- Production alias promotion is not yet confirmed; the last verified Production record still points to the earlier commit. Confirm the Git-triggered Production deployment before claiming the public site has updated.
- Publishing remains disabled; every story remains pending explicit Admin approval.


## 2026-12-01 — Secure Admin sessions and editorial write-failure protection

Working branch: `fix/production-compatible-news-publishing`
Latest verified commit: `d10ef229bd306a47c26e5891114511d6ecfea98b`
Pull request: #18 (open, not merged).

### Implemented
- Added a shared 30-minute HMAC-signed Admin session with a site-wide HttpOnly, Secure, SameSite=Strict cookie and explicit logout.
- Admin dashboard checks the cookie session after page reload; raw Admin passwords are not persisted in browser storage.
- Protected Admin endpoints use the shared session verifier while retaining legacy Bearer authentication compatibility.
- Cookie-authenticated mutations require same-origin Origin/Host validation.
- Read-only database diagnostics now accept the same signed Admin session cookie.
- Article create, edit, editorial status changes and approval paths include compare-and-set checks or best-effort compensating rollback when a subsequent source/audit write fails.
- Article edit rollback snapshots existing sources and attempts to restore prior article fields and sources on failure.

### Verified
- Latest Newsroom regression workflow: 85 tests total, 82 passed, 0 failed, 3 skipped. The skipped tests are Blob-dependent queue tests.
- Backend source checks: success.
- Vercel Preview for latest commit: READY — `https://ai-chronicals-news-874m7ak36-chdawoodkhalid28-5713.vercel.app`.
- Preview Admin and News Management pages return HTTP 200.
- Preview health returns HTTP 200 and reports website publication disabled.
- Public news feed returns an empty item list with `publication: PAUSED`.
- Unauthenticated Admin session and database diagnostics return HTTP 401.
- No authenticated browser login or live positive-path queue/database operation is claimed from these unauthenticated checks.

### Remaining blockers / safety
- Database write compensation is **not a true PostgreSQL transaction**. A secured SQL RPC transaction must not be authored until the authoritative schema, constraints, foreign keys, RLS policies and function privileges are confirmed.
- The repository currently contains only migration `003_enable_admin_approved_website_publishing.sql`; no baseline schema migrations are present in the repository.
- Authenticated live checks for all eight tables remain pending: `news_articles`, `news_sources`, `news_verification_checks`, `editorial_events`, `department_outputs`, `media_assets`, `approval_queue`, `department_knowledge`.
- Three Blob-dependent tests remain skipped in GitHub Actions; authenticated queue GET/POST/PATCH/DELETE still requires owner-side acceptance in the browser.
- Admin login must be confirmed by the owner in a real browser, including refresh and logout.
- Do not merge PR #18 or deploy Production without explicit owner release approval.
- News publication remains paused; video publishing remains disabled. No real news was published by this work.



## 2026-12-03 — Verified website auto-publishing acceptance work

- Existing repository and existing Vercel project retained. Work remains on `fix/production-compatible-news-publishing`; no new repository was created.
- PR #18 remains open and targets `main`; it is not merged and Production has not been changed.
- Latest fully inspected Preview deployment before the final UI-only commit: READY, deployment `dpl_4SzkvnAURGQaUYfPVUFR5UN8kHEN`, commit `9559c04de837cd0b458292b1ac46a178fac16a4f`.
- Preview-only Vercel environment variable `NEWS_PUBLISHING_ENABLED=true` is confirmed, scoped only to branch `fix/production-compatible-news-publishing`. No Production target is configured for this flag.
- On that commit, CI completed successfully: Newsroom regression tests **88 total, 85 passed, 0 failed, 3 skipped**. Backend source checks and the pull-request Newsroom regression workflow also passed.
- Regression coverage includes automatic publication at the administrator's verified transition after server-side source checks, fail-closed behaviour while the flag is false, and compensation/rollback if the editorial audit event fails.
- The public feed reads only records with `publication_status=published` and editorial state `verified` or the legacy `approved_not_published`; the health route exposes whether the feature flag is active. The API still requires an administrator's explicit verification action.
- Removed the redundant legacy `approved_not_published` action from the News Management UI in commit `36e0b49454a41634fb89c1c44c74b537db1ff2ba`; the backend retains legacy compatibility. CI for this final UI-only commit is running; its Preview deployment has not yet been confirmed.
- Three Blob-dependent CI tests remain skipped because the CI runner does not have the Vercel Blob package/runtime credentials. Private queue and media upload/read/delete still require authenticated live acceptance.
- Authenticated Admin login, cookie persistence after refresh, and read-only 8-table database probe have not been owner-verified in the live browser. Unauthenticated requests correctly return HTTP 401, but that is not a substitute for a positive-path test.
- Vercel environment metadata reports a `readable-secret` warning for `SESSION_SECRET`. Do not expose, rotate, or replace the signing secret automatically: converting its visibility and coordinating any rotation must be done in Vercel with owner approval because it may invalidate active sessions.
- Production release remains blocked on owner-authenticated Admin/DB/Blob acceptance, full 26-department end-to-end QA, mobile/RTL visual QA, and final security review. Video publishing remains disabled.


## Production route regression check — 3 December 2026

- Current Production root `/` returns HTTP 200.
- Current Production `/en` returns HTTP 200 and serves a distinct English-language homepage (`lang="en"`). It is not an obsolete alias.
- Current Production `/admin.html` returns HTTP 200, but `/admin-news.html` returns HTTP 404 because the current `main` deployment does not include the News Management page.
- Current Production `/api/health` reports the legacy `disabled-pending-admin-approval` publishing mode. The Preview branch is the only environment where the new verified auto-publishing implementation and feature flag have been validated.
- PR #19 proposes redirecting `/en` to `/`. This would remove the English-language homepage; a review comment was added asking that PR not be merged as written.
- Production has not been changed. PR #18 remains the intended integration path after owner-authenticated acceptance.


## Latest UI regression pass — 3 December 2026

- Removed the obsolete legacy approval confirmation prompt from News Management; the administrator has one visible publication action: verify the story. Backend legacy compatibility remains for old clients, but the UI does not expose it.
- Added `tests/news-publishing-ui.test.js` to guard the single-step verification flow, required source-threshold copy, video-disabled notice, and draft/edit non-publication messaging.
- Latest commit: `80312fc1a48a92ecb159184e0fd73ddf9519af19`.
- GitHub Actions Newsroom regression suite: **90 total, 87 passed, 0 failed, 3 skipped**. All three skips remain Blob-dependent queue tests.
- Vercel Preview deployment: **READY** — `https://ai-chronicals-news-ocjnkd932-chdawoodkhalid28-5713.vercel.app`.
- Preview health returns HTTP 200 and confirms `websitePublishingEnabled=true`, `website-auto-publish-after-admin-verification-video-disabled`, and configured Gemini/Blob providers. Public feed returns HTTP 200 with an empty item list; no news was published during this check.
- Homepage, Admin, and News Management routes return HTTP 200. Unauthenticated Admin session access returns the expected HTTP 401.
- PR #18 remains open and unmerged. Production remains unchanged; production News Management still needs integration through the release PR.
- Remaining release blockers: owner-authenticated Admin login/session acceptance; authenticated eight-table Supabase probe and disposable CRUD/rollback; private Blob round-trip; final 26-department end-to-end QA; mobile/Urdu RTL/accessibility/performance QA; and coordinated Vercel secret-visibility review.
- No real news or video was published. Video publishing remains disabled.

## 2026-12-03 — Supabase read-only connectivity acceptance

- Owner ran the authenticated Preview diagnostic from Admin and reported **ALL 8 TABLES CONNECTED** at `2026-12-03T04:25:44.975Z`.
- Confirmed tables: `news_articles`, `news_sources`, `news_verification_checks`, `editorial_events`, `department_outputs`, `media_assets`, `approval_queue`, and `department_knowledge`.
- The probe used `select=*&limit=0`; no rows were read or modified. This verifies Preview REST connectivity and table visibility, not insert/update/delete permissions or transactional behaviour.
- The authenticated one-click diagnostic is included in Admin; it establishes the signed Admin session before calling the read-only health probe.
- Latest diagnostic UI deployment: READY — `dpl_9wwSgaaU8GeU5TrShsLXvJkwEqdj`, commit `aa1153a25be03a3fdc1574a07a28c9cdcdf8c2f7`.
- GitHub Actions for that commit: Newsroom regression tests passed; backend source checks passed. The regression job and backend validation job both completed successfully.
- Live authenticated CRUD, compensating rollback under real Supabase failures, private Blob round-trip, and media deletion remain unverified. These require an authenticated owner browser session and a controlled disposable test record; do not use a real news story as test data.
- Vercel runtime-log query for the latest 30 minutes returned no records. A 24-hour query is unavailable on the Hobby plan's runtime-log retention window; this is not evidence that no historical errors exist.
- PR #18 remains open and unmerged. Production remains untouched. Do not publish test content or enable video publishing.

## 2026-12-03 — Iterative engineering review: News Management media upload

- Re-inspected the exact PR #18 branch at `d9b8b269482cb8048154e1bae72fe8e9137b5ac3`; the News Management form still has no file input, preview, replace/remove controls, or media API integration.
- `api/admin/graphics.js` returns generated PNG bytes to the browser but does not persist an asset to Blob or connect it to an article. `api/admin/queue.js` uses private Blob only for legacy approval-queue JSON records.
- The branch has only migration `003_enable_admin_approved_website_publishing.sql`; the authoritative baseline DDL for the existing `media_assets` and `news_articles` tables is not in this repository. The operations record already documents that schema/constraints/RLS must be confirmed before writing transactional SQL. Therefore a media schema migration or DB write endpoint must not guess column names, ID types, or foreign keys.
- News imagery must appear on the public website after editorial publication. Private Blob objects cannot simply be used as public image URLs; the storage/public-delivery policy must be deliberately designed and verified before exposing URLs.
- Latest GitHub Actions for commit `d9b8b269482cb8048154e1bae72fe8e9137b5ac3`: Newsroom regression tests **SUCCESS**; Backend source checks **SUCCESS**. Latest run URLs: https://github.com/chdawoodkhalid28-hash/AI-Chronicals-News-/actions/runs/47035631630 and https://github.com/chdawoodkhalid28-hash/AI-Chronicals-News-/actions/runs/47035631828.
- The successful CI checks do not cover the missing media feature or skipped Blob integration tests. No media upload code was added in this review because the database schema and public/private media delivery contract are not established. This is an explicit safety block, not a completed feature.
- User-confirmed PASS remains limited to disposable news draft save, refresh persistence, and delete. Owner-reported read-only 8-table diagnostic remains PASS. CRUD rollback, Blob upload/read/delete, media-to-article linking, and browser upload acceptance remain OPEN.
- PR #18 remains open and unmerged; Production publishing settings are untouched; no news or video was published.


## Publication safety hold — 2026-12-06
- The Preview environment variable `NEWS_PUBLISHING_ENABLED` is set to `false` for this branch.
- This branch's previous verification-triggered auto-publish behavior is not approved for release.
- Do not restore the flag or merge this branch. The only acceptable publication path requires a separate Editor-in-Chief final YES for each verified story.
