# Conflict resolution

## Three-way merge

On `409 STALE_REVISION`, use the last shared snapshot as base, the latest working snapshot as local, and the authorized response snapshot as remote. Apply the three-way rule independently to each brief field (including cost per lead), each checklist flag, the step, and the active checklist item. If one side changed, take that change. If both changed to the same value, take it. If both changed to different valid values, retain both and require a choice for that field. A binary checklist flag cannot diverge when both sides changed it from the same base. An invalid step or item reference cannot create a review choice. Use the valid value if one exists, otherwise default to Step 1 or the first checklist item. Treat scroll anchors as presentation hints and reset the Step 2 anchor to the resolved active item. Scroll-only differences require no review. Content values are valid under the draft checkpoint schema, so an unfinished brief value can still require review.

## Review and retry

Persist the base, local and remote values, and the chosen fields while reviewing. Pause background writes for that draft until the review is saved. If merge is clean, apply it automatically and send it with a new ID against the remote revision. If review is required, send the resolved snapshot to the [resolve endpoint](07-api-and-database.md#routes) with a new mutation ID and the revision shown in the comparison. Review again if the remote advanced. Preserve the previous selections as suggestions where still valid.

Compare local and server values with one choice per conflicting field, wizard step, or active checklist selection. Use step and item labels, show the resulting resume context, and let the user save it. Stack values with clear labels on mobile.

Open pending comparisons from `/app/conflicts` or `/app/drafts/:id/conflict`. A warmed offline workspace can reopen a stored comparison and persist choices. Saving a new resolution requires a connection and the same account. Once confirmed, freeze the resolution in the durable outbox. Retry the exact request after an ambiguous response. A known stale response opens the updated comparison and requires confirmation against the new revision, even if the updated merge is clean. Compatible prior choices appear as suggestions and require selection again.
