# StateSync

StateSync is a local-first campaign wizard that restores unfinished work on the same browser or another signed-in device.

## Start here

For every implementation session, read [state.md](state.md) first. It records the current task, verified progress, and handoff. Then use [AGENTS.md](AGENTS.md) for the working rules and the [implementation plan](IMPLEMENTATION_PLAN.md) for tasks, dependencies, and completion criteria.

For frontend work, follow the [frontend design workflow](AGENTS.md#frontend-design-workflow) to apply Anthropic’s `frontend-design` skill alongside the StateSync visual specification and reference images.

After changing Next.js behavior, follow the [Next.js runtime verification workflow](AGENTS.md#nextjs-runtime-verification).

## Local setup

Use Node.js 22 LTS (`.nvmrc` pins 22.22.0) and npm. The scaffold requires no credentials, database, or environment file.

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000) to see the landing page. Stop the developer server before running the Playwright suite in the same checkout. Playwright starts its own server on loopback port 3410.

```sh
npx playwright install chromium
npm run lint
npm run typecheck
npm run build
npm run test:e2e -- tests/e2e/scaffold.spec.ts
```

Run a production build locally with `npm start` after `npm run build`. `npm run test:unit` and `npm run test:integration` are separate Vitest projects rooted at `tests/unit` and `tests/integration`. An empty project reports no tests and exits with code 1 until the owning ticket adds cases. Unit tests run without a database.

`.env.example` records placeholder names for future database and sign-in work. Copy it to `.env.local` when those features need configuration. Keep actual credentials in ignored local files or deployment secrets.

## Authentication and PostgreSQL

Use a local PostgreSQL database and a distinct disposable test database. Where possible, use separate login roles that can only connect to their own database. Start with `.env.example` and keep database URLs and OAuth credentials in ignored local configuration or process environment variables. Prisma loads `.env.local` when present. The auth route returns a generic unavailable response until the server has a database URL and auth settings.

Run the following from the repository root after installing the locked dependencies. The test commands require both URLs so they can reject a test target that resolves to the configured local database.

```sh
npm run db:generate
npm run db:migrate
npm run db:migrate:test
npm run test:integration -- tests/integration/auth.test.ts
```

To provision a synthetic fixture in the disposable database, set `DEMO_ACCOUNT_ID` and `DEMO_ACCOUNT_PASSCODE` in the process environment and run `npm run db:seed:test`. Choose a private identifier and a randomly generated passcode. Rerunning with the same active fixture and passcode is safe. The integration suite also provisions its own randomized accounts and removes them after testing.

For a dedicated judging deployment, set `STATESYNC_DEPLOYMENT=judging` and `DEMO_AUTH_ENABLED=true`, configure its separate PostgreSQL database, and provide a unique `AUTH_SECRET` and canonical HTTPS `APP_ORIGIN`. With the identifier and passcode in the operator's process environment, run `npm run auth:provision`. To revoke that identity and its outstanding sessions, supply only the identifier and run `npm run auth:revoke`. Set `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET` for regular OAuth and register `${APP_ORIGIN}/api/auth/callback/google` with Google.

For the server and browser contract, see [authentication and security](spec/03-auth-and-security.md#server-authentication-interface).
### Entry checks

`npm run test:e2e -- tests/e2e/entry.spec.ts` starts the regular-provider test server on loopback and verifies the entry flow up to the Google OAuth boundary. Live Google sign-in requires the configured provider.

For the demo sign-in check, use a separate loopback HTTPS development server with the judging configuration and a disposable PostgreSQL database. Set the Playwright process's existing `APP_ORIGIN` to that server, `STATESYNC_DEPLOYMENT=judging`, and set its distinct `DATABASE_URL` and `TEST_DATABASE_URL` for the test database guard. The server must use the same disposable database as Playwright's `TEST_DATABASE_URL`. The test creates and removes its own synthetic credentials and performs real Auth.js sign-in and sign-out.

### Offline and cross-device checks

For `npm run test:e2e -- tests/e2e/sync-recovery.spec.ts`, run the app from `npm run build` and `npm run start` behind a loopback HTTPS listener using the judging test configuration above. Match `APP_ORIGIN` to that listener and keep the upstream bound to loopback. The offline suite uses production static assets so that it can reopen the neutral shell even while the development compiler and its hot-reload connection are unavailable. It uses two isolated Chromium sessions and also closes and restarts a persistent profile.

## Specification reading order

- [00 StateSync overview](spec/00-overview.md)
- [01 Product and requirements](spec/01-product-and-requirements.md)
- [02 Data and synchronization](spec/02-data-and-sync.md)
- [03 Authentication and security](spec/03-auth-and-security.md)
- [04 Conflict resolution](spec/04-conflict-resolution.md)
- [05 UI design system](spec/06-ui-design.md) and [screen and route outline](spec/05-ui-design.md). The design system governs visual implementation.
- [06 Architecture](spec/06-architecture.md)
- [07 API and database](spec/07-api-and-database.md)
- [08 Testing and acceptance](spec/08-testing-and-acceptance.md)
- [09 Milestones](spec/09-milestones.md)
- [10 Demo and deployment](spec/10-demo-and-deployment.md)
