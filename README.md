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

Open [localhost:3000](http://localhost:3000) to see the scaffold. Stop the developer server before running the Playwright suite in the same checkout. Playwright starts its own server on loopback port 3410.

```sh
npx playwright install chromium
npm run lint
npm run typecheck
npm run build
npm run test:e2e -- tests/e2e/scaffold.spec.ts
```

Run a production build locally with `npm start` after `npm run build`. `npm run test:unit` and `npm run test:integration` are separate Vitest projects rooted at `tests/unit` and `tests/integration`. An empty project reports no tests and exits with code 1 until the owning ticket adds cases. Unit tests run without a database.

`.env.example` records placeholder names for future database and sign-in work. Copy it to `.env.local` when those features need configuration. Keep actual credentials in ignored local files or deployment secrets.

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
