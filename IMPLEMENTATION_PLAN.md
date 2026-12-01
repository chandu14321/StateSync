# StateSync implementation plan

Read [state.md](state.md) first. This plan owns ticket scope, dependencies and verification. The [specification index](README.md#specification-reading-order) owns product requirements and the [acceptance spec](spec/08-testing-and-acceptance.md) owns A01–A15. File paths, test filenames, configuration labels, and commands below are planned implementation interfaces. Record the actual equivalents as they are established.

Use the [Next.js runtime verification workflow](AGENTS.md#nextjs-runtime-verification) after changing Next.js behavior. Record its results with the owning ticket.

## Delivery and ownership

The critical path is scaffold → account entry and durable local recovery → cross-device sync → conflict and terminal flows → verification and judging. Start T01 first. Separate frontend and backend implementation. Shared contracts contain pure schemas and types, infrastructure sets up tooling, and QA and release exercise completed features. Keep the implementation in a small domain module, a browser draft lifecycle module, a server draft service, and the auth boundary. Reuse the existing route contract and small module interfaces across tickets.

Group work where it shares a contract and a coherent outcome. Provision local/test database setup with server identity, keep the server's resolve endpoint alongside its existing conditional draft write, and use one release ticket with separate demo and submission gates. Previous T02 work is assigned to T05 for auth/test database setup and T07 for draft migrations and synthetic fixtures. Previous T14 handoff is part of T13. These two IDs are retired and have no active ledger rows. No implementation was underway when they were retired.

After T01, T03 and T05 can proceed separately. After T05, T04 can run alongside T07 once T03 is verified. After T07, T10 can proceed alongside browser recovery work. Coordinate shared paths before claiming concurrent work. T12 integrates the independent branches of work. In the ledger, use Ready only when prerequisites are verified **and** mandatory blockers are cleared. When ownership or readiness changes, verify the actual checkout before starting.

### UI reference set

Every frontend ticket requires the full set below and [the visual design system](spec/06-ui-design.md), including its page-specific guidance, responsive states, and motion rules. Map observations to StateSync requirements without replicating reference content or branding. Apply Anthropic’s `frontend-design` skill using the [frontend design workflow](AGENTS.md#frontend-design-workflow) before building or revising UI.

- [Asymmetric cards and edge light](ui%2Cux%20inspo/0971347c1306a759113f4aa214aa388f.jpg)
- [Framed editorial grid](ui%2Cux%20inspo/0af8af79c72d0a1920ffb2ad1f7b805c.jpg)
- [Layered wireframe forms](ui%2Cux%20inspo/357cda4a856bd54590b25432477deb98.jpg)
- [Two-line hero and violet sweep](ui%2Cux%20inspo/3781c0c5951ac8e4dd794c9116acad70.jpg)
- [Modular graphite panels](ui%2Cux%20inspo/eed3165aa3a27c8cd2fc0d961f4d3227.jpg)

## Phase 1. Scaffold and agree on contracts

### T01 — Scaffold and verify the project

- **Layer and dependencies.** Infrastructure. None.
- **Objective.** A fresh session can start the same build and run the same checks.
- **Scope and exclusions.** Next.js App Router skeleton, strict TypeScript, lint, npm lockfile, test entry points, environment template and local setup. Exclude feature routes beyond a build smoke screen, database models, sign-in, and production deployment.
- **Required reading.** [06-architecture.md](spec/06-architecture.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md), [09-milestones.md](spec/09-milestones.md).
- **Prerequisites, blockers, and setup.** No outstanding claim blocker. Node v22.22.0 and npm 10.9.4 were observed in this workspace. Installation needs package registry access or a usable cache. Record the chosen supported Node version in project tooling.
- **Expected files and interfaces.** package.json, lockfile, tsconfig, lint and test configs, src/app scaffold, .env.example and README. Establish src/domain, src/server, src/client and tests boundaries as real files appear.
- **Integration contract.** Provide npm run dev, lint, typecheck, build, test:unit, test:integration and test:e2e. Keep env placeholders and exclude actual secrets. Unit projects must not require a database. A test runner with no tests is not evidence a feature passed. During T01, document the Next.js and browser prerequisites in the [runtime verification workflow](AGENTS.md#nextjs-runtime-verification) and record whether the scaffold passes that preflight.

**Implementation order**

1. Inspect the existing checkout and scaffold without replacing specs or assets.
2. Configure strict typing, lint, Vitest and Chromium Playwright. Add a minimal rendering smoke check and document commands.
3. Verify a repeatable install and start. Capture scripts, versions and any provisioning failure in state.md.

- **Acceptance criteria.** A clean install starts the smoke app, lint and typechecking pass, the production build succeeds, and the Chromium smoke test loads the scaffold.
- **Verification.** npm ci; npx playwright install chromium; npm run lint; npm run typecheck; npm run build; npm run test:e2e -- tests/e2e/scaffold.spec.ts.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record command outcomes and the tested revision or workspace files. Bootstrap only.

### T03 — Define campaign checkpoints and validation

- **Layer and dependencies.** Shared contract. T01.
- **Objective.** The same campaign restores and validates consistently in the browser and on the server.
- **Scope and exclusions.** Define checkpoint v1, mutation and response types, stable checklist IDs, data normalization and INR estimate. Exclude widgets, browser IO, HTTP handlers and database writes.
- **Required reading.** [01-product-and-requirements.md](spec/01-product-and-requirements.md), [02-data-and-sync.md](spec/02-data-and-sync.md), [07-api-and-database.md](spec/07-api-and-database.md), [06-architecture.md](spec/06-architecture.md).
- **Prerequisites, blockers, and setup.** T01 checks available. No credentials or external services.
- **Expected files and interfaces.** src/domain/checkpoint and shared API DTO exports. Framework-free unit tests.
- **Integration contract.** Export schema-first types usable by both layers. Define payload names and success/error examples against the API spec. Keep draft validation permissive for unfinished data and submission strict. Use integer paise and preserve unsupported raw checkpoints for the caller.

**Implementation order**

1. Encode the fields, version, identity and revisions from the spec.
2. Implement draft versus submit validators, estimate calculation and safe view fallback.
3. Document sample request/response and isolate unknown-version handling from normal restoration.

- **Acceptance criteria.** A01 estimate and A12 schema/reference unit cases pass. ₹3,000 at ₹500 gives 6, and at ₹750 gives 4. Invalid amounts suppress the estimate and block submission. Unfinished drafts remain valid locally. DTOs cover all eight routes without importing browser or server IO.
- **Verification.** npm run test:unit -- tests/unit/checkpoint.test.ts; npm run typecheck.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record fixture and test outcomes. Both layers can import the same contract.

## Phase 2. Account entry, browser recovery, and owned drafts

### T05 — Authenticate and isolate accounts

- **Layer and dependencies.** Backend. T01.
- **Objective.** Regular users can sign in with Google, and judges can use a restricted private identity on both devices.
- **Scope and exclusions.** Auth.js server configuration, account persistence, owner guard, safe session lifecycle, demo passcode provisioning and local/test PostgreSQL baseline. Exclude sign-in UI, draft APIs and hosted provisioning.
- **Required reading.** [03-auth-and-security.md](spec/03-auth-and-security.md), [06-architecture.md](spec/06-architecture.md), [07-api-and-database.md](spec/07-api-and-database.md), [10-demo-and-deployment.md](spec/10-demo-and-deployment.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md).
- **Prerequisites, blockers, and setup.** Separate local and test PostgreSQL instances or databases required. Local/integration use synthetic test identities. Live Google needs operator-provided OAuth app/callback configuration. Judging needs separate credentials and HTTPS in T13.
- **Expected files and interfaces.** src/server/auth, auth route, auth/identity portions of Prisma schema and migrations, test DB fixtures and sanitized configuration documentation.
- **Integration contract.** Use server session owner ID, host-scoped cookies, same-origin write checking, private no-store responses, and sanitized logs. Planned config labels are AUTH_SECRET, AUTH_GOOGLE_ID, AUTH_GOOGLE_SECRET, APP_ORIGIN, DATABASE_URL, TEST_DATABASE_URL and a default-off DEMO_AUTH_ENABLED. Confirm actual library mapping in code. No credentials belong in Git.

**Implementation order**

1. Set up repeatable auth migrations and a synthetic identity fixture on a disposable DB.
2. Configure Google and deploy-gated demo providers, hashed and rate-limited access, and one reusable owner/session boundary.
3. Add isolation and configuration tests. Start confirming hosting, OAuth, and demo-phone availability while implementation continues. Keep live access checks under T13.

- **Acceptance criteria.** Test accounts authenticate and unauthenticated access is denied. Two concurrent sessions map to the same permitted judge identity. Deny invalid, disabled and throttled demo sign-ins. Automated identity bypass is unavailable in deployed modes. Fresh test migrations pass.
- **Verification.** npm run test:integration -- tests/integration/auth.test.ts; npm run typecheck; run documented disposable DB migrate and seed commands.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record local auth and isolation evidence separately from live Google and judging results, which remain open until T13.

### T04 — Enter the workspace through landing and sign-in

- **Layer and dependencies.** Frontend. T05.
- **Objective.** A user understands the product, signs in, and enters an accessible workspace.
- **Scope and exclusions.** Public landing, sign-in/onboarding and shared app shell, design tokens and controls used by those screens. Exclude auth provider internals, business features and offline reauthentication behavior.
- **Required reading.** [06-ui-design.md](spec/06-ui-design.md), [01-product-and-requirements.md](spec/01-product-and-requirements.md), [03-auth-and-security.md](spec/03-auth-and-security.md), [10-demo-and-deployment.md](spec/10-demo-and-deployment.md), and the [five UI reference images](#ui-reference-set).
- **Prerequisites, blockers, and setup.** T05 test sessions and demo capability available. Use local font and illustration assets. No new environment variables.
- **Expected files and interfaces.** Public app pages, app layout, shared UI primitives and theme styles; Playwright auth/landing fixtures.
- **Integration contract.** Use the T05 Auth.js interface and deployment capabilities. Keep provider-specific inputs and safe error feedback in the client. Respect the existing route and mobile navigation outline.

**Implementation order**

1. Review all five assets. Use the spec for graphite, grid, type, outline and limited glow.
2. Build landing and conditional Google or Demo sign-in with loading and failures. Show onboarding once after first login.
3. Carry the same visual tokens into desktop rail, mobile navigation, focus and reduced motion.

- **Acceptance criteria.** Public CTA leads to the appropriate sign-in. The judge walkthrough is accessible on the judging path. Keyboard can complete the flow. No overflow at 320 px and the shell remains usable across the design breakpoints.
- **Verification.** npm run test:e2e -- tests/e2e/entry.spec.ts; manually compare landing and shell at 1440, 1024, 768, 390 and 320 px.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record screenshots or manual notes, test results and the exercised provider mode.

### T07 — Store, sync, and resolve owned drafts

- **Layer and dependencies.** Backend. T03, T05.
- **Objective.** An owner can find and resume the latest authorized campaign on a second device without stale updates overwriting it.
- **Scope and exclusions.** Draft schema/migrations and synthetic fixtures, list/create/get/update/history/resolve endpoints, transaction, idempotency and 25-revision retention. Exclude browser sync engine, merge decisions, submit and delete endpoints.
- **Required reading.** [07-api-and-database.md](spec/07-api-and-database.md), [03-auth-and-security.md](spec/03-auth-and-security.md), [02-data-and-sync.md](spec/02-data-and-sync.md), [04-conflict-resolution.md](spec/04-conflict-resolution.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md).
- **Prerequisites, blockers, and setup.** T05 isolated test PostgreSQL and owner guard required. Use configured DATABASE_URL and TEST_DATABASE_URL as described there.
- **Expected files and interfaces.** Draft, DraftRevision, MutationReceipt, Submission and DeletedDraft model baseline. Src/server/drafts persistence and six draft API handlers. Integration fixtures.
- **Integration contract.** Use T03 request/response types. Implement GET/POST /api/drafts, GET/PATCH /api/drafts/:id, GET /api/drafts/:id/revisions and POST /api/drafts/:id/resolve. Resolve uses the same owner, mutation receipt and revision checks as PATCH against the selected base.

**Implementation order**

1. Migrate and seed owned and foreign synthetic drafts.
2. Implement owner-scoped reads and a common conditional transaction for create, PATCH and resolve with receipt replay and bounded history.
3. Cover stale, retried, concurrent and unauthorized writes, and publish representative fixtures for the browser tickets.

- **Acceptance criteria.** A03 server retrieval; A05 exact replay and different-body rejection; A06 one concurrent winner; A08 foreign routes return no content; A10 history keeps 25 including current. Stale writes return authorized current in 409, with no accidental last-writer-wins.
- **Verification.** npm run test:integration -- tests/integration/drafts.test.ts; npm run typecheck; run the documented clean test migration.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record actual PostgreSQL results and shared route fixtures. Client behavior stays in T08 and T09.

### T06 — Recover a campaign in the same browser

- **Layer and dependencies.** Frontend. T03, T04.
- **Objective.** A user can close and reopen the browser and pick up an incomplete campaign at the same step.
- **Scope and exclusions.** Three-step wizard, draft creation with client UUID, IndexedDB adapter, save/restore, active checklist, calculation and local Continue. Exclude wire sync, offline shell and submission writes.
- **Required reading.** [01-product-and-requirements.md](spec/01-product-and-requirements.md), [02-data-and-sync.md](spec/02-data-and-sync.md), [03-auth-and-security.md](spec/03-auth-and-security.md), [06-ui-design.md](spec/06-ui-design.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md), and the [five UI reference images](#ui-reference-set).
- **Prerequisites, blockers, and setup.** Signed-in synthetic profile, Chromium and persistent browser profile. No new config. IndexedDB or browser coordination failures must be visible.
- **Expected files and interfaces.** src/client/drafts local persistence and restoration, campaign wizard route and local Continue entry; IndexedDB and Chromium test fixtures.
- **Integration contract.** Use T03 validation/estimates and T05 account partition. Expose a small browser adapter for working and acknowledged snapshots, dirty state, local edit count and durable mutation records. Provide this to T08 without exposing IndexedDB details to components.

**Implementation order**

1. Render Brief, Checklist and Review with the shared controls. Allow incomplete navigation.
2. Persist on the spec cadence, flush app-controlled navigation, coordinate tabs with Web Locks and preserve simultaneous edits.
3. Restore view/selection and recompute estimate, show local commit status only after IDB success, and add a read-only or salvage path for unsupported state.

- **Acceptance criteria.** A01 same-profile refresh and restart restore all required fields and context. A02 storage failure retains visible input and offers retry. A12 invalid reference normalizes and unknown content is protected. A13 unrelated tab changes survive.
- **Verification.** npm run test:unit -- tests/unit/local-drafts.test.ts; npm run test:e2e -- tests/e2e/local-recovery.spec.ts.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record browser/profile and IndexedDB failure/restart results. Local recovery works before T08.

## Phase 3. Cross-device continuity and draft lifecycle

### T08 — Find and resume campaigns across devices or offline

- **Layer and dependencies.** Frontend. T06, T07.
- **Objective.** A user can continue on another device, keep working offline, and later sync without losing newer edits.
- **Scope and exclusions.** Dashboard Continue, Drafts and Recent, durable cloud queue, acknowledged state, public service worker shell, retry, polling and same-account session recovery. Exclude conflict choices and terminal actions.
- **Required reading.** [02-data-and-sync.md](spec/02-data-and-sync.md), [03-auth-and-security.md](spec/03-auth-and-security.md), [07-api-and-database.md](spec/07-api-and-database.md), [06-ui-design.md](spec/06-ui-design.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md), and the [five UI reference images](#ui-reference-set).
- **Prerequisites, blockers, and setup.** T06 IndexedDB and T07 real routes required for integration. Use two test browser contexts and local secure context or HTTPS. No new env beyond T05.
- **Expected files and interfaces.** src/client/drafts sync controller and narrow route adapter, dashboard/Drafts/Recent, service worker and offline shell. Browser integration fixtures.
- **Integration contract.** Use T07 list/create/get/PATCH contracts and T06 durable adapter. Reuse the frozen mutation ID across transient failures. Pass authorized 409 records to T09, 401 to same-account reauth, and terminal records to the recovery handler defined in T11 when available.

**Implementation order**

1. Render recency, search/status filters, accurate queued/cloud save status and local-first Continue.
2. Send serialized outbox mutations on save/start/reconnect, use capped retry and visibility/focus refresh, retain in-flight newer edits and handle account partitions.
3. Precache only safe shell assets, exercise warm offline reopen and first-visit unavailable messaging. Implement keep-working versus confirmed discard for sign-out.

- **Acceptance criteria.** A03 second browser restores server-confirmed context and cannot see queued local work; A04 offline restart/reconnect works; A05 late ack preserves local changes; A08/A09 session expiry retains local work and same-account reauth is required. No authenticated responses in worker caches.
- **Verification.** npm run test:unit -- tests/unit/draft-sync.test.ts; npm run test:e2e -- tests/e2e/sync-recovery.spec.ts.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record two-context, offline/cache and session results. A 409 preserves work and routes to pending review until T09 is available.

### T09 — Review competing campaign edits

- **Layer and dependencies.** Frontend. T08.
- **Objective.** A user can keep unrelated edits and deliberately choose between competing content or resume context changes.
- **Scope and exclusions.** Three-way merge and persisted conflict choices, list and detail screens, stale retry, mobile comparison. Exclude backend writes beyond calling the existing resolve API.
- **Required reading.** [04-conflict-resolution.md](spec/04-conflict-resolution.md), [02-data-and-sync.md](spec/02-data-and-sync.md), [07-api-and-database.md](spec/07-api-and-database.md), [06-ui-design.md](spec/06-ui-design.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md), and the [five UI reference images](#ui-reference-set).
- **Prerequisites, blockers, and setup.** T08 must expose base/local/remote records; T07 resolve contract and multi-context fixture available. No new configuration.
- **Expected files and interfaces.** src/client/drafts conflict reconciliation and /app/conflicts routes. Merge unit tests and Chromium comparison scenarios.
- **Integration contract.** Receive T08 stale records. Merge content, step and active item, excluding scroll-only differences. Submit selected snapshot with a new mutation ID and latest compared base through T07 resolve.

**Implementation order**

1. Implement pure per-field merge from base/local/remote with normalized view fallback.
2. Auto-save clean merge and persist review state before user navigation. Render accessible radio groups with mobile stacked comparisons.
3. On remote advance retain useful suggestions and require rereview. Verify accepted choices restore consistently.

- **Acceptance criteria.** A06 independent edits merge, A07 competing values survive reload and remote advance, A14 reviewable step and item choices label correctly and anchor-only differences skip review.
- **Verification.** npm run test:unit -- tests/unit/conflicts.test.ts; npm run test:e2e -- tests/e2e/conflict-review.spec.ts.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record results from real stale/retry routes and the narrow viewport comparison.

### T10 — Commit submissions and delete drafts safely

- **Layer and dependencies.** Backend. T07.
- **Objective.** A user can explicitly finalize a stable campaign or remove its retained content without stale clients undoing either action.
- **Scope and exclusions.** Submit and delete endpoints and immutable receipt or owner-scoped tombstone. Reuse existing draft transaction service. Exclude dialogs, recovery UI and automatic submission.
- **Required reading.** [01-product-and-requirements.md](spec/01-product-and-requirements.md), [07-api-and-database.md](spec/07-api-and-database.md), [03-auth-and-security.md](spec/03-auth-and-security.md), [02-data-and-sync.md](spec/02-data-and-sync.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md).
- **Prerequisites, blockers, and setup.** T07 conditional transaction/receipt and draft model verified. Use isolated PostgreSQL and test owner sessions from T05.
- **Expected files and interfaces.** Existing src/server/drafts service and submit/delete route handlers. Targeted DB integration tests.
- **Integration contract.** POST /api/drafts/:id/submit and DELETE /api/drafts/:id accept mutation ID and reviewed base revision only. Validate latest checkpoint for submit, permit incomplete checklist, and enforce owner/status/revision constraints. Preserve only the defined no-content delete record.

**Implementation order**

1. Implement explicit submit transaction and immutable receipt. Apply replay and stale/cross-account checks.
2. Implement confirmed-route deletion semantics, remove snapshots and content receipts atomically, and preserve owner marker plus non-content delete receipt.
3. Test race, retry, isolation and attempts by autosave to overwrite submitted or restore deleted data.

- **Acceptance criteria.** A08 terminal calls denied to other accounts, A10 deletion/retention/idempotency cases pass, and A11 valid submissions occur once and old autosaves cannot modify them. Terminal operations never run through the PATCH flow.
- **Verification.** npm run test:integration -- tests/integration/draft-terminal.test.ts; npm run typecheck.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record database race and durable replay outputs. Frontend confirmation is verified under T11.

### T11 — Finish, inspect, or remove a campaign

- **Layer and dependencies.** Frontend. T08, T10.
- **Objective.** Owners can confirm submission, read a receipt or past revision, and remove a campaign without silently losing pending work.
- **Scope and exclusions.** Review confirmation and incomplete-checklist warning, submitted receipt, history, Settings retention, deletion and pending edit copy/discard. Exclude terminal server writes beyond existing HTTP calls and server policy changes.
- **Required reading.** [01-product-and-requirements.md](spec/01-product-and-requirements.md), [07-api-and-database.md](spec/07-api-and-database.md), [02-data-and-sync.md](spec/02-data-and-sync.md), [03-auth-and-security.md](spec/03-auth-and-security.md), [06-ui-design.md](spec/06-ui-design.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md), and the [five UI reference images](#ui-reference-set).
- **Prerequisites, blockers, and setup.** T08 local/cloud status and T10 terminal endpoints available. For real-browser verification use a warmed draft, a second account and a network toggle. No new env.
- **Expected files and interfaces.** Wizard Review, submitted and history routes, settings and draft action menu. Src/client/drafts explicit submission/deletion intent flow.
- **Integration contract.** Use the T10 endpoints and T07 history/receipt responses. Bind submission to synchronized reviewed revision and keep explicit intent separate from autosave. Use T08 status and conflict presence to gate it. Ambiguous outcomes use same-ID lookup or retry per spec.

**Implementation order**

1. Render history and retention rules, account actions and responsive read-only receipt.
2. Add explicit online confirmation and count incomplete checklist items. Guard stale/unavailable actions and preserve draft inputs.
3. Wire deletion confirmation, ambiguous-result recovery, terminal read-only states and copy pending content to a new UUID or explicit discard.

- **Acceptance criteria.** A11 confirms only after online user action, incomplete checklist warns without blocking, dropped response still gives one receipt, and reconnect does not submit. A10 deletion clears content and unauthorised attempts are denied. A13 confirms mobile and keyboard behavior.
- **Verification.** npm run test:e2e -- tests/e2e/draft-lifecycle.spec.ts; manually check history, Settings, dialogs and receipt at desktop and phone widths.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record dialog and recovery test results, including stale review and ambiguous response evidence.

## Phase 4. Verify and release

### T12 — Verify the complete local release candidate

- **Layer and dependencies.** QA. T09, T11.
- **Objective.** A reproducible candidate proves the recovery workflow before the judging release.
- **Scope and exclusions.** Run existing suites, map results to A01–A15, exercise accessibility and document known limits. Exclude production provisioning and untracked fixes. Route defects to owning tickets.
- **Required reading.** [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md), [09-milestones.md](spec/09-milestones.md), [10-demo-and-deployment.md](spec/10-demo-and-deployment.md), [06-ui-design.md](spec/06-ui-design.md), [03-auth-and-security.md](spec/03-auth-and-security.md).
- **Prerequisites, blockers, and setup.** Verified feature tickets, clean isolated PostgreSQL, Chromium, synthetic identities and recorded release candidate. Hosted/physical checks remain T13. No production credentials.
- **Expected files and interfaces.** Acceptance results, reproducibility instructions and candidate reference. No application feature ownership.
- **Integration contract.** Use shared package scripts, database reset/seed instructions, and two-browser fixtures. Keep local proof separate from hosted/manual proof.

**Implementation order**

1. Run install, local/test migration and repeatable seeds from a clean checkout.
2. Run lint, types, build, Vitest, PostgreSQL integration and Playwright. Review keyboard, zoom, motion and route states.
3. Map evidence to acceptance IDs and reopen owning tickets for defects before advancing.

- **Acceptance criteria.** All applicable local A01–A14 checks pass with recorded command outcomes. A15 and physical/deployed scenarios explicitly remain pending for T13. Candidate can be built and tested by another session.
- **Verification.** npm ci; npm run lint; npm run typecheck; npm run build; npm run test:unit; npm run test:integration; npm run test:e2e.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record dated outputs or durable result paths, candidate revision and any checks requiring hosting or the actual phone.

### T13 — Deploy, rehearse, and hand off the judging demo

- **Layer and dependencies.** Release. T12.
- **Objective.** Judges can safely run the same-account laptop-to-phone demo and receive the final submission materials.
- **Scope and exclusions.** Isolated HTTPS judging deployment, synthetic data, regular OAuth verification, physical rehearsal and final private handoff. Exclude real user data, public credentials and feature work.
- **Required reading.** [10-demo-and-deployment.md](spec/10-demo-and-deployment.md), [03-auth-and-security.md](spec/03-auth-and-security.md), [09-milestones.md](spec/09-milestones.md), [08-testing-and-acceptance.md](spec/08-testing-and-acceptance.md), [06-ui-design.md](spec/06-ui-design.md).
- **Prerequisites, blockers, and setup.** Unresolved external prerequisites: authorized HTTPS hosting, separate judging PostgreSQL/secrets, live Google OAuth callback configuration, actual laptop/phone and browser, private judging channel and submission destination. Use configured deployment values from T05. Verify operator access before claiming release work ready.
- **Expected files and interfaces.** Deployment configuration and setup docs, seed instructions, private handoff and sanitized release evidence.
- **Integration contract.** One app and DB per environment, restricted demo access only on judging environment, same demo identity across both devices, separate test account and no test bypass.

**Implementation order**

1. Apply migrations and seed synthetic per-group demo identities. Verify HTTPS, regular Google sign-in and separation.
2. Rehearse full flow on assigned physical phone and laptop, including offline/reconnect, view conflict, second-account denial and explicit submission.
3. Meet Dec 5 stable-demo gate. By Dec 6 submit materials and share judge credentials privately through the authorized channel. Revoke restricted accounts after judging.

- **Acceptance criteria.** A15 and deployed/manual portions of A01–A15 pass. Record candidate, device/browser and actual rehearsal. Stable deployed/tested demo due December 5, 2026 IST. Final handoff and submission due December 6, 2026 IST.
- **Verification.** Run the deployed smoke and three-minute walkthrough in spec/10-demo-and-deployment.md; run npm run test:e2e against the candidate using approved synthetic credentials if configured.
- **Definition of done.** Meet the criteria, update [state.md](state.md), and record the check results. Record observed deployment, rehearsal and submission evidence separately. Disclose pending checks and never store credentials in state.md.
