# StateSync state

**Read this first in every implementation session.** Then read the [StateSync independent review skill](.agents/skills/statesync-independent-review/SKILL.md) and [AGENTS.md](AGENTS.md), the active [implementation ticket](IMPLEMENTATION_PLAN.md), and every spec it requires. Frontend agents must also inspect all five [UI reference images](IMPLEMENTATION_PLAN.md#ui-reference-set) and follow [the visual design system](spec/06-ui-design.md) and the [frontend design workflow](AGENTS.md#frontend-design-workflow), which includes Anthropic’s `frontend-design` skill. Use the [specification index](README.md#specification-reading-order) for the full project.

## Snapshot

- **December 1, 2026 IST.** The main branch remains unborn. The checkout contains the planning documents, five UI references, and the T01 scaffold. The scaffold runs on Node 22.22.0 with npm 10.9.4 and does not require a database or credentials.
- **T01 Verified.** Independent acceptance and runtime reviews passed in separate orphan worktrees. The fixes were integrated and rechecked in the main checkout. T03 is implemented and awaiting independent review. T05 awaits confirmation of separate local and test PostgreSQL databases.
- **Committed dates in the milestone spec.** Stable tested demo is due December 3, 2026 IST. Final materials are due December 4, 2026 IST.

## Task status

The plan owns scope and acceptance. The ticket link in each row opens its canonical acceptance criteria, prerequisites, and verification commands.

| Ticket ID | Task | Status | Dependencies | Owner / Workspace | Blockers and setup to verify | Acceptance Criteria | Verification Evidence | Next Action |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T01 | Scaffold and verify the project | Verified | — | Codex scaffold session / main checkout | None. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t01--scaffold-and-verify-the-project) | [Independent acceptance and runtime evidence](#t01-verification-evidence). | Proceed to T03. |
| T03 | Define campaign checkpoints and validation | Implemented / unverified | T01 | Codex T03 / main checkout, src/domain, unit tests, npm manifest/lock and contract specs | No additional external setup required. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t03--define-campaign-checkpoints-and-validation) | Candidate under independent review. | Independently verify the checkpoint, INR rules, and the eight DTO contracts. |
| T05 | Authenticate and isolate accounts | Pending | T01 | Unassigned | Local/test PostgreSQL availability unverified. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t05--authenticate-and-isolate-accounts) | None recorded. | Confirm local/test DB and add synthetic auth identities. |
| T04 | Enter the workspace through landing and sign-in | Pending | T05 | Unassigned | T05 test auth session. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t04--enter-the-workspace-through-landing-and-sign-in) | None recorded. | Review all five images and build entry flow when auth is ready. |
| T07 | Store, sync, and resolve owned drafts | Pending | T03, T05 | Unassigned | Migrated test PostgreSQL and owner fixture. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t07--store-sync-and-resolve-owned-drafts) | None recorded. | Migrate draft tables and implement owned route transactions. |
| T06 | Recover a campaign in the same browser | Pending | T03, T04 | Unassigned | Chromium persistent profile and test account. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t06--recover-a-campaign-in-the-same-browser) | None recorded. | Wire the wizard to IndexedDB and verify restart. |
| T08 | Find and resume campaigns across devices or offline | Pending | T06, T07 | Unassigned | Secure browser context, two test sessions, and API fixtures. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t08--find-and-resume-campaigns-across-devices-or-offline) | None recorded. | Connect local records to outbox and offline shell. |
| T09 | Review competing campaign edits | Pending | T08 | Unassigned | Base/local/remote fixtures and authorized resolve API. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t09--review-competing-campaign-edits) | None recorded. | Use stale fixtures to test merge and review. |
| T10 | Commit submissions and delete drafts safely | Pending | T07 | Unassigned | Disposable PostgreSQL and authorized test session. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t10--commit-submissions-and-delete-drafts-safely) | None recorded. | Extend T07 transactions for terminal operations. |
| T11 | Finish, inspect, or remove a campaign | Pending | T08, T10 | Unassigned | Warmed signed-in draft and real terminal routes. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t11--finish-inspect-or-remove-a-campaign) | None recorded. | Connect Review and recovery to terminal routes. |
| T12 | Verify the complete local release candidate | Pending | T09, T11 | Unassigned | Clean DB/browser test environment and candidate. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t12--verify-the-complete-local-release-candidate) | None recorded. | Run clean-candidate checks and record observed outcomes. |
| T13 | Deploy, rehearse, and hand off the judging demo | Pending | T12 | Unassigned | HTTPS host, judging DB/secrets, real OAuth setup, physical devices, private channel and submission destination. | [Ticket criteria](IMPLEMENTATION_PLAN.md#t13--deploy-rehearse-and-hand-off-the-judging-demo) | None recorded. | Resolve external access and run the deployed handoff. |

Statuses are **Pending**, **Ready**, **In progress**, **Blocked**, **Implemented / unverified**, and **Verified**. Ready requires verified dependencies and cleared mandatory blockers. Use Verified only when a fresh independent review confirms every applicable acceptance criterion and the required tests pass on the integrated candidate. Record missing checks and keep completed work Implemented / unverified until the gate passes.

## Decisions to carry forward

- One private campaign wizard. Reuse checkpoint, persistence, sync, restoration, and conflict modules. Preserve pending edits through session expiry and upload only after same-account reauthentication. [Product](spec/01-product-and-requirements.md), [sync](spec/02-data-and-sync.md), [auth](spec/03-auth-and-security.md)
- Google sign-in for regular accounts. Restricted judge accounts use a separate HTTPS deployment with synthetic data, database, and secrets. [Security](spec/03-auth-and-security.md), [deployment](spec/10-demo-and-deployment.md)
- Review competing content, step, or active selection changes. Keep the latest 25 server revisions. Submit after explicit online confirmation and warn when checklist items remain. [Conflicts](spec/04-conflict-resolution.md), [API and database](spec/07-api-and-database.md)
- Use the dark, reference-based visual system. Costs are illustrative and editable in INR, starting at ₹500 per lead. [Visual design](spec/06-ui-design.md), [product requirements](spec/01-product-and-requirements.md)
- Keep browser and server features in separate tickets with shared API contracts. Retired IDs and scope mapping are recorded in the plan. [Delivery and ownership](IMPLEMENTATION_PLAN.md#delivery-and-ownership)

- Vercel’s `next-dev-loop` passed the T01 preflight with Next.js 16.4.6, Turbopack, and agent-browser 0.45.0. Use the [runtime verification workflow](AGENTS.md#nextjs-runtime-verification) for subsequent route changes.

## Known issues and external dependencies

Local/test PostgreSQL availability has yet to be verified. Authorized HTTPS hosting, isolated judging database and secrets, live Google OAuth setup, assigned physical devices and browser, private access channel, and final submission destination are unconfirmed. Treat these as prerequisites for the affected tickets. Keep credentials and private draft data out of the ledger.

## Session handoff

1. Read this ledger first, then the [independent review skill](.agents/skills/statesync-independent-review/SKILL.md), [AGENTS.md](AGENTS.md), the assigned ticket, and its required specs and UI references. Verify Git status, branch, worktree, existing files, and test evidence. Reconcile drift before relying on status.
2. Claim a Ready ticket before editing. Record session, workspace, and intended files. Respect dependencies and scope. Coordinate shared paths and reread the ledger before changing ownership or merging concurrent updates.
3. After implementation, start fresh independent reviewers and follow the skill’s acceptance, design, and test checks. Record exact commands or manual steps, actual outcomes, and the tested revision or snapshot. Integrate fixes and recheck the resulting candidate before marking the ticket Verified.
4. Update this file after meaningful progress, completion, blockers, decisions, or changes to the plan. Update affected specs and acceptance criteria when behavior changes. Before handoff record changed files, verification results, remaining work, owner or unblocker when known, and one exact next action.
5. Reconcile plan headings to ledger rows after ticket changes. Check unique IDs, valid dependencies, acyclic order, and evidence-based statuses. Keep this ledger current and use durable reports or Git history for older detail.

**Next action:** Independently check the T03 candidate in separate review worktrees before changing its status.

## T01 verification evidence

This evidence predates the current independent review skill.

- **Reviewed inputs.** Two independent reviewers used separate Git worktrees from the unborn main checkout. The scaffold and lockfile remained uncommitted. File hashes confirmed that the application, lockfile, and test inputs tested by the acceptance reviewer matched the integrated checkout.
- **Clean setup and compilation.** Both review worktrees passed `npm ci` with Node 22.22.0 and npm 10.9.4. The acceptance reviewer passed `npx playwright install chromium`, `npm run lint` without lint warnings, `npm run typecheck`, and `npm run build`. The integrated checkout also passed lint, typecheck and build. The build statically generated `/` and the framework’s built-in not-found page.
- **Browser suite.** The acceptance reviewer passed both `npm run test:e2e -- tests/e2e/scaffold.spec.ts` and `npm run test:e2e` with two Chromium tests each. The integrated checkout reran the full suite and passed both tests. An independent production-server Chromium probe confirmed the page renders with JavaScript disabled, uses local assets, survives reload with a query, and returns 404 at an unknown path.
- **Independent edge cases.** Temporary Vitest cases confirmed separate unit and integration discovery and the `@/` alias without a database. A temporary null-to-number assignment failed typecheck with TS2322. Both Vitest commands report no files and exit 1 with the temporary fixtures removed. Feature tests begin in their owning tickets.
- **Runtime and design.** On independent development port 3420, `/_next/mcp` exposed the compile probe, returned no compilation, configuration, or session errors, and mapped the App Router to `/`. Agent-browser confirmed the heading, running message, and server component tree. The integrated checkout repeated these checks on port 3000 with the same results. The reviewer compared all five reference images and screenshots at 1440, 1024, 768, 390, and 320 px. The scaffold used local Inter, matched the graphite treatments, and showed no horizontal overflow, including 320 px with 200% text. Reduced motion, JavaScript-disabled rendering, a query on the root route, and an unknown route were exercised.
- **Defects resolved during review.** Next.js no longer rewrites `AGENTS.md` or `tsconfig.json` on startup. The PostCSS config has a named export and Vitest uses an ESM config. Hash checks confirmed that the corrected startup preserved project files. npm still emits an ESLint 9 lifecycle warning. The selected Next lint config’s React, import, and accessibility plugins support ESLint 9 and do not declare ESLint 10 compatibility.
- **Changed files.** Application and styles in `src/app/`, browser checks in `tests/e2e/scaffold.spec.ts`, package and lockfile, Node and environment setup in `.nvmrc`, `.env.example`, and `.gitignore`, Next.js, TypeScript, ESLint, PostCSS, Vitest and Playwright configs, and setup and handoff notes in `README.md`, `AGENTS.md`, and this ledger.
- **Remaining coverage.** The product acceptance scenarios A01–A15, PostgreSQL, deployment, and physical-phone checks remain pending under their owning tickets.

## T03 verification evidence

- **Scope.** Zod checkpoint v1 and the shared DTOs are framework-free. Changes are in `src/domain/checkpoint.ts`, `src/domain/draft-api.ts`, `tests/unit/checkpoint.test.ts`, `package.json`, `package-lock.json`, and the product, synchronization, and API specs. The specs document amount parsing, restoration fallbacks, and the eight route payloads.
- **Initial independent review — Failed.** Review session `t03_design` confirmed the original DTOs accepted contradictory receipt and revision fields, unfinished submitted snapshots, out-of-order, duplicate or mixed-draft history, and checkpoint content on non-stale errors. `npm run typecheck` also exposed TS2322 in the widening of the stored view schema. These issues were fixed before final review. The original snapshot fingerprint was `F5FF2BE1BAEF536827DB3128A41020B01EFEA716A22E1EA486133EAC90F3EED4`.
- **Integrated candidate — Passed.** All 37 hashed inputs matched the fresh final-review worktree, using snapshot fingerprint `C01A8F08C52131F00B44B92FF8700F044186A7B51D17797916AAACB49DC36A23`. The main checkout passed `npm run test:unit -- tests/unit/checkpoint.test.ts` and the full `npm run test:unit` with 26 tests each, plus `npm run typecheck`.
- **Additional integrated checks — Passed.** `npm run lint` exited 0. The design reviewer's 12 synthetic tests and the acceptance reviewer's 50 synthetic tests passed against the integrated fixes. The temporary fixtures were removed.
- **Initial environment and scaffold regression — Passed.** `t03_acceptance` ran clean `npm ci` and `npm run test:e2e` on matching dependency and scaffold inputs. Both Chromium smoke tests passed. `npm run test:integration` reported no test files. Browser persistence and recovery UI, PostgreSQL, and HTTP route behavior belong to later tickets.
- **Final independent result — Unverified.** The initial final-review attempt matched all 37 revised files and passed source inspection. The execution host stopped returning command results. After recovery, a fresh reviewer resumed verification in the isolated worktree.

## Planning reconciliation

**Planning baseline on December 1, 2026 IST.** The initial pass checked 12 unique ticket headings and ledger rows, an ordered and acyclic dependency graph, the five UI references, all 15 acceptance IDs, and 113 local links and heading anchors.

**T01 handoff on December 1, 2026 IST.** Rechecked the 12 unique ticket headings and ledger rows, titles, dependencies, ordering, and status prerequisites. T01 is Verified, T03 is Ready, and the remaining tickets are Pending.
