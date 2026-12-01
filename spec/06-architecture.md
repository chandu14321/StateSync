# Architecture

## Technology stack

- App and UI: Next.js App Router, React, strict TypeScript, Tailwind, shadcn/ui, and Lucide. Use React Hook Form where it simplifies the wizard.
- Data and validation: PostgreSQL, Prisma with Prisma Migrate, and shared Zod schemas.
- Identity: Auth.js.
- Browser recovery: IndexedDB, a service worker, and Web Locks.
- Verification: Vitest, PostgreSQL integration tests, and Playwright.

## Module boundaries

- **Checkpoint capture** translates form, checklist, and view changes into the shared checkpoint schema.
- **Persistence** owns local working and acknowledged snapshots, the durable outbox, and transaction boundaries.
- **Restoration** validates cached or acknowledged checkpoints, normalizes view references, and recomputes derived values.
- **Synchronization** sends authenticated mutations and reconciles acknowledgments or failures.
- **Conflict resolution** merges three snapshots and returns either a resolved checkpoint or values for review.
- **Server draft services** enforce owner-scoped access and handle atomic writes, revision history, submissions, and deletion.

See [data and sync](02-data-and-sync.md) for the browser lifecycle and [API and database](07-api-and-database.md) for server contracts.
