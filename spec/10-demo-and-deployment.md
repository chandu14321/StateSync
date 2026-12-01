# Demo and deployment

## Deployment deliverables

Ship source, migrations, `.env.example` with placeholders, setup and HTTPS deployment instructions, API documentation, test commands, seed instructions, and known limitations. Use one web service and one PostgreSQL database per environment. Follow [judging isolation](03-auth-and-security.md#identity-and-judging-isolation) and the [delivery gates](09-milestones.md#delivery-gates). Test the public Google flow and rehearse the physical-device handoff using the restricted sign-in available to judges.

## Judge access handoff

1. Open the same judging URL on the laptop and phone. On each, choose **Demo sign-in** and enter the same privately supplied account identifier and passcode. A personal Google account is unnecessary.
2. On the laptop, open the seeded campaign, make a change, and wait for **Synced to your account**. On the phone, open **Continue** on that draft. If it was already open, use Refresh.
3. For the offline check, open the draft on the device first while connected. Follow the demo steps below. Use a different demo account in a separate browser profile for the access-control check.

In the private handoff, include the deployed URL, credentials, access window, and these instructions.

## Three-minute demo

Prepare the HTTPS judging deployment, the same demo account on both devices, and a separate demo account. Prime the offline shell on the laptop. Open a seeded synthetic draft on the primary account and keep the separate account signed in on a different browser profile.

| Time | Action and proof |
| --- | --- |
| 0:00–0:45 | On the laptop, complete the brief, enter a ₹3,000 budget and change cost per lead from ₹500 to ₹750. Mark three checklist items, select an active item, and wait for `Synced to your account`. Open Continue on the phone and show the same Step 2, active item, progress, and four illustrative leads. |
| 0:45–1:25 | Disconnect the laptop, change the campaign notes, and reload to show local recovery. Refresh the phone to show its previous acknowledged version. Reconnect the laptop and refresh the phone after acknowledgment to show the new notes. |
| 1:25–2:25 | Put the laptop offline again. Change the same field on both devices, save the phone’s edit first, and reconnect the laptop. Show the two values, choose one, sync, and verify the outcome on both devices. |
| 2:25–3:00 | Use the separate account to open the draft URL and show it is unavailable. On the owner’s device open Review, show the incomplete-checklist warning, confirm Submit, and show the receipt. |
