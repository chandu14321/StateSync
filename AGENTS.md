# StateSync coding agent instructions

**First read for every new implementation session:** [state.md](state.md). Check the current snapshot and ownership before starting work.

## Before implementing

1. After the ledger, read the active task in the [implementation plan](IMPLEMENTATION_PLAN.md) and the relevant specs and acceptance criteria. Use the [specification index](README.md#specification-reading-order) on the initial implementation pass. Inspect the current branch, worktree, and existing code before editing.
2. Claim a ready task in the ledger and coordinate shared files with other active sessions. Follow the product scope and [milestones](spec/09-milestones.md). Prioritize the laptop-to-phone resume, offline recovery and sync, conflict review, access control, and explicit submission. Start optional work only after core checks pass.

## Frontend design workflow

- Before implementing or revising frontend UI, read and apply Anthropic’s `frontend-design` skill. Use the installed `frontend-design` skill if your agent exposes it. Otherwise, read `C:\Users\gurra\.claude\skills\frontend-design\SKILL.md` directly. If the skill is unavailable in the current environment, record it in the handoff and continue from the project design requirements.
- Use [StateSync’s visual design system](spec/06-ui-design.md), the [five reference images](IMPLEMENTATION_PLAN.md#ui-reference-set), and the active ticket as the authority for project-specific choices. Follow their palette, type, components, and responsive and accessibility rules when the skill’s general guidance differs.
- Before coding, map the screen to the existing tokens and components. After coding, review screenshots where available at the ticket’s desktop and mobile widths, exercise relevant states, and record the results with the ticket’s verification evidence.

## Next.js runtime verification

- Use Vercel’s `next-dev-loop` after changing Next.js behavior with a running development app. Open the installed skill or read `C:\Users\gurra\.codex\skills\next-dev-loop\SKILL.md` directly. [Upstream skill](https://github.com/vercel/next.js/blob/canary/skills/next-dev-loop/SKILL.md)
- Preflight requires Next.js 16.3 or later with Turbopack, a running `next dev`, and `agent-browser` 0.31.1 or later. Follow the skill to check the affected route through `/_next/mcp` and a real browser. Record the route, observed behavior, and any errors in the ticket evidence. If preflight fails, record the missing prerequisite and leave the runtime check unverified.
- For a fresh workstation, install the browser CLI with `npm install -g agent-browser`, then provision its browser with `agent-browser install`. Use `agent-browser --version` to check the CLI and use the development URL printed by `npm run dev`.
- Keep the ticket’s automated acceptance checks in place. Use `frontend-design` for UI implementation and review, and `next-dev-loop` to verify the running app.

## During implementation

- Use the documented module boundaries. Follow the checkpoint, sync, API, and conflict contracts when changing a feature that uses them.
- Protect user data. Enforce account ownership on the server, preserve unacknowledged local edits, honor explicit submission and deletion, keep credentials and draft content out of logs, and keep judging data isolated. Follow the [security spec](spec/03-auth-and-security.md).
- Update the owning specification and affected acceptance checks in the same change whenever an implementation decision changes behavior. Use cross-links for requirements owned by another spec.
- Update [state.md](state.md) after completing a task, making a significant decision, encountering a blocker, changing the plan, or handing off unfinished work. Record evidence and the next actionable step. Keep dependencies in the plan and verified progress in the ledger.

## Before marking work done

- Follow the [acceptance criteria](spec/08-testing-and-acceptance.md). Run the relevant automated tests after each milestone, including PostgreSQL concurrency checks and Playwright recovery scenarios where affected. Complete the required physical-phone checks for demo readiness.
- Report what ran, what passed, and what remains unverified. Use the [demo and deployment spec](spec/10-demo-and-deployment.md) for the judging handoff.
