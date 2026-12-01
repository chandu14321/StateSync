# Milestones

## Delivery gates

- **December 3, 2026, IST** — The judging deployment is stable, live over HTTPS, and tested with the actual laptop, phone, and restricted judge sign-in. Pass all required acceptance checks. Prioritize recovery, offline sync, conflict resolution, and access control before optional work.
- **December 4, 2026, IST** — Submit the demo URL and supporting materials by the final deadline. Share restricted credentials through the private judging channel. Keep the deployed demo available through judging.

## Build order

1. Set up the [application stack](06-architecture.md#technology-stack), database, authentication, initial routes, and test tooling.
2. Build the wizard, estimate, checkpoints, IndexedDB persistence, and restore flow. Verify the browser-restart case before enabling sync.
3. Add authenticated draft APIs, transactions, idempotency, revisions, and second-browser restore. Verify the same-revision race against PostgreSQL.
4. Add the offline shell, retry and queue behavior, accurate status labels, session recovery, and conflict review.
5. Add submission, deletion, recovery for terminal states, responsive layouts, seeded demo data, and the demo rehearsal.

After each milestone, run the relevant [acceptance checks](08-testing-and-acceptance.md) and record observed results and remaining work.
