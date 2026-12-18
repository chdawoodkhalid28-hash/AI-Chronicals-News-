# GitHub branch reconciliation record — 2026-12-18

## Scope
Repository: chdawoodkhalid28-hash/AI-Chronicals-News-
Target branch: `ai-newsroom-foundation`
Reference branch: `main`
Direction: merge `main` into `ai-newsroom-foundation`; never update `main`.

## Audited branch state before merge
- `main`: `138d64583fd5995d15a79eb439127fed887f1d6a`
- `ai-newsroom-foundation` before reconciliation changes: `ee7cc64c42a096afd95b9c23f5fece9861b9ad83`
- Backup ref: `backup/ai-newsroom-foundation-2026-12-18` -> `ee7cc64c42a096afd95b9c23f5fece9861b9ad83`
- Merge base: `98879b3a5ea1bcd0c03d467fc3406c7dd53e5bac`
- Tree audit: 82 main files, 152 feature files, 43 shared paths, 29 shared paths with different blob contents, 39 main-only paths, 109 feature-only paths.

## Conflict decisions
- KEEP FEATURE for all 29 shared paths with different contents. The feature branch is the active Preview branch and its current OTP/session-based Admin, API authorization, middleware, queue, newsroom, UI, graphics routing, and Vercel configuration were retained. The alternate Main implementation uses a separate Bearer-password/team-auth path and was not copied into the OTP-protected routes.
- MERGE BOTH: 16 non-conflicting SVG assets from Main were added:
  - 4 files under `assets/news/`
  - 12 files under `graphics/news/`
- NEEDS MANUAL REVIEW / DEFERRED: Main's team-management surface and its authentication/migration set were not imported. The feature's Admin routes use email OTP and signed sessions; Main's team-auth module has a legacy Bearer-password compatibility path. The team workflow was previously paused and must be redesigned to use the existing OTP/session model before integration.
- DEFERRED: 8 static news bulletin/article HTML files were not imported because public news publishing remains locked and their editorial evidence was not re-audited in this engineering change.
- DEFERRED: Main's standalone RSS research helper and its test were not imported because the feature branch already has a separate integrated free RSS scanner; avoid maintaining two competing newsroom fallback paths.
- RECONCILED: 3 compatible Main-only regression tests (middleware signed session, scheduler times, HTTPS URL validation) were ported to the feature branch. The queue-import test remains deferred because its expected UI strings do not match the current Admin implementation.
- No files, commits, branches, migrations, secrets, or production data were deleted or modified.

## Verification evidence
- Before reconciliation, feature Preview routes `/`, `/en/`, `/admin.html`, and `/api/health` returned HTTP 200.
- Unauthenticated `/api/admin/access`, `/api/admin/queue`, and `/api/cron/run` returned HTTP 401.
- Supabase read-only health probe previously reported 9/9 tables connected and media schema ready.
- CI on feature commit `613b0ebcdec07fd2cc7578d0eb8b3535542da356`: Node tests, backend source checks, newsroom API/safety tests, and newsroom test suite all passed.
- Preview deployment for `613b0ebcdec07fd2cc7578d0eb8b3535542da356` was READY.

## Safety
No merge into `main`, Production deployment, public news publication, secret changes, authentication bypass, or production data mutation was performed.


## Follow-up reconciliation — 2026-12-18
- Feature branch now includes three compatible regression tests from Main:
  - `tests/middleware-session.test.js`
  - `tests/scheduler-times.test.js`
  - `tests/url-validation.test.js`
- Scheduler test assertions were corrected after the first CI run exposed incorrectly escaped regular expressions. The cron values in the workflow files were already correct; the failure was in the imported test expressions.
- The first test run passed the new middleware-session and URL-validation tests, while all three scheduler assertions failed due to the test regex. A corrective test-only commit replaced those expressions with literal string assertions.
- The latest corrective commit is `7c68dd2b7398b5b34dbfcd56f3f58978109f5fea`. A subsequent CI run was not yet visible from the GitHub workflow-run lookup at the time this addendum was written; do not treat the corrected test suite as CI-certified until a fresh run completes.
- Team-management remains deferred: its Main-side Supabase JWT/legacy Bearer auth design is not compatible with the active email-OTP + signed-session admin model. No team migration was applied and the feature remains disabled.
- Main's duplicate RSS research implementation remains deferred; feature already contains `lib/free-rss-scanner.js` and `tests/free-rss-scanner.test.js`.
- The queue-import test remains deferred pending a new test authored against the current Admin import behavior.
- Current ancestry check: `main` remains an ancestor of `ai-newsroom-foundation`; compare reports 603 commits ahead and 0 behind. Main is unchanged.
- Production and public publishing remain untouched/locked.


## Follow-up engineering — queue backup import hardening
- Queue import now uses the shared, unit-tested browser-safe module `lib/admin/queue-import.js`.
- Imported records are rejected unless IDs and newsroom payload objects have the expected shape; array-shaped team payloads are rejected.
- Imported publication flags are forcibly reset to `DISABLED`, editorial status to `PENDING_ADMIN_APPROVAL`, unsupported decisions are normalized, instruction length and item size are bounded, and the queue merge keeps the newest record per ID with a 20-record cap.
- Import persistence to the private server occurs only when the existing authenticated Admin session is active; otherwise the local backup remains and the UI clearly requests an authenticated sync.
- Queue core validation now rejects array-shaped `departmentTeams` objects.
- Added tests: `tests/queue-import.test.js` and an additional malformed-team regression in `tests/queue-core.test.js`.
- Latest implementation commit: `130f986127feb70f8f933c96c3764a5296b41590`.
- CI on that implementation commit: Node tests, Newsroom API/safety tests, Newsroom Test Suite, Backend source checks, and Department Team Safeguard Tests all completed successfully (5/5).
- Preview deployment: `https://ai-chronicals-news-efozxykuv-chdawoodkhalid28-5713.vercel.app` — READY for commit `130f986127feb70f8f933c96c3764a5296b41590`.
- Preview smoke checks: Urdu home, English home, Admin page, queue-import module and health endpoint fetched successfully; unauthenticated `/api/admin/queue` returned HTTP 401. Health reports Supabase configured and publication locked. Private Blob persistence remains configured-but-unverified; no live Blob write/read test was run.
- No production deployment, production data mutation, migration, secret change, or public publication was performed.


## Reference-branch safety correction
- During the queue-import module/test creation, two file-creation calls omitted the explicit target branch and therefore used the repository default branch `main`. This unintentionally added exactly two files to Main:
  - `lib/admin/queue-import.js` (commit `ae3db5aa6293866b86b55f9b02551ea235c3983b`)
  - `tests/queue-import.test.js` (commit `5cb555fa904b69b08122e43f6923e1017dc80a77`)
- These are the same functional files also committed to `ai-newsroom-foundation`; no secrets, production data, schema or runtime settings were changed.
- No further writes were made to `main`.
- A draft remediation PR #43 was opened from `revert/restore-main-after-queue-import-2026-12-18` to remove only those two files and restore the reference branch contents. It is open, unmerged and marked draft: https://github.com/chdawoodkhalid28-hash/AI-Chronicals-News-/pull/43
- PR #43 has a clean/mergeable diff according to GitHub, but it has deliberately not been merged. Main currently contains those two unintended commits until the repository owner reviews and merges the remediation PR.
- Current compare therefore reports feature ahead 612 / behind 2. Do not claim zero-behind or full ancestry reconciliation until PR #43 is reviewed/merged and Main is re-compared.
- This correction is documented transparently; no force push, direct Main edit, production deployment or public publication was performed after the discovery.


## Queue backup conflict-prevention follow-up
- Import now reads the private server queue first when an authenticated Admin session is active, then merges server, local and imported records by the newest `savedAt` / `decisionAt` timestamp.
- Older imported backups no longer overwrite newer server-side decisions. If the private server queue cannot be read, import stays local and does not attempt server writes.
- Added a regression test proving a newer server record wins over an older imported backup.
- Final code commit for this follow-up: `18f4d353c886e92b21305b3974c0fded30b52dae`.
- CI on this commit: all five workflows passed — Node tests, Newsroom API/safety, Newsroom Test Suite, Backend source checks, and Department Team Safeguard Tests.
- Latest Preview deployment is READY at `https://ai-chronicals-news-1dms9bd0s-chdawoodkhalid28-5713.vercel.app`. Smoke checks reconfirmed Admin page and import module fetch, health endpoint online, and unauthenticated private queue HTTP 401. Health continues to report publishing locked.
- Main remediation PR #43 remains open, draft and unmerged. Branch comparison remains diverged (feature ahead 612, behind 2) until the owner reviews the restoration PR; no direct Main writes were made after the two accidental commits.


## Public front-desk accuracy correction
- Urdu homepage previously showed two 17 November 2026 stories under “Latest News” with a “2 VERIFIED STORIES · PUBLISHED” label, while English homepage correctly said there were no current approved stories.
- The Urdu homepage now states that no new approved story is currently published, identifies the live feed as not connected, and links the older Pakistan–Turkmenistan story as a dated archive item instead of presenting it as current/breaking news.
- Footer copy now requires final human Admin approval and explicitly says automatic publishing is disabled.
- Added front-desk regression coverage to prevent archived stories being labelled current and to prevent the stale auto-publish footer claim.
- Implementation commit: `3da47ac7d30ea365ab2e444aa4772e9041aa4c5f`; test commit: `d5129600cb1cedb1fba40f2d44e32fa06684b294`.
- CI on the test commit passed all five workflows. Preview `https://ai-chronicals-news-hgmdij4mt-chdawoodkhalid28-5713.vercel.app` is READY; Urdu and English pages fetched, health reports online with publishing locked, and unauthenticated Admin Queue returned HTTP 401.
- This remains a Preview-only change. Production and published content were not changed.
