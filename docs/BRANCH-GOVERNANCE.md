# Branch governance and reconciliation policy

## Canonical roles
- `main` is the protected reference/release branch.
- `ai-newsroom-foundation` is the sole long-lived engineering and Preview working branch.
- Do not create replacement long-lived branches for routine work.

## Mandatory rules
1. All changes enter `main` through reviewed pull requests. Direct pushes to `main`, force pushes, and branch deletion must be disabled in GitHub branch protection/rulesets.
2. Routine engineering commits go only to `ai-newsroom-foundation`.
3. Before opening or merging a working-branch PR, fetch the latest `main` and reconcile it into `ai-newsroom-foundation` through a reviewed PR. Resolve conflicts by inspecting both implementations; never choose a side wholesale.
4. Run the full CI suite after reconciliation. Do not merge if tests fail or the conflict resolution is not reviewed.
5. Keep the working branch ancestry current. The Branch Sync Guard checks that `ai-newsroom-foundation` is not behind `main` on every push and daily.
6. Never merge the 620-commit feature history into `main` as a shortcut to clear the ahead/behind display. The direction of routine synchronization is `main` -> `ai-newsroom-foundation`.
7. Production deployment and public news publishing remain separate owner-approved actions.

## Current known exception — 2026-12-25
The observed compare is `ai-newsroom-foundation` ahead 620 / behind 2. Both branches contain queue-import files with different blob contents. The two main-only commits add the main versions of `lib/admin/queue-import.js` and `tests/queue-import.test.js`; the working branch has its own newer implementation and an additional server-record timestamp regression test. A blind merge/cherry-pick could overwrite or conflict with that newer implementation.

PR #43 is a draft intended to remove the accidental queue-import files from the `main` branch tree. Merging that deletion PR would not erase the two commits from Git history and therefore would not, by itself, clear the behind count. Do not treat it as the branch-sync fix.

## One-time remediation
- Review the two queue-import implementations and tests.
- Reconcile the two main commits into `ai-newsroom-foundation` with an explicit conflict resolution that retains the more complete, tested working-branch behavior.
- Run all required CI checks and re-compare the branches.
- Do not rewrite shared history or force-push.

## GitHub settings still required
The GitHub integration available to this engineering session can inspect and write repository files but does not expose branch-protection/ruleset administration. A repository owner must enable protection for both long-lived branches:
- `main`: require pull requests and required CI; block force pushes and deletion.
- `ai-newsroom-foundation`: require the Branch Sync Guard and relevant CI checks; block force pushes and deletion.
- Keep `main` as the repository default/release branch only if that matches the deployment configuration.

The workflow is a detection gate, not a substitute for GitHub branch protection. A required status check only blocks merges after it is selected as required in the branch rules.
