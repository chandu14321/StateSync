# Authentication and security

## Identity and judging isolation

Use Auth.js with Google for regular accounts. Provision restricted demo accounts separately on a dedicated HTTPS judging deployment with its own database, session secrets, and host-scoped cookies. Enable the demo provider only there. Use a private, revocable account identifier and passcode per judging group. Store only passcode hashes, rate-limit sign-in attempts, and support concurrent laptop and phone sessions for the same demo identity. Apply the same per-owner API authorization to both types of account. Keep credentials out of fixtures, logs, and public docs. First Google sign-in creates the regular account. Revoke demo accounts after judging. See the [private judging handoff](10-demo-and-deployment.md#judge-access-handoff).

## API and private data

Derive the owner from the authenticated server session for every operation. Validate same-origin browser writes, enforce auth session cookie protections, set private responses to `Cache-Control: no-store`, and validate payloads and size server-side. Never log checkpoint bodies or OAuth credentials. Follow the [API response contract](07-api-and-database.md#request-and-response-contract) for foreign, unknown, and deleted IDs. Keep any automated-test sign-in bypass disabled in deployed environments.

## Browser data and session expiry

For an unauthenticated offline launch, use only the last signed-in account's local partition. An online login to a different account must never render or sync the previous account’s partition. On explicit sign-out, try to sync pending writes. If they cannot be acknowledged, let the user keep working or confirm discarding them. Clear that account’s local data only after acknowledgment or confirmed discard. Clear locally retained draft content when a server deletion is confirmed, subject to the pending-edit recovery behavior in [terminal draft states](02-data-and-sync.md#terminal-draft-states).

On `401`, retain the frozen request and continue saving local edits. Prompt for reauthentication to the same account and resume queued writes only after that account is verified. Keep working offline when local storage is available.

## Server authentication interface

Auth.js serves `/api/auth/*` from the configured canonical `APP_ORIGIN`. The regular deployment offers Google when both OAuth settings are configured. Google sign-in requires a verified email and uses the Prisma adapter's account-linking policy. Demo credentials are available when a dedicated HTTPS judging deployment explicitly enables them. Test fixtures exercise the same provider and Auth.js session exchange with synthetic data.

The demo account identifier input is capped at 64 UTF-16 code units before trimming. After trimming, it contains 3–48 ASCII letters, digits, and hyphens and starts with a letter or digit. Matching is case-insensitive. Choose a randomly generated passcode meeting the local input bounds of at least 12 Unicode code points and at most 128 UTF‑8 bytes. Each credential stores a salted scrypt digest. PostgreSQL admits up to five attempts per identity in a 15-minute window, including successful attempts. Unknown and revoked identities share a bounded bucket. Revocation takes effect the next time a session is read.

Use `requireOwner(request)` in a private route before reading or mutating account data. It returns a stable server-verified owner ID or a no-store error response. It requires the canonical browser Origin for writes. Auth.js also validates CSRF tokens on its applicable form actions. The auth route limits request bodies to 16 KiB and marks all responses no-store. Session cookies are host-scoped, HttpOnly and SameSite=Lax, with Secure enabled on HTTPS. Signed-in sessions use Auth.js encrypted JWTs with an absolute eight-hour lifetime from sign-in and a server-side check of the current identity at session read. A temporary identity-store failure returns a no-store 503 and preserves the browser session for retry. Demo revocation invalidates all sessions for that identity. Explicit sign-out clears the current browser's cookie.

The workspace checks the current owner on browser focus through `GET /api/workspace-session`. The endpoint returns only the verified owner ID with `Cache-Control: no-store` and never writes a session cookie. Signed-out sessions receive 401. Temporary identity-store failures receive 503. An account change in one tab hides the prior account’s workspace in other open tabs while any outstanding local edits are saved to their original partition.

[Local migration and fixture commands](../README.md#authentication-and-postgresql) use the disposable PostgreSQL database. Keep test and judging configuration separate.
