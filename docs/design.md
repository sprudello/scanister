# Design system — colors, typography, components, mobile-first rules

Scanister is a mobile-first web app designed for one-hand use on iPhones. The design system prioritizes thumb reach, large tap targets, and a dark theme first with a light theme derived from the same tokens. All UI strings live in `frontend/src/i18n/en.ts` (English now, German later).

---

## Colors

### Dark theme (default)

| Token | Hex | Usage |
|---|---|---|
| `--color-canvas` | `#141C30` | Deep navy background; app canvas, page backgrounds |
| `--color-card` | `#1F2A47` | Lighter navy; cards, panels, sheets, modals |
| `--color-accent` | `#F5A623` | Golden yellow; primary buttons, points, achievements, active states. Use sparingly for emphasis. |
| `--color-text` | `#FFFFFF` | White text on dark backgrounds |
| `--color-text-muted` | `#A0AEC0` | Muted gray-blue for secondary text, labels, hints |

### Light theme (derived)

| Token | Hex | Usage |
|---|---|---|
| `--color-canvas` | `#F7F9FC` | Warm off-white background; app canvas, page backgrounds |
| `--color-card` | `#FFFFFF` | White cards, panels, sheets, modals |
| `--color-accent` | `#F5A623` | Same golden yellow accent (consistent across themes) |
| `--color-text` | `#141C30` | Dark navy text on light backgrounds |
| `--color-text-muted` | `#64748B` | Muted slate for secondary text, labels, hints |

**Token names in Tailwind:** defined in `frontend/src/index.css` under `@theme`:

```css
@theme {
  --color-canvas: #141C30;
  --color-card: #1F2A47;
  --color-accent: #F5A623;
  --color-text: #FFFFFF;
  --color-text-muted: #A0AEC0;
}
```

Light theme overrides these tokens when the user toggles themes (remembered per device).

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

### Sheets and modals

- Mobile-style bottom sheets that slide up from the bottom edge.
- Modal dialogs centered with backdrop overlay (50% black).
- Border radius: 12px top corners for sheets, 8px for modals.
- Safe-area insets respected at bottom.

### Safe-area insets

Respect iOS safe areas (notch, home indicator) using CSS `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`. Primary actions stay above the home indicator; navigation respects the notch.

### No hover-only actions

All interactive elements must be accessible via tap. Hover states are optional enhancements for desktop but never required for functionality.

---

## Mobile-first one-hand rules

- **Primary actions at bottom:** most-used buttons (Scan, Add to collection) in thumb reach zone (bottom third of screen).
- **Thumb reach:** avoid placing critical actions in the top corners (hard to reach on large phones).
- **Camera scanner full screen:** scanner view takes the entire viewport with minimal chrome; close button top-left or top-right.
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

- **Contrast:** WCAG AA minimum (4.5:1 for body text, 3:1 for large text/UI components). Gold accent on navy passes AA for large text; use white or muted gray for body text.
- **Focus-visible:** visible focus ring (2px gold outline) for keyboard navigation; never `outline: none` without a replacement.
- **Reduced motion:** respect `prefers-reduced-motion`; disable animations and transitions when set.
- **Labels:** all interactive elements have accessible labels (`aria-label`, `<label>` for inputs, alt text for images).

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

### Achievement badge

```
┌─────────────────────┐
│  🏆 Gold            │  ← gold icon + tier label
│  First Discovery    │  ← achievement name (bold)
│  Found your first   │  ← description (muted, 14px)
│  can in the group   │
└─────────────────────┘
```

Background: `--color-card`, border-radius 8px, padding 16px. Icon: 32px gold trophy. Secret achievements show a lock icon until earned.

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

### Points chip

```
┌──────────┐
│ ⭐ 150   │  ← gold star + points (bold)
└──────────┘
```

Background: transparent or subtle card background, border-radius 9999px (pill), padding 6px 12px. Gold text for points value.

### Progress bar text "34 of 52"

```
Progress: 34 of 52 editions owned
[████████░░░░░░░░]  65%
```

Text: white, 14px. Progress bar: gold fill (`#F5A623`), grey background (`#A0AEC0` at 30% opacity), height 8px, border-radius 9999px. Percentage shown right-aligned or below the bar.
