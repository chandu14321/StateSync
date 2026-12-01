# Product and requirements

## Campaign wizard

| Step | Behavior |
| --- | --- |
| 1. Brief | Campaign name (120 characters), objective (240), target audience (240), budget, and cost per lead are required for submission. Notes are optional (2,000 characters). Preserve unfinished budget and cost-per-lead inputs as strings up to 32 characters each. For submission, accept positive INR amounts up to ₹10,00,000 with at most two decimal places. Show the estimate when both inputs are valid. |
| 2. Checklist | Five stable IDs and labels. `creative` Draft creative, `audience` Confirm audience, `budget` Review budget, `tracking` Verify tracking, `approval` Request approval. Each has its own completed flag. Users can select an active item or move between items and see completion counts. |
| 3. Review | Show the brief, estimate, and checklist summary. Surface invalid fields and offer a return to the relevant step. |

Allow navigation between steps while the draft is incomplete. Persist the user’s place according to the [checkpoint contract](02-data-and-sync.md#checkpoint-v1).

Use INR (₹) as the MVP currency. Default to ₹500 per estimated lead and let users edit and sync the assumption on each draft. Label the result “Illustrative estimate. Actual advertising costs may vary.” Recalculate estimated leads as `floor(budgetPaise / costPerLeadPaise)` from the two saved inputs. Parse valid INR amounts into integer paise and format displayed amounts for INR.

Amount inputs use digits `0–9` and an optional decimal point followed by one or two digits. Enter a digit before the decimal point. Surrounding whitespace is accepted for parsing. Currency symbols and grouping separators belong to the display format. Drafts retain the original input text.
## Submission

Require explicit online confirmation to create an immutable in-app submission with no automatic expiry. Show how many checklist items remain and allow confirmation when the brief is valid. Saving, syncing, restoring, and resolving conflicts must never submit a draft. See the [submission write flow](07-api-and-database.md#submission-and-deletion).
