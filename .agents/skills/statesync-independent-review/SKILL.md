---
name: statesync-independent-review
description: Coordinate StateSync implementation, independent verification, and ticket handoff. Use for StateSync implementation tickets, acceptance reviews, and decisions to mark a ticket Verified.
---

# StateSync independent review

## Before implementation

1. Read the repository-root `state.md` first. Then read `AGENTS.md`, the active ticket in `IMPLEMENTATION_PLAN.md`, and the ticket’s required specs. For frontend changes, inspect all five UI reference images and read the canonical visual design spec linked from the ledger. Reconcile the ledger with the actual checkout and confirm the ticket is Ready.
2. Claim the ticket in the shared ledger with the session, workspace, and intended file area. Delegate independent work when it has clear ownership and dependencies. Isolate parallel writers in separate Git worktrees, keep shared interfaces under one owner, and use separate dev ports, browser profiles, and test databases where needed. A coordinator updates the shared ledger from evidence rather than merging competing ledger edits.
3. Review the actual candidate, including relevant uncommitted and untracked files. A new worktree from an earlier commit omits them. Use an exact candidate revision or a verified snapshot of the relevant inputs. On an unborn branch, use separate orphan worktrees or isolated candidate copies as appropriate and record what was copied. Preserve the source checkout and exclude credentials, real user data, and generated output from review snapshots.

## Independently challenge the implementation

1. After implementation, spawn fresh review sub-agents who did not implement the work. Start them without the implementer’s chat context or conclusions. Give them the ticket, required specs, visual references when applicable, candidate identity and location, and safe setup. Ask one review track to build an acceptance and edge-case matrix and another to challenge design and implementation. Run tracks in parallel where safe. Assign one writer per fix area.
2. Map each in-scope acceptance criterion from the plan and relevant specs to a check and an actual outcome. Design tests that challenge normal behavior, boundaries, invalid or unexpected inputs, and failure and recovery paths. Select StateSync risks relevant to the ticket, such as storage failures, account mismatch, offline restart and retry, concurrency, stale revisions, duplicate writes, or confirmation and deletion safety.
3. Inspect affected code and interfaces for scope, architecture, coding conventions, and user-data protection. For frontend tickets, compare screenshots and interactions with the five references and the visual spec. Check responsive layout, keyboard focus, reduced motion, accessible semantics, and accurate state feedback where applicable. Use the project’s runtime workflow for affected Next.js behavior.
4. Run the complete relevant automated suites, including unit, integration, and end-to-end tests where available, and run required manual checks. Inspect real results independently. Record unavailable environments, missing coverage, skipped checks, and failures separately. A test run with no tests is not passing evidence. Use synthetic fixtures and isolated test resources.
5. Report actionable defects with a reproduction, expected and actual behavior, and affected criteria. Fix defects within the assigned scope in the owning worktree. Route out-of-scope issues to the coordinator. Rerun affected checks after fixes, integrate the changes, and independently verify the resulting candidate. If a reviewer authored a fix, a fresh reviewer who did not author it must verify the fix and may also verify the integrated candidate. An isolated result counts for the integrated candidate only if the tested inputs match it. Confirm that match with the revision or a file manifest with hashes. Rerun checks whose inputs changed.

## Evidence and status gate

For each criterion, record the command or manual check, actual result, and a file, screenshot, report, or log pointer. Label outcomes **Passed**, **Failed**, or **Unverified**. For each unverified check, name the missing prerequisite and next action. Capture reviewer session, tested revision or snapshot fingerprint, and relevant environment. Keep secrets and private draft data out of evidence.

Update `state.md` with the ticket status, review evidence, modified files, unresolved issues, and next action. Mark **Verified** only after the integrated candidate passes the required tests and an independent reviewer records **Passed** for every applicable acceptance criterion, including required manual checks. A **Failed** or **Unverified** applicable result keeps completed code **Implemented / unverified**. Explain what failed or what remains. If no fresh independent reviewer is available, leave completed code unverified. An implementer’s report alone cannot satisfy the gate.
