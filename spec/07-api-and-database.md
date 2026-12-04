# API and database

## Data model

Store the authenticated user, owner-scoped `Draft`, `DraftRevision` snapshots, one `Submission` per draft, `MutationReceipt`, and an owner-scoped `DeletedDraft` marker. Maintain a unique `(draftId, revision)` for revisions and `(ownerId, mutationId)` for receipts. Draft stores title, checkpoint, status, current revision, and timestamps. Receipt stores operation, request fingerprint, and original successful outcome independently of revision pruning. Retain receipts while the draft exists and remove them with its content on deletion, retaining the delete receipt without draft contents.

The initial Prisma migration adds Auth.js users and provider accounts, adapter tables, and the demo credential and attempt tables. Later migrations add drafts and their related records. See the [server authentication interface](03-auth-and-security.md#server-authentication-interface).

## Routes

| Route | Contract |
| --- | --- |
| `GET /api/drafts` | Return owned summaries, including revision, status, step, checklist count, and server update time. |
| `POST /api/drafts` | Create from revision `0`, assigning revision `1`, and return the acknowledged checkpoint. |
| `GET /api/drafts/:id` | Return status and latest authorized checkpoint. For a submission include receipt metadata. |
| `PATCH /api/drafts/:id` | Apply a checkpoint mutation and return the acknowledged checkpoint. |
| `POST /api/drafts/:id/resolve` | Apply a resolved snapshot using the same write contract. |
| `GET /api/drafts/:id/revisions` | Return the retained snapshots including the current revision, newest first with no duplicates or snapshots from other drafts. |
| `POST /api/drafts/:id/submit` | Commit an immutable record of the validated current checkpoint and return its receipt. Incomplete checklist items are permitted. |
| `DELETE /api/drafts/:id` | Delete owned draft, revisions, submission, and content receipts. Preserve an owner-scoped no-content marker and the no-content deletion receipt. |

## Request and response contract

Writes carry `mutationId`, `baseRevision`, and a snapshot for create, update, or resolve. Submit and delete carry only the write identifiers. Unknown and foreign IDs both return `404`. Return `410 DRAFT_DELETED` only to the deleted draft’s owner, using the marker. Never reuse a deleted draft ID. Another account cannot access the marker.

Errors use `{ code, message, current? }`. Return `409 STALE_REVISION` with the owner’s current checkpoint for stale writes, `409 DRAFT_SUBMITTED` for editor writes to submitted drafts, `401` for an expired session, and `422` for invalid input.

Apply the [authentication and security requirements](03-auth-and-security.md#api-and-private-data) to every route. The browser sync adapter sends its expected owner in `X-StateSync-Owner`. When supplied, the server compares it against the owner verified from the session cookie and returns a no-store 401 on mismatch before reading or writing any drafts. This prevents queued work from being sent with another account’s cookies during a tab switch.

### Shared payloads

The shared schemas and inferred payload types live in [the draft API module](../src/domain/draft-api.ts). Route parameters carry the draft ID on item routes. Create, update, and resolve bodies contain `mutationId`, `baseRevision`, and `checkpoint`. In outgoing checkpoints, `revision` and `baseRevision` both match the acknowledged base in the envelope. For create, all three revisions are `0`. For other writes, the base is a positive server revision. Submit and delete carry `mutationId` and `baseRevision` only.

| Operation | Successful JSON shape |
| --- | --- |
| List | `{ drafts: DraftSummary[] }`, with `draftId`, `title`, `revision`, `status`, `step`, `completedCount`, and `updatedAt` on each summary. |
| Create, update, resolve | `{ checkpoint: Checkpoint }` with the acknowledged snapshot, whose base records the prior revision. |
| Get | `{ status: "draft", checkpoint }` or `{ status: "submitted", checkpoint, receipt }` with a submission-valid checkpoint and its matching receipt. |
| Revisions | `{ revisions: Checkpoint[] }`, including the current revision, newest first with no duplicates or snapshots from other drafts. |
| Submit | `{ receipt }`, with `submissionId`, `draftId`, `revision`, and `submittedAt`. |
| Delete | `{ draftId, deletedAt }`. |

For example, a submit confirmation bound to revision 3 sends the following body.

```json
{
  "mutationId": "bb42ef4d-66d4-4953-beca-25242cc8396c",
  "baseRevision": 3
}
```

A successful submit can return this receipt.

```json
{
  "receipt": {
    "submissionId": "7f8c6c07-0c3c-4ae6-ad76-3fb06a1e4807",
    "draftId": "de0500df-e62c-4a8f-b401-78007b0ba219",
    "revision": 4,
    "submittedAt": "2026-12-01T12:00:00.000Z"
  }
}
```

An unknown or foreign draft can return HTTP 404 with `{"code":"NOT_FOUND","message":"Draft not found."}`. Only `STALE_REVISION` includes the current acknowledged checkpoint in `current`.
All draft routes return no-store responses. Create returns HTTP 201, including an exact replay of a create receipt. Other successful requests return HTTP 200. A different mutation targeting an existing owned draft on create returns `409 DRAFT_EXISTS`. Item-route writes require the checkpoint's draft ID to match the URL. Draft writes accept JSON bodies up to 32 KiB. Malformed checkpoints, invalid UTF-8, and brief text PostgreSQL cannot represent (NUL or unpaired surrogates) return `422 INVALID_INPUT`. Oversized bodies return `413 REQUEST_TOO_LARGE`.

A receipt stores a SHA-256 fingerprint of the validated JSON with object keys in canonical order. Property reordering is equivalent. Changed field values or a different operation or draft with the same owner and mutation ID are rejected. Acknowledgments use the server's version and clock. The original acknowledgment remains replayable after its history entry is pruned.

## Transactions and retention

Use one transaction per write. Check ownership and existing receipts, atomically compare the expected draft revision and status, write the next revision and any submission, and record the outcome. Delete performs the same conditional check and deletes the draft and retained content atomically. Handle racing unique receipts or conditional writes by re-reading after rollback and returning the winner’s receipt or the current state. A repeated ID with the same operation and request returns the original successful outcome when the account still owns the record or holds the deletion marker for a delete retry. Reusing the ID with a different body returns `409 MUTATION_ID_REUSED`.

Draft writes use PostgreSQL serializable transactions and retry conflicts and racing unique inserts in a new transaction. The owner-scoped deletion marker permanently reserves a deleted draft ID. Listing sorts by server update time descending, with draft ID as a deterministic tie-breaker.

Keep the latest 25 server revisions per draft, including the current revision. Prune older history in the write transaction and retain mutation receipts independently. Explain the retention limit in Settings and History.

## Submission and deletion

The submit route validates the acknowledged checkpoint at the confirmed base revision. A valid submit creates the next revision, marks the draft submitted, and saves the immutable snapshot and receipt in the same transaction. A confirmed submit may include incomplete checklist items. An invalid current brief returns 422. A new submit intent against a submitted draft returns `409 DRAFT_SUBMITTED`; an exact replay returns the original receipt.

Delete requires the current revision of an owned draft or submission. The transaction hard-deletes the draft, its revisions, its submission, and all prior receipts for that draft. It retains only the owner-scoped deletion marker and the specific delete receipt. That receipt contains identifiers, a fingerprint of the confirmed request identifiers, and the deletion timestamp. The owner's exact delete retry returns HTTP 200 with the same metadata. For an owned deletion marker, DELETE checks the owner's mutation ID before returning `410 DRAFT_DELETED`. Reuse with a different target, operation, or request returns `409 MUTATION_ID_REUSED`. A new delete ID and other owner calls to the deleted draft return `410 DRAFT_DELETED`. Another account receives `404 NOT_FOUND` before any receipt lookup.

Before opening submit confirmation, await local persistence, drain the draft queue, and require a synchronized current checkpoint with no unresolved conflict. Bind confirmation to the reviewed revision. If another edit has appeared locally, return to review. Use a durable submit intent created only by the confirmation action. An ambiguous outcome can be resolved by reading the current server state or explicitly retrying with the same mutation ID. Block further local editing while the confirmed intent is unresolved. On a known stale or validation failure, return the user to review and require a new confirmation. Keep submit intent separate from autosave and reconnect processing.

Allow confirmed online hard deletion of a draft and any associated submission. A delete with an ambiguous outcome is reconciled using its original ID or a fresh server read before clearing local state.
