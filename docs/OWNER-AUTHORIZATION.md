# Owner step-up authorization (Preview)

This is a second factor for the existing Admin browser session. It is not a publication action and does not merge, deploy, schedule, or distribute content.

## Preview setup
1. Generate a random Base32 TOTP seed of at least 160 bits using a trusted authenticator setup process. Do not send the seed or six-digit codes in chat, commits, issues, or logs.
2. Add it as `ADMIN_TOTP_SECRET` in the Vercel **Preview** environment only. Keep the existing `ADMIN_PASSWORD` unchanged. Do not add this secret to Production until separately reviewed and approved.
3. Deploy the preview branch and sign in to Admin normally.
4. An owner authenticator app must generate the current six-digit TOTP. POST it as JSON `{ "code": "123456" }` to `/api/admin/access?owner=step-up` from the same origin while the Admin HttpOnly session cookie is present.
5. Success sets a five-minute, HttpOnly, Secure, SameSite=Strict cookie scoped to `/api/admin`. GET reports whether the step-up is active. DELETE revokes it.

## Security properties
- Fails closed if either Admin password or TOTP secret is missing.
- Requires a valid existing Admin browser session cookie; a bearer password alone is not enough for step-up.
- Requires same-origin POST and validates TOTP with a 30-second period and one-step clock-skew tolerance.
- Uses timing-safe comparisons and an HMAC-signed, five-minute authorization cookie.
- Never returns or logs secrets or TOTP values; all responses are no-store.
- This endpoint only establishes a short-lived OWNER step-up state. It is not yet connected to any publication endpoint. Public release remains blocked until a separately reviewed release workflow explicitly checks this state and requires a distinct owner confirmation.

## Remaining hardening before Production
The stateless Preview implementation does not persist TOTP counter replay history or distributed rate limits. Before Production, add a durable one-time TOTP counter/replay store and per-account/IP throttling, then perform end-to-end tests and security review. Do not claim those controls are present yet.
