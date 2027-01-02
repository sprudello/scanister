# Architecture and reference

Architecture, data model, API reference, non-functional requirements, and assumptions. The plan and progress live in [`IMPLEMENTATION.md`](../IMPLEMENTATION.md). Read it before doing anything. When documents disagree, `IMPLEMENTATION.md` wins on *progress* and [`AGENTS.md`](../AGENTS.md) wins on *how to work*. Completed epics and milestones are in [`implementation-archive.md`](implementation-archive.md); open it only when you need the history of finished work.

## Project summary

Scanister is a web app for a group of friends who collect drink cans, like spotting licence plates: you have found a can or you have not. No trading. Scan the EAN on a can, pick the edition, and it's in your collection. Brand → flavour → edition hierarchy; special editions often share the EAN of the normal can, so an EAN usually finds only the flavour; some editions have their own EAN, and since E11-S5 one code can carry several targets (a scan asks "Which one do you have?" instead of guessing). A flavour can have several EANs (size, country). Everybody on the server is one group and sees everybody else; no friend requests. Most users have iPhones and install the web app on the home screen. Host load is the top rule: scanning, photo resizing, search and Open Food Facts lookups run on the phone; the server stores only small data and photos (and sanitises every uploaded photo server-side, ADR-019); no background work while nobody uses it; no websockets or polling; single container with SQLite and photos; memory limit/target.

---

## 1. Overview

### Purpose

Scanister lets a small group of friends track which drink can editions they have found, discover new editions together, and compete on points and achievements. The app is offline-first: the phone keeps a full catalogue copy and queues actions when offline, syncing exactly once when back online.

### Target users

- A small group of friends (5–20 people) who collect drink cans.
- Most users have iPhones and install the web app on the home screen as a PWA.

### Goals

- Scan EANs with the phone camera or manual entry; look up products locally first, then Open Food Facts directly from the phone.
- Build a shared catalogue of brands, flavours, editions, and EANs with typo corrections, merges, and revision history.
- Track who found what (discoverer = earliest effective find with photo), where (optional place text + country), and award points/rarity based on how rare an edition is in the group.
- Award achievements (50 data-driven definitions, 11 secret) and show a feed of discoveries, new entries, and achievements.
- Run offline-first: catalogue delta sync, outbox with client UUID idempotency, effective time clamp against wrong clocks.
- Keep host load minimal: single container, SQLite, no background jobs, no websockets or polling; memory limit 256 MiB, target idle RSS ≤150 MiB.
- Invite-only accounts with passkeys only (no passwords/TOTP); invite links created by any active member or admin, listing/revocation admin-only; admin recovery links for lost phones.

### Product feature set

See [`docs/features.md`](features.md) for detailed behavior. High-level features:

- **Catalogue:** brand → flavour → edition hierarchy; EANs map to flavours or editions, and since E11-S5 one EAN code can have several targets (e.g. a flavour target plus an edition-specific target); known editions can exist without owner (grey placeholder).
- **Scanning:** camera scanner (ZXing WASM local), manual EAN entry, search fallback; lookup order local EAN first then Open Food Facts v3 direct from phone; a known barcode with several targets asks "Which one do you have?" instead of auto-navigating (E11-S5). Implemented in E10-S1: opt-in contributions of missing products to Open Food Facts through the server per ADR-016 (whitelisted fields only, disabled without credentials, create-only preflight; see the residual-race note in docs/features.md).
- **Editions and finds:** discoverer = earliest effective find with photo; others add own photos; place optional free text + ISO country, no GPS.
- **Duplicates, corrections, merges:** similar-name warning while typing (since E11-S3 scoped to the same brand/flavour — see [ADR-017](adr/ADR-017-standard-edition-type-and-flavour-scoped-duplicates.md)); merges keep all data, reversible undo, visible merge history; typo corrections with revision history; permissions: any member may correct/merge/undo, admin-only delete.
- **Offline and sync:** phone keeps catalogue copy (IndexedDB `scanister-catalogue`, memory-only fallback with full wishlist parity), delta sync cursor with deeply validated atomic snapshot/delta apply, search on phone offline via the pure TS engine (`frontend/src/search`) over the local snapshot; lifecycle-driven sync manager that auto-flushes the outbox before each delta fetch (no timers); offline outbox for scans/photos/new entries with client UUID idempotency exactly-once and data-epoch session safety; effective time clamp against wrong clock; pending items always visible.
- **Catalogue browse:** brand → flavour → edition with progress "34 of 52"; one search field (typo-tolerant, on-device/offline via the pure TS `frontend/src/search` engine over the local catalogue copy); filters/sort; wish list; compare collections.
- **Points and ranking:** rarity 1–5 + fixed 10-point discoverer bonus; score = sum current rarity of owned canonical editions + discoverer bonuses (ADR-011 merge exception); ranking tie-break points desc, discoveries desc, account created earliest, user id.
- **Achievements:** 50 data-driven definitions in [`docs/achievements.md`](achievements.md), 11 secret shown as a locked placeholder (hidden code/name/description/icon/tier/rule type/sortOrder) until earned, bronze/silver/gold, rules data not code, evaluated synchronously on mutations and on read, earned rows never revoked on merge/undo.
- **Feed and push:** feed events (new discoveries, new collection entries, achievements, first-place takeover); endpoint pagination, no websocket/polling; push opt-in off by default per category, iOS home-screen only, permission after tap, bundled with 15-min cooldown aggregating on next mutation, generic payload, 404/410 disabling.
- **Wrapped:** completed year swipeable cards: cans owned, discoveries, rarest can, favourite brand, best place, achievements earned, rank in group; computed lazily into immutable `wrapped_snapshots` on first request after year ends, no background job.
- **Accounts and privacy:** invite-only, single-use hashed invite tokens (7d default) created by any active member or admin via `POST /api/invites` (admin listing/revocation via the admin endpoints); first-run admin; passkeys only (no passwords/TOTP), registration/login/management, admin recovery link single-use short TTL revokes old passkeys; sessions cookie; roles ADMIN/MEMBER; member self-delete policy (discoveries kept as Former member); admin disable/enable/delete, last-admin guard.

---

## 2. Components

| Component | Responsibility |
|---|---|
| **Phone browser/PWA** | Camera scanning (ZXing WASM), photo resizing/compression, on-device search (pure TS engine `frontend/src/search` over the IndexedDB catalogue copy `scanister-catalogue`, memory-only fallback with full wishlist parity), Open Food Facts lookups (direct from phone), offline outbox, pending unknown/offline scans (IndexedDB `scanister-pending-scans` with per-store serialization and a data-epoch guard; `PendingScansScreen` at `/pending-scans` with offline draft editing and a sync → local → OFF resolve flow), delta sync via lifecycle-driven SyncManager (no timers), local-first screen read adapters (`frontend/src/offline/localCatalog.ts`) powering offline-capable catalogue/collection/edition/find UI with a global pending banner, WebAuthn passkeys, Web Push subscriptions. |
| **App container (Spring Boot)** | Serve API + embedded React SPA + photos; SQLite database; sanitise every upload server-side (`PhotoSanitizer`: type/size/dimension checks, orientation and ICC handling, re-encode to metadata-free JPEG — ADR-019); enforce permissions; compute rarity/points/achievements; generate feed events; send push notifications; serve `/health`. |
| **SQLite file** | Single-writer database storing all metadata: users, sessions, passkeys, invites, recovery tokens, brands, flavours, editions, EANs, content revisions, edition merges, photos metadata, finds, wishlist items, push subscriptions, notification preferences, achievements, user achievements, feed events, client mutations, sync changes, wrapped snapshots. |
| **Photos volume** | Host directory storing full-size and preview images; private to logged-in users; never trusted by filename. |
| **Reverse proxy** | Terminate HTTPS; forward requests to the app host port 24751 (container 8080); pass `Host` and `X-Forwarded-Proto` headers. |
| **Push services (Apple/Google/Mozilla)** | Deliver Web Push notifications to iOS home-screen apps; Scanister sends a fixed generic digest payload with type and counts only, no names, codes or event ids. |

**No other services.** Single container, no database container, no background workers, no message queues.

---

## 3. Communication diagram

```mermaid
graph LR
    Phone[Phone/PWA] -->|HTTPS/JSON| App[App container :8080 (host :24751)]
    Phone -->|Direct HTTPS| OFF[Open Food Facts API]
    App -->|Opt-in contributions only (ADR-016)| OFF
    App --> SQLite[(SQLite file)]
    App --> Photos[/Photos volume/]
    App -->|Web Push| PushServices[Push services]
    Proxy[Reverse proxy] -->|HTTP| App
    
    style Phone fill:#141C30,stroke:#F5A623,color:#fff
    style App fill:#1F2A47,stroke:#F5A623,color:#fff
    style OFF fill:#1F2A47,stroke:#A0AEC0,color:#fff
    style SQLite fill:#1F2A47,stroke:#A0AEC0,color:#fff
    style Photos fill:#1F2A47,stroke:#A0AEC0,color:#fff
    style PushServices fill:#1F2A47,stroke:#A0AEC0,color:#fff
    style Proxy fill:#1F2A47,stroke:#A0AEC0,color:#fff
```

**Key points:**

- Phone calls Open Food Facts **directly** for normal lookups; the app server never calls OFF for lookups. The only exception: optional member-initiated contributions are proxied through the server per ADR-016 (whitelisted fields only, env-only credentials, disabled without credentials, create-only via preflight + per-EAN lock (residual race with other OFF clients possible)).
- No websockets or polling; all communication is request/response.
- Mutations trigger synchronous evaluation (rarity, achievements) and push notifications.
- Reverse proxy terminates HTTPS and forwards to the app host port 24751 (container port 8080).

---

## 4. Request/response principles

- **No background jobs:** all work happens synchronously during request handling or on the phone.
- **No websockets or polling:** client initiates all requests; server never pushes data except Web Push notifications (opt-in, bundled with cooldown).
- **Mutations trigger evaluation:** when a find is created, rarity/points are recomputed immediately; achievements are evaluated synchronously; feed events are generated; push notifications are sent if enabled and cooldown has passed.
- **Idempotency:** offline outbox uses client UUID idempotency keys; server deduplicates by key to ensure exactly-once processing.

---

## 5. Tech stack

| Technology | Version | Reason |
|---|---|---|
| Java | 25 (Temurin) | Long-term support, modern language features, Spring Boot compatibility. |
| Maven | 3.9+ | Build tool; wrapper (`mvnw`) ensures consistent builds. |
| Spring Boot | 4.2.1 | Web framework; embedded server simplifies deployment; Flyway integration for migrations. |
| SQLite | 3.x | Single-file database; no separate DB container; single-writer PRAGMAs enforce consistency. |
| JDBC | — | Direct SQL access; no JPA/Hibernate to keep memory footprint small and queries explicit. |
| Flyway | 10+ | Database migrations; versioned SQL scripts applied automatically on startup. |
| React | 19 | UI framework; functional components, hooks, concurrent rendering. |
| Vite | 6+ | Build tool; fast dev server, optimized production builds. |
| TypeScript | 5.x | Type safety; strict mode enabled. |
| Tailwind CSS | 4 | Utility-first CSS; design tokens in `@theme` for consistent theming. |
| Vitest | 2+ | Test runner; fast, Vite-native, compatible with Jest API. |
| ESLint | 9+ | Linting; enforces code style and catches bugs. |
| Prettier | 3+ | Code formatting; consistent style across the codebase. |
| ZXing WASM | — | Barcode scanning in the browser; served locally from app origin, lazy loaded. |
| WebAuthn | — | Passkey authentication; no passwords/TOTP; Face ID/Touch ID/security keys. |
| Web Push | — | Push notifications for iOS home-screen apps; opt-in per category, bundled with cooldown. |
| Docker Compose | v2 | Single-container deployment; port 24751 exposed to host. |

**Frontend build args:** when the app image is built, the frontend-build stage accepts `VITE_OPEN_FOOD_FACTS_BASE_URL` (default `https://world.openfoodfacts.org`) and `VITE_APP_VERSION` (default `1.0`) as Docker ARG/ENV values baked into the Vite bundle. Docker Compose maps the environment variables `OPEN_FOOD_FACTS_BASE_URL` → `VITE_OPEN_FOOD_FACTS_BASE_URL` and `OPEN_FOOD_FACTS_APP_VERSION` → `VITE_APP_VERSION` in the app service build args, so overrides set in `.env` are effective in the container image.

---

## 6. Data model

All timestamps are UTC ISO-8601 strings in SQLite (`TEXT` type). UUIDs are stored as `TEXT`. Booleans are `INTEGER` (0/1). Foreign keys enforce referential integrity. **IMPLEMENTATION.md section 4 and Flyway migrations are authoritative if anything differs.**

### users

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| display_name | TEXT | Unique, case-insensitive among active users only (partial unique index `idx_users_display_name_nocase ... WHERE deleted_at IS NULL`, V20); deleted rows are anonymised to "Former member" (V20 also anonymises pre-existing admin-deleted rows; their legacy finds/photos/preferences/Wrapped rows are not retroactively cleaned) |
| role | TEXT | `ADMIN` or `MEMBER` |
| created_at | TEXT | ISO-8601 UTC timestamp |
| disabled_at | TEXT | Nullable; set when admin disables account |
| deleted_at | TEXT | Nullable; set when member self-deletes or admin deletes account |

### user_sessions

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| user_id | TEXT | Foreign key to `users.id` |
| token_hash | TEXT | SHA-256 hash of session token; unique |
| created_at | TEXT | ISO-8601 UTC timestamp |
| expires_at | TEXT | ISO-8601 UTC timestamp; TTL from `AUTH_SESSION_TTL_HOURS` |

**Note:** Session tokens are stored in HttpOnly SameSite=Lax cookies.

### passkeys

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| user_id | TEXT | Foreign key to `users.id` |
| credential_id | TEXT | Unique WebAuthn credential ID (base64url) |
| public_key | TEXT | Base64-encoded public key |
| algorithm | TEXT | Signature algorithm (e.g. ES256) |
| label | TEXT | User-friendly name for the passkey |
| sign_count | INTEGER | Signature counter for replay protection |
| created_at | TEXT | ISO-8601 UTC timestamp |
| last_used_at | TEXT | Nullable; updated on successful authentication |

### webauthn_challenges

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| user_id | TEXT | Foreign key to `users.id`; nullable for registration |
| invite_id | TEXT | Nullable; foreign key to `user_invites.id` when challenge is for invite acceptance |
| recovery_id | TEXT | Nullable; foreign key to `recovery_tokens.id` when challenge is for account recovery |
| challenge_hash | TEXT | SHA-256 hash of WebAuthn challenge (never store raw challenge) |
| kind | TEXT | `REGISTRATION` or `AUTHENTICATION` |
| consumed_at | TEXT | Nullable; set when challenge is used |
| attempts | INTEGER | Number of verification attempts (default 0) |
| created_at | TEXT | ISO-8601 UTC timestamp |
| expires_at | TEXT | ISO-8601 UTC timestamp; short TTL (5 minutes) |

### user_invites

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| token_hash | TEXT | SHA-256 hash of invite token (never store raw token) |
| created_by | TEXT | Foreign key to `users.id` (member or admin who created invite) |
| created_at | TEXT | ISO-8601 UTC timestamp |
| expires_at | TEXT | ISO-8601 UTC timestamp; TTL from `AUTH_INVITE_TTL_HOURS` |
| used_at | TEXT | Nullable; set when invitee accepts invite |
| revoked_at | TEXT | Nullable; set when admin revokes invite |

### recovery_tokens

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| user_id | TEXT | Foreign key to `users.id` |
| token_hash | TEXT | SHA-256 hash of recovery token |
| created_by | TEXT | Foreign key to `users.id` (admin who generated link) |
| created_at | TEXT | ISO-8601 UTC timestamp |
| expires_at | TEXT | ISO-8601 UTC timestamp; TTL from `AUTH_RECOVERY_TTL_MINUTES` |
| used_at | TEXT | Nullable; set when recovery link is used |

### brands

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| name | TEXT | Display name; trimmed, non-empty, ≤120 characters |
| normalized_name | TEXT | Lowercase, accent-free, punctuation replaced with spaces for duplicate detection; exact normalized duplicates rejected within active entries (`WHERE deleted_at IS NULL`) |
| source | TEXT | `OURS` or `OPEN_FOOD_FACTS`; defaults to `OURS` |
| created_by | TEXT | Foreign key to `users.id` |
| deleted_at | TEXT | Nullable; set when admin soft-deletes (admin-only) |
| deleted_by | TEXT | Nullable; foreign key to `users.id` who deleted |
| created_at | TEXT | ISO-8601 UTC timestamp |
| updated_at | TEXT | ISO-8601 UTC timestamp |

**Index:** partial unique index on `normalized_name WHERE deleted_at IS NULL`.

### flavours

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| brand_id | TEXT | Foreign key to `brands.id` |
| name | TEXT | Display name; trimmed, non-empty, ≤120 characters; multiple flavours can have same name under different brands |
| normalized_name | TEXT | Lowercase, accent-free, punctuation replaced with spaces for duplicate detection within brand; exact normalized duplicates rejected within active entries (`WHERE deleted_at IS NULL`) |
| source | TEXT | `OURS` or `OPEN_FOOD_FACTS`; defaults to `OURS` |
| created_by | TEXT | Foreign key to `users.id` |
| deleted_at | TEXT | Nullable; set when admin soft-deletes (admin-only) |
| deleted_by | TEXT | Nullable; foreign key to `users.id` who deleted |
| created_at | TEXT | ISO-8601 UTC timestamp |
| updated_at | TEXT | ISO-8601 UTC timestamp |

**Index:** partial unique index on `(brand_id, normalized_name) WHERE deleted_at IS NULL`.

### editions

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| flavour_id | TEXT | Foreign key to `flavours.id` |
| name | TEXT | Display name; trimmed, non-empty, ≤120 characters; multiple editions can have same name under different flavours |
| normalized_name | TEXT | Lowercase, accent-free, punctuation replaced with spaces for duplicate detection within flavour; exact normalized duplicates rejected within active entries (`WHERE deleted_at IS NULL`) |
| edition_type | TEXT | `STANDARD` or `SPECIAL`; `NOT NULL DEFAULT 'SPECIAL'` with CHECK constraint (E11-S3, V13). STANDARD is the flavour's built-in default first edition: its name is always generated as "Standard" (normalized "standard") and never typed by users; each flavour has at most one active Standard; there is no dedicated unique index on `edition_type`/STANDARD (legacy duplicate Standard rows may exist in theory and are preserved and reported), but because every Standard edition stores `normalized_name='standard'`, the existing partial unique index `(flavour_id, normalized_name) WHERE deleted_at IS NULL` already backs active-Standard uniqueness for canonical Standard rows — on a race it raises `DataIntegrityViolationException`, which the service converts via requery into the friendly 409. Service-layer checks provide that friendly 409 `STANDARD_EDITION_EXISTS` with `existingEditionId`. SPECIAL editions require a non-reserved name — the normalized name "standard" is reserved for the STANDARD type. |
| merged_into_id | TEXT | Nullable; foreign key to `editions.id` when this edition was merged into another |
| source | TEXT | `OURS` or `OPEN_FOOD_FACTS`; defaults to `OURS` |
| created_by | TEXT | Foreign key to `users.id` |
| deleted_at | TEXT | Nullable; set when admin soft-deletes (admin-only) |
| deleted_by | TEXT | Nullable; foreign key to `users.id` who deleted |
| created_at | TEXT | ISO-8601 UTC timestamp |
| updated_at | TEXT | ISO-8601 UTC timestamp |

**Index:** partial unique index on `(flavour_id, normalized_name) WHERE deleted_at IS NULL`. The predicate includes rows with `merged_into_id` set (not soft-deleted), not only unmerged editions, so a merged alias's normalized name is reserved: renaming the canonical edition onto a merged alias's normalized name is rejected 409 `DUPLICATE_EDITION` with `existingEditionId` pointing at the merged alias. After undo (E3-S4) the restored source is again an ordinary active edition, so its name remains taken — this preserves reversible merge/undo naming. Migration V13 additionally adds a non-unique index `idx_editions_flavour_type ON editions(flavour_id, edition_type)` to speed up Standard lookups per flavour.

**Migration V13 (`V13__edition_type.sql`, E11-S3 — see [ADR-017](adr/ADR-017-standard-edition-type-and-flavour-scoped-duplicates.md)):** adds the `edition_type` column with `DEFAULT 'SPECIAL'` and CHECK constraint, plus the `idx_editions_flavour_type` index. It then converts legacy free-text "Standard" editions: every edition whose `normalized_name = 'standard'` or whose trimmed/lowercased `name` is exactly "standard" — including soft-deleted and merged rows — becomes `edition_type = 'STANDARD'`. Only the `edition_type` column changes; original `name`/`normalized_name` values are preserved (e.g. a lowercase "standard" stays lowercase). For each converted edition a sync-changes `EDITION` row is appended so phones pick up the change on next delta sync. A one-shot report table `edition_standard_migration_report` (columns: `flavour_id` PK, `brand_id`, `brand_name`, `flavour_name`, `edition_ids`, `edition_names`, `edition_count`, `active_count`, `reported_at`) records which flavours were affected for post-migration inspection. The report's `edition_ids` and `edition_names` are comma-separated lists with unspecified order; `active_count` counts non-deleted matching rows including merged aliases (`merged_into_id` not excluded). There is no dedicated unique index on `edition_type`/STANDARD, but since every Standard edition stores `normalized_name='standard'`, the existing partial unique index `(flavour_id, normalized_name) WHERE deleted_at IS NULL` already backs active-Standard uniqueness for canonical Standard rows; a race surfaces as `DataIntegrityViolationException`, which the service requery-and-conflicts into 409 `STANDARD_EDITION_EXISTS`.

**Note (owned counts):** since E3-S3 the `ownedEditionCount` fields and per-edition `owned` flag are cluster-aware: a find on any non-deleted edition of a merge cluster counts ownership for its canonical edition, so ownership and points count the canonical cluster. Brand/flavour `editionCount` stays the count of active canonical editions.

### eans

Since E11-S5 one EAN code can have several targets (for example a flavour target plus an edition-specific target for a special edition sharing the code). Migration V15 (`V15__ean_multiple_targets.sql`) rebuilds the table:

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key; internal surrogate, never exposed via API or sync DTOs |
| code | TEXT | EAN string (e.g. "4006381333931"); digits only, length 8, 12, or 13 (CHECK); no longer unique — one code can have many target rows |
| flavour_id | TEXT | Foreign key to `flavours.id`; nullable if the target is an edition |
| edition_id | TEXT | Foreign key to `editions.id`; nullable if the target is a flavour |
| source | TEXT | `OURS` or `OPEN_FOOD_FACTS`; defaults to `OURS` |
| created_by | TEXT | Foreign key to `users.id` |
| created_at | TEXT | ISO-8601 UTC timestamp |

**Constraints:** exactly one of `flavour_id` or `edition_id` must be set (XOR CHECK constraint). Code format validated with CHECK: 8, 12, or 13 digits only. Plain (non-unique) indexes on `code`, `flavour_id` and `edition_id`; partial unique indexes `idx_eans_code_flavour ON eans(code, flavour_id) WHERE flavour_id IS NOT NULL` and `idx_eans_code_edition ON eans(code, edition_id) WHERE edition_id IS NOT NULL` — one target per (code, flavour) and per (code, edition), but many different targets per code. The migration copies every existing row losslessly (`code`, `flavour_id`, `edition_id`, `source`, `created_by`, `created_at`) into a new internal surrogate id; no other table references `eans` (sync changes reference the EAN by entity type only), so the rebuild is safe. Soft deletes: there are no delete endpoints for EAN targets — a soft-deleted flavour/edition target row is retained and hidden from lookups (404 `EAN_NOT_FOUND` when nothing visible remains). Write paths (`POST /api/eans`, reassign, `ATTACH_EAN`/`REASSIGN_EAN`) validate the target and its flavour/brand ancestors as active before any idempotency check, returning 404 `FLAVOUR_NOT_FOUND`/`EDITION_NOT_FOUND` for a missing or soft-deleted target/ancestor — never `existing:true` for a deleted target.

### content_revisions

Created by migration `V10__content_revisions.sql` (E3-S2). Rows are append-only (no updates/deletes by corrections or soft delete/restore) and retained even when the corrected entity is soft-deleted. Exception: admin wipe (E9-S3, `POST /api/admin/wipe`) deletes all `content_revisions` rows, irreversibly. Index on `(entity_type, entity_id, changed_at DESC)` supports newest-first history lookups per entity.

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| entity_type | TEXT | `BRAND`, `FLAVOUR`, `EDITION` (CHECK constraint) |
| entity_id | TEXT | Polymorphic reference to the entity being revised (no single FK; resolves against brands/flavours/editions by `entity_type`) |
| field_name | TEXT | Field that was changed (currently always `name`) |
| old_value | TEXT | Previous value |
| new_value | TEXT | New value |
| changed_by | TEXT | Foreign key to `users.id` |
| changed_at | TEXT | ISO-8601 UTC timestamp |

### edition_merges

Created by migration `V11__edition_merges.sql` (E3-S3). CHECK constraint `source_edition_id <> target_edition_id`; indexes on `source_edition_id` and `target_edition_id`.

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| source_edition_id | TEXT | Foreign key to `editions.id` (the edition being merged away) |
| target_edition_id | TEXT | Foreign key to `editions.id` (the edition that survives) |
| merged_by | TEXT | Foreign key to `users.id` |
| merged_at | TEXT | ISO-8601 UTC timestamp |
| undone_by | TEXT | Nullable; foreign key to `users.id` who reversed the merge (set on undo, E3-S4) |
| undone_at | TEXT | Nullable; set when merge is reversed |

### catalog_admin_audit

Created by migration `V12__catalog_admin_audit.sql` (E3-S5). Append-only audit trail for admin soft-delete/restore of editions; rows are never updated or deleted by delete/restore and are retained across restores and repeated delete/restore cycles. Exception: admin wipe (E9-S3, `POST /api/admin/wipe`) deletes all rows in the table, irreversibly. Index on `(edition_id, created_at)` supports per-edition history lookups.

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| action | TEXT | `EDITION_DELETE` or `EDITION_RESTORE` (CHECK constraint) |
| edition_id | TEXT | Foreign key to `editions.id` |
| actor_id | TEXT | Foreign key to `users.id` (the acting admin) |
| created_at | TEXT | ISO-8601 UTC timestamp |

**Note:** each admin delete/restore inserts exactly one audit row with the acting admin's id and timestamp in the same transaction as the mutation. The table is server-side only (no endpoint exposes it); `editions.deleted_at`/`deleted_by` remain the current tombstone fields and the deleted-editions list derives from them.

### photos

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| edition_id | TEXT | Foreign key to `editions.id` |
| user_id | TEXT | Foreign key to `users.id` (uploader) |
| file_key | TEXT | Random UUID filename on disk; never trust client filename |
| preview_key | TEXT | Random UUID filename for preview thumbnail |
| bytes | INTEGER | File size in bytes (JPEG only, max PHOTO_MAX_BYTES) |
| preview_bytes | INTEGER | Preview thumbnail size in bytes (max PHOTO_PREVIEW_MAX_BYTES) |
| width | INTEGER | Image width in pixels (max PHOTO_MAX_DIMENSION) |
| height | INTEGER | Image height in pixels (max PHOTO_MAX_DIMENSION) |
| is_title | INTEGER (0/1) | 1 if this is the discoverer's first photo (title photo for edition); set when a find is created and the user becomes discoverer |
| find_id | TEXT | Nullable; foreign key to `finds.id` (added in V7); links the photo to its find |
| created_at | TEXT | ISO-8601 UTC timestamp |
| deleted_at | TEXT | Nullable; set when photo is soft-deleted |

**Note:** Created by migration V6 (`V6__photos.sql`); the `find_id` column is added in migration V7 (E1-S7). Open Food Facts photos are never stored on the server; they are hotlinked with attribution or a placeholder is shown. Stored files are always sanitised, metadata-free JPEGs (ADR-019, E12-S4; no database schema migration); limits enforced by PHOTO_MAX_BYTES, PHOTO_PREVIEW_MAX_BYTES, and PHOTO_MAX_DIMENSION.

### finds

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| edition_id | TEXT | Foreign key to `editions.id` |
| user_id | TEXT | Foreign key to `users.id` |
| photo_id | TEXT | Nullable; foreign key to `photos.id` for the primary photo of this find |
| client_found_at | TEXT | Nullable; ISO-8601 UTC timestamp from phone (may be wrong clock); when the client omits it, `received_at` is stored — never null in API responses |
| effective_found_at | TEXT | ISO-8601 UTC timestamp clamped against server time |
| received_at | TEXT | ISO-8601 UTC timestamp (server time when mutation arrived) |
| place_text | TEXT | Nullable; optional free text up to 100 characters, trimmed (e.g. "Berlin, Germany") |
| place_country | TEXT | Nullable; ISO 3166-1 alpha-2 country code from fixed list, stored uppercase (e.g. "DE"); lowercase input normalized |
| discovery_bonus | INTEGER | Default 0; set to 10 when this find awarded the discoverer bonus (earliest effective find with photo, ordered `effective_found_at`, `received_at`, id — a later-uploaded backdated find with an earlier effective time takes over as discoverer and moves the stored 10). On merge only earliest effective find in canonical cluster keeps it; other finds' bonuses are set to 0 while merged (no stored suspended value). On undo (E3-S4) each restored cluster recomputes its discoverer/+10 bonus from stored effective times (no stored suspended value), restoring the pre-merge cluster bonuses; a find created while the merge was active with an earlier effective time in a restored cluster becomes that split cluster's discoverer under the earliest-effective rule. Account deletion removes from active ranking. Since E4-S1 this stored column is the source of `discovererBonus`/`activeBonus` in edition DTOs and the bonus sum in `/api/points/me`; no schema change was needed. |
| created_at | TEXT | ISO-8601 UTC timestamp |

**Unique constraint:** (`edition_id`, `user_id`) — one active find per user per edition (enforced by UNIQUE constraint, not partial index). Idempotency is handled by `client_mutations` table, not stored in finds.

**Indexes:** `idx_finds_edition_id` on `finds(edition_id)`, `idx_finds_user_id` on `finds(user_id)`.

**Partial unique indexes (V7):** migration V7 adds partial unique indexes enforcing one title photo per edition (`photos(edition_id) WHERE is_title = 1`) and at most one photo per find (`photos(find_id) WHERE find_id IS NOT NULL`).

**Effective time clamp:** `effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS days, received_at)` (inclusive bounds). Default `SCAN_MAX_BACKDATE_DAYS=30`; configured via `scanister.scan.max-backdate-days` property or `SCAN_MAX_BACKDATE_DAYS` environment variable. Values must be >= 0 (negative rejected at startup). A missing `client_found_at` defaults to `received_at`. The clamp applies to both direct `/api/finds` and outbox/mutation `CREATE_FIND` finds. Discoverer, title photo and +10 bonus use `effective_found_at`; ties are broken by `received_at` then id.

### wishlist_items

| Column | Type | Notes |
|---|---|---|
| user_id | TEXT | Foreign key to `users.id` (`ON DELETE CASCADE`); composite primary key with edition_id |
| edition_id | TEXT | Foreign key to `editions.id` (`ON DELETE CASCADE`); composite primary key with user_id |
| created_at | TEXT | ISO-8601 UTC timestamp ("wished since") |

**Primary key:** (`user_id`, `edition_id`). **Indexes:** `idx_wishlist_items_edition` on `wishlist_items(edition_id)` and `idx_wishlist_items_user_created` on `wishlist_items(user_id, created_at DESC)`.

**Migration V14 (`V14__wishlist_items.sql`, E5-S3).** Private wish list per user; rows are kept for merged aliases and soft-deleted editions — reads resolve the canonical edition at read time, dedupe per canonical keeping the earliest `created_at`, and hide deleted/missing editions (and deleted/missing flavour/brand ancestors) until restored. Note: soft deletes do not fire the FK cascade — only hard row deletes do. Admin delete explicitly deletes the user's wishlist rows; the future self-deletion story must also delete them explicitly per [ADR-014](adr/ADR-014-account-deletion-keeps-discoveries-as-former-member.md). No `sync_changes` rows are recorded for wishlist changes; the full personal wishlist is carried in every sync snapshot/delta response.

### push_subscriptions

| Column | Type | Notes |
|---|---|---|
| id | TEXT (UUID) | Primary key |
| user_id | TEXT | Foreign key to `users.id` |
| endpoint | TEXT | Unique Web Push endpoint URL |
| p256dh | TEXT | Base64-encoded P-256 DH public key |
| auth | TEXT | Base64-encoded auth secret |
| failure_count | INTEGER | Number of consecutive failures (default 0); reset on success |
| disabled_at | TEXT | Nullable; set when disabled (404/410 from push service; row retained) |
| last_success_at | TEXT | Nullable; updated on successful push delivery |
| created_at | TEXT | ISO-8601 UTC timestamp |

### notification_preferences

| Column | Type | Notes |
|---|---|---|
| user_id | TEXT | Foreign key to `users.id` (`ON DELETE CASCADE`); primary key |
| discoveries | INTEGER (0/1) | Default 0 (opt-in off), `CHECK (discoveries IN (0, 1))` |
| finds | INTEGER (0/1) | Default 0, `CHECK (finds IN (0, 1))` |
| achievements | INTEGER (0/1) | Default 0, `CHECK (achievements IN (0, 1))` |
| ranking | INTEGER (0/1) | Default 0, `CHECK (ranking IN (0, 1))` |
| last_notified_at | TEXT | Nullable; last bundled-dispatch attempt instant (never exposed via the API) |
| last_notified_rowid | INTEGER | Nullable; `feed_events` rowid watermark claimed by the last bundled-dispatch attempt (monotonic event cursor; never exposed via the API) |

### achievements

| Column | Type | Notes |
|---|---|---|
| code | TEXT | Primary key; unique identifier (e.g. `first-discovery`) |
| name | TEXT | Display name |
| description | TEXT | Description shown in UI |
| icon | TEXT | Icon identifier or path |
| tier | TEXT | `BRONZE`, `SILVER`, `GOLD` |
| secret | INTEGER (0/1) | 1 if secret (hidden until earned) |
| rule_type | TEXT | Rule type (e.g. `count`, `streak`) |
| rule_config | TEXT | JSON data defining the rule (e.g. `{"target": 1}`) |
| active | INTEGER (0/1) | 1 if achievement is active; inactive achievements are not evaluated |
| sort_order | INTEGER | Display order in UI |

### user_achievements

| Column | Type | Notes |
|---|---|---|
| user_id | TEXT | Foreign key to `users.id`; composite primary key with achievement_code |
| achievement_code | TEXT | Foreign key to `achievements.code`; composite primary key with user_id |
| earned_at | TEXT | ISO-8601 UTC timestamp |
| trigger_event_id | TEXT | Nullable plain TEXT column with no foreign key constraint. Populated by `FeedAchievementHook` (E7-S1) with the id of the `ACHIEVEMENT` `feed_events` row written for that earned achievement; `FeedRepository.updateTriggerEventId` sets it only while it is still `NULL` |

**Primary key:** (`user_id`, `achievement_code`). Earned rows are never revoked on merge/undo. Admin delete explicitly deletes the deleted user's rows via `AchievementRepository.deleteByUserId` because the user row is soft-deleted and the FK cascade does not fire.

### feed_events

Created by migration `V17__feed_events.sql` (E7-S1).

| Column | Type | Notes |
|---|---|---|
| id | TEXT | Primary key; generated as a UUID by the feed code |
| type | TEXT | `NOT NULL`; `CHECK` in `('DISCOVERY', 'FIND', 'ACHIEVEMENT', 'FIRST_PLACE_TAKEOVER')` |
| actor_user_id | TEXT | Nullable; foreign key to `users.id` (actor); null when Former member |
| actor_name_snapshot | TEXT | `NOT NULL`; snapshot of actor's display name at event time |
| edition_id | TEXT | Nullable; foreign key to `editions.id` |
| edition_name_snapshot | TEXT | Snapshot of edition name at event time |
| meta_json | TEXT | `NOT NULL DEFAULT '{}'`; JSON payload with event details (e.g. achievement tier, points) |
| created_at | TEXT | `NOT NULL`; ISO-8601 UTC timestamp |

Indexes: `idx_feed_events_created_at` on `(created_at DESC, id DESC)` and `idx_feed_events_actor_user_id` on `(actor_user_id)`. Events are inserted in the same transaction as the mutation that caused them (achievement events inside the evaluation savepoint, takeover events in a `beforeCommit` check). Past rows keep their actor/edition name snapshots; the only update to existing rows is admin account deletion, which sets `actor_name_snapshot` to `'Former member'` and `actor_user_id` to `NULL` for that user's past events (`FeedRepository.anonymizeActor`) without deleting the rows.

### client_mutations

| Column | Type | Notes |
|---|---|---|
| user_id | TEXT | Foreign key to `users.id`; composite primary key with client_mutation_id |
| client_mutation_id | TEXT | Client UUID idempotency key; composite primary key with user_id |
| result_json | TEXT | Serialized JSON of the applied mutation's result (NOT NULL; written in the same transaction as the mutation). Stored as a wrapper `{"type": "<TYPE>", "result": {...}}` so replays return the original type; the parser falls back to a legacy raw result when the wrapper is absent |
| created_at | TEXT | ISO-8601 UTC timestamp (server time when mutation arrived) |

**Primary key:** (`user_id`, `client_mutation_id`). This is the outer idempotency layer; server deduplicates by this key to ensure exactly-once processing, scoped per user. Created by migration V9. The first successful application of a `(user_id, clientMutationId)` stores the serialized result (as a `{"type", "result"}` wrapper) in the same transaction and returns `applied`; a later request with the same key returns the stored result with `replayed` and applies/records nothing — the replay check runs after validating `clientMutationId`/supported `type` but before payload/photo validation or base64 decode, so replays do not revalidate the payload or decode the photo (a retry with an omitted photo succeeds), while the same id with a different `type` is rejected 400 `VALIDATION_ERROR`. MutationService re-checks `client_mutations` as the first statement inside the TransactionTemplate before dispatch; a concurrent duplicate that passed the early lookup sees the committed stored result and returns replayed (no 409/duplicate error), after cleaning any prepared photo files. On any failure the mutation's DB transaction (entities, sync changes, idempotency row) rolls back, so failures are not cached and the same id can be retried with a corrected request; photo files prepared outside the transaction are deleted on any post-write failure.

### sync_changes

| Column | Type | Notes |
|---|---|---|
| seq | INTEGER | Primary key autoincrement; delta sync cursor |
| entity_type | TEXT | `BRAND`, `FLAVOUR`, `EDITION`, `EAN`, `FIND`, `USER` (CHECK constraint) |
| entity_id | TEXT | Polymorphic entity id (no foreign key; soft-deleted rows remain) |
| changed_at | TEXT | ISO-8601 UTC timestamp |

**Notes:** `seq` is an AUTOINCREMENT monotonic cursor; clients pass their last synced seq as `cursor`. Change rows are appended in the same transaction as the mutation they describe. V8 already carries `merged_into_id` and `deleted_at` tombstones on editions, merges (E3-S3) record a `FIND` row for each cluster find plus an `EDITION` row for each cluster edition (source and target included) in the same transaction, and undo (E3-S4) records a `FIND` row per find and an `EDITION` row per edition in both split clusters (restored source cluster including child merges into it; target cluster excluding source including side branches) in the same transaction. Soft-delete and restore of editions (E3-S5) each record one `EDITION` change for the deleted/restored edition in the same transaction as the mutation (plus one append-only `catalog_admin_audit` row, see above). Index `idx_sync_changes_entity(entity_type, entity_id)` supports lookups per entity. There is no automatic pruning/retention; admin wipe (E9-S3) deletes all old rows and leaves a single `USER` fence row at `oldHigh + 2` (see the `POST /api/admin/wipe` Admin API entry and the Admin wipe resync fence note below). A cursor older than min seq − 1 or greater than max seq forces a full snapshot. Migration V9 (E2-S3) adds the `client_mutations` idempotency table used by `POST /api/sync/mutations`.

**Corrections and sync (E3-S2):** every non-no-op name correction records sync change entries in the same transaction as the revision: a brand rename records `BRAND` plus an `EDITION` change for every affected edition under the brand; a flavour rename records `FLAVOUR` plus an `EDITION` change for every affected edition under the flavour; an edition rename records `EDITION`. Affected editions are active only (not soft-deleted, not merged away), so deleted/merged hidden editions are skipped and clients update search/denormalized names for visible editions. This lets offline clients rebuild the denormalized edition `brandName`/`flavourName`/`searchText` from delta pages. The revision history itself (`content_revisions`) is append-only and survives soft delete of the corrected entity (admin wipe E9-S3 is the exception: it deletes all `content_revisions` rows irreversibly); since E3-S3 GET revisions on a merged alias resolves to its canonical edition and returns cluster history across all non-deleted editions in the cluster (newest first, each revision keeping its own `entity_id`).

### wrapped_snapshots

| Column | Type | Notes |
|---|---|---|
| user_id | TEXT | Foreign key to `users.id` (`ON DELETE CASCADE`); composite primary key with year |
| year | INTEGER | Year (e.g. 2026); composite primary key with user_id |
| payload_json | TEXT | JSON payload with Wrapped stats (cans owned, discoveries, rarest can, etc.) |
| created_at | TEXT | ISO-8601 UTC timestamp; computed lazily on first request after year ends |

**Primary key:** (`user_id`, `year`). Immutable once created. Year boundaries computed in group time zone (`GROUP_TIME_ZONE`, default `Europe/Zurich`); timestamps stored as UTC instants. Migration `V19__wrapped_snapshots.sql` (E8-S1) creates the table; no extra columns. Insert uses `ON CONFLICT(user_id, year) DO NOTHING` followed by a re-read so a concurrent first view wins.

### app_metadata

| Column | Type | Notes |
|---|---|---|
| key | TEXT | Primary key (e.g. `schema_version`, `last_sync_cursor`) |
| value | TEXT | JSON or string value |
| updated_at | TEXT | ISO-8601 UTC timestamp |

**Note:** For optional OFF contributions (ADR-016, E10-S1), `app_metadata` holds `off_app_uuid_salt`: a random 32-byte install salt (base64url) created once and used to derive the per-member `app_uuid` as hex HMAC-SHA256 over the user id. No new table or migration is required; OFF write credentials live only in `.env`, never here.

---

## 7. API summary

All endpoints return JSON. Error responses use the shape `{"error":{"code":"...","message":"..."}}`. Public endpoints are marked with 🔓; all others require a session cookie or passkey authentication. Unauthenticated requests to non-public endpoints return 401 `UNAUTHENTICATED`.

Request body caps: every JSON endpoint caps its request body at **100,000 bytes** at intake (and 100,000 characters when parsing), and `POST /api/sync/mutations` at **750,000 bytes** (and 750,000 characters), enforced by the shared `JsonBody.read`/`JsonBody.readBounded` bounded read (same 400 `INVALID_REQUEST` "Request body too large" for a `Content-Length` over the cap or streamed bytes over the cap, before the body is buffered whole). `RequestBodyLimitFilter` is an early cap for the five public JSON POST endpoints only (`/api/auth/setup`, `/api/auth/passkeys/options`, `/api/auth/passkeys/complete`, `/invite/{token}/accept`, `/recover/{token}/complete`); it runs after `RequestLoggingFilter` and before `AuthFilter` and Spring MVC and rejects a `Content-Length` over 100,000 bytes directly or wraps the request with a bounded stream for chunked bodies (stream and `getReader()`). It does not wrap other endpoints, so protected endpoints keep their authentication/authorisation order (401 `UNAUTHENTICATED`, 403 `ADMIN_REQUIRED`) and their controllers apply the same cap after those checks. It skips nothing else and has no multipart handling (multipart photo uploads are not matched by these POST JSON paths and keep the existing `spring.servlet.multipart` limits). The Tomcat connector settings `server.tomcat.max-swallow-size: 1MB` / `server.tomcat.max-http-form-post-size: 100KB` in `application.yml` are the connector-level bound — Tomcat 11 has no raw JSON body size limit; `max-swallow-size` only bounds how much of an already-rejected request body Tomcat swallows (1 MB, above the 750,000-byte mutations cap and the 524,288-byte multipart request cap, and below Tomcat's 2 MB default), and `max-http-form-post-size` caps `application/x-www-form-urlencoded` form posts (no endpoint parses form parameters).

### Auth

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/auth/status` | 🔓 Returns `{authenticated, setupRequired, user?}` |
| POST | `/api/auth/setup` | 🔓 First-run admin setup; only allowed when zero users exist. Returns WebAuthn creation options (`{publicKey: ...}`); completed via `/api/auth/passkeys/complete`; creates the first ADMIN and a session |
| POST | `/api/auth/passkeys/options` | 🔓 Body `{purpose: "authentication" (default) \| "registration"}`; authentication returns request options (discoverable credentials), registration returns creation options for first-run setup or the current authenticated user |
| POST | `/api/auth/passkeys/complete` | 🔓 Body `{credential, displayName?, label?}`; completes setup/login/registration/invite registration; single-use challenge; generic `AUTHENTICATION_FAILED` on auth failures |
| POST | `/api/auth/logout` | Requires session; revokes session and clears cookie |
| GET | `/api/auth/me` | Get current user profile |

### Account

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/account` | Get own account details |
| PATCH | `/api/account` | Update own account (display_name, notification preferences) |
| DELETE | `/api/account` | Self-delete account (E9-S1): body `{confirmDisplayName}` must exactly match the caller's display name; discoveries kept as Former member via the shared `AccountDeletionService` |
| GET | `/api/account/passkeys` | List own passkeys |
| POST | `/api/account/passkeys/options` | Generate WebAuthn registration options for new passkey |
| POST | `/api/account/passkeys/complete` | Complete WebAuthn registration for new passkey |
| PATCH | `/api/account/passkeys/{id}` | Rename passkey label |
| DELETE | `/api/account/passkeys/{id}` | Delete a passkey |

### Invites

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/invites` | Authenticated member or admin (E12-S3): creates a single-use hashed invite, stored with `created_by` set to the caller; returns `{id, token, url, expiresAt}` with `Cache-Control: no-store`; the raw token is returned once and never logged |

### Admin

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/admin/users` | List all users |
| GET | `/api/admin/users/invites` | Admin only (`ADMIN_REQUIRED` for members): list invites with status PENDING/USED/REVOKED/EXPIRED; no raw tokens returned |
| POST | `/api/admin/users/invites` | Admin only: create invite (returns token) |
| DELETE | `/api/admin/users/{id}/invite` | Admin only: revoke user's pending invite (`{id}` is the invite id from creation) |
| POST | `/api/admin/users/{id}/recovery` | Generate recovery link for user; returns `{token, url, expiresAt}` |
| PUT | `/api/admin/users/{id}` | Update user (`{disabled: boolean, role: "ADMIN"|"MEMBER"}`) |
| DELETE | `/api/admin/users/{id}` | Delete user via the shared `AccountDeletionService` (E9-S1, same consequences as self-delete): discoverer finds kept as "Former member" with title photo, other finds and extra photos removed, and sessions, passkeys, push subscriptions, wishlist, `user_achievements`, `notification_preferences`, `wrapped_snapshots`, `client_mutations`, `recovery_tokens` and `webauthn_challenges` deleted explicitly (soft-deleting the user row does not fire FK cascades) |
| POST | `/api/admin/editions/{id}/delete` | Soft-delete edition (admin only; E3-S5). Sets `deleted_at`/`deleted_by`, updates `updated_at`, records an `EDITION` sync change and inserts one append-only `catalog_admin_audit` row (`EDITION_DELETE`, actor = calling admin) in one transaction; returns 200 `{id, name, flavourId, editionType, deleted: true, deletedAt, deletedBy}`. Errors: unknown id → 404 `EDITION_NOT_FOUND`; already deleted → 409 `EDITION_ALREADY_DELETED`; merged alias → 409 `EDITION_MERGED` with details `{canonicalEditionId}`; canonical edition with active merged children → 409 `EDITION_HAS_MERGES` (undo merges first). Errors leave state/sync/audit unchanged. Deleted editions are hidden from public/member reads (edition detail 404, flavour/brand lists and counts, collections hide the cluster) and EAN lookup returns 404 `EAN_NOT_FOUND` for a deleted stored target; sync snapshots keep the tombstone DTO. |
| POST | `/api/admin/editions/{id}/restore` | Restore soft-deleted edition (admin only; E3-S5). Clears `deleted_at`/`deleted_by`, updates `updated_at`, records an `EDITION` sync change and inserts one append-only `catalog_admin_audit` row (`EDITION_RESTORE`, actor = calling admin) in one transaction; returns 200 `{id, name, flavourId, editionType, deleted: false, deletedAt: null, deletedBy: null}`. Errors: unknown id → 404 `EDITION_NOT_FOUND`; not deleted → 409 `EDITION_NOT_DELETED`; merged alias → 409 `EDITION_MERGED` with `{canonicalEditionId}`; normalized name collision with another active edition in the same flavour → 409 `DUPLICATE_EDITION` with details `{existingEditionId}` (deleted edition stays deleted); since E11-S3, restoring a soft-deleted STANDARD edition when the flavour already has another active Standard → 409 `STANDARD_EDITION_EXISTS` with `{existingEditionId}` (a flavour has at most one active Standard). All finds/photos/EAN rows, bonuses and discoverer/title are unchanged. |
| GET | `/api/admin/editions/deleted` | List soft-deleted editions (admin only; E3-S5): newest-first (`deleted_at DESC`, id tie-break) array of `{id, name, flavourId, editionType, flavourName, brandId, brandName, deleted: true, deletedAt, deletedBy, deletedByName}` (`deletedByName` = deleting admin's display name or "Former member"; null when `deleted_by` is null). |
| POST | `/api/admin/wipe` | Wipe all catalogue/content/activity data except user data (admin only; E9-S3). The admin role is checked first via `AuthContext.requireAdmin` (no session → 401 `UNAUTHENTICATED`, member → 403 `ADMIN_REQUIRED`), before the body is read or parsed, so a member with a malformed or oversized body still gets 403 `ADMIN_REQUIRED`. The body is then read via the shared bounded read `JsonBody.readBounded(request, JsonBody.MAX_BODY_BYTES)` (100,000-byte cap; a `Content-Length` or streamed bytes over the cap → 400 `INVALID_REQUEST` "Request body too large"); a blank body → 400 `INVALID_REQUEST` "Request body is required"; then `JsonBody.parse` (strict trailing-token rejection, 100,000-character cap) — malformed or non-object body → 400 `INVALID_REQUEST`; missing key, non-string value, or value not exactly `WIPE ALL DATA` (case-sensitive, no trim) → 400 `CONFIRMATION_MISMATCH`. Rejected requests change no data; the request body is never logged. Success → 200 `{ok: true}` with `Cache-Control: private, no-store`. The wipe runs in one `@Transactional` service (`AdminWipeService`): it deletes `feed_events`, `wrapped_snapshots`, `user_achievements`, `wishlist_items`, `catalog_admin_audit`, `edition_merges`, `content_revisions`, `edition_standard_migration_report`, `eans`, `finds`, `photos`, `editions`, `flavours`, `brands`, `client_mutations` and all old `sync_changes` rows, and keeps `users`, `user_sessions`, `passkeys`, `webauthn_challenges`, `user_invites`, `recovery_tokens`, `push_subscriptions`, `notification_preferences`, `app_metadata` and `achievements` definitions. The `notification_preferences` rows are kept with their category flags (`discoveries`, `finds`, `achievements`, `ranking`), but their dispatch bookkeeping `last_notified_at`/`last_notified_rowid` is reset to NULL: `feed_events` has no AUTOINCREMENT and its rowids restart at 1 after deletion, so a kept watermark would hide new events forever; with `last_notified_at` NULL, pending events are counted again from the user's creation instant. Photo rows are collected via `PhotoRepository.findAll()` before deletion; full and preview files are deleted after commit via `TransactionSynchronization.afterCommit` (immediate fallback when no synchronization is active) through `PhotoService.discardUploadedFiles`, best-effort via quiet deletion (IO failures inside the helper are swallowed and do not fail the wipe); unexpected exceptions escaping the helper are logged by exception class only. Sync fence (ordinary DML relying on `sync_changes` AUTOINCREMENT monotonicity): after deleting all old `sync_changes` rows, a dummy `USER` row consumes `seq = oldHigh + 1` (where `oldHigh` is the pre-wipe high-water mark), the real `USER` fence row (actor = calling admin id, current time) gets `seq = oldHigh + 2`, and `DELETE FROM sync_changes WHERE seq < (SELECT MAX(seq) FROM sync_changes)` removes the dummy, leaving exactly one fence row (an empty database yields fence seq 2), so old cursors `<= oldHigh` get a `fullReset: true` snapshot on next sync (see [Offline](#offline)). |

### Catalogue

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/catalog/brands` | List all brands with flavour and edition counts, plus `ownedEditionCount` (editions of the brand owned by the caller) |
| GET | `/api/catalog/brands/{id}` | Get brand details with flavours; the brand itself includes a brand-level `ownedEditionCount`, and each flavour includes `editionCount` and `ownedEditionCount`. Since E12-S1 each flavour also includes an `editions` array of cluster-aware edition summaries identical to `GET /api/catalog/flavours/{id}` (fields: `id`, `flavourId`, `name`, `normalizedName`, `editionType`, `source`, `createdBy`, `createdAt`, `updatedAt`, `titlePhotoId`, `discovererId`, `discovererName`, `discovered`, `ownerCount`, `points`, `owned`), ordered by name case-insensitive then id, active non-deleted non-merged editions only (under active flavours), loaded with bulk queries (`EditionRepository.findByBrandIdActive` and `findEditionIdsOwnedByUserInBrand`, no per-flavour queries); existing brand/flavour fields are unchanged |
| POST | `/api/catalog/brands` | Create brand (any member) |
| PATCH | `/api/catalog/brands/{id}` | Correct brand name (any authenticated member). Body `{name}`; trimmed, then validated like creation (non-empty, ≤120 Unicode code points, contains letters/digits) else 400 `VALIDATION_ERROR`. Name validation runs before entity existence/deleted checks: an invalid name against a missing or deleted brand returns 400 first. Returns the updated brand DTO. No-op: trimmed name equals current name → 200 current DTO with no revision, no sync change and unchanged `updated_at`; a case/diacritics/punctuation-only change is allowed (recomputes `normalized_name`, appends a revision, duplicate check excludes self). Duplicate against another active brand → 409 `DUPLICATE_BRAND` (transaction rolls back: no revision/sync row). Deleted brand → 404 `BRAND_NOT_FOUND`. A non-no-op correction updates name/normalized_name/updated_at, appends a content revision and records sync changes (`BRAND` plus an `EDITION` change for every affected active edition under the brand) in one transaction. |
| GET | `/api/catalog/brands/{id}/revisions` | Revision history for a brand (authenticated). 200 newest-first array of `{id, entityType, entityId, fieldName, oldValue, newValue, changedBy, changedByName, changedAt}` (`changedAt` UTC ISO-8601; `changedByName` = editor display name or "Former member" when the editor account was deleted); empty array if none. 404 `BRAND_NOT_FOUND` for a deleted brand. |
| GET | `/api/catalog/flavours/{id}` | Get flavour details with editions. Each edition summary includes `titlePhotoId`, `ownerCount`, `discovererId`, `discovererName`, `discovered`, `owned` (true when the current active user has a find on the edition; the frontend uses it to hide the "Yours" action on already-owned editions), and the nested `points` object `{rarity, ownerCount, activeMembers, discovererBonus, activeBonus}` (E4-S1; same semantics as the edition detail row). The flavour itself includes `ownedEditionCount`. |
| POST | `/api/catalog/flavours` | Create flavour (any member) |
| PATCH | `/api/catalog/flavours/{id}` | Correct flavour name (any authenticated member). Same body/validation/no-op semantics as brand rename (including validation-before-existence precedence); returns the updated flavour DTO. Duplicate against another active flavour of the same brand → 409 `DUPLICATE_FLAVOUR` (rollback, no revision/sync row); deleted flavour → 404 `FLAVOUR_NOT_FOUND`. A non-no-op correction records sync changes (`FLAVOUR` plus an `EDITION` change for every affected active edition under the flavour) in one transaction. Corrections and revision reads are also 404 when an ancestor is soft-deleted: an active flavour under a soft-deleted brand returns 404 `BRAND_NOT_FOUND`, and an active edition under a soft-deleted flavour returns 404 `FLAVOUR_NOT_FOUND` (an entity deleted itself still returns its own `BRAND_NOT_FOUND` / `FLAVOUR_NOT_FOUND` / `EDITION_NOT_FOUND`). |
| GET | `/api/catalog/flavours/{id}/revisions` | Revision history for a flavour (authenticated); same payload/order/error semantics as brand revisions; 404 `FLAVOUR_NOT_FOUND` for a deleted flavour. |
| GET | `/api/catalog/editions/{id}` | Get edition details. Response includes `id`, `name`, `brandId`, `flavourId`, `source`, `mergedIntoId` and `deletedAt` (both null for an active edition), plus `titlePhotoId`, `discovererId`, `discovererName`, `discovered`, `ownerCount`, `owners: [{userId, displayName, isDiscoverer}]`, `places: [{userId, displayName, placeText, placeCountry, foundAt}]`, `myFind` (find DTO or null), and a nested `points` object `{rarity, ownerCount, activeMembers, discovererBonus, activeBonus}` (E4-S1). The `places` list only includes active (non-disabled, non-deleted) users; `discovererName` returns "Former member" once the discoverer's account is deleted (`deleted_at` set). Since E3-S3 a merged alias resolves to its canonical edition: `id`/`name` describe the canonical target with `mergedIntoId` null; `ownerCount` counts distinct active users across the cluster; owners list distinct active owners with a cluster-wide discoverer flag; title/discoverer fields are cluster-wide; `places` is the union of active members' places across the cluster (newest effective first); `eans` is the sorted union of EAN codes attached to any cluster edition; `photoCount` counts active photos across the cluster; `discovererEffectiveFoundAt` is the ISO timestamp of the cluster discoverer's effective find (null if none, used by the merge preview); `myFind` is the caller's earliest find across the cluster with canonical `editionId`. A deleted source or canonical edition still returns 404 `EDITION_NOT_FOUND`. Flavour detail editions summaries include `titlePhotoId`, `ownerCount`, discoverer info, `discovered`, the per-edition `owned` flag, and the same nested `points` object. In `points`: `rarity` is the cluster rarity (see [Points and ranking](features.md#points-and-ranking)); `ownerCount` counts distinct active owners of the canonical cluster; `activeMembers` is M (active members); `discovererBonus` = stored `discovery_bonus` of the cluster discoverer find (10 if discovered else 0); `activeBonus` = true iff `discovererBonus > 0` and the discoverer find's user is active (not disabled/deleted). Existing top-level `ownerCount` fields are unchanged. |
| POST | `/api/catalog/editions` | Create edition (any member). Body `{flavourId, editionType?, name?, source?}`; `editionType` is optional and trimmed/uppercased — only `STANDARD` and `SPECIAL` accepted, anything else → 400 `VALIDATION_ERROR`. Explicit `STANDARD`: the `name` is ignored and stored as "Standard" (normalized "standard"); a second active Standard edition in the same flavour → 409 `STANDARD_EDITION_EXISTS` with details `{existingEditionId}`. Explicit `SPECIAL`: `name` required and must not normalize to "standard" (reserved for STANDARD) — a reserved name → 400 `VALIDATION_ERROR`; an exact normalized duplicate within active editions of the flavour → 409 `DUPLICATE_EDITION` with `{existingEditionId}`. Omitted `editionType` with a name that normalizes to "standard": legacy compatibility — creates a STANDARD edition (name forced to "Standard"). Unknown/soft-deleted flavour → 404 `FLAVOUR_NOT_FOUND`. Returns the basic edition summary DTO (including `editionType`) without a `points` object (only the read/sync DTOs listed above carry `points`). |
| PATCH | `/api/catalog/editions/{id}` | Correct edition name (any authenticated member). Same body/validation/no-op semantics as brand rename (including validation-before-existence/deleted/merged precedence); returns the updated edition summary DTO (`id`, `flavourId`, `name`, `normalizedName`, `editionType`, `source`, `createdBy`, `createdAt`, `updatedAt`) without a `points` object (only the read/sync DTOs listed above carry `points`). Since E11-S3: renaming a STANDARD edition → 409 `STANDARD_EDITION_NOT_RENAMEABLE` (its name is built-in, not free text); any rename whose new name normalizes to "standard" → 400 `VALIDATION_ERROR` (reserved for the STANDARD type), checked before the duplicate check. Duplicate against another row of the same flavour → 409 `DUPLICATE_EDITION` with error details `existingEditionId` (rollback); this includes merged aliases: the partial unique index covers rows with `merged_into_id` set, not only unmerged editions, so their normalized names stay reserved — renaming the canonical edition onto a merged alias's normalized name returns 409 with `existingEditionId` pointing at the merged alias; after undo (E3-S4) the restored source is again an ordinary active edition, so its name remains taken. The same name under a different flavour is allowed. Deleted edition → 404 `EDITION_NOT_FOUND`. Corrections and revision reads are also 404 when an ancestor is soft-deleted: an active flavour under a soft-deleted brand returns 404 `BRAND_NOT_FOUND`, and an active edition under a soft-deleted flavour returns 404 `FLAVOUR_NOT_FOUND` (an entity deleted itself still returns its own `BRAND_NOT_FOUND` / `FLAVOUR_NOT_FOUND` / `EDITION_NOT_FOUND`). An edition that is a merged alias (`merged_into_id` set) → 409 `EDITION_MERGED` with message and error detail `canonicalEditionId` (final canonical id, following the merge chain up to 50 hops with cycle guard); edits happen on the canonical edition only. A non-no-op correction records an `EDITION` sync change in one transaction. |
| GET | `/api/catalog/editions/{id}/revisions` | Revision history for an edition (authenticated); same payload/order/error semantics as brand revisions; 404 `EDITION_NOT_FOUND` for a deleted edition. Since E3-S3 a merged alias resolves to its canonical edition (no longer 409) and returns cluster history across all non-deleted editions in the cluster, newest first; each revision keeps its own `entityId` (canonical or alias). |
| POST | `/api/catalog/editions/{id}/merge` | Merge two editions (any member; reversible; E3-S3). Body `{targetEditionId}`. Validation order: blank/missing target → 400 `VALIDATION_ERROR`; source/target missing or soft-deleted → 404 `EDITION_NOT_FOUND`; self-merge → 400 `VALIDATION_ERROR`; cross-flavour → 400 `VALIDATION_ERROR` (same-flavour only; no cycles because the target must be canonical); merging a STANDARD source into a non-STANDARD target → 400 `VALIDATION_ERROR` (Standard→Standard legacy duplicate cleanup and Special→Standard/Special→Special still allowed); already-merged conflicts are checked last. Source already merged: requested target equals its current direct target or resolved final canonical → 200 no-op returning the existing merge record (no new row, no recompute/sync changes); otherwise 409 `EDITION_MERGED` with details `{canonicalEditionId}`. Target already merged → 409 `EDITION_MERGED` `{canonicalEditionId}`. Invalid requests leave no merge row/alias change. Success sets source `merged_into_id` = target, updates source `updated_at`, inserts an `edition_merges` row (`undone_by`/`undone_at` null), recomputes the cluster (discoverer/title = earliest effective find with a photo across all cluster editions; title-photo flags cleared and set on the discoverer's photo; discovery bonus 10 for the discoverer find, 0 for every other cluster find) and records sync changes (`FIND` per cluster find, `EDITION` per cluster edition, source and target included) in one transaction. Response record keys: `{id, sourceEditionId, sourceEditionName, sourceEditionType, targetEditionId, targetEditionName, targetEditionType, canonicalEditionId, mergedBy, mergedByName, mergedAt, undoneAt, undoable}` (`mergedByName` = editor display name or "Former member"; `undoneAt` null until undo; `undoable` true only when the undo rule holds). |
| POST | `/api/catalog/merges/{mergeId}/undo` | Undo a merge (any member; E3-S4; no body). Unknown id → 404 `MERGE_NOT_FOUND`; already undone → 409 `MERGE_ALREADY_UNDONE`; not undoable/not latest active merge in the chain → 409 `MERGE_NOT_LATEST` (error details include current `canonicalEditionId` when relevant); all errors leave DB/aliases/sync untouched. Undoable rule: record active (`undoneAt` null), source and target exist and are not soft-deleted, source `merged_into_id` still equals the record's direct target, and target `merged_into_id` is null (target still canonical — no later merge further up the chain); only the latest active merge in a chain can be undone (reverse-order undo). Success in one transaction: sets `undone_by`/`undone_at`, clears source `merged_into_id` and updates its `updated_at`, recomputes BOTH split clusters (source cluster including child merges into it; target cluster excluding source including side branches) — discoverer/title = earliest effective find with a photo per cluster, title-photo flags cleared/set per cluster, discovery bonuses 10/0 per cluster — recomputed from stored effective times (no stored suspended value), restoring the pre-merge cluster bonuses; a find created while the merge was active with an earlier effective time in a restored cluster becomes that split cluster's discoverer under the earliest-effective rule — and records sync changes (`FIND` per cluster find, `EDITION` per cluster edition in both split clusters). All finds/photos/EAN rows unchanged; EAN lookup resolves split editions again; collections/myFinds and owned counts split back per canonical edition. History row remains with `undoneAt` set and `undoable` false; re-merging creates a new row. Returns the same updated merge record including `sourceEditionType`/`targetEditionType` (same keys as the merge response). |
| GET | `/api/catalog/merges` | List merge history (authenticated; E3-S3): full history of active and undone merges, newest first (`merged_at DESC`, id tie-break), same record keys as the merge response including `undoable`. The merge-history list UI on the edition page is implemented in E3-S4. |

### EANs

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/eans/{code}` | Look up EAN; since E11-S5 returns a required `targets` array of visible, canonicalised, deduped targets ordered by `createdAt` ASC with flavour targets before edition targets and then the target identifier (`flavourId` for flavour targets, `editionId` for edition targets) ascending — each `{flavourId, editionId, source, createdBy, createdAt, flavour?, edition?}` — plus legacy top-level fields (`code`, `flavourId`, `editionId`, `source`, `createdBy`, `createdAt`, nested `flavour`/`edition`) mirroring the first target (`targets[0]`) for compatibility only. Targets whose flavour/edition/brand is deleted or missing are filtered out; if no visible target remains (or the code is unknown) → 404 `EAN_NOT_FOUND`. Since E3-S5 a soft-deleted stored target (resolved canonical edition or flavour) is not leaked; since E3-S3 a merged edition target resolves to its canonical edition in the nested `edition` summary |
| POST | `/api/eans` | Add one EAN target (any member); body unchanged `{code, flavourId?, editionId?, source?}` with exactly one target. Since E11-S5 this ADDS a target instead of failing on conflict: if the same canonical target already exists → `existing: true`, no new row, original `createdAt` kept; a different target for the same code → `existing: false`, new row plus EAN and (for edition targets) EDITION sync changes. The target and its flavour/brand ancestors are validated as active before the idempotency check: a missing or soft-deleted flavour or ancestor → 404 `FLAVOUR_NOT_FOUND`; a missing or soft-deleted edition or ancestor → 404 `EDITION_NOT_FOUND`; a deleted target never returns `existing:true`. Since E3-S3 an edition target that is a merged alias resolves to the canonical edition and stores the canonical `edition_id`. A concurrent duplicate race requeries and returns the existing target |
| POST | `/api/eans/{code}/reassign` | Reassign all targets of an EAN (any authenticated member; E11-S5 "Wrong product" flow); body `{flavourId?, editionId?, source?}` with exactly one target. Atomically replaces ALL current targets for the code with this single target: if the sole existing target is already the same canonical target → no-op `existing: true`; otherwise → `existing: false`, and EAN plus old/new EDITION sync changes are recorded. Never leaves zero targets; there is no detach endpoint. Errors: unknown code → 404 `EAN_NOT_FOUND`; missing/soft-deleted flavour or ancestor → 404 `FLAVOUR_NOT_FOUND`; missing/soft-deleted edition or ancestor → 404 `EDITION_NOT_FOUND`; invalid body (neither or both targets) → 400 `VALIDATION_ERROR` |

### Open Food Facts contribution (optional)

Optional, opt-in contributions of missing products to Open Food Facts through the server (ADR-016). Disabled by default; enabled only when `OPEN_FOOD_FACTS_WRITE_USER_ID` and `OPEN_FOOD_FACTS_WRITE_PASSWORD` are set. Both endpoints require authentication.

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/catalog/editions/{id}/off-contribution` | Returns `{enabled, eligible, reason}` (`disabled` \| `already-exists` \| `no-ean` \| `ok`); disabled short-circuits before edition validation; unknown/deleted/merged-away edition or deleted flavour/brand → 404 `EDITION_NOT_FOUND`; preflight timeout/5xx → 502 `OFF_UNAVAILABLE`; charges 1 of the shared 15/min/IP outbound budget |
| POST | `/api/catalog/editions/{id}/off-contribution` | Body `{size, includePhoto, photoId?, photoConsent?}`; returns 200 `{status}` (`sent` \| `already-exists` \| `failed` \| `disabled`); charges 2 (or 3 with photo) of the shared 15/min/IP outbound budget → 429 `RATE_LIMITED`; create-only (preflight + per-EAN lock; residual race with other OFF clients possible) |

### Photos

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/photos` | Upload photo (multipart/form-data with fields `editionId`, `file` (full), `preview` (preview)); requires session; sanitises every upload server-side (`PhotoSanitizer`, ADR-019): byte-sniffed type (JPEG/PNG/WebP accepted, HEIC/unsupported → `PHOTO_INVALID_TYPE`), size limits (full ≤300 KiB, preview ≤30 KiB), header dimensions checked before decode (64–2048 px full, 1–2048 px preview), EXIF orientation applied and ICC converted to sRGB best-effort, re-encoded to metadata-free JPEG (no EXIF/XMP/IPTC/ICC/COM); stored bytes/dimensions come from the sanitised output; returns `{id, editionId, userId, bytes, previewBytes, width, height, isTitle, createdAt}`; error codes `VALIDATION_ERROR` 400 (missing fields), `EDITION_NOT_FOUND` 404, `PHOTO_TOO_LARGE`/`PHOTO_INVALID_TYPE`/`PHOTO_INVALID_IMAGE`/`PHOTO_DIMENSION_INVALID` 400, `PHOTO_STORAGE_FAILED` 500 |
| GET | `/api/photos/{id}` | Get full-size photo (authenticated only); returns `image/jpeg` bytes with `Cache-Control: private, max-age=300` and `X-Content-Type-Options: nosniff`; 404 `PHOTO_NOT_FOUND` if missing/deleted/unreadable |
| GET | `/api/photos/{id}/preview` | Get preview thumbnail (authenticated only); same headers as full photo |

### Collections / finds

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/finds` | Create find. Body `{editionId, photoId, clientFoundAt?, placeText?, placeCountry?}`. The edition must be an active canonical edition: deleted or merged alias → 404 `EDITION_NOT_FOUND`; additionally if the edition's parent flavour or brand is missing/soft-deleted → 404 `EDITION_NOT_FOUND` (ancestor validation). Duplicate ownership is cluster-wide since E3-S3: an existing find on any non-deleted edition of the same merge cluster → 409 `FIND_ALREADY_EXISTS`; creating a find on a canonical edition recomputes discoverer/title/bonuses across the cluster. Returns find DTO `{id, editionId, userId, displayName, photoId, clientFoundAt, effectiveFoundAt, receivedAt, placeText, placeCountry, discoveryBonus, isDiscoverer, createdAt}`. Errors: 400 `VALIDATION_ERROR` (invalid timestamp/place), 403 `PHOTO_NOT_OWNED`, 404 `EDITION_NOT_FOUND`/`PHOTO_NOT_FOUND`, 409 `FIND_ALREADY_EXISTS`/`PHOTO_ALREADY_USED`, 400 `PHOTO_EDITION_MISMATCH`. |
| GET | `/api/collections/me` | Get own collection (editions I own). Requires session (401 `UNAUTHENTICATED` without); response sets `Cache-Control: private, no-store`. Returns a plain array of `{findId, editionId, editionName, brandId, brandName, flavourId, flavourName, photoId, titlePhotoId, effectiveFoundAt, placeText, placeCountry, isDiscoverer, deleted}`. Since E3-S3 one item per canonical edition: finds on merged aliases are grouped under the canonical edition keeping the user's earliest effective find in the cluster (`effective_found_at`, `received_at`, id); `editionId`/`editionName` are canonical and `titlePhotoId`/`isDiscoverer` are cluster-wide; a deleted canonical edition hides the whole cluster. Order: newest effective first. Used by the My collection view (`/collection`, E1-S9). |
| GET | `/api/collections/{userId}` | Get another member's collection (E5-S4). Requires session (401 `UNAUTHENTICATED` without); response sets `Cache-Control: private, no-store`. Returns an envelope `{user: {id, displayName, formerMember}, items: [...]}` (not a plain array). For an active member, `items` has the same item shape, cluster grouping and newest-effective-first order as `/me`; viewing your own `userId` is allowed and matches `/me` items. A former member (deleted account) returns 200 with `user.displayName` "Former member", `formerMember: true` and `items: []` (collection no longer available); disabled/unknown user returns 404 `USER_NOT_FOUND`. Used by the member collection view (`/members/{userId}`, E5-S4). |

### Sync

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/sync/catalog?cursor=<cursor>` | Catalogue delta sync; requires session (401 without). Absent/blank cursor → full snapshot (`fullReset: true`, `hasMore: false`, `cursor` = current max seq, all lists contain every current row including tombstones/merged editions); the full snapshot contains the whole (small) friend-group catalogue. Numeric cursor → delta (`fullReset: false`) with at most 500 change rows per page (`hasMore: true` + `cursor` at page end when more follow; next request continues); catalogue lists (`users`, `brands`, `flavours`, `editions`, `eans`) contain only current full objects for ids changed after the cursor (including tombstones/merged aliases), while `myFinds` and `wishlist` are always the authenticated user's full personal state (`wishlist` carries `{editionId, createdAt}` items per canonical edition — canonicalized, deduped to the earliest `createdAt`, hidden clusters excluded, newest first; E5-S3). Response keys: `{cursor, serverTime, fullReset, hasMore, currentUser: {id, role}, users, brands, flavours, editions, eans, myFinds, wishlist}`; `serverTime` is ISO UTC. User DTO keys: `{id, displayName, role, active, formerMember}`. Since E11-S5 the `eans` list carries flat rows `{code, flavourId, editionId, source, createdBy, createdAt}` — several rows may share one `code` (one target per row); when a code changed, the delta returns ALL current rows for that code so the client receives the complete target set. The edition DTO `eans` arrays are unchanged (sorted codes). Each edition DTO carries `editionType` (`STANDARD` | `SPECIAL`; missing/legacy rows default to `SPECIAL` on clients). Since E3-S3 merged clusters are reflected in the payload: a canonical active edition DTO carries cluster-wide `ownerCount`, `discovererId`/`discovererName`, `titlePhotoId`, a union of `places` and a sorted union of `eans` across the cluster; merged alias/deleted edition DTOs keep their own fields plus `mergedIntoId`/`canonicalId`; both snapshot and delta include merged aliases and the canonical when changed; `myFinds` maps finds on merged aliases to the canonical `editionId`, dedupes to the user's earliest find per cluster (`effectiveFoundAt` asc, `receivedAt` asc, id), preserves newest-effective-first response order, takes `discoveryBonus` from the DB and computes `isDiscoverer` cluster-wide. Since E4-S1 every edition DTO (snapshot and delta) carries a nested `points` object `{rarity, ownerCount, activeMembers, discovererBonus, activeBonus}`: canonical active editions use cluster-wide values; merged aliases/deleted tombstones keep per-edition fallback values for the other fields and use the per-edition ownerCount formula for points (see [Catalogue](#catalogue)). Response sets `Cache-Control: private, no-store`. Invalid/non-numeric/negative cursor → 400 `VALIDATION_ERROR`; cursor > max seq or older than oldest retained change → full snapshot |
| POST | `/api/sync/mutations` | Submit one offline outbox mutation; requires session (401 without); response sets `Cache-Control: private, no-store`. Body JSON `{clientMutationId, type, payload, photo?: {fullBase64, previewBase64}}`; body cap **750,000 bytes** enforced at request intake via the shared bounded read `JsonBody.readBounded(request, JsonBody.MAX_MUTATION_BODY_BYTES)` (Content-Length or streamed bytes over the cap → 400 `INVALID_REQUEST` "Request body too large") and **750,000 characters** enforced by `JsonBody.parse` on the decoded UTF-8 string afterwards (larger than standard 100,000 for photos). `clientMutationId`: required non-blank string, max 200 chars. Supported types: `CREATE_BRAND` (`{name, source?}`), `CREATE_FLAVOUR` (`{brandId, name, source?}`), `CREATE_EDITION` (`{flavourId, editionType?, name?, source?}` — since E11-S3 an optional `editionType` follows the same rules as the catalogue POST: only `STANDARD`/`SPECIAL`, explicit STANDARD ignores `name` and stores "Standard", explicit SPECIAL requires a non-reserved name, omitted type with a name normalizing to "standard" creates a legacy-compatible STANDARD; errors mirror the catalogue endpoint — invalid type → 400 `VALIDATION_ERROR`, reserved SPECIAL name → 400 `VALIDATION_ERROR`, second active Standard per flavour → 409 `STANDARD_EDITION_EXISTS` `{existingEditionId}`, exact duplicate → 409 `DUPLICATE_EDITION`), `ATTACH_EAN` (`{code, flavourId?, editionId?, source?}` — since E11-S5 add semantics: adds one target for the code; an existing identical canonical target is a no-op with `existing: true`, a different target creates a new row with `existing: false`), `REASSIGN_EAN` (`{code, flavourId?, editionId?, source?}` — E11-S5; replaces all targets of the code with this single target atomically, same semantics/errors as `POST /api/eans/{code}/reassign`; result `{existing}` plus EAN/EDITION sync changes), `CREATE_FIND` (`{editionId, clientFoundAt?, placeText?, placeCountry?}` plus required `photo` `{fullBase64, previewBase64}` — non-empty base64 strings, max 500,000 chars each encoded; decoded bytes sanitised with the same photo limits/type/dimension checks as `/api/photos`), `ADD_EDITION_PHOTO` (`{editionId}` plus required `photo` `{fullBase64, previewBase64}` — E11-S5 extra photo on any active, non-merged edition with active flavour/brand ancestors; no ownership restriction (the UI only offers it from the owned-edition panel); same photo validation/limits as finds. The photo is prepared (decoded/validated/written) outside the transaction and the row saved inside it; result `{id, editionId, userId, createdAt}`; no find, title-photo, points or sync changes are recorded; idempotency/replay/cleanup follow the other photo mutations), `CREATE_EDITION_FIND` (`{localId?, flavourId, editionType?, name?, source?, clientFoundAt?, placeText?, placeCountry?}` plus the same required `photo`; creates edition + photo + find atomically in one transaction — E11-S2; since E11-S3 the optional `editionType` is parsed and forwarded to `CatalogService.createEdition` with the same STANDARD/SPECIAL rules and error codes as above; `source` defaults to `OURS` when absent; `localId` is client-only optional and not read/validated by the server). `WISHLIST_ADD` and `WISHLIST_REMOVE` (`{editionId}`; E5-S3) apply the same add/remove semantics as `PUT`/`DELETE /api/wishlist/{editionId}` — the result matches those responses (full DTO for add, `{editionId, removed}` for remove), a remove of an unknown/non-wished edition is a no-op, and both are subject to the existing clientMutationId idempotency/replay rules (failures not cached). Payload absent/null treated as empty object; non-object payload → 400. Errors: corrupt base64 / invalid fields → 400 `VALIDATION_ERROR`; photo errors keep existing codes (`PHOTO_INVALID_TYPE`, `PHOTO_TOO_LARGE`, `PHOTO_INVALID_IMAGE`, `PHOTO_DIMENSION_INVALID`) — `PHOTO_METADATA_REJECTED` is no longer produced (ADR-019); missing/blank find `editionId` → 400 `VALIDATION_ERROR`, non-existent edition id → 404 `EDITION_NOT_FOUND`; for `CREATE_FIND` a missing/soft-deleted parent flavour or brand also returns 404 `EDITION_NOT_FOUND` (ancestor validation via FindService); for `CREATE_EDITION_FIND` a missing/soft-deleted parent flavour returns 404 `FLAVOUR_NOT_FOUND` (ancestor validation via CatalogService.createEdition); duplicate find → 409 `FIND_ALREADY_EXISTS`; catalogue duplicates keep their 409 codes (`DUPLICATE_BRAND`, `DUPLICATE_FLAVOUR`, `DUPLICATE_EDITION`), except ATTACH_EAN with an existing identical target returns the existing EAN object with `existing: true` without recording changes (not a 409; since E11-S5 a different target for the same code is a new row, not a conflict). Response 200 `{status: "applied" \| "replayed", clientMutationId, type, result}` where `result` is the created catalogue/find DTO (for a find it includes `id`, `photoId`, etc.), for `CREATE_EDITION_FIND` `result.id` is the new edition id, `result.editionType` carries the created edition's type (`STANDARD` or `SPECIAL`) and nested `result.find` is the find DTO with its own find `id` (`payload.localId` is client-only, used for the pending overlay, not read/validated by the server), or the EAN object with `code` (`ATTACH_EAN`/`REASSIGN_EAN` results carry `existing`), or for `ADD_EDITION_PHOTO` (E11-S5) `{id, editionId, userId, createdAt}`; on replay `type` is the stored type. Idempotency via `client_mutations` (per-user PK): first successful application stores the result as a `{"type", "result"}` wrapper in the same transaction (`applied`); a later request with the same `(user_id, clientMutationId)` returns the stored result (`replayed`) and applies/records nothing. The replay check runs after validating `clientMutationId`/supported `type` but before payload/photo validation or base64 decode (a retry with an omitted photo replays fine); same id with a different `type` → 400 `VALIDATION_ERROR`. Photo base64 decode, size checks, `PhotoSanitizer` sanitising and disk writes happen outside the SQLite transaction/connection (`PhotoService.prepareUploadBytes`, after a brief edition existence/deleted/merged check query; for `CREATE_EDITION_FIND` via `prepareUploadBytesForNewEdition`, which skips the edition existence check because the edition is created in the same transaction); inside the DB transaction (`TransactionTemplate`) are the photo DB insert (for `CREATE_FIND` via `savePreparedPhoto`; for `CREATE_EDITION_FIND` the edition creation, the photo insert with the new edition id and the find creation), the catalogue/find dispatch, find validation (e.g. invalid place/date), sync changes and the idempotency row, so a large JPEG decode/disk write never holds the single SQLite connection. MutationService re-checks `client_mutations` as the first statement inside the transaction before dispatch; a concurrent duplicate that passed the early lookup sees the committed stored result and returns replayed (no 409/duplicate error), after cleaning any prepared photo files. On any failure after files are written (find validation e.g. invalid place/date, duplicate find 409, duplicate edition `DUPLICATE_EDITION`, idempotency insert/commit failure) the prepared files are deleted via the prepared record's file keys; failures are not cached and rollback stays transactional |

### Wish list

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/wishlist` | Get own wish list (E5-S3; session required, 401 without; successful responses set `Cache-Control: private, no-store`, error responses do not; own list only, no userId parameter). Array of full DTOs ordered newest wish first (`createdAt` DESC, then `editionId` ASC), one per canonical edition: `{editionId (canonical), createdAt ISO, editionName, editionType STANDARD\|SPECIAL, brandId, brandName, flavourId, flavourName, titlePhotoId, ownerCount, discovererId, discovererName, owners: [{userId, displayName, isDiscoverer}], places: [{userId, displayName, placeText, placeCountry, foundAt}]}`. Reads resolve merged aliases to the canonical edition and dedupe per canonical keeping the earliest `createdAt`; deleted/missing editions and deleted/missing flavour/brand ancestors are hidden until restored (rows stay). Owners are active members only, discoverer first; places cover the whole merge cluster. |
| PUT | `/api/wishlist/{editionId}` | Add edition to wish list (idempotent; E5-S3; same auth/cache rules). A merged alias resolves to its canonical edition and the wish is stored on the canonical id; a duplicate add is a 200 no-op keeping the original `createdAt` — cluster-level idempotency: wishing an alias whose canonical edition is already wished creates no new row. Blank id → 400 `VALIDATION_ERROR`; unknown, soft-deleted or ancestor-deleted (flavour/brand) edition → 404 `EDITION_NOT_FOUND`. Returns the full DTO. Wishing an owned edition is allowed. |
| DELETE | `/api/wishlist/{editionId}` | Remove edition from wish list (always 200 idempotent; E5-S3; same auth/cache rules). Returns `{editionId, removed: boolean}` (`removed` false for unknown or non-wished editions). Removes rows for the raw id, its canonical id and every id in the merge cluster so a merge undo cannot resurrect the wish. |

### Search

**No server search endpoint.** Search is client-side only. Since E5-S1 it uses a pure TypeScript engine (`frontend/src/search/SearchEngine.ts` with `normalization.ts` and `scoring.ts`; no fetch/DOM/store imports) that is pure over an in-memory `SearchEdition[]` and never reads IndexedDB itself: the search UI adapter (E5-S2) projects the locally synced edition snapshot into `SearchEdition`s before calling the engine — `owned` from the current user's findings/collection, `discoveredAt` from the earliest known discovery date (`myFinds`/places `foundAt`; see [Features → Search UI (E5-S2)](features.md#search-ui-e5-s2) for the exact adapter mapping), `activeMembers` from active sync users, brand/flavour names from the store (the stored/synced edition has no `points`, `activeMembers`, `discoveredAt` or `owned`). Fields searched are brand/flavour/edition names, every EAN and each place text/country; queries are normalized (NFD, diacritics/case/punctuation-insensitive, digits preserved, capped at 200 code points), scored in strict bands (exact > prefix > token with distinct value tokens > trigram/edit-distance fuzzy plus a token-level fuzzy fallback) with multi-select AND filters and a local rarity formula mirroring the server `RarityCalculator`. Contracts: input `SearchEdition` (id, name, brandName, flavourName, optional brandId/flavourId/eans/places/ownerCount/activeMembers/discovererId/owned/createdAt/discoveredAt/titlePhotoId/points), options `{query, filters?, sort?, currentUserId?, activeMembers?}`, result `{edition, score, rarity, owned, discoveredByMe}`; exports `searchEditions` (alias `searchCatalogue`), `localRarity`, `editionRarity`. See [Features → Search](features.md#search) for the full scoring/filter/sort definitions.

**UI integration (E5-S2):** the search screen (`frontend/src/search/SearchScreen.tsx`, prop `offline?: boolean`) lives at authenticated member route `/search` (SPA fallback in `PageController`; client-side auth guard; back button returns to `/catalog`). Entry points: the Catalogue tab "Search catalogue" button and both scan fallback controls (unknown-EAN "Search catalogue" button, scan bottom "Search or browse catalogue" link). The screen loads the saved catalogue from `CatalogueStore` (`listEditions`, `listCollection`, `listUsers`, `getMeta`) and adapts each stored edition into a `SearchEdition` (owned from collection finds, discoveredAt = earliest non-empty date among the owned find's effectiveFoundAt and the edition's place foundAt timestamps (ISO min), falling back to null so the engine falls back to createdAt, activeMembers as `options.activeMembers`, currentUserId from meta, ownerCount/brand/flavour names/EANs/places/titlePhotoId from the store) before calling `searchEditions`; queries are debounced 200 ms (`SEARCH_DEBOUNCE_MS`). Components: `FilterChips` (multi-select AND toggle chips, role group/aria-pressed) and `SortControl` (labelled select, default "Best match" = engine default). Result rows navigate to `/editions/{id}` with photo preview or grey placeholder; each row has no overriding aria-label — a visually hidden "Open edition" prefix plus the visible text forms its accessible name. All matching rows render in place (no pagination in E5-S2, acceptable for the moderate friend-group catalogue target). Offline pending finds count as owned immediately via the collection overlay, but `Discovered by me` uses the synced edition's `discovererId`, so an offline-created pending find matches that filter only after sync updates the discoverer (known limitation). The screen listens for the window event `scanister:catalogue-updated` (`CATALOGUE_UPDATED_EVENT` from SyncManager, dispatched after a successful sync apply) and silently reloads the local catalogue mapping — no loading spinner — so results/owned/rarity refresh when the screen mounted before the initial sync completed. See [Features → Search UI (E5-S2)](features.md#search-ui-e5-s2) for states, strings and tests.

### Points / ranking

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/points/me` | Get own points and rank. Requires session (401 `UNAUTHENTICATED` without); response sets `Cache-Control: private, no-store`. Keys: `score`, `rank`, `discoveries` (distinct active canonical clusters where the user owns the earliest effective find with a photo), `activeMembers` (M), `raritySum`, `bonusSum`, `breakdown` (array sorted rarity desc, then editionName case-insensitive asc, then editionId asc; each entry `{editionId (canonical), editionName, brandId, brandName, flavourId, flavourName, rarity, owners, activeMembers, bonus}`), and `rarityExplanation` (formula explanation string). Active user with no finds: score 0, empty breakdown, rank still assigned; inactive/unknown: score 0, `rank` null, empty breakdown. Rank is sequential 1..n over active members ordered points desc, discoveries desc, account created_at asc, user id asc (same tie-break as `/api/ranking`). Score = sum current rarity over owned active canonical clusters + active bonuses; recomputed on every read after mutations (find creation, merge, undo, edition delete/restore, user create/disable/enable/delete); no stored running totals or caching. See [Points and ranking](features.md#points-and-ranking) for the full formula. |
| GET | `/api/ranking` | Get group ranking (all active members). Requires session (401 `UNAUTHENTICATED` without); response sets `Cache-Control: private, no-store`. Returns a plain JSON array ordered by rank ascending (no envelope). Each entry: `{rank (sequential 1..n), userId, displayName, role, user: {id, displayName, role}, points (int, same score as /api/points/me), ownedCount (int distinct owned active canonical clusters = points breakdown size), discoveries (int active canonical clusters where user owns earliest effective find with photo), isCurrentUser (boolean for the requesting user)}`. All active members see the same ordered list (single group); only `isCurrentUser` differs per caller. Ordering: points desc, discoveries desc, user created_at asc, user id asc. Active members only (role ADMIN/MEMBER with disabled_at and deleted_at null; disabled/deleted/former member excluded immediately). Recomputed on every read using the same E4-S1 points engine (no stored rank table, caching/background/polling); reflects new member join (appears at bottom with 0 points), disable/enable/delete, find creation, merge/undo, edition delete/restore immediately via read-time computation. Empty group (no active members, service-level; no session can exist) returns `[]`. |

Both endpoints are consumed by the E4-S3 UI: `getMyPoints()` feeds the `/points` page (`PointsBreakdown`, `frontend/src/points/PointsBreakdown.tsx`, opened from the Me profile card since E12-S2) and `getRanking()` feeds the `/leaderboard` screen (`frontend/src/api/points.ts`; see [Points and ranking → UI](features.md#ui-e4-s3)). The UI renders all its own texts from i18n (including the plain-words `points.rarityExplanation` string); the API `rarityExplanation` field remains for clients as the formula explanation string and is not rendered by the page.

### Achievements (E6-S1)

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/achievements` | List all achievements. Requires session (401 `UNAUTHENTICATED` without); successful responses set `Cache-Control: private, no-store`. Returns a JSON array of the 50 active definitions sorted by `sortOrder`. DTO keys, in order: `code`, `name`, `description`, `icon`, `tier`, `secret`, `ruleType`, `sortOrder`, `earned`, `earnedAt`, `locked`, `progress`. `description` is the human-readable rule text. A locked secret (secret and not earned) has `code`, `name`, `description`, `icon`, `tier`, `ruleType` and `sortOrder` all set to `null`, has `locked: true` and `progress: null`; list order still comes from the server array order (definition `sortOrder` order). An earned secret is fully revealed, including `tier` and `sortOrder`. `locked` is `true` only for unearned secret placeholders; every unearned row has `earned: false`. `progress` is `{current, target}` only for an unearned, non-secret count rule when progress is available, and `null` when earned or unavailable. |
| GET | `/api/achievements/me` | Get own achievement summary. Requires session (401 `UNAUTHENTICATED` without); successful responses set `Cache-Control: private, no-store`. Returns `{earnedCount, totalCount, achievements}` with the same DTO array as `GET /api/achievements`; `totalCount` is the number of active definitions and `earnedCount` the number of active definitions with an earned row for the caller. |

Evaluation (E6-S1, `src/main/java/ch/sprudello/scanister/achievement/AchievementService.java`): after mutations and lazily on both GET endpoints for the caller, rules run against canonical merged data. Evaluation after mutations is deferred and runs once per transaction (`beforeCommit`), with the final state; when no transaction synchronization is active it runs inside a `TransactionTemplate` so the connection is transaction-bound. Evaluation executes in the same transaction inside a JDBC savepoint, so an evaluation failure never rolls back the core mutation. Evaluation failure logs record only the exception class name and static context — never raw exception messages or secret identifiers (rule/progress failures for secret definitions log a generic "a secret achievement", non-secret definitions log their code). Earned rows are insert-only via `INSERT ... ON CONFLICT(user_id, achievement_code) DO NOTHING` into `user_achievements` (only duplicate-key conflicts are ignored; original `earned_at` kept); earned rows are never revoked by merge/undo/corrections/soft delete/restore; evaluation skips inactive (disabled/deleted) users; admin account deletion explicitly deletes that user's rows via `AchievementRepository.deleteByUserId`. Seeding (`AchievementSeeder`) validates every `achievements.json` definition before upserting and fails startup on an invalid definition; `achievements.json` is the source of truth for seeded definitions, extra DB-only definitions are kept, and earned rows are never touched by seeding. Newly earned achievements are reported through the `AchievementEarnedHook` interface (`src/main/java/ch/sprudello/scanister/achievement/AchievementEarnedHook.java`); hook implementations must do plain database work through `JdbcTemplate`/JDBC joining the caller's current transaction, must not be annotated `@Transactional`, and must not perform external side effects — a hook failure rolls back the evaluation part (earned rows and hook database writes) while the core mutation commits, and the next mutation or read retries. The feed implementation is `FeedAchievementHook` in E7-S1.

### Feed

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/feed?before=<cursor>&limit=20` | Get feed events (paginated). Requires a session (401 `UNAUTHENTICATED` without); successful responses set `Cache-Control: private, no-store`. Returns `{events, nextCursor}`. Event DTO keys, in order: `id`, `type`, `actorUserId` (string or null; null for a former member), `actorName` (snapshot), `editionId` (string or null), `editionName` (snapshot or null), `editionAvailable` (boolean), `meta` (JSON object, `{}` when empty), `createdAt` (ISO-8601 UTC). |

Ordering is `created_at DESC, id DESC`, with the cursor condition `created_at < cursorCreatedAt OR (created_at = cursorCreatedAt AND id < cursorId)`. An absent `limit` defaults to 20; a present `limit` must be an integer from 1 to 50, and a blank, non-integer or out-of-range `limit` returns 400 `VALIDATION_ERROR`. The cursor is base64url without padding encoding `${created_at}|${id}` with the timestamp normalized to the stored millisecond format; oversized (>512 chars), whitespace-containing, padded or otherwise invalid cursors return 400 `VALIDATION_ERROR`. The server fetches `limit + 1` rows and sets `nextCursor` (encoding the last returned event) only when more rows exist. `editionAvailable` is computed in batch per page: true only when the edition resolves through the merge chain to a non-deleted canonical edition whose flavour and brand are non-deleted; false when the edition id is null, unknown, or resolves to a deleted edition/flavour/brand. The endpoint returns the same unfiltered list to any authenticated caller (apart from per-viewer secret-achievement masking); there is no websocket or polling. Stored `ACHIEVEMENT` events carry the full achievement snapshot in `meta_json`; on read, `GET /api/feed` returns the full `meta` `{code, name, tier, icon}` only to a viewer who has earned that secret achievement (and always for known non-secret achievements), and `{"secret": true}` (no code/name/tier/icon) to viewers who have not earned it. Masking is fail-closed: an `ACHIEVEMENT` event whose `meta` has no non-blank String `code`, or whose code has no known definition, is also returned as `{"secret": true}` for every viewer, using batch definition/earned lookups per page.

Emission (E7-S1, `src/main/java/ch/sprudello/scanister/feed/`): `DISCOVERY`/`FIND` — one event per find creation (`FindService.createFind`, also used by sync `CREATE_FIND` and `CREATE_EDITION_FIND`), `DISCOVERY` iff the new find is the cluster discoverer (earliest effective find with a photo), otherwise `FIND`; actor id/name snapshotted, `edition_id` is the canonical edition id, `edition_name_snapshot` is the trimmed flavour name for a `STANDARD` edition (falling back to the edition name when the flavour is missing or its name is blank) and the edition name otherwise, `meta` is `{}`. `ACHIEVEMENT` — `FeedAchievementHook` (plain JDBC, no `@Transactional`, no external I/O) inside the evaluation savepoint, one event per newly earned achievement with `meta` `{"code", "name", "tier", "icon"}` from the `achievements` row (falling back to the earned achievement's name/tier and a null icon when the row is missing), no edition, and `user_achievements.trigger_event_id` set to the event id while still null; a deleted or missing user is recorded as `"Former member"` with a null actor id. `FIRST_PLACE_TAKEOVER` — `FeedService.beforeMutation()` captures the current group #1 once per transaction and `afterMutation()` registers one `beforeCommit` check; one event is written iff a previous #1 exists, a new #1 exists, the ids differ, and both users are active (`disabled_at`/`deleted_at` null); the actor is the new #1 and `meta` is `{"points": <new top points>}`. `beforeMutation()`/`afterMutation()` are wired in `FindService.createFind`; `MutationService` (non-wishlist sync mutations); `CatalogService` `createBrand`, `createFlavour`, `createEdition`, `createEan`, `reassignEan`; `MergeService` merge and undo; `AdminCatalogService` edition delete and restore; `AdminController` user update and delete; and `AuthController` first-run setup and invite acceptance. Name corrections and photo uploads are not wired. Takeover emission runs inside a JDBC savepoint on the transaction connection: a failure rolls back only to that savepoint, is logged by exception class only, and never breaks the mutation; previous-top capture failures are likewise caught and logged by exception class only; achievement evaluation failures roll back only the evaluation savepoint.

### Push

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/push/config` | Requires a session (401 `UNAUTHENTICATED` without). Returns `{enabled, publicKey}`; `publicKey` is `null` when push is disabled. |
| GET | `/api/push/vapid-public-key` | Requires a session. Returns `{publicKey}`; empty string when push is disabled. |
| POST | `/api/push/subscriptions` | Requires a session. 503 `PUSH_NOT_CONFIGURED` when VAPID keys are not configured; validates an `https` endpoint (≤2048 chars, non-blank host, no userinfo, port `-1` or `443` only, no `localhost`/`*.localhost` or non-public IP literals — trailing-dot hosts are normalized, IPv4-mapped IPv6 (`::ffff:a.b.c.d`) is classified by the embedded IPv4; IPv4-compatible (`::/96`) and NAT64/6to4/Teredo embedding prefixes are rejected, DNS names are not resolved) and non-blank `p256dh`/`auth` keys (≤512 chars), 400 `VALIDATION_ERROR` otherwise; upserts by endpoint in one transaction (`ON CONFLICT(endpoint)` resets `failure_count`, `disabled_at`, `last_success_at`, guarded by a conditional `WHERE` allowing only the same user or identical `p256dh`/`auth`; 0 rows affected returns 409 `PUSH_SUBSCRIPTION_CONFLICT` with the row untouched); returns 200 `{ok: true}`. Max 20 subscriptions per user (409 `PUSH_SUBSCRIPTION_LIMIT_REACHED` for a new endpoint at the cap); cross-user reassignment only when `p256dh` and `auth` match, else 409 `PUSH_SUBSCRIPTION_CONFLICT`. |
| DELETE | `/api/push/subscriptions/{id}` | Requires a session. Own subscription only; 204 on delete, 404 `PUSH_SUBSCRIPTION_NOT_FOUND` for a missing id or another user's id. |
| DELETE | `/api/push/subscriptions` | Requires a session. Body `{endpoint}`; deletes only the caller's own row for that endpoint; 204, no-op when not found. |
| POST | `/api/push/test` | Requires a session. 503 `PUSH_NOT_CONFIGURED` when unconfigured, 404 `NO_PUSH_SUBSCRIPTION` when the caller has no active subscription, 429 `RATE_LIMITED` beyond 5 attempts per user per 60s. Sends the fixed test payload `{"type":"test","title":"Scanister","body":"Test notification","tag":"scanister-test","url":"/"}` to each active subscription and returns `{delivered, failed}`; 2xx updates `last_success_at` and resets `failure_count`, 404/410 disables the subscription (sets `disabled_at`, increments `failure_count`), other failures increment `failure_count`. Per-subscription transport exceptions are isolated; an overall 20s deadline skips remaining subscriptions without changing `failure_count` or counting them. |
| GET | `/api/push/preferences` | Requires a session. `Cache-Control: private, no-store`. Returns `{discoveries, finds, achievements, ranking}` booleans; no stored row returns all `false` without creating a row. |
| PATCH | `/api/push/preferences` | Requires a session. `Cache-Control: private, no-store`. Partial update of the four boolean keys, preserving unspecified columns; `{}` is a no-op returning current preferences; unknown keys ignored. Blank/missing, malformed or non-object JSON → 400 `INVALID_REQUEST`; known key with a non-boolean value → 400 `VALIDATION_ERROR`. Returns the updated four booleans; `last_notified_at` is never exposed. |

**Startup validation (E7-S3):** `PushConfig` requires `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` as a pair — both blank (whitespace-only counts as blank) disables push, both set enables it, and exactly one set fails startup with an `IllegalStateException` naming only the environment variable names, never key values. Only presence as a pair is validated, not key material validity; malformed keys show as enabled and the transport fails as status `0`. `StartupConfigLogger` logs only the configured/disabled state, never key values. `GET /api/push/vapid-public-key` returns `""` whenever push is not configured. Subscriptions use the existing `push_subscriptions` table (migration `V4__push_subscriptions.sql`); E7-S3 adds no migration. The `GET`/`PATCH /api/push/preferences` endpoints and the `notification_preferences` table (migration `V18__notification_preferences.sql`) are implemented in E7-S4. Bundled dispatch runs after a mutation wired through `FeedService.beforeMutation`/`afterMutation` (catalog, merges, admin, auth setup/invite, finds/sync) commits: `FeedService` marks a thread-local `PushDispatchSignal` only on `STATUS_COMMITTED`, and `PushDispatchFilter` (a `OncePerRequestFilter`) calls `PushDispatchService.dispatchPendingNotificationsSafely()` in a `finally` block after the controller and transaction complete, so no database connection is held while sending and dispatch failures never alter the response; every request clears any stale signal first, and non-`/api/*` requests never dispatch. Dispatch is a no-op when push is unconfigured; recipients are active users with at least one enabled category and at least one active subscription, skipped while `now < last_notified_at + cooldown` (`scanister.push.cooldown-minutes`, default 15, `0` disables the cooldown, negative fails startup). Pending events are counted by type bounded above by a `feed_events` rowid watermark (`last_notified_rowid` cutoff) captured at dispatch start and below by the recipient's claimed `last_notified_rowid` (strict `rowid >`) or the user's `created_at` (inclusive `>=`) when never notified (rows without a watermark fall back to strict `created_at > last_notified_at`), excluding the recipient's own events, so events committed during sending — even at the same millisecond — stay pending. Before sending, one atomic conditional update claims the recipient (setting `last_notified_at` and `last_notified_rowid` only when still cooldown-eligible and never moving backwards), giving at-most-once dispatch per cooldown under concurrency. One digest payload `{"type":"digest","title":"Scanister","body":body,"tag":"scanister-digest","url":"/feed"}` is sent per active subscription (2xx → success bookkeeping, 404/410 → disable, other statuses/exceptions → failure increment); the claim is the mark-on-attempt when the recipient had at least one active subscription. Dispatch has an overall 20-second deadline: once exceeded, remaining recipients/subscriptions are not sent. The push settings UI is planned for E7-S5.

**Transport (E7-S3):** `WebPushTransport` uses `nl.martijndwars` web-push 5.1.2 with BouncyCastle, `preparePost` with `Encoding.AES128GCM` (RFC 8291 `aes128gcm`, VAPID `Authorization` scheme) and an `HttpAsyncClients` client with connect 5s, socket 10s and connection-request 5s timeouts, redirects disabled, and a bounded 15s response wait; the client is closed in a `finally` block, blank keys or any error yield status `0`, and no secrets are logged. The service worker (`frontend/public/service-worker.js`) shows push notifications from the payload (tag only for a non-empty string `tag`, plain-text fallback, `null`/array/non-object payloads normalized to `{}`) and, on `notificationclick`, navigates/focuses an existing window or opens the payload `data.url` only when it is a safe same-origin path starting with a single `/` without backslashes or ASCII control characters (otherwise `/`).

### Wrapped

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/wrapped/years` | Requires a session; `Cache-Control: private, no-store`. Returns completed years only (integers, descending) from the earliest activity year (earliest own find `effective_found_at` or own `user_achievements.earned_at` in group time) through `currentYear - 1`, unioned with years that already have a snapshot row whose `year < currentYear` (snapshot rows for the current/future year are excluded); `[]` when the caller has no finds and no achievements and no completed snapshot rows. |
| GET | `/api/wrapped/{year}` | Requires a session; `Cache-Control: private, no-store`. Completed years only (`year < currentYear` in the group time zone); current/future or non-integer years return 400 `VALIDATION_ERROR`. Returns the stored `payload_json` unchanged when present; otherwise computes, inserts (`ON CONFLICT DO NOTHING`, then re-reads), and returns the stored JSON. Any completed year is accepted, even before activity. |

Payload (stable key order, ISO UTC timestamps): `{userId, year, cansOwned, discoveries, rarestCan, favouriteBrand, bestPlace, achievementsEarned, rankInGroup, activeMembers}`, where `rarestCan` is null or `{editionId, editionName, brandId, brandName, flavourId, flavourName, editionType, ownerCount, rarity, titlePhotoId}`, `favouriteBrand` is null or `{brandId, brandName, editionCount}`, `bestPlace` is null or `{placeText, placeCountry, count}`, and `achievementsEarned` is `[{code, name, tier, icon, earnedAt}]`. Computation uses canonical clusters resolved in memory at computation time from the loaded editions, with the same semantics as `CanonicalResolver` (follow `merged_into_id` up to 50 hops; missing target falls back to the last existing edition, cycle/hop-limit to the original id), skipping clusters whose canonical edition/flavour/brand is soft-deleted or unknown; owners are active users (`disabled_at`/`deleted_at` null) with a find `effective_found_at < yearEndExclusive`. `rarestCan` uses as-of-year-end owner counts and `RarityCalculator.rarity(ownerCount, activeMembers)`; its `titlePhotoId` is the cluster title photo id by year end, frozen in the immutable payload and possibly referring to a photo later deleted (e.g. former-member extra-photo cleanup); `rankInGroup` sums as-of-year-end rarity per distinct owned cluster plus a 10-point discovery bonus, ordered by points desc, discoveries desc, `user.created_at` asc, `user.id` asc (null when the caller is inactive). Approximation: the current active-member set and current canonical/soft-delete state are used for the as-of-year-end view and frozen in the snapshot on first view; no background job computes Wrapped.

### Health

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/health` | 🔓 Returns `{"status":"ok","database":{"status":"ok"}}` or 503 degraded |

### Invite (public)

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/invite/{token}` | 🔓 Validates the invite and returns invite details or error if expired/revoked. Browser navigation (Accept: text/html) serves the SPA page; JSON is returned for fetch/API requests. |
| POST | `/invite/{token}/accept` | 🔓 Accepts `{displayName}`; returns WebAuthn creation options, completed via `/api/auth/passkeys/complete`; consumes the invite atomically and creates a MEMBER |

### Recovery (public)

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/recover/{token}` | 🔓 Validates recovery token; returns user display name plus WebAuthn creation options (`publicKey`) or error if expired/used. Browser navigation (Accept: text/html) serves the SPA page; JSON is returned for fetch/API requests. |
| POST | `/recover/{token}/complete` | 🔓 Accepts `{credential}`; registers new passkey, revokes old passkeys and sessions, marks token used, creates session |

Client routes `/admin`, `/admin/users`, `/admin/recycle`, `/device-check`, `/settings/device-check`, `/device-check/scan`, `/settings/device-check/scan`, `/install-guide`, `/about`, `/scan`, `/create`, `/catalog`, `/catalog/brands/{id}`, `/catalog/flavours/{id}`, `/collection`, `/wishlist`, `/search`, `/leaderboard`, `/members/{userId}`, `/outbox`, `/pending-scans`, `/wrapped`, `/points`, `/settings`, `/settings/passkeys`, `/settings/sync`, `/settings/invite`, and `/editions/{id}` are served the SPA `index.html` by `PageController` (including on refresh/deep links). Unauthenticated invite/recovery links work by opening the SPA route and fetching JSON from the same path. Member routes such as `/outbox`, `/pending-scans`, `/search`, `/wishlist`, `/leaderboard`, `/members/{userId}`, `/wrapped`, `/points`, `/settings`, `/settings/passkeys`, `/settings/sync` and `/settings/invite` are gated client-side: the app renders them only after the auth loading/status/!user guards, so an unauthenticated direct visit shows AuthScreen/Onboarding (the server-side HTML mapping stays public static HTML like the other app routes). Admin routes such as `/admin/users` and `/admin/recycle` are likewise gated client-side by the admin guard: a non-admin or unauthenticated direct visit never sees the admin UI (the backend still enforces admin-only endpoints).

**Offline startup:** after one successful sign-in, the app caches the last known user in localStorage (`scanister.lastUser`). If the startup status request fails due to network, the app starts offline with that cached user and an offline hint; saved catalogue screens render from the local copy instead of showing API errors. The server still requires a valid session cookie (401 clears the cache). When no cached user exists on authenticated startup, the app checks the stored catalogue meta: if its `userId` differs from the active user or is unknown/null, local catalogue/outbox and pending scans are cleared; same-user data with matching meta is kept. The `/device-check/scan` test page is accessible offline via service worker shell.

---

## 8. Non-functional requirements

### Security

- **Passkeys only:** no passwords or TOTP; WebAuthn for all authentication. Passkey RP ID/domain must be final before friends register (changing it invalidates passkeys).
- **Invite-only accounts:** any active member or admin creates single-use hashed invite tokens via `POST /api/invites` (admin UI also via the admin endpoint) with a 7d default TTL; listing and revocation are admin-only.
- **Recovery links:** admin-generated, single-use, short TTL (60min default), revokes old passkeys when used. Admin CLI command `docker compose exec app java -jar /app/app.jar --create-recovery-link <admin-display-name>` prints link once to stdout and never logs it.
- **Sessions:** HttpOnly `SameSite=Lax` cookies (`Secure` for HTTPS; configurable behind trusted proxies).
- **Rate limiting:** failed login attempts rate-limited per client (`AUTH_RATE_LIMIT_MAX_FAILURES` per `AUTH_RATE_LIMIT_WINDOW_SECONDS`).
- **Upload validation:** type, size, dimensions, no location metadata; never trust filenames from clients.
- **SQLite single-writer PRAGMAs:** enforce consistency; no public photo endpoints (photos served only to authenticated users).
- **Redact tokens in logs:** `/invite/{token}` and `/recover/{token}` paths redacted as `/invite/{token}` and `/recover/{token}`.
- **CSRF protection:** SameSite cookies; reverse proxy must pass Host/X-Forwarded-Proto headers.

### Performance / host load

- **Single container:** no database container, no background workers, no message queues.
- **Memory limit:** 256 MiB container limit (set in `docker-compose.yml`); target idle RSS ≤150 MiB (measured in E0-S1).
- **No background jobs:** all work happens synchronously during request handling or on the phone.
- **No websockets or polling:** client initiates all requests; server never pushes data except Web Push notifications (opt-in, bundled with cooldown).
- **SQLite single-writer:** no concurrent writes; reads are fast for small datasets (5–20 users).

### Offline

- **Catalogue delta sync:** phone keeps full catalogue copy in IndexedDB (`scanister-catalogue`, `CATALOGUE_DB_VERSION = 3` since E12-S4; v2→v3 resets legacy failed `PHOTO_METADATA_REJECTED` outbox photo items to pending once, marker-guarded); a monotonic sequence cursor requests only changes since the last synced seq; snapshot/delta responses are deeply validated and applied atomically in one transaction (any failure leaves previous data and cursor untouched), with a memory-only fallback (full wishlist parity) when IndexedDB is unavailable. Since E11-S5 the `eans` object store is keyed by `code` with a grouped value `{code, targets: SyncEan[]}` (flat sync rows); a delta for a changed code replaces the complete group for that code (the server sends all current rows for the code). The v1→v2 migration wraps existing flat rows preserving all fields and resets the meta cursor to null (next sync is a full snapshot) while keeping `userId`/`lastSyncedAt`.
- **Pending scans:** unknown or offline scans are saved as pending scans in their own IndexedDB database (`scanister-pending-scans`, version 1, object store `pendingScans`, keyPath `ean`; a single memory-only fallback store for the whole page session when IndexedDB is unavailable — not persisted across reloads in that mode), deduplicated per EAN and persisted across reloads/restarts (IndexedDB mode). Store operations are serialized per store instance (IDB `save`/`updateDraft` read+merge+put in one readwrite transaction so concurrent saves merge safely) and guarded by a data epoch: when localStorage is readable/writable (IndexedDB mode) it is persisted under `scanister.pendingScansEpoch:<dbName>` and cross-tab clears share the persisted epoch; if localStorage is unavailable, each store instance uses its own in-memory epoch and cross-tab protection is absent. `clearPendingScans()` bumps the epoch first, then clears, and stale writes are skipped (save throws "Pending scans were cleared", updateDraft returns null), so a write that captured the epoch before a clear (in-flight/queued before clear) cannot resurrect records after clear/logout/401/identity change (same pattern as the outbox data epoch); it does not stop writes initiated after a clear from stale UI. The scan screen checks the local catalogue copy first; an `offline`/`not-found` resolve outcome saves the EAN as a pending scan, while a local hit or `local`/`off` result best-effort deletes any stale pending record for that EAN. The `/pending-scans` route (authenticated member route, gated client-side) lists them with offline draft editing ("Add details"), delete-with-confirmation and a Resolve flow (best-effort sync → local lookup → direct OFF lookup); opening an existing local edition/flavour deletes the pending scan best-effort before navigating, while actions leading to `/create` keep it until the create flow attaches the EAN/clears it on success. "Create from my details" enqueues the four CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION/ATTACH_EAN mutations as one serialized outbox batch (`enqueueOutboxMutations`, consecutive sequences, rollback on failure) via `consumePendingScanDraft` (rolls back the queued items if deleting the pending scan fails; rollback is best-effort: if the rollback itself fails a duplicate chain is possible and an error message is shown). The queued chain creates brand/flavour/edition/EAN only; saved Place/Country find placeholders are not carried into the outbox because creating a find requires a photo captured later (the user adds the find and optional place on the edition page). The `scanister:outbox-changed` event is dispatched only after the pending scan delete succeeds. Pending scans are cleared on logout/401/unauthenticated/identity change together with the local catalogue data (`clearPendingScans()`), and also when no cached user exists on authenticated startup.
- **Sync lifecycle:** a SyncManager on the phone triggers syncs from lifecycle events only — authenticated start, `online`, tab becoming visible, after a local mutation, an outbox change while online (`scanister:outbox-changed`), and the manual "Sync now" button; every run flushes the outbox before fetching the catalogue delta (per-item submit failures do not block the sync); SyncManager skips flushing the outbox when stored meta.userId is non-null and differs from active user (it fetches/applies the catalogue snapshot first, whose user-switch handling clears outbox); no timers, websockets or Background Sync; in-flight syncs dedupe with one rerun (`syncNow` during an in-flight sync waits for it), stale responses are discarded on stop/logout via AbortController (state resets to idle), delta pages (`hasMore`) are followed automatically (page-budget exhaustion reports error), and a status card on `/settings/sync` only (not in the main-shell tabs) shows phase, last synced date and storage warnings. After a successful response apply + "synced" state, SyncManager dispatches a window event `scanister:catalogue-updated` (exported as `CATALOGUE_UPDATED_EVENT`) so mounted screens can refresh from the updated local catalogue; aborted/stale/error runs never dispatch it — `SearchScreen` listens and silently reloads its catalogue mapping (no loading spinner). While `navigator.onLine === false`, SyncManager skips the network flush and the catalogue fetch entirely, sets phase offline and leaves outbox attempts/nextRetryAt untouched (no failed attempts or backoff accrue while offline); the run happens on the `online` event or the next trigger. A manual sync (`syncNow()`) still attempts one run even when `navigator.onLine` is false so a browser falsely reporting offline cannot permanently block recovery; automatic triggers keep skipping while offline. Sync runs pass `force: true` and `dispatchEvent: false` to `flushOutbox`, so explicit lifecycle/user triggers retry network-backoff items immediately even when their `nextRetryAt` is still in the future (failed items stay manual, no timers) and the flush does not dispatch its own outbox-changed event back into SyncManager (which would cause a redundant rerun; manual/OutboxScreen flushes and enqueue/retry/delete still dispatch). The outbox-changed listener ignores changes while offline (the skip above already covers it), online mutations call the `notifyCatalogueMutation()` helper which dispatches `scanister:outbox-changed` to trigger a sync, and mounted screens listen to the outbox-changed event to refresh their pending overlays.
- **Outbox with `clientMutationId` idempotency:** offline actions queued in an IndexedDB outbox (`outbox` store, key `clientMutationId`; ids generated via `createClientMutationId` — `crypto.randomUUID()` when available, otherwise a random hex fallback) and flushed sequentially in deterministic order `(sequence, createdAt, clientMutationId)`; each mutation is submitted one per request via `POST /api/sync/mutations` (single mutation, `Cache-Control: private, no-store`, base64 full+preview photo blobs for finds); the server deduplicates by the per-user `client_mutations` key to ensure exactly-once processing. Supported types include the composite `CREATE_EDITION_FIND` (E11-S2): payload `{localId?, flavourId, editionType?, name?, source?, clientFoundAt?, placeText?, placeCountry?}` plus required photo (since E11-S3 the optional `editionType` follows the same STANDARD/SPECIAL rules as the catalogue POST; `source` defaults to `OURS` when absent; `localId` is client-only optional and not read/validated by the server), one server transaction creates edition + photo + find + sync changes + the `client_mutations` row atomically, replay returns the stored result (`result.id` is the new edition id, `result.editionType` carries the created type, and nested `result.find` is the find DTO with its own find `id`; `payload.localId` is client-only for the pending overlay and not read/validated by the server), and rollback deletes the prepared photo files. The create-edition-with-photo flow submits it directly online via `submitSyncMutation` with a generated `clientMutationId`; on a network error it queues the same mutation in the outbox reusing that id (`enqueueOutboxMutation` accepts an optional caller-supplied `clientMutationId`, used only when it is a non-empty trimmed string, stored as supplied; otherwise a fresh id is generated via `createClientMutationId`) so the retry keeps one stable idempotency key; if a caller-supplied id already exists in the outbox, enqueue rejects (`Outbox item already exists`) instead of overwriting the existing record/photo blobs; batch enqueue checks all inputs before writing any item (no partial writes) and rejects duplicate ids within the same batch as well. When the flavour is still a local id (brand/flavour created offline) it still queues ONE `CREATE_EDITION_FIND` — its `flavourId` reference to the local temp id is rewritten to the real server flavour id during flush reconciliation once the parent `CREATE_BRAND`/`CREATE_FLAVOUR` mutations sync, so the server creates edition + photo + find atomically in one transaction. Since E11-S3, after a successful `CREATE_EDITION_FIND` (or its replay) the outbox also reconciles queued `ATTACH_EAN` records whose `editionId` still references the local temp edition id: `result.id` (the server edition id) is substituted for `payload.localId` in those records and an alias (`localId → serverId`) is recorded via `resolveLocalId` so later mutations referencing the local id resolve to the server id. This covers the barcode-question flow where a scanned EAN is linked to a newly created Standard/Special edition offline: the `ATTACH_EAN` is queued with the local edition id and rewritten during flush once the edition syncs. Since E11-S5 `REASSIGN_EAN` (`{code, flavourId?, editionId?, source?}`) is also supported and applies the same replace-all-targets semantics as `POST /api/eans/{code}/reassign`, and `ADD_EDITION_PHOTO` (`{editionId}` plus required photo `{fullBase64, previewBase64}`, same validation/limits as finds) adds an extra photo to any active, non-merged edition with active flavour/brand ancestors (no ownership restriction) without creating a find, title change, points or sync changes (result `{id, editionId, userId, createdAt}`; idempotency/replay/cleanup as the other photo mutations). Pending overlay: a queued `CREATE_EDITION_FIND` overlays BOTH a synthetic pending edition (edition id from `payload.localId`; parent brand/flavour names resolved through pending/stored records) AND a pending collection find with a distinct synthetic find id (`find-${localId}`), pending placeholder with `photoId` null, `isDiscoverer` false, `discoveryBonus` 0, and no fabricated title photo or find id. Only network failures and HTTP 408/429/5xx are retried with bounded exponential backoff + jitter; validation/other 4xx errors wait for manual retry; photo blobs are removed only after an acknowledged response. Enqueue/retry/delete serialize per store (concurrent enqueues get distinct sequences; concurrent flushes never submit an item twice), and outbox writes carry a data-epoch guard so stale-session writes after logout/401/user switch are ignored. When localStorage is readable/writable (IndexedDB mode) the data epoch is persisted per database name in localStorage (`scanister.dataEpoch:<dbName>`) and read fresh on each `getDataEpoch`/`expectedEpoch` check, so clearAll/user-switch clear in another tab bumps the shared epoch and invalidates stale writes/queued ops from other tabs; if localStorage is unavailable (memory-only fallback), each store instance uses its own in-memory epoch and cross-tab protection is absent. `enqueueOutboxMutation`/`retryOutboxItem` capture epoch BEFORE the list read so interleaved clearAll still blocks stale writes. SyncManager skips flushing the outbox when stored meta.userId is non-null and differs from active user: it fetches/applies the catalogue snapshot first (whose user-switch handling clears outbox); App also clears local catalogue data when authenticated identity differs from previously cached user. No timers, polling or Background Sync — retries happen on the next flush trigger. The `scanister:outbox-changed` event is dispatched on enqueue/retry/delete even while offline so UI pending overlays refresh; because SyncManager skips network work entirely while offline, no failed attempts or backoff accrue during that time.
- **Effective time clamp:** `effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS, received_at)` handles wrong clocks on phones. Applies to both direct `/api/finds` and outbox/mutation `CREATE_FIND` finds; a missing `client_found_at` defaults to `received_at`. Discoverer, title photo and bonus use `effective_found_at`; ties broken by `received_at` then id. UI uses `effectiveFoundAt` for confirmed finds. Effective time values are per-find and immutable; merges (E3-S3) recompute discoverer, title photo and bonuses cluster-wide from the stored values rather than recomputing effective times.
- **Pending items always visible:** offline actions not yet synced shown in UI with "Waiting to sync" badge; a global PendingBanner below the offline banner counts outbox + pending scans ("{count} waiting for network") and links to `/outbox` or `/pending-scans`, plus pending badges on collection cards and the edition page. The banner renders only on authenticated screens (hidden on auth/onboarding/invite/recovery) while the count is > 0 and hides at 0; logout/401 clears local data and dispatches outbox-changed so a stale banner resets.
- **Local-first screens (E2-S7):** `useOnlineStatus` tracks navigator online/offline; BrandList/FlavourList/FlavourPage/EditionPage/MyCollection read via API when online — merging only `pending: true` local-only overlay rows into the fresh responses so pending items stay visible before sync, with a strict fallback to local data on network errors (or a pending offline-created edition returning 404 in EditionPage) while HTTP/API errors show the normal error state — and via local adapters (`frontend/src/offline/localCatalog.ts`) offline; they listen to `CATALOGUE_UPDATED_EVENT` and `OUTBOX_CHANGED_EVENT` for silent refresh. The wish list screen (E5-S3, `/wishlist`) follows the same pattern with `readLocalWishlist`/`applyPendingWishlistOverlay`/`isEditionWished` and its edition-page "I want it" toggle queues `WISHLIST_ADD`/`WISHLIST_REMOVE` offline or on network errors; the edition page derives its wish state and pending badge from the effective state (server wishlist, else local wishlist + pending outbox overlay) and refreshes on catalogue/outbox events, while a pending wish mutation for the edition makes the next toggle queue through the outbox instead of calling PUT/DELETE directly. Local data is truthful: owner names marked unavailable, synced optional edition points or derived rarity, places/myFind/pending flag; missing data shows a calm unsynced notice (or an error if the item was synced). Network-only controls are hidden/replaced by notices before any input. FindForm queues offline with photo blobs and keeps its "Saved offline" card visible after a pending-overlay reload; online mutations call `notifyCatalogueMutation()` (outbox-changed event) to trigger sync and local refresh. The global PendingBanner counts outbox + pending scans with "waiting for network" and routes to `/outbox`/`/pending-scans`; the PendingScans store dispatches `PENDING_SCANS_CHANGED_EVENT` after save/update/delete/clear; the outbox-changed event is dispatched even while offline so UI refreshes.
- **Duplicate/similarity scoping (E11-S3, [ADR-017](adr/ADR-017-standard-edition-type-and-flavour-scoped-duplicates.md)):** the frontend `SimilarityDetector` (`frontend/src/catalog/SimilarityDetector.ts`) scopes edition duplicate/similar-name checks to the same flavour (`flavourId`), brand checks to the same brand, and flavour similarity to the same brand — never across unrelated brands/flavours. STANDARD editions are excluded from generic duplicate/similar checks (their name is built-in, not user-typed). Exact-duplicate detection (`hasExactLocalDuplicate`) accepts a scope `{kind: 'brand'} | {kind: 'flavour', brandId} | {kind: 'edition', flavourId}` and only compares within that scope. The create-edition flow skips the exact-duplicate check entirely for STANDARD editions (only SPECIAL can collide by name). When a scanned EAN meets a flavour that already has Standard edition(s), the barcode question asks whether to link the barcode to an existing Standard or create a new Special — this replaces the old generic duplicate warning for that case.
- **Local catalogue store editionType (E11-S3):** synced editions carry an optional `editionType` field; missing/null is normalized to `'SPECIAL'` on write and invalid values are rejected during snapshot/delta validation. Pending overlays carry `editionType` from the outbox payload. A STANDARD edition's searchable text blob uses brand + flavour + places only — the literal "Standard" name is never added to `searchText` (so searching "standard" does not match via the edition name); SPECIAL editions include their own name as before.
- **Local EAN targets and lookup (E11-S5):** `lookupEan(code)` merges the stored target group with pending outbox items applied in deterministic order `(sequence, createdAt, clientMutationId)` — queued `ATTACH_EAN` adds a target, `REASSIGN_EAN` replaces all targets for the code — then canonicalises merged editions, drops deleted/missing targets, dedupes and orders deterministically (`createdAt` ASC, flavour targets before edition targets, then `flavourId`/`editionId` ascending). The result carries `targets` plus legacy top-level fields mirroring the first target (`targets[0]`); synthetic pending EANs (from queued mutations for unknown codes) are included. Edition `eans` arrays get the same pending overlays. Memory-only fallback store has full parity with IndexedDB.
- **Multi-target scan UI (E11-S5):** scanning a known barcode opens `KnownBarcodeScreen` ("Which one do you have?") listing `lookup.targets` only — it never auto-navigates; targets come from the merged online/offline local lookup and are grouped by flavour. Per flavour group, an unowned edition tile opens an inline FindForm in place, while an owned edition tile opens the already-owned panel in place ("Add another photo" via `ExtraPhotoForm` using the `ADD_EDITION_PHOTO` mutation, or "Open edition"). An always-visible "different edition" option per group navigates to `/create?flavourId&brandName&flavourName&openNew=1&ean&returnTo` (safe relative path starting with `/`, not `//`, and containing no backslash). "Wrong product?" runs `WrongProductFlow`, which reassigns online via `POST /api/eans/{code}/reassign` (passing the updated lookup back to the parent) or queues `REASSIGN_EAN` in the outbox offline/on network error (parent re-runs the lookup); the screen listens to `CATALOGUE_UPDATED_EVENT` and `OUTBOX_CHANGED_EVENT` to refresh. A barcode that only Open Food Facts knows keeps the plain OFF panel (no target list). The "Add edition" buttons on FlavourPage/EditionPage are visible online and offline and open `/create` with `returnTo` set to their respective route; no new SPA routes were added.
- **/create query params (E11-S5):** in addition to the existing `ean`/`name`/`brands`/`source` params parsed/built by `createEditionLinks`, `/create` accepts `flavourId`, `brandName`, `flavourName`, `openNew`, `ean` and `returnTo` (safe only when it starts with `/`, is not `//`, and contains no backslash). Direct mode skips the brand/flavour picker steps, shows read-only context, does not show the E11-S3 barcode question prompt, auto-opens the new-edition form (SPECIAL if a Standard already exists, otherwise Standard preselected), and attaches the EAN to the created edition online or offline. Direct-mode flavour loading uses `getFlavour` directly online (no pending-overlay merge); `local-` ids and offline mode read the local catalogue only, and a network error falls back to the local catalogue. Adding a code to a different target than an existing one succeeds (the old conflict is gone since E11-S5); adding the same target is a no-op.
- **Known gaps (E11-S5):** extra edition photos have no display read model yet (stored but not shown anywhere); legacy `EanLookup` top-level fields exist for compatibility only — new code uses `targets`. The E1-S6 tests asserted the old single-target EAN conflict (`barcodeAlreadyLinked`) and direct "Open edition" navigation from a scan, so they did not catch the missing multi-edition flow; E11-S5 replaced/extended them with multi-target API, sync, offline and known-barcode screen coverage.
- **Admin wipe resync fence (E9-S3):** `POST /api/admin/wipe` deletes all old `sync_changes` rows in one transaction but leaves a single fence row at `seq = oldHigh + 2` (see the Admin API table), where `oldHigh` is the pre-wipe high-water mark and the fence is built with ordinary DML relying on `sync_changes` AUTOINCREMENT monotonicity (a dummy `USER` row consumes `oldHigh + 1`, the real fence row gets `oldHigh + 2`, then the dummy is deleted). Because `SyncService` treats a cursor older than the oldest retained change (`cursor < minSeq - 1`) as pruned and returns a full snapshot with `fullReset: true`, a client with a pre-wipe cursor and no pending offline mutations resynchronises to the wiped (empty catalogue, users kept) snapshot on its next sync instead of missing the wipe; clients syncing after the wipe use the fence cursor and receive normal deltas. The wiping admin's own client additionally clears its local catalogue store, pending scans and outbox state on success and triggers a resync. Other clients' local outbox data is untouched by the server wipe and remains on their devices until they sync: a client with queued offline mutations flushes its outbox before fetching the catalogue, so those mutations can apply after the wipe and create new brands, flavours, editions, finds and photos — the wipe only clears server state at wipe time and cannot cancel other devices' pending offline actions.

### Compatibility

- **iOS Safari 16.4+:** PWA installable on home screen; WebAuthn passkeys (Face ID/Touch ID); Web Push notifications.
- **Home-screen PWA only:** push works only in installed app, not in Safari.
- **Desktop:** centred phone-width column (max ~480px) on navy background; mobile-first layout preserved.

### Logging

- **ECS JSON:** console logs are ECS JSON (`logging.structured.format.console=ecs`).
- **Request logs:** include method, path, status, duration, and `correlation_id` (from `X-Correlation-ID`/MDC).
- **Redact tokens:** public invite/recovery token paths redacted as `/invite/{token}` and `/recover/{token}`.
- **Never log secrets:** passwords, passkey assertions, recovery tokens, invite tokens never logged. OFF contribution app account credentials are env-only and never logged or stored in the DB.

### Error shape

All error responses use the JSON shape:

```json
{
  "error": {
    "code": "EDITION_NOT_FOUND",
    "message": "Edition with id abc-123 not found"
  }
}
```

The `error` object may include additional keys beyond `code` and `message` when the server provides context-specific details. For example, a duplicate edition conflict returns:

```json
{
  "error": {
    "code": "DUPLICATE_EDITION",
    "message": "Edition with this name already exists under this flavour",
    "existingEditionId": "def-456"
  }
}
```

Clients should ignore unknown keys in the `error` object to remain forward-compatible.

Framework-level errors (unknown route, unsupported method) may use Spring's default error body without stack traces while application errors use the documented JSON shape above.

### Testing

- **Backend tests:** temp SQLite file per test context; no shared database state between tests.
- **Mock external services:** mock Open Food Facts and Web Push fetch calls in tests; OFF contribution writes use a fake HTTP server (WireMock/MockWebServer); never hit external services during automated testing; manual OFF checks use staging `https://world.openfoodfacts.net` only, never production.
- **No `Thread.sleep`:** wait for actual condition with bounded timeout (Awaitility); use injectable `Clock` or fake timer for time-dependent code.

### Accessibility

- **Contrast:** WCAG AA minimum (4.5:1 for body text, 3:1 for large text/UI components).
- **Focus-visible:** visible focus ring (2px gold outline) for keyboard navigation.
- **Reduced motion:** respect `prefers-reduced-motion`; disable animations and transitions when set.
- **Labels:** all interactive elements have accessible labels (`aria-label`, `<label>` for inputs, alt text for images).

### i18n

- **All strings in one module:** `frontend/src/i18n/en.ts`.
- **English only for now;** German can be added later by creating `de.ts` and switching based on user preference or device locale.
- **No concatenated sentences where avoidable;** use interpolation (`Hello, ${name}!`) instead of string concatenation.

### Backups

- **Backup includes DB and photos:** `scripts/backup.sh` takes an online consistent SQLite snapshot via the SQLite backup API and archives it with photos while the app may keep running; the archive is created private (file mode 600). Manual file copy still requires stopping the app container first.
- **Restore procedure:** documented in [`docs/operations.md`](operations.md#restore); test restore into temp dir/container and compare known row/photo hash.
- **Single instance only:** do not run multiple app containers against the same database.

---

## 9. Assumptions / open questions

### Assumptions

- **Small group size:** 5–20 active members; SQLite single-writer is sufficient for this scale.
- **Low host resources:** target host has <1 GiB free RAM; memory limit 256 MiB enforced in Compose.
- **HTTPS required in production:** WebAuthn passkeys, camera access, and push notifications require HTTPS.
- **iOS home-screen PWA primary target:** most users have iPhones and install the app on the home screen; Android support is best-effort but not a priority.
- **Open Food Facts rate limit:** 15 requests/min/IP respected by a client-side sliding-window limiter persisted in localStorage (`scanister.offRateLimit.v1`) so reloads and other tabs on the same origin share the budget (client-side best effort; OFF's own per-IP limit remains authoritative), plus caching responses locally on the phone and avoiding retry storms. A 429 sets a cooldown enforced with its `Retry-After` header (delta-seconds or HTTP-date, 60 s fallback); lookups have a 10 s fetch timeout and are never retried automatically. OFF image URLs are restricted to https Open Food Facts hosts; the local cache is capped at 200 entries (soonest-expiring evicted first). The OFF base URL defaults to `https://world.openfoodfacts.org` and can be overridden at frontend build time via `VITE_OPEN_FOOD_FACTS_BASE_URL`. Normal lookups are always phone-direct: the app server is never called for Open Food Facts except the local EAN lookup (`GET /api/eans/{code}`) and optional ADR-016 contributions; there are no server-side OFF calls for lookups.
- **Open Food Facts contribution exception (ADR-016):** normal lookups stay phone-direct; only opt-in, member-initiated contributions are proxied through the server. App account credentials env-only (`OPEN_FOOD_FACTS_WRITE_USER_ID`/`OPEN_FOOD_FACTS_WRITE_PASSWORD`, optional `OPEN_FOOD_FACTS_WRITE_BASE_URL`, `OPEN_FOOD_FACTS_CONTACT`, staging-only `OPEN_FOOD_FACTS_WRITE_BASIC_AUTH`), never logged or stored in DB; payload whitelisted fields only (EAN, brand, product name, size, optional one front photo) sent as OFF v3 `product_name_en`/`brands_tags`/`quantity` with `lang`/`lc`/`tags_lc`; photo requires owner check + explicit CC BY-SA consent and metadata stripping; create-only via preflight + per-EAN lock (residual race with other OFF clients possible); disabled without credentials; manual checks against staging `https://world.openfoodfacts.net` only, never production.
- **Group time zone for Wrapped year boundaries:** configurable via `GROUP_TIME_ZONE` (default `Europe/Zurich`, IANA zone validated); all timestamps stored/transported as UTC instants; year boundaries computed in group time zone (DST-aware via ZoneId); no per-request timezone parameter.

### Open questions

Currently none; owner questions resolved in IMPLEMENTATION §9.
