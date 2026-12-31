# Design system — colors, typography, components, mobile-first rules

Scanister is a mobile-first web app designed for one-hand use on iPhones. The design system prioritizes thumb reach, large tap targets, and a dark theme first with a light theme derived from the same tokens. All UI strings live in `frontend/src/i18n/en.ts` (English now, German later).

---

## Colors

### Dark theme (default)

| Token | Hex | Usage |
|---|---|---|
| `--color-canvas` | `#141C30` | Deep navy background; app canvas, page backgrounds |
| `--color-card` | `#1F2A47` | Lighter navy; cards, panels, sheets, modals |
| `--color-accent` | `#F5A623` | Golden yellow; primary buttons, points, achievements, active states. Use sparingly for emphasis. Fill only — never text. |
| `--color-accent-text` | `#F5A623` | Gold text on dark surfaces (headings, links, status). See [Text-only colour tokens](#text-only-colour-tokens-e9-s2). |
| `--color-danger` | `#F87171` | Error/alert text. |
| `--color-warning-text` | `#FDE68A` | Offline/pending warning text. |
| `--color-text` | `#FFFFFF` | White text on dark backgrounds |
| `--color-text-muted` | `#A0AEC0` | Muted gray-blue for secondary text, labels, hints |

### Light theme (derived)

| Token | Hex | Usage |
|---|---|---|
| `--color-canvas` | `#F7F9FC` | Warm off-white background; app canvas, page backgrounds |
| `--color-card` | `#FFFFFF` | White cards, panels, sheets, modals |
| `--color-accent` | `#F5A623` | Same golden yellow accent (consistent across themes). Fill only — never text. |
| `--color-accent-text` | `#8C6200` | Darkened gold for text (headings, links, status); gold text on light surfaces is only ~1.9:1. |
| `--color-danger` | `#B91C1C` | Error/alert text (red-400 is only ~2.6:1 on light). |
| `--color-warning-text` | `#92400E` | Offline/pending warning text (yellow-200 is ~1.2:1 on light). |
| `--color-text` | `#141C30` | Dark navy text on light backgrounds |
| `--color-text-muted` | `#64748B` | Muted slate for secondary text, labels, hints |

**Token names in Tailwind:** defined in `frontend/src/index.css` under `@theme`:

```css
@theme {
  --color-canvas: #141C30;
  --color-card: #1F2A47;
  --color-accent: #F5A623;
  --color-accent-text: #F5A623;
  --color-danger: #F87171;
  --color-warning-text: #FDE68A;
  --color-text: #FFFFFF;
  --color-text-muted: #A0AEC0;
}
```

Light theme overrides these tokens when the user toggles themes (remembered per device).

### Text-only colour tokens (E9-S2)

`--color-accent` (`#F5A623`) is a **fill** only: gold buttons/badges always pair it with navy `#141C30` text (8.37:1). Gold as *text* on the light canvas/card is only ~1.9:1, so text uses separate tokens that are darkened in the light theme:

| Token | Dark | Light | Use |
|---|---|---|---|
| `--color-accent-text` | `#F5A623` | `#8C6200` | Headings, links, status text, active nav (never `text-accent` for text) |
| `--color-danger` | `#F87171` | `#B91C1C` | Error/alert text (never `text-red-400`) |
| `--color-warning-text` | `#FDE68A` | `#92400E` | Offline/pending warning text (never `text-yellow-200`/`text-yellow-400`) |

### Contrast pairs (verified, E9-S2)

Checked by `frontend/src/index.css.test.ts`, which parses the tokens in `frontend/src/index.css` and asserts WCAG AA 4.5:1 for normal text on both surfaces in both themes:

| Pair | Dark | Light |
|---|---|---|
| `--color-text` on canvas / card | 16.96 / 14.19 | 16.08 / 16.96 |
| `--color-text-muted` on canvas / card | 7.52 / 6.29 | 4.51 / 4.76 |
| `--color-accent-text` on canvas / card | 8.37 / 7.00 | 5.16 / 5.44 |
| `--color-danger` on canvas / card | 6.13 / 5.13 | 6.13 / 6.47 |
| `--color-warning-text` on canvas / card | 13.61 / 11.39 | 6.72 / 7.09 |
| `#141C30` on `--color-accent` fill | 8.37 | 8.37 |

Borders use `--color-text/25` (not `border-white/10`, which is invisible on light cards). Tier tokens (`--color-bronze`/`--color-silver`/`--color-gold`) are already darkened in the light theme and pass 4.5:1 on cards.

---

## Typography

- **Font family:** Inter or system sans-serif (`-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`).
- **Base size:** 16px for body text; 14px for secondary/muted text.
- **Headings:** bold (700), 20–24px for page titles, 16–18px for section headers.
- **Line height:** 1.5 for body text, 1.2 for headings.

---

## Spacing and radii

- **Spacing scale:** 4px, 8px, 12px, 16px, 24px, 32px (Tailwind default).
- **Border radius:** 8px for cards/buttons, 12px for sheets/modals, 9999px for pills/chips.

---

## Component rules

### Buttons

- **Height:** ≥44px for primary actions (thumb-friendly tap target).
- **Padding:** 12px vertical, 16px horizontal minimum.
- **Primary button:** gold accent background (`#F5A623`), dark text (`#141C30`), bold weight.
- **Secondary button:** card background (`#1F2A47`), white text, normal weight.
- **Disabled:** 50% opacity, no hover state.

### Cards

- Background: `--color-card` (`#1F2A47` dark / `#FFFFFF` light).
- Border radius: 8px.
- Padding: 16px.
- Shadow: subtle drop shadow for depth (optional in light theme).

### Bottom navigation

- Fixed to bottom of screen with safe-area inset padding.
- **Scan as primary centre action:** large gold button (56–64px diameter) centered, elevated above the bar.
- Other nav items: icon + label, 44px tap targets.
- Background: `--color-card` with top border or shadow for separation.

### Catalogue browse (E1-S8)

Brand list → flavour list → edition list navigation on the catalogue tab (`/catalog` is the catalogue landing route).

- **Labelled counts (E12-S1):** never a bare "{owned} of {total}". Every catalogue number is labelled with what it counts, with correct singular/plural wording via the shared `catalogueCounts` helpers and `en.catalogBrowse` strings ("1 flavour"/"N flavours", "1 edition"/"N editions"). The counts themselves are unchanged — they count editions (`ownedEditionCount`/`editionCount`).
- **Brand row:** brand name, then a summary line ("N flavour(s) · M edition(s)", or "No editions yet" in place of the edition count when the brand has no editions). When `editionCount > 0`: complete shows a check mark (✓, `aria-hidden`) with "All N editions collected" (singular "All 1 edition collected"); otherwise an 8px progress bar (`bg-text/25` track, `bg-accent` fill, `aria-hidden`) with "You have X of Y editions" (singular "You have X of 1 edition"). Zero editions is a valid state: no progress bar and no progress text. The complete state uses `text-accent-text`.
- **Brand page header:** brand name, the same summary line (flavour count · total editions summed over its flavours) and the same labelled progress rules as the brand row. A ≥44px info icon button (`aria-label` from `en.catalogBrowse.infoButtonLabel`, `aria-expanded`/`aria-controls`, default collapsed) toggles the exact explanation: "Flavour = the taste, for example Mate. Edition = a different can design of that flavour, for example a limited edition."
- **Flavour headings:** each flavour is a section whose `h3` heading button shows `"{name} · {editionProgressShort}"` (e.g. "Mate · 1 of 2 editions", singular "1 of 1 edition", or "Mate · No editions yet"), with that flavour's editions rendered below via `EditionList` (photos/placeholders, owner count, source badge, "Yours" → `?addFind=1`, edition navigation). A flavour with no editions shows the neutral "No editions yet for this flavour." state.
- **Flavour page:** header progress uses the same labelled `brandProgressText` wording as the brand row (no bare "x of y").
- **Tappable rows:** brand and flavour rows are full-width buttons ≥44px tall; accessible names include the visible counts — brand rows include the open action, brand name, summary line and progress text, and flavour headings include the open action, flavour name and its heading text ("Open brand {name}", "Open flavour {name}").
- **Back navigation:** back button top-left on the brand, flavour, and edition pages. The edition page uses the canonical `edition.id` for name edits, revision history and merge history when a merged alias resolves to canonical detail (E3-S3/E3-S4).
- **Placeholder cards:** editions without a title photo use the grey placeholder card (can outline); editions owned by someone else still show their title photo.
- **"Yours" button:** omitted on editions the current user already owns (per-edition `owned` flag) — they open the edition page via the card, which shows "I have it".
- **States:** loading, error with retry, and empty states at every level; the flavour page's empty state uses neutral text ("No editions yet for this flavour.") because adding happens from the create wizard/scan flow.
- **Bottom nav:** stays reachable on the catalogue tab.

### My collection (E1-S9)

Two-column grid of the user's owned editions on `/collection` (opened via "See all" in the Me tab's Latest cans row, `frontend/src/me/MeScreen.tsx`).

- **Grid:** mobile-first 2-column card grid; each card is a tappable button ≥44px tall with an accessible label ("Open {edition name}").
- **Thumbnails:** square preview image filling the card top; grey placeholder card with can outline when there is no photo or the image fails to load.
- **Text hierarchy:** brand · flavour muted and small, edition name bold, found date and place secondary/muted; discoverer badge in gold accent.
- **Back navigation:** back button top-left ("← Back") returning to the Me tab (sets the tab to `me`, navigates to `/`, `frontend/src/App.tsx`).
- **Load more:** "Load more" button at the bottom of the grid when more than 20 items exist.
- **Empty state:** centered message with a primary Scan action navigating to `/scan`.
- **Deleted editions:** the backend omits deleted/merged editions from `GET /api/collections/me`, so they are hidden; any item with `deleted: true` is still rendered defensively as a non-tappable "Edition removed" card (grey placeholder, no tap target).

### Member collection (E5-S4)

Route `/members/{userId}` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen via the client guard), entered by tapping any leaderboard row — each row is a button whose accessible name starts with a screen-reader-only "View {name}'s collection" prefix followed by the visible row content (no overriding `aria-label`). The back button returns to `/leaderboard`.

- **Grid:** two-column `CollectionItemCard` grid with the same visual card layout/pattern as My collection (My collection keeps its own inline card markup; the reusable `CollectionItemCard` is used by the member and compare screens; tapping a card opens the edition page), with "Load more" pagination 20 at a time; heading "{name}'s collection"; empty state "No cans yet."; loading and error+retry states (a 404 shows the server error message with retry).
- **Former member:** only a "Former member" heading and the note "This member has left the group. Their collection is no longer available." — no cards and no compare button.
- **Compare with mine:** shown only for active members when viewing someone else. It fetches the viewer's own collection and shows summary counts plus three `aria-pressed` tabs (Both / Only me / Only them, each labelled with its count) listing `CollectionItemCard` cards, paginated 20 at a time with "Load more" per tab (the visible count resets on tab switch), with per-tab empty texts; "Back to collection" returns to the member collection view and is available while loading or on error. All strings live in the `memberCollection` i18n block (`frontend/src/i18n/en.ts`).

### Pending scans (E2-S5)

Mobile-first card list on `/pending-scans` for unknown/offline scans the user can resolve later.

- **Cards:** each pending scan is a card with the EAN bold, the scanned date muted (DD.MM.YYYY via shared `formatDate`) and an optional draft summary (brand/flavour/edition entered offline) in secondary text.
- **Actions:** primary Resolve and secondary Add details per item; Delete as a ghost button with inline confirmation ("Delete this pending scan?" Confirm Delete / Cancel). All buttons ≥44px tap targets.
- **Candidate/result card:** the resolution candidate is shown below the list, one at a time: local edition/flavour, OFF product, still-not-found, or an offline/rate-limited/error friendly message (the pending scan is kept; its Resolve button retries — there is no separate Retry action inside the panel). Candidate actions as applicable: Open edition / Open flavour / Create edition / Enter manually / Create from my details, all ≥44px tap targets.
- **Add details form:** inline form with Brand, Flavour, Edition, Place (optional) and Country (optional) fields — the Country field uses the searchable [Country picker pattern](#country-picker-pattern-e11-s4) with a one-tap clear button; primary Save details plus ghost Cancel.
- **States:** loading, empty and error+retry states (Retry shows a loading state while relisting); back button top-left in every state.
- **Theming:** uses existing light/dark tokens only — no new colors.

### Offline and pending states (E2-S7)

Offline screens stay calm and truthful; no red error walls when the network is simply absent.

- **Unsynced data:** a calm notice with `role="status"` and a Retry button when the catalogue was never synced — not an error screen. Data that was synced but is missing uses the standard ErrorState.
- **Network-only actions:** hide controls and show a truthful notice before any input (`offline.needsNetworkForEdits`, revisions/merge history, owner names unavailable, photo unavailable placeholder, edition/collection not saved). No dead buttons or silent failures.
- **Global pending banner:** yellow notice below the offline banner matching OfflineBanner styling; rendered on every authenticated screen while pending counts are above zero and hidden when both counts are zero. The live region (`role="status"`) contains only the text: "{count} waiting for network" (`pending.waitingForNetwork`) plus category counts (`pending.outboxCount`, `pending.scansCount`); the ≥44px "View waiting items" button (`pending.viewWaiting`) is a separate element routing to `/outbox` or `/pending-scans`.
- **Pending find badge:** "Waiting for network" badge on collection cards and the edition page; offline find saved card shows `findForm.savedOffline` ("Saved offline. It will sync when you are back online.") with "Waiting to sync" (`outbox.title`) and "Close" (`findForm.close`) buttons (no input or photo lost).
- **Mobile-first:** all tap targets ≥44px, one-hand placement (primary actions at bottom), all strings in i18n `offline` and `pending` blocks.

### Sheets and modals

- Mobile-style bottom sheets that slide up from the bottom edge.
- Modal dialogs centered with backdrop overlay (50% black).
- Border radius: 12px top corners for sheets, 8px for modals.
- Safe-area insets respected at bottom.

### Photo capture

- **Preview card:** the compressed preview image (with alt text) and its dimensions are shown in a card.
- **Actions at bottom:** primary gold Confirm above secondary Retake, both ≥44px tap targets in thumb reach; optional ghost Cancel below them.
- **Loading:** spinner with "Compressing photo…" message while the phone compresses.
- **Errors:** inline error message with retry that reopens the file picker; the hidden file input stays available so another photo can be chosen.
- **Strings:** every label, button, and error message comes from the i18n module (`photoCapture` keys).

### Safe-area insets

Respect iOS safe areas (notch, home indicator) using CSS `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`. Primary actions stay above the home indicator; navigation respects the notch.

### No hover-only actions

All interactive elements must be accessible via tap. Hover states are optional enhancements for desktop but never required for functionality.

---

## Mobile-first one-hand rules

- **Primary actions at bottom:** most-used buttons (Scan, Add to collection) in thumb reach zone (bottom third of screen).
- **Thumb reach:** avoid placing critical actions in the top corners (hard to reach on large phones).
- **Camera scanner full screen:** scanner view takes the entire viewport with minimal chrome; close button top-left or top-right. While scanning, a "Hold still…" prompt appears below the centre scan frame; after 3 s without a result a delayed hint suggests the torch (when supported) or manual entry.
- **Scan screen layout:** full-screen camera with overlays; close/back button top-left ≥44px and kept reachable above the loading overlay (the overlay renders below the header); primary actions (manual entry submit, result panel actions, scan another) at bottom in thumb reach; camera/manual tabs large ≥44px tap targets; camera-only notice shown in the bottom panel while the camera/manual controls are visible (the camera is stopped whenever a result/error panel is shown or the Manual entry tab is selected); the camera stops as soon as a lookup starts to save battery; loading/error overlays with retry buttons.
- **Scan confirmation panel:** after a barcode is accepted, the camera pauses and a bottom panel shows the detected code in large text (text-3xl font-bold tracking-wider break-all) with two ≥44px buttons at the bottom in thumb reach: primary gold "Look up" and secondary "Scan again". The mode tabs are hidden while the panel is shown; Close stays reachable above it.
- **Known-barcode choice screen (E11-S5):** a known barcode opens "Which one do you have?" — never an auto-opened edition. Edition tiles are ≥44px with photo/placeholder, display name and owned/pending badges; the primary "It's a different edition" button sits at the bottom of each flavour group in thumb reach and is always visible; "Wrong product?" and "Scan another" stay in the bottom action area. See [Known-barcode choice screen](#known-barcode-choice-screen-wrong-product-and-extra-photo-e11-s5).
- **Big tap targets:** ≥44px for all interactive elements (buttons, list items, checkboxes).
- **Swipe cards for Wrapped:** yearly Wrapped uses horizontal swipe gestures between cards (native-like transitions).

---

## Desktop behaviour

On desktop (viewport > 600px), the app is centred in a phone-width column (max ~480px) on the navy background. This preserves the mobile-first layout and avoids stretching components awkwardly. The column is vertically centred with comfortable margins.

---

## Light/dark toggle

- Toggle remembered per device (localStorage).
- Toggle accessible from Settings or a quick-access button in the top bar.
- Smooth transition between themes (200ms fade, respects `prefers-reduced-motion`).

---

## Accessibility

- **Contrast:** WCAG AA minimum (4.5:1 for body text, 3:1 for large text/UI components). Use the text-only tokens (`--color-accent-text`, `--color-danger`, `--color-warning-text`) for text in both themes — see [Contrast pairs](#contrast-pairs-verified-e9-s2). Gold `--color-accent` is a fill only.
- **Focus-visible:** a global `:focus-visible` rule in `frontend/src/index.css` draws a 2px `--color-accent-text` outline (offset 2px) for every interactive element in both themes. Never use `outline-none` on an input/button without a replacement ring/border of equal visibility.
- **Reduced motion:** a global `@media (prefers-reduced-motion: reduce)` rule in `frontend/src/index.css` collapses all transitions/animations to 0.01ms, disables animation iteration, and sets `scroll-behavior: auto`. Components that animate transforms (e.g. the Wrapped deck) additionally use `motion-reduce:transition-none`. The scanner camera itself is unaffected.
- **Labels:** all interactive elements have accessible labels (`aria-label`, `<label>` for inputs, alt text for images).
- **Touch targets:** every interactive control (buttons, links, icon buttons, tabs, switches, chips, list rows, dots, back buttons, modal close) is at least 44×44px (`min-h-11`/`min-w-11` or a `p-3` hit area); the shared `Button` component enforces `min-h-11`.
- **Inputs:** every text-like `input`/`select`/`textarea` carries an explicit `text-base` (16px) class and a `min-h-11` height; the global CSS `font-size: 16px` rule is only a fallback. Radio and file inputs rely on their wrapping 44px labels instead of a text size. Never use `text-sm`/`text-xs` on a form control — iOS Safari zooms on focus below 16px.
- **Safe areas:** the `.shell` container pads both top (`calc(24px + env(safe-area-inset-top))`) and bottom (`calc(96px + env(safe-area-inset-bottom))`); standalone screens without `.shell` (e.g. About) use the same `env(safe-area-inset-top)`/`env(safe-area-inset-bottom)` padding on their root. Bottom navigation, sticky bottom panels and the merge sheet pad with `env(safe-area-inset-bottom)`. `env()` is 0 on desktop/non-notched devices, so layout is unchanged there. No primary action may sit under the home indicator, and no header under the notch.

---

## Icon style

- Simple line icons (stroke width 1.5–2px, no fill or subtle fill).
- Gold accent for achievements and points icons; white/muted for navigation and actions.
- Consistent icon size: 24px for nav, 20px for inline actions, 32px+ for primary buttons.

---

## PWA feel

- **Standalone:** app opens without browser chrome (no address bar, no tabs) when installed on home screen.
- **No zoom on inputs:** prevent iOS Safari from zooming on input focus by setting `font-size: 16px` minimum on all inputs.
- **Momentum scroll:** native momentum scrolling enabled (`-webkit-overflow-scrolling: touch`).
- **Native-like transitions:** smooth page transitions (slide, fade) that feel like a native app; avoid jarring jumps.

---

## i18n

- All strings in one module: `frontend/src/i18n/en.ts`.
- English only for now; German can be added later by creating `de.ts` and switching based on user preference or device locale.
- No concatenated sentences where avoidable; use interpolation (`Hello, ${name}!`) instead of string concatenation.

---

## Visual examples

### Achievement badge (E6-S2)

Implemented as `AchievementBadge` (`frontend/src/achievement/AchievementBadge.tsx`) on the `/achievements` route (`AchievementsScreen`, reachable from the Achievements tile on the Me tab; back returns to the Me tab).

```
┌──────────────────────────────┐
│ [icon] Gold    [Secret] [Earned] │  ← 28px line icon + tier label + markers
│ First Discovery               │  ← achievement name (bold, wraps)
│ Found your first can          │  ← description (muted)
│ Earned 02.01.2026             │  ← earned date line
└──────────────────────────────┘
```

Background: `--color-card`, border-radius 8px, padding 16px (the shared `Card` component). Icon: 28px simple line SVG, stroke `currentColor`, `aria-hidden`, from a fixed icon-key map (17 keys from the data; unknown keys fall back to `can`). Tier label and icon use the tier color tokens `--color-bronze` / `--color-silver` / `--color-gold` (dark: `#E2A65A` / `#CBD5E1` / `#F5A623`; light: `#8A5A1F` / `#5B6472` / `#8C6200`); the tier tokens are used for the tier label/icon (the GOLD tier uses `--color-gold` only for its tier label/icon), while the earned marker pill uses the shared `--color-accent` token (same hex `#F5A623` as dark gold). Unearned non-secret badges show a "Progress: {current} of {target}" line when `progress` is present. Locked secret placeholders show a lock icon in the muted color, the name "???", and "Secret achievement — earn it to reveal.", with Secret and one Locked marker and no tier label; their hidden fields are not rendered. The screen lists earned achievements first by `sortOrder` ascending, then unearned in server definition order (locked secret placeholders keep their definition slot), with a "{earned} of {total} earned" summary line.

### Edition placeholder (grey card with can outline)

```
┌─────────────────────┐
│      [Can icon]     │  ← grey can outline (no photo)
│                     │
│  Red Bull Summer    │  ← edition name (white, bold)
│  Edition            │
│                     │
│  Not discovered yet │  ← muted text
└─────────────────────┘
```

Background: `--color-card`, border-radius 8px. Can icon: grey outline (`#A0AEC0`), 64px. Used for known editions without owner or photo.

### Edition list and create-edition wizard (E1-S6)

- **Step-by-step mobile layout:** the `/create` wizard shows one step at a time (brand → flavour → edition) with a back button top-left; the header also shows the scanned EAN context and the source badge.
- **Existing items as tappable rows:** brands and flavours are listed as full-width card rows ≥44px tall, each showing the name and a "{count} editions" hint; the create-new form sits below the list.
- **Edition cards:** photo (title photo preview) or grey placeholder card, edition name, owner count ("Owned by {count}"), source badge; tapping the card opens the edition page.
- **Actions at bottom:** per-card "Yours" secondary button with an accessible name that includes the edition name; omitted on editions the current user already owns (per-edition `owned` flag) — they open the edition page via the card, which shows "I have it". "Add new edition" primary full-width button at the bottom of the list in thumb reach.
- **Add edition entries (E11-S5):** FlavourPage gets a full-width primary "Add edition" button (visible online, offline and with an empty list; aria-label includes the flavour name) and EditionPage a secondary "Add edition" button outside the online-only actions — both open the direct create mode (`/create` with `flavourId`/`brandName`/`flavourName`/`openNew=1`/`ean`/safe `returnTo`: a relative path starting with `/`, not `//`, and containing no backslash) in thumb reach, ≥44px.
- **Create-with-photo form (E11-S2):** below the optional photo capture the form shows the muted hint "Add a photo to put it in your collection." when no photo is captured yet; once a photo is confirmed, a second muted line explains "The photo creates your find for this edition." and two optional fields appear — Place (free text, ≤100 chars) and Country (searchable picker with a one-tap clear button) — both ≥44px tap targets in the form's thumb-reach column. The submit button states the outcome: "Create and add to my collection" with a photo, "Create only" without.
- **Offline saved state:** when the create is queued offline (composite `CREATE_EDITION_FIND`), the saved-offline notice stays visible with a button to `/outbox`; the pending overlay shows the synthetic edition and its pending find in My collection and on the edition page.
- **Back behavior:** from the new-edition form on an existing flavour, back closes the form and returns to the known editions list (resetting name/photo); from the new-edition form after creating a new flavour, back returns to the flavour step. Creating a new flavour clears any previously loaded editions; choosing a different brand/flavour ignores stale in-flight responses.
- **Duplicate outcome:** an exact normalized duplicate is not shown as a dead end — the client-side check blocks creation at the same scope, and the server fallback redirects to the existing edition so the outcome is clear.
- **Strings:** every label, hint, warning, and error message comes from the i18n module (`createEdition` and `similarity` keys).

### Edition type selector and barcode question (E11-S3)

```
┌───────────────────────────────────────┐
│ Edition type                          │  ← fieldset legend (bold, 14px)
│ ○ Standard                            │  ← radio option ≥44px tap target
│ ○ Special edition                     │  ← radio option ≥44px tap target
│ The default edition of this flavour.  │  ← hint when Standard selected (muted)
└───────────────────────────────────────┘

┌───────────────────────────────────────┐
│ Same can with another barcode?        │  ← prompt card title (bold)
│ This flavour already has a Standard   │  ← body explaining the situation (muted)
│ edition. Link this barcode to it or   │
│ create a special edition.             │
│                                       │
│ [Link barcode to Original]            │  ← secondary button per existing Standard
│ [Create special edition]              │  ← primary button
│ [Cancel]                              │  ← ghost button
└───────────────────────────────────────┘
```

- **Edition type selector:** when the flavour has no Standard yet, a fieldset (legend "Edition type") with two ≥44px radio options — Standard and Special. Standard is preselected for the first edition of a flavour; selecting Standard shows a short hint ("The default edition of this flavour.") and hides the edition-name input (name is not typed). Special shows the name input and flavour-scoped similarity warning. When the flavour already has a Standard, no type selector is shown: an info message says the flavour already has a Standard and the form is Special only (name required). Button texts unchanged: "Create and add to my collection" with photo vs "Create only" without.
- **Barcode question prompt:** scanning an EAN and choosing a flavour that already has a Standard replaces the new-edition form with a prompt card: title "Same can with another barcode?", body explaining it may be the same can with another barcode, one secondary/link button per existing Standard labelled with the Standard's display name (flavour name), primary button to create a special edition, and a ghost cancel. All targets ≥44px, thumb reach/one-handed, works online and offline with pending states consistent with other offline actions. Since E11-S5 linking adds one more target to the code (`POST /api/eans`); an already-present same target is a no-op success instead of a conflict warning.
- **Offline saved states:** linking a barcode to an existing Standard or creating a special edition with the barcode queues outbox mutations and shows saved-offline state consistent with existing patterns.

### Known-barcode choice screen, wrong product and extra photo (E11-S5)

```
┌───────────────────────────────────────┐
│ Which one do you have?                │  ← heading (bold)
│                                       │
│ ┌ Brand · Flavour group ────────────┐ │  ← one card per flavour target group
│ │ [tile][tile][tile]                │ │  ← edition tiles ≥44px, photo or grey
│ │                                   │ │     placeholder, display name, owned /
│ │ [It's a different edition]        │ │  ← always-visible primary button,
│ └───────────────────────────────────┘ │     bottom of the group, thumb reach
│                                       │
│ [Wrong product?]                      │  ← secondary action
│ [Scan another]                        │  ← secondary action
└───────────────────────────────────────┘
```

- **Never auto-navigates:** a known barcode (local or server catalogue) always lands here, even when only one edition is known; the user picks their can explicitly.
- **Tiles:** photo (title photo) or grey placeholder, display name (Standard editions show the flavour name), owned badge and pending badge; unowned editions first, then owned, deterministic by display name/id. Tapping an unowned tile opens the inline FindForm in place; tapping an owned tile opens the already-owned panel in place (no navigation) with "Add another photo" (`ExtraPhotoForm`, same CapturePhoto pattern as find photos) and "Open edition".
- **"It's a different edition":** always visible per flavour group as the primary bottom button (thumb reach, ≥44px), opening the direct create mode for that flavour.
- **Wrong product steps:** summary of the current mapping → brand → flavour → target, one step at a time with a back button top-left, same row/card patterns as the create wizard; online success passes the updated lookup back to the parent (no done banner), offline/network error (or a `local-` target) queues the reassignment and the parent re-runs the lookup, non-network errors show failed + retry.
- **No source badge or about link:** the known-barcode screen shows neither. The source badge also appears in the create wizard header and on existing-edition cards and the edition page, and an about/attribution link also appears on the base scan screen (as well as on the Open Food Facts panel).
- **States:** loading, error + retry, and the calm "not saved on this phone yet" notice for editions never synced on this phone; all tap targets ≥44px; strings in i18n.

### Country picker pattern (E11-S4)

The searchable `CountryPicker` component replaces the long country select in FindForm and CreateEditionFlow photo form, and the free-text country input in PendingScansScreen draft details. It is fully offline (bundled country list, no network calls), keyboard-open safe and one-hand friendly.

**Layout:** search input at top; selected country row with a one-tap "Clear country" button; scrollable results list (max ~45vh) in thumb reach; rows ≥44px tap targets. The layout works with the keyboard open without obscuring the active field.

**Search:** typing a code (`CH`) or name (`Switzerland`, `Schweiz`, `Suisse`, etc.) finds the country immediately — case-insensitive, diacritics-insensitive and typo-tolerant by reusing the E5 search normalization/scoring (`normalizeSearchQuery`/`scoreFields`). Matches are found against the ISO code, English name and curated localized aliases (German/French/Italian names for common countries).

**Default ordering:** before typing, last used countries first (most recent first, max 5, stored locally in localStorage key `scanister.countryPicker.recent`), then Switzerland, Germany, Austria, France, Italy, then all other countries alphabetically. The list is deduplicated so every country appears once.

**Preselection and clear:** the last used country is preselected in new find/create-with-photo/pending-scan draft forms from localStorage key `scanister.countryPicker.lastUsed` (only valid known codes are accepted). A "Clear country" button clears the selection in one tap; clearing sends no country. Selecting a country remembers it as last used/recent.

**Fallback:** if localStorage is unavailable or throws, helpers never throw and fall back to an in-memory session list (no persistence across reloads). If writes fail (quota exceeded or private mode) while reads still work, the in-memory session list is used for last-used/recents until a later successful selection writes again or the preferences are cleared.

**Logout/identity clear:** country picker preferences (`scanister.countryPicker.lastUsed` and `scanister.countryPicker.recent`) are cleared on logout/401/unauthenticated/identity change together with the local catalogue and pending scans, so the previous user's country is not preselected for the next user on a shared device.

**Accessibility:** accessible labels and results list with a no-results message; pending scan legacy free-text country values are displayed as raw text (without a code suffix) and preserved until changed or cleared, while known codes display as `Name (CODE)`. Last-used preselection applies only to a genuinely new draft; an existing draft without a saved country stays without country until the user picks one (and existing legacy free-text/valueless stored values are shown/guarded safely). Picker-specific strings (placeholder, clear button aria-label, results list label, no-results message) live in the `countryPicker` i18n block (`frontend/src/i18n/en.ts`); the field label comes from the caller and country names/aliases come from `frontend/src/lib/countries.ts` (the × glyph is aria-hidden).

### Similar-name warning (E3-S1)

```
┌───────────────────────────────────────┐
│ Similar existing editions             │  ← gold heading, no icon (step-specific:
│                                       │     "Similar existing brands", etc.)
│ Similar names may or may not be       │  ← muted explanation (generic)
│ the same entry.                       │
│                                       │
│ ┌────┐ Call of Duty Black Ops 4 Ed.   │  ← name (white) + subtitle
│ │ 🖼 │ Red Bull · Summer Edition       │     (muted, brand · flavour)
│ └────┘ [Already exists]               │  ← gold pill / accent outline
│                                       │
│ ┌────┐ Call of Duty Edition           │
│ │ ▒▒ │ Not discovered yet             │  ← grey placeholder, no photo or image error
│ └────┘ [Very similar]                 │
└───────────────────────────────────────┘
```

- **Card:** gold-accent card — border `border-accent/30`, background `--color-card`, radius 8px; heading in accent text (`text-accent-text`), no warning icon, step-specific ("Similar existing editions", "Similar existing brands", "Similar existing flavours"); reuses the existing placeholder/card tokens.
- **Thumbnail:** 48px edition preview (`/api/photos/{id}/preview`) or grey "Not discovered yet" placeholder when no photo exists or the image fails to load (e.g. offline); decorative — `alt=""`, `aria-hidden`. Thumbnails appear only on edition rows; brand and flavour rows show name and subtitle without a thumbnail.
- **Rows:** name in white, muted subtitle (editions: `brand · flavour`); badges — gold-filled "Already exists" pill for exact normalized matches, accent-outline "Very similar" pill for strong non-exact ones.
- **Advisory only:** no buttons or links; the card never occupies the primary thumb action and never blocks creation for near matches. For an exact duplicate at the same scope it shows the blocked message text (submit disabled). The blocking check on submit runs against the full scoped local catalogue, independent of the displayed top-8 list: if an exact match exists but is omitted from the displayed list (e.g. pushed out by higher-scoring non-photo matches), the card may not show the blocked message or disabled state until submit, where the check blocks creation and shows the message.
- **Accessibility:** `role="status"` with `aria-live="polite"` so screen readers announce matches without stealing focus.
- **Mobile-first:** full-width card below the name input; rows are non-interactive (advisory), edition thumbnails are 48px.

### Name editor & revision history (E3-S2)

```
┌───────────────────────────────────────┐
│ [Edit name]                           │  ← secondary button, opens inline form
│                                       │
│ New name                              │  ← input label
│ ┌───────────────────────────────────┐ │
│ │ Call of Duty Black Ops 4 Edition  │ │  ← prefilled with current name
│ └───────────────────────────────────┘ │
│ [Save]        [Cancel]                │  ← primary + secondary, ≥44px tall
│ ⚠ Already exists as another edition   │  ← error alert (server message or generic)
└───────────────────────────────────────┘

┌───────────────────────────────────────┐
│ Revision history                      │  ← card heading
│ Jane Doe · 30.12.2026                 │  ← editor display name ("Former member"
│ Name: Old name → New name             │     if deleted) + date DD.MM.YYYY
│                                       │     rows newest first
└───────────────────────────────────────┘
```

- **Inline form (`NameEditor`):** an "Edit name" button toggles a prefilled input labelled "New name" with Save/Cancel; client-side empty validation and a ≤120 Unicode code points check (counted in code points, not via HTML `maxLength`, so no UTF-16 mismatch) with the message "Name must be at most 120 characters." when exceeded, saving state on the button, and an error alert showing the server message (e.g. duplicate or merged conflict — including the server's merged-alias message) or a generic fallback. On success the page reloads entity and history. Since E3-S3 the edition page uses the canonical `edition.id` for name edits when a merged alias resolves to canonical detail.
- **History card (`RevisionHistory`):** lists revisions newest first — editor display name, date DD.MM.YYYY, field "Name", old name → new name; loading, error+retry and empty states; the loading state shows again whenever the entity or a refresh changes. Since E3-S3 merged-alias handling is implemented: on the edition page it loads history with the canonical `edition.id` when a merged alias resolves to canonical detail (the server returns cluster history).
- **Tokens:** standard card tokens (`--color-card`, radius 8px), gold primary Save button, tap targets ≥44px, all strings under the `corrections` i18n block; shown on edition, flavour and brand detail pages.

### Merge dialog (E3-S3)

```
┌───────────────────────────────────────┐
│ Merge edition                    [×]  │  ← dialog title + close (disabled while merging; Escape also closes unless merging)
│                                       │
│ Merge into                            │  ← candidate list (same flavour, current excluded)
│ ┌───────────────────────────────────┐ │
│ │ Summer Edition            Owned 3 │ │  ← ≥44px rows; loading / error+retry / empty states
│ └───────────────────────────────────┘ │
│                                       │
│ Preview                               │  ← after selecting a target (loading / error+retry)
│ Collectors moving: 3                  │
│ Photos moving: 5                      │
│ EAN codes: 4006381…, … (or none)      │
│ Discoverer: stays Jane Doe            │  ← none / becomes / stays / changes
│                                       │
│ [Cancel]              [Merge edition] │  ← secondary + primary, ≥44px tall
│ ⚠ Could not merge…                    │  ← error alert (server message or generic)
└───────────────────────────────────────┘
```

- **Entry point:** a secondary "Merge edition" button on the edition page for active editions (hidden when the edition is merged away); opens `MergeDialog` as a bottom sheet/centered modal with backdrop, `role="dialog"` + `aria-modal`, following the sheets-and-modals rules.
- **Flow:** candidates load via `getFlavour` (same flavour, current edition excluded) with loading/error+retry/empty states; selecting a target loads the `getEdition` detail preview (loading/error+retry) showing collectors moving (`ownerCount`), photos moving (`photoCount`), EAN codes (`eans`) or none, and the discoverer change (none/becomes/stays/changes) computed from source/target discoverer names and `discovererEffectiveFoundAt`. The preview compares discoverer effective timestamps only; on exact effective-time ties the server recomputes using `received_at`/id, so the preview is best-effort in that rare case. Confirm stays disabled until the preview loaded; confirming shows a merging state and calls `mergeEditions(source, target)`; on success the page navigates to the returned `canonicalEditionId` (fallback: target id). Server errors show in an alert and the dialog stays open; Cancel closes; close button and Escape also close unless merging (both disabled while merging).
- **Tokens:** standard card tokens (`--color-card`, radius 12px sheet / 8px modal), gold primary confirm button, tap targets ≥44px, all strings under the `merge` i18n block. The merge-history list UI on the edition page is implemented in E3-S4 (see below).

### Merge history card (E3-S4)

```
┌───────────────────────────────────────┐
│ Merge history                         │  ← card heading (after Revision history)
│                                       │
│ Summer Edition → Call of Duty         │  ← sourceEditionName → targetEditionName
│ Merged by Jane Doe on 30.12.2026      │
│ Active                     [Undo merge]│  ← status + undo button (undoable rows only)
│                                       │
│ Undo this merge? The editions will be │  ← inline confirmation (revealed on tap)
│ split again and all data is kept.     │
│ [Cancel]            [Confirm undo]    │  ← ≥44px; "Undoing…" while in flight
│ ⚠ Could not undo the merge…           │  ← error alert (server message or generic)
└───────────────────────────────────────┘
```

- **Card (`MergeHistory`):** on the edition page after RevisionHistory; loads `getMerges()` with keyed loading/error+retry/empty states (loading text, error, empty "No merges recorded for this edition yet."); filters rows relevant to the edition (`sourceEditionId`, `targetEditionId` or `canonicalEditionId` matches) and keeps server newest-first order. Uses the canonical `edition.id`, a refreshKey from page reload, and `onUndone` triggers a parent retry (reloads edition detail/revision history).
- **Rows:** `sourceEditionName → targetEditionName`, "Merged by {name} on DD.MM.YYYY", status Active or "Undone on DD.MM.YYYY". Active rows with `undoable === true` show an "Undo merge" button revealing inline confirmation ("Undo this merge? The editions will be split again and all data is kept." with "Confirm undo" and "Cancel"); active non-undoable rows show the hint "Only the latest active merge in a chain can be undone." Confirm shows "Undoing…" and disables undo/cancel buttons while in flight; success reloads history and parent edition detail/revision history; failure shows the server ApiError message or generic "Could not undo the merge. Please try again." in an alert and keeps confirmation open.
- **Tokens:** standard card tokens (`--color-card`, radius 8px), tap targets ≥44px, styles consistent with RevisionHistory, all strings under the existing `merge` i18n block (`history*` keys).

### Admin edition delete/restore controls (E3-S5)

```
Edition page (admins only):
│ …                                     │
│ [Delete edition]                      │  ← secondary danger button, aria-label includes edition name
│ Delete this edition? It will be       │  ← inline confirmation
│ hidden from catalogues and collections│
│ and can be restored by an admin.      │
│ [Cancel]        [Confirm delete]      │  ← ≥44px; "Deleting…" while in flight
│ ⚠ Could not delete the edition…       │  ← error alert (server message or generic)

/admin/recycle (DeletedEditionsAdminSection):
│ [← Back to admin]                     │
│ Deleted editions                      │
│ Red Bull Summer                       │  ← edition name (bold)
│ Red Bull · Regular                    │  ← brandName · flavourName (muted)
│ Deleted 30.12.2026                     │  ← "Deleted {date}" line
│ by Jane Doe                            │  ← "by {name}" line; omitted when deletedByName is null
│ [Restore]                             │  ← per row, aria-label "Restore {name}"
│ Restore this edition? It will be      │  ← inline confirmation
│ visible in catalogues and collections │
│ again.                                │
│ [Cancel]         [Confirm restore]    │  ← ≥44px; "Restoring…" while in flight
```

- **Delete control (`DeleteEditionControl`):** on the edition page, visible only to admins (`isAdmin` from `user.role === 'ADMIN'`; the backend still enforces). Secondary danger button opens an inline confirmation ("Delete this edition? It will be hidden from catalogues and collections and can be restored by an admin." with Confirm delete/Cancel); confirming shows "Deleting…", calls `deleteEditionAdmin(edition.id)` (canonical id) and navigates to `/catalog` on success; errors show the server ApiError message or generic "Could not delete the edition. Please try again." in an alert and keep the confirmation open for retry; Cancel clears it.
- **Recycle page (`DeletedEditionsAdminSection`):** admin-guarded route `/admin/recycle` (also served on refresh/deep links by the SPA fallback), reached from the Admin users page via a "Deleted editions" button; has "Back to admin". Keyed loading ("Loading deleted editions…"), error+retry ("Could not load deleted editions.") and empty ("No deleted editions.") states. Rows newest first: edition name, `brandName · flavourName`, then two separate lines — "Deleted DD.MM.YYYY" and "by {deletedByName}" (the "by" line is omitted when `deletedByName` is null); each row has a Restore button with inline confirmation ("Restore this edition? It will be visible in catalogues and collections again." with Confirm restore/Cancel). Confirm shows "Restoring…" (accessible name "Restoring…") while in flight, other restore buttons are disabled during the request; success reloads the list; errors show the server message or generic "Could not restore the edition. Please try again." in an alert and keep the confirmation open.
- **Tokens:** tap targets ≥44px, existing danger/secondary button styles, all strings under the existing `catalogAdmin` i18n block and `admin.deletedEditionsButton`; only admins see the controls.

### Admin wipe danger zone (E9-S3)

```
Admin page (/admin), bottom, after the users section:
│ Danger zone                                │  ← danger heading, full-width section
│ Wipe all catalogue and activity data       │  ← description (muted)
│ while keeping accounts and sign-ins.       │
│ [Wipe all data…]                           │  ← start-aligned danger button
│                                            │
│ (panel open)                               │
│ ┌───────────────────────────────────────┐  │
│ │ Wipe all data permanently?            │  │  ← dialog card, danger border
│ │ This permanently deletes …            │  │  ← warning + "cannot be undone"
│ │ Will be wiped                         │  │
│ │ • Catalogue: brands, flavours …       │  │
│ │ Will be kept                          │  │
│ │ • Accounts and users                  │  │
│ │ To confirm, type the following        │  │
│ │ phrase exactly: WIPE ALL DATA         │  │
│ │ [Confirmation phrase        ]         │  │  ← ≥44px, 16px, mono
│ │ [Wipe all data permanently] [Cancel]  │  │  ← confirm disabled until exact
│ └───────────────────────────────────────┘  │
```

- **Placement and structure (`AdminWipeData`, rendered by `AdminUsers`):** a full-width `<section>` at the bottom of the `/admin` page (not nested in a user card), labelled by its "Danger zone" heading. The closed state shows only the start-aligned "Wipe all data…" button; opening it replaces the button with a confirmation panel rendered as a `Card` with `role="dialog"`, `aria-modal="true"`, `aria-labelledby` on the panel heading and `aria-describedby` on the warning. The phrase input is focused when the panel opens.
- **Destructive styling:** danger is expressed only through the existing `--color-danger` token (`text-danger`, `border-danger`, `bg-danger/10`) in both themes — dark `#F87171`, light `#B91C1C` — with no hardcoded reds; the panel border and headings use the same token. The input uses the `bg-canvas` token so it stays legible in dark and light themes.
- **Triple confirmation:** (1) open the panel, which lists the wiped and kept items and the irreversible warning; (2) type the exact phrase `WIPE ALL DATA` — the final "Wipe all data permanently" button is disabled until the typed text matches exactly (case-sensitive, no trimming); (3) confirm. No browser `confirm()` is used. Cancel closes the panel and resets the typed phrase and any error.
- **Busy, success and error states:** while wiping, the confirm button shows "Wiping…" and the confirm, cancel and phrase input are disabled. Success closes the panel and shows a `role="status"` message ("All data wiped. Accounts and sign-ins are unchanged."); errors show a `role="alert"` message in danger text and keep the panel open for retry — the server `ApiError` message (or the generic `en.adminWipe.errorGeneric` fallback via `userFacingError`), the shared `en.common.networkError` for network failures, or the generic `en.adminWipe.errorGeneric` fallback for other errors. All targets are ≥44px (`min-h-11` on the input and the shared `Button`), the input uses `text-base` (16px, no zoom on iOS), and all other labels/strings come from the `adminWipe` i18n block (except the shared `en.common.networkError` for network failures).

### Points chip

```
┌─────────────────────────┐
│ ★ Rarity 5              │  ← gold star + "Rarity {rarity}" (gold, bold)
└─────────────────────────┘
Owned by 1 of 3 friends   ← muted explanation line below the pill
+10 discoverer bonus      ← optional gold bonus text
```

Background: transparent or subtle card background, border-radius 9999px (pill), padding 6px 12px. Gold star and gold text for the rarity value when `ownerCount > 0` and `rarity > 0`; muted grey "No owners yet" variant when `ownerCount = 0` or `rarity = 0`. Optional discoverer bonus line "+{points} discoverer bonus" in gold while the bonus is active, or muted "+{points} discoverer bonus (inactive)" for a historical inactive bonus. Tap target ≥44px.

### Me dashboard (E12-S2)

```
┌─────────────────────────────┐
│ Display name                │  ← profile card (button, opens /points)
│ ★ 150 points · Rank #2 …    │  ← score / rank / discoveries, or loading/unavailable text
└─────────────────────────────┘
Latest cans            See all   ← heading + See all (opens /collection)
┌────┐ ┌────┐ ┌────┐            ← horizontal row, up to 6 square previews
│img │ │img │ │    │               (titlePhotoId ?? photoId, can-outline placeholder)
└────┘ └────┘ └────┘
┌────────────┐ ┌────────────┐
│ Achievements›│ │ Leaderboard›│  ← 2×2 tiles, min-h-20 (≥44px)
├────────────┤ ├────────────┤
│ Wish list › │ │ Wrapped ›   │
└────────────┘ └────────────┘
┌─────────────────────────────┐
│ Settings                    ›│  ← single Settings row (opens /settings)
└─────────────────────────────┘
```

Rendered by `MeScreen` (`frontend/src/me/MeScreen.tsx`) as the `me` tab in `frontend/src/App.tsx`. The profile card is a button navigating to `/points`; its points line comes from a separate `getMyPoints()` fetch and shows loading or unavailable text instead of a score on failure. Latest cans shows up to 6 newest non-deleted items in a horizontally scrolling row of 64px square previews (can-outline placeholder when there is no photo or the image fails), each opening `/editions/{editionId}`; loading, empty and error states render in place of the row. The four tiles navigate to `/achievements`, `/leaderboard`, `/wishlist` and `/wrapped`. The Me tab has no edition list, rarity explanation, passkey form or stack of full-width buttons. All strings live in the `me`, `points`, `wishlist` and `collection` i18n blocks (the Settings row uses `en.me.settings`; latest-cans previews use `en.collection.openEdition`).

### Points page (E4-S3, moved to `/points` in E12-S2)

```
┌─────────────────────────────┐
│ Your points                 │  ← Card title
│ ★ 150 points                │  ← decorative ★ before gold score ("{points} points"/"1 point")
│ Rank #2 of 3 friends        │  ← or "Not ranked" (muted)
│ Rarity points      140      │  ← summary labels: raritySum, bonusSum, discoveries
│ Discoverer bonuses    10    │
│ Discoveries             2   │
│ How rarity works            │  ← heading + plain-words `en.points.rarityExplanation` text (muted)
│ Editions                    │  ← heading; list of full-row buttons (min-h-11); tap navigates to edition page
│ ┌─────────────────────────┐ │
│ │ Red Bull Summer         │ │  ← edition name (bold)
│ │ Red Bull · Summer Fruit │ │  ← "brandName · flavourName" (muted)
│ │ Rarity 5 · Owned by 1   │ │
│ │ of 3 friends            │ │  ← "Rarity {rarity} · Owned by X of Y friends"
│ │ +10 bonus               │ │  ← only when bonus > 0 (gold)
│ └─────────────────────────┘ │
└─────────────────────────────┘
```

Rendered at `/points` (`frontend/src/points/PointsBreakdown.tsx`); the Me profile card opens it and the route's back button returns to the Me tab (sets the tab to `me`, navigates to `/`, `frontend/src/App.tsx`). It self-fetches `getMyPoints()` with keyed loading ("Loading your points…"), error+retry (server ApiError message or generic "Could not load your points.") and empty ("No points yet. Add a can to your collection to start earning points.") states. The "How rarity works" text is the plain-words `en.points.rarityExplanation` string; the `/api/points/me` `rarityExplanation` field (formula string) is not rendered. Tapping an edition row navigates to `/editions/{editionId}`. Standard card tokens (`--color-card`, radius 8px); gold used for the score, bonus text and star only; rows ≥44px (min-h-11).

### Leaderboard screen (E4-S3)

```
← Back                        ← back button, returns to Me tab (sets tab me, navigates /)
Leaderboard                   ← heading
┌─────────────────────────────┐
│ #1  Jane Doe  [You]         │  ← visible "#1" (aria-hidden) + sr-only "Rank 1", name, gold "You" badge
│     3 owned · 2 discoveries │  ← "{owned} owned · {discoveries} discoveries" (muted)
│     ★ 150 points            │  ← decorative ★ before gold points ("{points} points"/"1 point")
└─────────────────────────────┘
```

Route `/leaderboard` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen via the client guard); entered from the Leaderboard tile on the Me tab. The back button returns to the Me tab (sets the tab to `me`, navigates to `/`) so deep-linked visits land on Me, not Catalogue. Tapping a breakdown edition row still navigates to the edition page (the existing edition-page Back returns to the catalogue). Self-fetches `getRanking()` with loading ("Loading leaderboard…"), error+retry ("Could not load the leaderboard." or ApiError message) and empty ("No active members yet.") states. Rows follow the API order (sequential ranks, ties in tie-break order); since E5-S4 each row is a button whose accessible name starts with a screen-reader-only "View {name}'s collection" prefix followed by the visible row content (no overriding `aria-label`) navigating to `/members/{userId}` (see [Member collection (E5-S4)](#member-collection-e5-s4)). The current user's row is highlighted with a gold accent border and `data-current-user="true"` (others false). Gold accents used sparingly; rows ≥44px.

All points strings live in the top-level `points` i18n block (`frontend/src/i18n/en.ts`).

### Feed screen (E7-S2)

```
← Back                        ← /feed header back button, returns to catalogue tab
Feed                          ← heading
[Refresh]                     ← secondary button, ≥44px
┌─────────────────────────────┐
│ (AB) Alice            30.12. │  ← initials avatar circle + actor name (button)
│ found                        │  ← action text by event type (muted/small)
│ Original                     │  ← edition button (gold) or muted placeholder
└─────────────────────────────┘
[Load more]                   ← only while a next page exists
```

Route `/feed` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen), also shown as the Feed bottom-nav tab content. Each event is a shared `Card` (`data-testid="feed-card"`, `data-event-type`) with an initials avatar circle (gold-tinted, up to two uppercase initials), the actor name and date, the action text, and — for discoveries/finds — an edition button in gold or a muted non-clickable placeholder for a deleted edition. Achievement events show a small badge with a generic sparkle icon and the tier label in the existing bronze/silver/gold tier colors; masked secret achievements show only the generic "Achievement earned" fallback. Actor and edition links are separate ≥44px buttons with screen-reader-only prefixes, never nested. Refresh is manual only (button or pull-down at the top of the page); "Load more" appends pages and is replaced by a "You are all caught up." line at the end. Gold is used sparingly — edition links and the avatar tint only. All strings live in the `feed` i18n block (`frontend/src/i18n/en.ts`).

### Notification settings (E7-S5)

Route `/settings/notifications` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen), entered from Settings > Account > Notifications. The back button navigates to `/settings`.

- **Toggle rows:** the master "All notifications" switch and the four category switches (Discoveries, New finds, Achievements, Ranking) are full-width `role="switch"` rows inside a `Card`, each `min-h-11` (≥44px) with `aria-checked` and an accessible label; the switch pill uses the accent token when on and a muted token when off. No separate toggle component exists — the row is a button, so the whole row is the tap target.
- **State precedence:** server-disabled, then iOS-not-standalone install instructions, then unsupported-browser message, then controls — in that order, with no permission prompt before the controls are shown.
- **One-hand:** device actions (Enable/Resubscribe, Unsubscribe, Send test notification) sit below the switches in thumb reach; all buttons are ≥44px. The current subscription status is shown as a `role="status"` line above the switches. All strings live in the `pushSettings` i18n block (`frontend/src/i18n/en.ts`).

### Settings page (E12-S2)

```
← Back                        ← back button, returns to Me tab (sets tab me, navigates /)
Settings
ACCOUNT
┌─────────────────────────────┐
│ Passkeys                    ›│
│ Notifications               ›│
│ Invite someone              ›│
└─────────────────────────────┘
APP
┌─────────────────────────────┐
│ Appearance            Dark  │  ← value shows Dark/Light; tap toggles theme
│ Sync                        ›│
│ Install guide               ›│
│ Install app                 │  ← only when an install prompt is available
└─────────────────────────────┘
HELP
┌─────────────────────────────┐
│ Device check                ›│
│ About & attribution         ›│
└─────────────────────────────┘
ADMINISTRATION                ← group rendered for admins only
┌─────────────────────────────┐
│ Admin                       ›│
└─────────────────────────────┘
┌─────────────────────────────┐
│ Log out                     │
└─────────────────────────────┘
─────────────────────────────  ← separated by a top border and spacing
┌─────────────────────────────┐
│ Delete account              ›│  ← danger text (text-danger)
└─────────────────────────────┘
```

Route `/settings` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen), entered from the single Settings row on the Me tab. Rendered by `SettingsScreen` (`frontend/src/settings/SettingsScreen.tsx`) with `isAdmin`, `theme`, `onToggleTheme`, `installPromptAvailable`, `onPromptInstall` and `onLogout` from `frontend/src/App.tsx`. Group headings are small, uppercase and muted (`en.settings.sectionAccount`/`sectionApp`/`sectionHelp`/`sectionAdministration`); rows are `SettingsRow` components (`frontend/src/components/ui/SettingsRow.tsx`) in card groups divided by hairlines, each `min-h-11` (≥44px), with an optional muted value and chevron. Appearance shows the current theme as its value (`en.theme.dark`/`en.theme.light`). The Administration group is rendered only when `isAdmin` is true. Delete account is separated from Log out by a top border and padding and uses the `danger` prop, which renders its label with `text-danger` (the `--color-danger` token). All strings live in the `settings`, `me` and `inviteCreate` i18n blocks.

### Sync subpage (E12-S2)

Route `/settings/sync` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen), entered from Settings > App > Sync; the back button navigates to `/settings`. Rendered by `SyncScreen` (`frontend/src/settings/SyncScreen.tsx`) with the sync manager from `frontend/src/App.tsx`. A status card shows the phase text, the last sync as date and time via `formatDateTime` (`DD.MM.YYYY HH:MM`, `frontend/src/lib/formatDate.ts`), a memory-only warning in warning text when applicable, and a Sync now button (labelled Retry in the error phase, disabled while syncing). Below the card, "Waiting to sync" (`/outbox`) and "Pending scans" (`/pending-scans`) rows are always rendered, so both stay reachable even when nothing is waiting. The sync status card and its compact Sync now button render only on `/settings/sync`, not in the home shell or other tabs.

### Passkeys subpage (E12-S2)

Route `/settings/passkeys` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen), entered from Settings > Account > Passkeys; the back button navigates to `/settings`. Rendered by `PasskeyList` (`frontend/src/components/settings/PasskeyList.tsx`): a list of passkey cards (label, created/last-used dates via `formatDate`, rename and delete with inline confirmation) and an Add passkey form below. Passkey management is not rendered on the Me tab.

### Invite someone subpage (E12-S3)

Route `/settings/invite` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen), entered from Settings > Account > Invite someone; the back button in the app header navigates to `/settings`. Rendered by `InviteScreen` (`frontend/src/settings/InviteScreen.tsx`): an `h1` in the accent token, a muted description, then a primary "Create invite link" button (busy/"Creating…" while in flight). On success a `Card` shows a muted label above a read-only link input (`min-h-11`, `text-base`) with a secondary Copy/Copied button, a secondary Share button below, and a muted expiry line (`Expires {date}` via `formatDateTime`, `DD.MM.YYYY HH:MM`). Errors render as a `role="alert"` line in the danger token. Buttons and the input are ≥44px; dark/light theme tokens only; all strings live in the `inviteCreate` i18n block (reusing `en.common.copy`/`copied`, `en.common.networkError` and `en.settings.back`).

### Wrapped cards (E8-S2)

Route `/wrapped` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen), entered from the Wrapped tile on the Me tab. The back button returns to the Me tab (sets the tab to `me`, navigates to `/`). There is no January banner on the Me tab; the tile opens Wrapped directly.

- **Deck:** seven cards in fixed order — cans owned, discoveries, rarest can, favourite brand, best place, achievements earned, rank in group — in a single horizontal, transform-based carousel (`translateX(-index * 100%)`) with snap-style one-card-at-a-time movement. Navigation: touch/pointer swipe past a 50px threshold, previous/next buttons, ArrowLeft/ArrowRight when the deck is focused, and progress dots. The transition is disabled under `prefers-reduced-motion` (`motion-reduce:transition-none`).
- **Cards:** shared `Card` style (navy `#1F2A47` in dark theme) with a gold (`#F5A623`) heading and big count/rank numerals; gold is used for headings, counts, the active progress dot, and primary buttons (the selected year button). The rank card shows a large "#rank" with "Rank {rank} of {activeMembers}" below it. The rarest-can card shows the title photo preview (same-origin, session cookie) or a muted "No photo" placeholder box; null fields render a muted message instead of an empty card. Achievement tiers use the existing bronze/silver/gold tier colors.
- **One-hand and accessibility:** previous/next buttons and progress dots are ≥44px tap targets; the deck is keyboard-focusable with a polite live region announcing "Card X of 7: <title>". The year selector uses ≥44px buttons with `aria-pressed` for the selected year. All strings live in the `wrapped` i18n block (`frontend/src/i18n/en.ts`).

### Progress bar text "34 of 52"

```
Progress: 34 of 52 editions owned
[████████░░░░░░░░]  65%
```

Text: white, 14px. Progress bar: gold fill (`#F5A623`), grey background (`#A0AEC0` at 30% opacity), height 8px, border-radius 9999px. Percentage shown right-aligned or below the bar.

### Search screen (E5-S2)

```
← Back                        ← back button, returns to /catalog
Search                        ← heading (<h1>)
┌─────────────────────────────┐
│ Search catalogue            │  ← visible input label above the input
│ [Search brand, flavour,     │  ← placeholder "Search brand, flavour,
│  edition, EAN or place"   ] │    edition, EAN or place"; HTML maxLength 200
└─────────────────────────────┘
( I have it ) ( I miss it ) ( Nobody has it yet )   ← FilterChips toggle chips;
( Rare ) ( Discovered by me )                        active chips gold accent
Sort by [Best match ▾]        ← SortControl labelled select: Best match (default),
                                Newest, Rarest, Name
Search results                ← list aria-label "Search results"
┌─────────────────────────────┐
│ [preview] Red Bull          │  ← photoUrl(titlePhotoId, true) or grey
│           · Regular         │    can-outline placeholder (also on image error)
│           Summer Fruit      │  ← edition name (bold); "brand · flavour" muted
│           ★ Rarity 4        │  ← gold rarity hint; muted "No owners yet" at 0
│           [In my collection]│  ← gold badge when owned
└─────────────────────────────┘
Offline — searching your saved catalogue.   ← offline indicator (app or browser offline)
```

Route `/search` (authenticated member route, served on refresh/deep links by the SPA fallback; unauthenticated direct visit shows the auth screen via the client guard); entered from the Catalogue tab "Search catalogue" button and both scan fallback controls (unknown-EAN "Search catalogue" button, scan bottom "Search or browse catalogue" link). The back button returns to `/catalog`. Results are debounced 200 ms; filter chips combine with AND and sort combines with filters. Each result row is a full-width tap target (min-h-11) navigating to `/editions/{id}`; the row has no overriding `aria-label` — a visually hidden "Open edition" prefix plus the visible text means screen readers hear "Open edition", brand · flavour, edition name, rarity/"No owners yet" and the "In my collection" badge. All matching rows render in place (no pagination in E5-S2, acceptable for the moderate friend-group catalogue target). States: loading, error+retry, empty catalogue, no results ("No editions match your search. Try a different word or clear filters."), offline indicator "Offline — searching your saved catalogue.". Mobile-first one-hand rules apply: prominent input and primary actions in thumb reach, all tap targets ≥44px (chips, select, rows), gold accents used sparingly. All strings live in the `search` i18n block (`frontend/src/i18n/en.ts`).

### Standard edition presentation (E11-S3)

Standard editions show the flavour name discreetly in all lists and contexts: EditionList, FlavourPage, MyCollection, Search, merge dialog, merge history, scan local result, and points breakdown. The literal text "Standard" never appears; only Special editions show their own name. On the edition page, the heading shows the flavour name with a small discreet Standard badge (pill, muted background, 12px text) and hides the rename editor (Standard editions cannot be renamed). Search matches brand/flavour, not the literal "Standard". Special editions are unchanged.
