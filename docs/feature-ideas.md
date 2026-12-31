# Feature ideas

> **Ideas only — not stories.** This is a prioritized backlog for owner
> prioritization. Nothing here is scheduled, no code has started, and no idea
> has been added to `IMPLEMENTATION.md`. An idea becomes work only when the
> owner turns it into a story there, one story at a time.
>
> Every idea below must respect the product invariants in `AGENTS.md`:
> phone-side scanning, resizing, search and Open Food Facts lookups; no
> background jobs, polling loops or websockets; single container with SQLite
> and photos; private photos for logged-in users only; passkeys only;
> offline-first with delta sync and an idempotent outbox; no GPS. Ideas that
> would break an invariant are marked as such instead of being worked around.

Value and effort are rough owner-facing tags, not estimates:

- **Value:** High / Medium / Low — fun, usefulness, or risk reduction for the group.
- **Effort:** S / M / L / XL — rough size if it ever becomes a story.

## Prioritized ideas

| # | Priority | Idea | Description | Value | Effort |
|---|---|---|---|---|---|
| 1 | P1 | Push notification tap deep-link | Tapping a push notification opens the relevant edition page or feed event instead of the home screen. Server payload already carries event type and id; the service worker `notificationclick` handler routes to a local path. No new server work beyond payload fields. | High | S |
| 2 | P1 | Member profile page | A read-only profile for a member: display name, points/rank, achievements earned, recent feed activity, and a link to their collection. Reuses existing ranking, achievements and feed data; no new stored profile data. | High | M |
| 3 | P1 | Achievement progress hints | Show, for unearned non-secret achievements, a short "how close" hint (e.g. counts already met) computed from data the phone already has. Secret achievements stay hidden until earned. | Medium | S |
| 4 | P2 | Wrapped shareable image export | Export one Wrapped card as an image generated on the phone with canvas, using only the member's own snapshot data and their own photos. No server image generation, no public photo URLs, no sharing of other members' data. | High | M |
| 5 | P2 | Account data export | Let a member download their own data (finds, wishlist, achievements, preferences) as a JSON file generated on the phone from the local store / existing APIs. No email service, no new public endpoints. | Medium | M |
| 6 | P2 | Bulk catalogue cleanup and merge suggestions | Suggest likely duplicates (similar names, same EAN/flavour) for member review, one merge at a time, reusing the existing reversible merge flow. Includes a duplicate-find detection reminder when a find would duplicate an existing find for the same edition. Suggestions only — never auto-merge. | Medium | L |
| 7 | P2 | Community EAN mapping suggestions | When a member maps an EAN to a different flavour/edition than another member did, surface the disagreement for review instead of silently overwriting. Member-confirmed only; respects the existing EAN conflict behaviour. | Medium | M |
| 8 | P2 | Offline photo caching | Show already-synced photo previews offline from a phone-side IndexedDB blob cache populated on authenticated fetch. The service worker still never intercepts `/photos`; caching happens in app code, private to the logged-in device, and is cleared on logout/account deletion. | High | M |
| 9 | P2 | OFF contribution staging smoke script | A documented, manual-only script that exercises the OFF contribution flow against staging (`https://world.openfoodfacts.net`, Basic `off:off`) with a throwaway product, so the manual check in `docs/operations.md` is repeatable. Never production, never in automated tests. | Medium | S |
| 10 | P3 | Yearly Wrapped custom card ordering | Let a member reorder or hide Wrapped cards before viewing, stored as a client-local preference only. Snapshot data and computation stay unchanged and immutable. | Low | S |
| 11 | P3 | Accessibility high-contrast mode | A user-selectable high-contrast theme on top of the existing dark/light themes, with AA-checked text tokens and ≥44px targets preserved. No new content or data. | Medium | M |
| 12 | P3 | Light-theme visual regression tests | Screenshot-based checks for key screens in the light theme (phone viewport) to catch contrast/layout regressions that unit tests miss. Test-only; no product behaviour change. | Medium | M |
| 13 | P3 | PWA share-target for EAN/text | Accept a shared EAN or product text from another app via the PWA share target, pre-filling manual entry / lookup. Phone-side only; shared content is never stored until the member confirms a save. | Low | M |
| 14 | P3 | Admin audit log UI | A read-only admin view of recent catalogue/admin actions (merges, corrections, deletes/restores, role changes) built from data already recorded (revisions, merge history, sync changes). No new logging of secrets, tokens or file paths. | Medium | M |
| 15 | Not planned | Multi-group support | Separate groups with their own catalogue, ranking and members. Explicitly large and not planned: it breaks the single shared-group invariant, the single-container data model and several privacy assumptions. Recorded here only so it is not re-proposed as a small change. | Low | XL |

## Guardrails for turning an idea into a story

- Write the story in `IMPLEMENTATION.md` first, with acceptance criteria and
  tests; do not start code from this file.
- Re-check the invariant list above in the story, especially: no background
  jobs or polling, phone-side OFF lookups (contributions stay opt-in and
  server-proxied only per ADR-016), private photos, passkeys only, and
  offline-first behaviour with a real-browser production-build test for any
  story claiming offline support.
- Prefer reusing existing data and flows (ranking, feed, merges, Wrapped
  snapshots) over adding tables, endpoints or server-side work.