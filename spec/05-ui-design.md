# StateSync visual design system

This file governs visual implementation. Its dark palette supersedes the light-theme sentence in the [earlier UI outline](05-ui-design.md). Use [product requirements](01-product-and-requirements.md), [data and sync](02-data-and-sync.md), and [conflict resolution](04-conflict-resolution.md) for behavior. All token values, typography choices, breakpoints, semantic colors, and motion timings below are StateSync implementation decisions. The JPEGs establish the visual direction.

## 1. Design language and reference evidence

Build a dark, editorial interface with near-black framing, large warm-white type, and tightly aligned modules. Use neutral panels for routine work. Reserve the violet edge light and abstract mesh for moments that explain or celebrate recovery. Make the campaign, saved state, and next action the clearest elements in each view.

| Reference in `ui,ux inspo/` | Observed patterns | StateSync adaptation |
| --- | --- | --- |
| `0971347c1306a759113f4aa214aa388f.jpg` | One tall card beside two shorter cards, circular metallic icon plates, soft top lighting, and intense violet/blue/cyan along the lower edges. Small arrow links and generous internal padding. | Use a prominent Continue card beside quieter supporting content. Borrow the lower-edge light and a single icon plate. Omit automation and integration copy. |
| `0af8af79c72d0a1920ffb2ad1f7b805c.jpg` | Large broad sans headline across an outlined column grid. Below it, a compact bento of dark panels, gray wireframes, a lavender light wash, and one warm gradient accent. | Use the headline/grid relationship on the landing page and the measured panel gutters throughout. Treat the yellow/orange sweep as reference-specific. |
| `357cda4a856bd54590b25432477deb98.jpg` | Dramatically condensed white type, narrow control bars, overlapping mesh volumes, cool mint-to-violet transitions, and a translucent label. | Borrow the layered mesh and the contrast between large headings and compact controls. Keep type legible and controls solid. Omit oversized overlapping display lettering and fictional labels. |
| `3781c0c5951ac8e4dd794c9116acad70.jpg` | Thin-lined enclosure, a two-line white hero, modular navigation cells, a diagonal violet/pink sweep, and a row of tightly spaced modules. | Use a two-line landing headline, a framed work preview, and a consistent indigo selection treatment across navigation. Keep luminous artwork away from text. |
| `eed3165aa3a27c8cd2fc0d961f4d3227.jpg` | Oversized white type on a faint grid, closely packed rounded tiles, subtle gradients in panels, and a multicolor wireframe and orb. | Repeat shared panel geometry and use one contained mesh accent. Skip rainbow lettering, decorative fake metrics, and the reference’s cloud and API motifs. |

The common foundation is graphite, strong white-on-dark hierarchy, thin panel outlines, tight modular gaps, and localized chromatic light. Iridescent orbs, extreme type compression, translucent overlays, and dense simulated widgets are isolated treatments. Use the underlying composition and materials to create an original StateSync interface.

## 2. Color tokens

Use CSS custom properties or equivalent theme variables. The base near-blacks and soft whites are normalized from visual inspection and coarse pixel sampling of all five JPEGs. The remaining HEX values are chosen for consistent production use.

| Token | HEX | Use |
| --- | --- | --- |
| `canvas` / `rail` | `#0D0D10` / `#111116` | Page background / sidebar and header |
| `surface` / `raised` / `hover` | `#17171D` / `#202128` / `#292A34` | Standard panel / overlay or secondary control / interactive hover |
| `text` / `muted` / `quiet` | `#F5F3F8` / `#C0BDCB` / `#A6A3B3` | Heading or body / secondary copy / metadata and hints |
| `border` / `control-border` | `#30313B` / `#757887` | Dividers and panel frames / control boundaries |
| `primary` / `primary-hover` / `primary-pressed` | `#AA98FF` / `#B9AAFF` / `#9781F5` | Filled primary actions |
| `on-primary` / `selected` | `#100E18` / `#29233E` | Text on primary fills / selected control backgrounds |
| `secondary` / `secondary-hover` | `#202128` / `#292A34` | Outlined secondary actions with `text` |
| `link` / `focus` | `#C4B5FF` / `#C6BBFF` | Inline links and selected labels / focus ring |
| `glow-violet` / `glow-blue` / `glow-cyan` | `#6044E8` / `#5268FA` / `#71D9F9` | Decorative light and artwork only |
| `success` / `success-bg` | `#91DEC0` / `#152820` | Synced, completed, receipt confirmation |
| `warning` / `warning-bg` | `#FFD38A` / `#2D2318` | Offline queue, review needed, incomplete checklist |
| `danger` / `danger-bg` | `#FF9DAF` / `#321E27` | Validation, failed write, destructive confirmation |
| `info` / `info-bg` | `#AABEFF` / `#1C2440` | In progress, local-only information, sign-in required |

Use a semantic icon and text with each status. Semantic colors can appear on a tinted background or on the standard panel. Use `danger` on `danger-bg` with a `danger` border for destructive buttons. Give inline links an underline. Use `quiet` on `raised` for disabled controls and pair a blocked primary action with an adjacent reason.

## 3. Typography

Use a two-family pairing. **Archivo Black** is the default for Might-style oversized editorial headlines, including long marketing headlines. **Inter Variable** handles app titles, body copy, controls, status, and numerals. Use the display stack `"Archivo Black", "Inter Variable", system-ui, sans-serif` and the UI stack `"Inter Variable", system-ui, sans-serif`. A licensed Might webfont can take the display role if the supplied face fits readable wrapping and the intended case. Self-host WOFF2 with `font-display: swap`. Check line breaks and descender clearance with both the loaded font and the fallback. [Archivo Black specimen and license](https://www.omnibus-type.com/fonts/archivo-black/)

| Role | Size / line height | Weight | Tracking |
| --- | --- | --- | --- |
| Landing display | Fluid 56–112 px on larger screens, 40–56 px through 620 px / 1.04–1.12 | Archivo Black 400 | Start at −0.04em and tune for the actual face |
| App page title | 36/40 px desktop, 28/34 px mobile | 600 | −0.035em |
| Panel title | 24/30 px | 600 | −0.025em |
| Section title | 18/24 px | 600 | −0.015em |
| Body | 15/23 px | 400 | 0 |
| Labels and actions | 14/20 px | 500 / 600 | 0 |
| Caption, time, status | 12/16 px | 500 | 0.01em |
| Estimate value | 32/38 px | 600 | −0.035em |

Use sentence case, one H1 per page, and tabular numerals for counts, INR amounts, and timestamps. Use 16/24 px field text on narrow screens. Keep paragraphs to about 62 characters per line. Use full text with wrapping for draft names and compared values.

## 4. Layout and spacing

- Use a 4 px base with spacing tokens **4, 8, 12, 16, 20, 24, 32, 40, 48, 64**. Panel padding is 24 px desktop and 16 px narrow. Use 16 px between bento modules and 12 px between compact related controls. Align headings, rows, and actions to panel edges.
- **≥1024 px:** 232 px sidebar, 60 px header, 32 px content inset, and a 1200 px maximum content width centered in the work area. Use 12 equal columns and 16 px gutters. Dashboard uses 8+4 columns. Editor uses 8+4 for form and summary, with form content capped at 720 px. Resolver uses equal columns within each comparison group.
- **768–1023 px:** replace the sidebar with a top-bar menu, use 24 px content insets and an eight-column grid with 16 px gutters. Give editor and dashboard modules full width. Keep side-by-side comparisons where each value panel can use at least 280 px.
- **<768 px:** four-column grid, 12 px gutters, 16 px page insets. Default to full-width panels. Put the local value first in stacked comparisons. Place wizard actions in a sticky footer with safe-area padding and matching content scroll padding. Keep the sync text visible in the wizard heading when header space is limited.
- Public pages use the same breakpoints with a centered 1200 px frame and 64/48/32 px vertical section spacing from wide to narrow. Sign-in caps the form at 416 px. Add wrap points so 320 px viewports and 200% zoom retain a single readable flow.

## 5. Components

### Component lookup order

1. For each new or revised SaaS application component, search the Untitled UI catalog first by role and required states, starting with the shortlist below. Check the repository for an existing StateSync implementation or adapter to reuse.
2. Use a listed component when it fits. Adapt its variants, tokens, spacing, and copy to the StateSync layout. Keep the primitive’s keyboard, touch, focus, and accessible naming behavior. Keep app routes, form values, validation, and sync state connected to the owning feature.
3. Build from the design principles and native semantics when the list and catalogs have no fit. In the ticket handoff, record which source or local component was used, or why custom code fit better. Review the actual use at the ticket’s supported widths and in relevant interaction states.

| Search first | StateSync use |
| --- | --- |
| [Untitled UI Dropdown](https://pkg.untitledui.com/react/components/dropdowns) | Account and draft action menus. Use its React Aria context menu and submenu patterns where relevant. Provide a visible trigger that also works on touch. |
| [Untitled UI FeaturedIcon](https://pkg.untitledui.com/react/components/featured-icons) | A recovery, confirmation, or empty-state icon plate. Evaluate light, gradient, dark, modern, modern-neue, and outline variants against StateSync tokens. |
| [Untitled UI Illustration](https://www.untitledui.com/react/components) | Use the `cloud` variant when it clarifies an empty or informational recovery state. Keep actual connection and persistence status in text. |
| [Untitled UI Input](https://pkg.untitledui.com/react/components/inputs) | Sign-in and campaign fields, using persistent labels, connected hints and errors, and optional help tooltips. |
| [Untitled UI ProgressBar and progress circles](https://www.untitledui.com/react/components/progress-indicators) | Use a labeled bar for checklist completion. Use a circle when space calls for it and the count remains legible. Drive displayed values from the actual checklist or a clearly labeled example. |
| [Untitled UI SocialButton](https://www.untitledui.com/react/components/social-buttons) | Style the existing Google sign-in action. Use the configured provider and preserve pending and error feedback. Install with `npx untitledui@latest add social-button`. |
| [Untitled UI ButtonUtility](https://www.untitledui.com/react/components/utility-buttons) | Use for compact icon actions with an accessible name, visible focus, and a 44 px target. Install with `npx untitledui@latest add button-utility`. |
| [Untitled UI PinInput](https://pkg.untitledui.com/react/components/verification-code-inputs) | Use when a flow calls for a fixed-length verification code. The judging passcode accepts general text and uses a password field. Install with `npx untitledui@latest add pin-input`. |
| [Aceternity UI Liquid Glass](https://ui.aceternity.com/components/liquid-glass) | Optional accent for a public landing or product demonstration. Keep text on readable surfaces, respect reduced motion, and verify the frosted fallback. Use the supplied component as the reference and adapt its placement to StateSync. |

Search the full [Untitled UI catalog](https://www.untitledui.com/react/components) for application primitives and the [Aceternity catalog](https://ui.aceternity.com/explore) for public presentation components. Review any registry additions and their dependencies before applying changes to shared project files.

### React Bits alternatives

Use these JavaScript and CSS variants when their interaction fits the screen. Search Untitled UI first for application controls, then consider these React Bits options before building a custom component.

Use the **shadcn MCP server** from the StateSync project root to browse and search the public `@react-bits` registry and inspect matching components, examples, dependencies, and install instructions before adoption. The registry is defined in [components.json](../components.json). If MCP is unavailable, use the React Bits catalog or the registry commands below. [React Bits MCP setup](https://reactbits.dev/get-started/mcp)

| Component | StateSync use | Registry command |
| --- | --- | --- |
| Stepper | Campaign wizard navigation. Use Brief, Checklist, and Review. Drive the active step from the saved checkpoint, retain validation and keyboard navigation, and keep submission a separate explicit action. | `npx shadcn@latest add @react-bits/Stepper-JS-CSS` |
| Folder | A visual grouping for real campaign drafts or clearly labeled example content. Keep draft names and actions available on touch and by keyboard. | `npx shadcn@latest add @react-bits/Folder-JS-CSS` |
| PillNav | A short set of top-level links. Use actual route destinations and indicate the current page. Keep links readable at narrow widths. | `npx shadcn@latest add @react-bits/PillNav-JS-CSS` |
| CardNav | Grouped navigation when route descriptions help users choose a destination. Preserve link semantics, keyboard access, and focus when the menu closes. | `npx shadcn@latest add @react-bits/CardNav-JS-CSS` |

The supplied Stepper and CardNav variants list `@hugeicons/react` and `@hugeicons/core-free-icons` as dependencies. Review dependency and registry changes at adoption. Apply the StateSync tokens and reduced-motion rules to each adopted component.


### StateSync component requirements

| Component | Specification |
| --- | --- |
| Buttons and links | Primary filled, secondary with a 1 px control border, quiet text/icon, and destructive variants. Button height 44 px, horizontal padding 16 px, radius 10 px, icon 16 px and gap 8 px. Use one filled primary action per action group. Hover changes fill or outline and press uses the pressed color. Pending keeps width stable and displays spinner plus action label. |
| Cards and rows | Standard panel uses `surface`, 1 px `border`, 16 px radius, and aligned title, body, and actions. Interactive rows use `hover` and a focus ring. Static panels keep their baseline treatment on hover. Continue uses the accent panel variant. Draft rows show title, step, completion, status, and last local save or sync time. Use **Untitled campaign** for blank names. |
| Inputs and forms | Text fields, search, and selects are 44 px high with `rail`, 1 px `control-border`, radius 10 px, and 12 px horizontal padding. Textareas start at 112 px. Put the visible label 8 px above, hint or error 6 px below, and keep 16 px between field groups. Reserve a fixed ₹ prefix space for both price inputs. Use `aria-invalid` and link errors by ID. Retain entered text while validation runs. |
| Sidebar and header | Desktop order is Overview, My Drafts, Recent, Conflicts, Settings. Use 44 px navigation rows, 12 px inset, 8 px radius, 18 px icons, and a 2 px primary indicator plus selected fill for the active route. Mark it with `aria-current`. Header shows page context, connection, and account menu. On smaller screens open the same labeled navigation from a top-bar menu. |
| Tabs, filters, and stepper | Use an outlined segmented control for All / Draft / Submitted with `selected` fill and visible text. Use real tabs only when switching in-page panels. Wizard steps are ordered and labeled Brief, Checklist, Review, with `aria-current="step"` and a numbered indicator. Keep all step labels visible on mobile. |
| Checklist and comparisons | Rows are at least 56 px high, with separate focusable controls for completion and active selection. The selected row uses `selected` and a visible outline. Compare values with a radio group per field, including step or active-item conflicts. Show saved selections by icon, outline, and text. Wrap multiline content and show **Empty** for a blank value. |
| Status, banners, and progress | Inline status uses 12/16 px text, 14 px icon, 6 px gap, and a minimum 24 px height. A blocking or actionable problem uses a tinted 1 px bordered panel, 12 px inset, a reason, and the recovery action. Checklist progress uses a labeled count and a 4 px track. Announce meaningful transitions with polite live text. |
| Dialogs and modal sheets | Use `raised`, 1 px `border`, 16 px radius, 24 px inset, 480 px max width, and a `#000000` backdrop at 65% opacity. Below 768 px use a bottom sheet with scrollable body, safe-area padding, and a visible close button. Trap focus, support Escape, return focus to the trigger, and initially focus the safe action for destructive confirmation. |
| Menus and tooltips | Menus use `raised`, 1 px `border`, 12 px radius, 4 px padding, 44 px rows, and at least 176 px width. Anchor to the trigger and reposition within the viewport. Support keyboard navigation and Escape. Tooltips are short supplementary text on `raised`, 8 px radius, 8 px padding, 240 px max width. Show on focus or after 300 ms hover and dismiss on blur or Escape. Supply accessible names separately. |
| Loading and empty states | Use geometry-matched, low-contrast skeletons with static fill or a subtle opacity pulse. Use action-specific progress for writes and retry. Use a small line icon, one sentence, and a relevant action for empty or unavailable views. Keep loaded content in place during background refresh. |

## 6. Graphics and decoration

- Use Lucide line icons at 16/18/20 px with stroke 1.75 px. Use `CloudCheck` or a cloud plus check for synced, `WifiOff` for offline, `GitCompareArrows` for conflicts, and `History` for revisions. A 48 px circular graphite icon plate with a 1 px rim is reserved for the landing or Continue card.
- Use one original still mesh based on a folded wireframe ribbon. On a transparent 960×640 canvas, compose 24 longitudinal and 16 transverse strands with fine neutral lines, a tinted violet bend and a small cool-blue highlight. Use it at low opacity behind the device stage. Keep the campaign details on solid surfaces. Export a lightweight WebP or render once with Canvas. At narrow widths place it after the CTA in a crop up to 180 px tall. Keep it decorative and hidden from assistive technology.
- Frame the landing preview with a 1 px grid at 64 px intervals in `border` at 30% opacity. Keep the grid under the artwork; app task surfaces use solid fills. For Continue, use a bottom-right radial light spanning roughly 55% of the panel width and the lower 45% of its height, violet at 24% center opacity fading to transparent. Add an optional cyan glint at up to 18% on the lower rim. Keep glow outside the text column and suppress it in busy or error states.
- Use 1 px outlines and radii of 8, 10, 12, and 16 px. Default panels have no elevation shadow. Menus and dialogs use `0 12px 32px #00000066`. Keep texture limited to the wireframe linework. Keep glass effects within the public Liquid Glass use described above. Avoid page-wide bloom, rainbow type, animated backgrounds, stock photography, fake integrations, and reference logos or content.

## 7. Motion, accessibility, and interaction rules

- Treat motion as implementation guidance because the sources are still images. Use 120 ms ease-out for hover/focus, 160 ms ease-out for selection and status appearance, and 180 ms ease-out for menus/dialogs with up to 4 px entrance translation. Keep panel and body geometry fixed during status changes. Loading pulse, where used, is a 1.6 s opacity cycle. Avoid route-wide motion and layout shifts during synchronization.
- With `prefers-reduced-motion: reduce`, use immediate state changes, static skeletons, static busy icons with text, and instant restore scrolling. Never require animation to identify a state.
- Enforce at least 4.5:1 for normal text and 3:1 for large text, meaningful graphics, and control boundaries. Use a 2 px `focus` outline with 2 px offset. Make pointer targets at least 44×44 px, including icon buttons. Verify keyboard navigation, focus recovery, and wrap behavior without horizontal page scrolling.
- Distinguish **connection** from **persistence**. Show **Saving locally**, **Saved on this device**, **Syncing**, **Synced to your account**, **Offline — changes pending**, **Conflict detected** or **Needs review**, and **Sync failed — retry available** as applicable. Show local success after IndexedDB commits and account success only when the displayed checkpoint is durable and acknowledged. Name session expiry and local storage errors, keep the editor content visible, and offer the relevant reauthentication or retry action. An offline connection does not by itself mean changes are pending.
- Keep autofocus deliberate. On route navigation focus the page heading or dialog’s appropriate initial control. On restore, reveal the active checklist item and protect focus during background updates. Use clear text alongside status, selected, warning, and destructive colors. Use native semantics for headings, inputs, links, buttons, and ordered steps.

## 8. Screen treatments and required states

| Surface | Composition and states |
| --- | --- |
| Landing `/` | Oversized editorial headline, primary sign-in CTA, and secondary walkthrough link. Show a labeled example on laptop and phone with matching checklist step, active item, progress, and illustrative estimate. Stack the devices at narrow widths. Label capabilities still in development. |
| Sign-in `/sign-in` | Centered graphite panel with a Google action or restricted Demo sign-in on the appropriate deployment. Link the two-device walkthrough for demo users. Show pending and failed sign-in inline and keep inputs visible. Explain local storage, sync, and privacy once after first sign-in. After expiry, offer same-account reauthentication while retaining local editing and the pending-state banner. |
| Overview `/app` | Wide accent Continue card and compact recent-drafts panel. Show one latest recoverable draft, with step, completed count, last known save or sync time, and current save status. Give Create draft its own clear action. Empty state leads to creation. Offline state favors the known local snapshot. |
| Drafts and Recent `/app/drafts`, `/app/recent` | Shared listing with title search, All/Draft/Submitted filter, and quiet bordered rows. Recent defaults to recency. Use row action menus for history and confirmed deletion. Cover no drafts, no matching filter, cached list offline, and load failure with retry. Open from pending local work first. |
| Wizard `/app/drafts/[id]` | Use stable stepper, save feedback, and Back/Continue placement. Brief uses labeled fields, paired INR inputs at wide widths, and a summary estimate panel with the illustrative disclosure. Checklist shows five rows, progress, and a distinct active row; reveal it on restore. Review uses a sober read-only summary and explicit Submit. Use a warning with the number of incomplete items in online confirmation. Block offline submission visibly. Preserve form inputs and identify local-write, stale, read-only, or sync error states. |
| Conflicts `/app/conflicts`, `/app/drafts/[id]/conflict` | List locally stored conflicts and a clear empty state. Compare **On this device** and **On your account** side by side or stacked. Label each differing field or workflow choice, summarize the resumed step and selection, and enable Save resolution once required choices are complete. If the remote revision changes again, show the reason and retain previous choices as suggestions where valid. |
| History `/app/drafts/[id]/history` | Compact revision list with latest first, timestamp and a read-only detail panel. Stack list and details on a phone. Explain the 25-revision limit. Show loading, empty, and server-unavailable states without styling history as an editable draft. |
| Settings `/app/settings` | Group account and sign-out, browser storage, and retention in simple panels. Use a modal for the sign-out decision when changes are pending and a destructive modal for deletion from the draft action menu. Identify the draft and what will be removed. |
| Receipt `/app/drafts/[id]/submitted` | Use a quiet confirmation panel with a success icon and read-only receipt details. Show explicit loading or unavailable states when the receipt cannot be read. For a deleted or submitted draft with unsynced work, offer **Copy to new draft** and **Discard local changes** in a separate recovery panel. |

## 9. Implementation review

Compare screenshots at 1440, 1024, 768, 390, and 320 px. Check landing, Overview, all three wizard steps, conflict review, and the receipt with the same tokens. Review navigation, keyboard focus, 200% zoom, reduced motion, and the actual demo phone. Exercise local saving, offline queued edits, reauthentication, conflict re-review, and submission confirmation against the [existing acceptance checks](08-testing-and-acceptance.md). Confirm the visual identity remains legible with artwork and effects disabled.
