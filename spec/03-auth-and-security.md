# Authentication and security

## Identity and judging isolation

Use Auth.js with Google for regular accounts. Provision restricted demo accounts separately on a dedicated HTTPS judging deployment with its own database, session secrets, and host-scoped cookies. Enable the demo provider only there. Use a private, revocable account identifier and passcode per judging group. Store only passcode hashes, rate-limit sign-in attempts, and support concurrent laptop and phone sessions for the same demo identity. Apply the same per-owner API authorization to both types of account. Keep credentials out of fixtures, logs, and public docs. First Google sign-in creates the regular account. Revoke demo accounts after judging. See the [private judging handoff](10-demo-and-deployment.md#judge-access-handoff).

## API and private data

Derive the owner from the authenticated server session for every operation. Validate same-origin browser writes, enforce auth session cookie protections, set private responses to `Cache-Control: no-store`, and validate payloads and size server-side. Never log checkpoint bodies or OAuth credentials. Follow the [API response contract](07-api-and-database.md#request-and-response-contract) for foreign, unknown, and deleted IDs. Keep any automated-test sign-in bypass disabled in deployed environments.

## Browser data and session expiry

For an unauthenticated offline launch, use only the last signed-in account's local partition. An online login to a different account must never render or sync the previous account’s partition. On explicit sign-out, try to sync pending writes. If they cannot be acknowledged, let the user keep working or confirm discarding them. Clear that account’s local data only after acknowledgment or confirmed discard. Clear locally retained draft content when a server deletion is confirmed, subject to the pending-edit recovery behavior in [terminal draft states](02-data-and-sync.md#terminal-draft-states).

On `401`, retain the frozen request and continue saving local edits. Prompt for reauthentication to the same account and resume queued writes only after that account is verified. Keep working offline when local storage is available.
