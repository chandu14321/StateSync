# Data and synchronization

## Checkpoint v1

Use a shared versioned Zod schema at storage and API boundaries. Draft validation permits unfinished values. Submission validation adds the product rules. Treat checkpoints as snapshots.

| Field | Meaning |
| --- | --- |
| `schemaVersion` | Literal `1`. |
| `draftId` | UUID generated on the client, stable across devices. |
| `revision` | Latest acknowledged server revision represented by this snapshot. Server snapshots use their own revision. A new local draft uses `0`. The server assigns revision numbers. |
| `baseRevision` | Revision from which the write was derived. A local mutation uses its acknowledged revision or `0` for create. A committed snapshot records the prior revision. |
| `updatedAt` | ISO timestamp. Local saves use local time and server revisions use server time. Timestamps are display metadata. |
| `data` | `brief` contains strings `name`, `objective`, `audience`, `notes`, `budgetInput`, and `costPerLeadInput`. `checklist` maps each fixed item ID to a boolean. See the [estimate rules](01-product-and-requirements.md#campaign-wizard). |
| `view` | `step` is `1`, `2`, or `3`. `activeItemId` and optional `scrollAnchorId` are checklist IDs. Sanitize references on restore. |

Keep `mutationId` (UUID), operation kind, and the frozen request body in the queue envelope. Validate unknown checkpoint versions and quarantine the raw data so it remains recoverable. Open the last supported copy read-only if available and show a recovery message. Invalid UI references may be safely normalized. Never replace unreadable draft content with an empty draft.

On restore, validate the v1 content and metadata independently of the saved view. Keep valid view fields, fall back to Step 1 and the first checklist item for invalid or missing selections, and omit an invalid scroll anchor. Unsupported versions and invalid v1 content return the original raw value for quarantine. Outbound snapshots use the canonical view schema.
## Browser persistence and offline shell

- Namespace IndexedDB by authenticated account and draft. Store the working snapshot, acknowledged base snapshot, one frozen outbound mutation, a local edit counter, and any conflict record. Derive the next outgoing mutation from the working snapshot and base. Together the frozen request and working snapshot form a durable, coalescing queue.
- Save after 300 ms idle during text edits, with a 1-second maximum delay during continuous input. Save discrete actions such as step or checklist changes immediately. Flush and await outstanding local writes before app-controlled navigation. Browser termination can lose edits still in the save window. Show local success only after the IndexedDB transaction commits.
- Commit working content and its dirty state together. Freeze the outgoing request in IndexedDB before sending. Process at most one write at a time per draft per browser profile. Serialize same-draft writes across tabs with Web Locks and apply each tab’s field changes against the current local working snapshot to preserve unrelated edits. Refresh open tabs after a local commit without replacing their unsaved input. If safe browser coordination is unavailable, open the cached copy read-only with a supported-browser message.
- Cache a dedicated account-neutral offline app shell and its static assets using a service worker. Use it as a navigation fallback for visited and locally known drafts on subsequent launches. Read private data from IndexedDB. Exclude authenticated HTML, API responses, and auth routes from service worker caches. Show an unavailable message if the shell or the draft was never provisioned locally.

When an IndexedDB write fails, keep the in-memory edits visible and offer retry. See [account isolation](03-auth-and-security.md#browser-data-and-session-expiry) for local partition rules.

## Restore and sync loop

1. Open from the latest local copy and refresh from the server when reachable. If there are no local changes, adopt the acknowledged server checkpoint and its view. Never replace dirty local content with a fetch response.
2. Send the frozen outbox request upon save, startup, reconnect, or manual Retry. Use capped backoff with jitter on timeouts, `429`, and `5xx`. Refresh an open draft on focus and every 15 seconds while online.
3. Update the acknowledged base and remove the outgoing mutation in one IndexedDB transaction after success. Compare the sent local edit counter with the current counter so edits made while a request was in flight survive. If newer edits exist, queue them against the new acknowledged revision. An idempotent receipt may precede a later remote revision. Never roll the local acknowledged base backward.
4. On `409 STALE_REVISION`, retain the local working snapshot, frozen request, and authorized server checkpoint. Apply a clean [three-way merge](04-conflict-resolution.md) and queue an idempotent resolution against the compared server revision. When choices are required, the editor links to pending review. The review stays in the owner's local partition and is available from the warmed offline shell. For a `401`, follow [session recovery](03-auth-and-security.md#browser-data-and-session-expiry).

Restore a valid wizard step and active checklist item from the selected checkpoint. If a reference is invalid, use Step 1 or the first checklist item as appropriate. On Step 2, scroll the active item into view.

## Terminal draft states

On a terminal deleted or submitted response, stop sending writes for the original draft. For unacknowledged edits, keep a local recovery copy and offer `Copy to new draft` or `Discard local changes`. If there are no pending edits, remove deleted drafts from the browser. Display submitted drafts read-only. A newly copied draft gets a fresh UUID and starts at revision `0`.
