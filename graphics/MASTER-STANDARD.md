# AI Chronicals News — Official Graphics Standard

Status: Approved project standard
Effective date: 2026-12-08

## Approved master library

Every newsroom graphic must use one of the ten approved masters defined in
`templateflyer-routing.json` and rendered in `department-templateflyers.html`:

1. Politics & Government
2. Courts & Judiciary
3. Crime & Public Safety
4. Business & Economy
5. Weather & Disasters
6. Health & Science
7. Education
8. Sports
9. Entertainment & Culture
10. World & Foreign Affairs

These ten designs are the complete master set. Departments and cross-functional
teams reuse them; they must not create unofficial parallel master identities.

## Automatic selection

The graphics API resolves the primary story beat against the approved routing map.
A recognized story beat takes precedence over a department's default template so
that the graphic reflects the actual subject. A fixed department mapping is used
only when no story beat was supplied. Unknown or ambiguous beats are placed on
HOLD for Assignment Desk rather than guessed.

## Verification and publication controls

- The graphics API accepts generation requests only when
  `verificationStatus` is exactly `VERIFIED`.
- Developing, unverified, disputed, or held stories cannot generate newsroom
  graphics through this API.
- Source credits, timestamps, verification labels, and image-rights notes must
  remain visible in the final editorial asset or its accompanying caption.
- Generated graphics are drafts. They are not published automatically.
- Final factual, legal, privacy, copyright, and visual review plus Buland's
  approval are required before publication.

## Formats and ownership

Use the existing master library's supported 16:9, 1:1, and 9:16 output guidance.
Preserve the master identity, source attribution, accessibility, and mobile
readability. Update the routing JSON and its tests whenever a new approved
story-beat mapping is introduced; do not add an eleventh master without owner
approval.
