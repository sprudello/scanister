# Scanister — Implementation Plan

> **Single source of truth for progress.** When documents disagree, this file wins on *progress* and `AGENTS.md` wins on *how to work*. Update this file as part of every story.

## Status overview

Epic 0, Epic 1 and Epic 2 are complete and archived; Epic 3 is next; later stories below are `[ ]` todo.

Status legend: `[ ]` todo · `[~]` in progress · `[x]` done.

| Story | Title | Status |
|---|---|---|
| E0-S1 | Walking skeleton, single container and memory baseline | `[x]` done |
| E0-S2 | Java formatting, frontend lint and CI | `[x]` done |
| E0-S3 | Documentation check in CI and baseline verification | `[x]` done |
| E0-S4 | SQLite, JDBC and Flyway foundation | `[x]` done |
| E0-S5 | Passkeys, first-run admin and sessions | `[x]` done |
| E0-S6 | Invites, recovery links, roles and admin users | `[x]` done |
| E0-S7 | App shell, design system, theme and i18n | `[x]` done |
| E0-S8 | PWA installation, manifest, service worker and offline page | `[x]` done |
| E0-S9 | Invite-to-install onboarding flow (iPhone) | `[x]` done |
| E0-S10 | Scanner module, device check and real iPhone capability test | `[x]` done |
| E0-S11 | Install guide and onboarding polish | `[x]` done |
| E0-S12 | Fix Compose env passthrough and default runtime image | `[x]` done |
| E0-S13 | Fix Epic 0 reachability, bottom nav, passkey UX and date formatting | `[x]` done |
| E1-S1 | Catalogue schema and creation APIs (brands, flavours, editions, EANs) | `[x]` done |
| E1-S2 | Photo storage, validation and authenticated delivery | `[x]` done |
| E1-S3 | Client photo capture, compression and preview | `[x]` done |
| E1-S4 | Scanner screen and manual EAN entry | `[x]` done |
| E1-S5 | EAN lookup, Open Food Facts and source attribution | `[x]` done |
| E1-S6 | Known editions, placeholders and edition creation with existing-editions-first | `[x]` done |
| E1-S7 | Finds, discoverer, title photo, place and edition page | `[x]` done |
| E1-S8 | Catalogue browse with progress and edition pages | `[x]` done |
| E1-S9 | My collection view | `[x]` done |
| E1-S10 | Backup and restore command with tested restore | `[x]` done |
| E2-S1 | Catalogue change log and snapshot/delta sync API | `[x]` done |
| E2-S2 | Client catalogue store and sync lifecycle | `[x]` done |
| E2-S3 | Offline outbox, photo queue and idempotent mutation sync | `[x]` done |
| E2-S4 | Effective scan time and clock-skew protection | `[x]` done |
| E2-S5 | Offline unknown scans and pending scan resolution | `[x]` done |
| E2-S6 | Service worker offline assets and private-data hardening | `[x]` done |
| E3-S1 | Duplicate warnings and similar-name detection | `[x]` done |
| E3-S2 | Typo corrections with visible revision history | `[x]` done |
| E3-S3 | Reversible edition merge | `[x]` done |
| E3-S4 | Undo merge and merge history | `[x]` done |
| E3-S5 | Admin-only soft delete and restore | `[x]` done |
| E4-S1 | Rarity and points engine | `[ ]` todo |
| E4-S2 | Group ranking API | `[ ]` todo |
| E4-S3 | Points and leaderboard UI | `[ ]` todo |
| E5-S1 | On-device typo-tolerant search engine | `[ ]` todo |
| E5-S2 | Search screen with filters and sort | `[ ]` todo |
| E5-S3 | Wish list | `[ ]` todo |
| E5-S4 | Member collections and comparison | `[ ]` todo |
| E6-S1 | Achievement store, rule engine and evaluation | `[ ]` todo |
| E6-S2 | Achievements screen and badge UI | `[ ]` todo |
| E6-S3 | Achievement persistence across merges, undo, deletes and account deletion | `[ ]` todo |
| E7-S1 | Feed event log, emission and API | `[ ]` todo |
| E7-S2 | Feed screen | `[ ]` todo |
| E7-S3 | Web Push transport and subscription endpoints | `[ ]` todo |
| E7-S4 | Notification preferences and bundled push on mutations | `[ ]` todo |
| E7-S5 | Push settings UI | `[ ]` todo |
| E8-S1 | Yearly Wrapped computation and snapshots | `[ ]` todo |
| E8-S2 | Wrapped swipeable cards UI | `[ ]` todo |
| E9-S1 | Member account self-deletion and discovery preservation | `[ ]` todo |
| E9-S2 | Mobile, one-hand, accessibility and light-theme polish with real iPhone re-check | `[ ]` todo |
| E10-S1 | Contribute missing products to Open Food Facts | `[ ]` todo |

## Links

| Topic | Where |
|---|---|
| Architecture, data model, API reference, non-functional requirements | [`docs/architecture.md`](docs/architecture.md) |
| Feature behavior reference | [`docs/features.md`](docs/features.md) |
| Story lifecycle, report format, Do/Don't, guardrails | [`docs/workflow.md`](docs/workflow.md) |
| Directory structure, code style, testing, CI | [`docs/development.md`](docs/development.md) |
| Deployment, env vars, backup/restore, upgrades | [`docs/operations.md`](docs/operations.md) |
| Design system: colors, typography, mobile-first rules | [`docs/design.md`](docs/design.md) |
| Achievement definitions and rules | [`docs/achievements.md`](docs/achievements.md) |
| iPhone device testing checklist | [`docs/device-testing.md`](docs/device-testing.md) |
| Decisions index / individual ADRs | [`docs/adr.md`](docs/adr.md) (index), `docs/adr/ADR-NNN-<slug>.md` |
| Completed epics and milestones | [`docs/implementation-archive.md`](docs/implementation-archive.md) |
| Human overview and quickstart | [`README.md`](README.md) |
| Core rules, invariants, security, commands, DoD | [`AGENTS.md`](AGENTS.md) |

---

## 1. Overview and non-goals

Scanister is a web app for a group of friends who collect drink cans — like spotting licence plates: you have found a can or you have not. No trading. You scan the EAN on a can, pick the edition, and it's in your collection. The hierarchy is brand → flavour → edition; special editions often share the EAN of the normal can so an EAN usually finds only the flavour, while some editions have their own EAN. A flavour can have several EANs (size, country). Everybody on the server is one group and sees everybody else — no friend requests. Most users have iPhones and install the web app on the home screen as a PWA.

**Goals:**
- Scan EANs with the phone camera or manual entry; look up products locally first, then Open Food Facts directly from the phone.
- Build a shared catalogue of brands, flavours, editions, and EANs with typo corrections, merges, and revision history.
- Track who found what (discoverer = earliest effective find with photo), where (optional place text + country), and award points/rarity based on how rare an edition is in the group.
- Award achievements (50 data-driven definitions, 11 secret) and show a feed of discoveries, new entries, and achievements.
- Run offline-first: catalogue delta sync, outbox with client UUID idempotency, effective time clamp against wrong clocks.
- Keep host load minimal: single container, SQLite, no background jobs, no websockets or polling; memory limit 256 MiB, target idle RSS ≤150 MiB.
- Invite-only accounts with passkeys only (no passwords/TOTP); admin recovery links for lost phones.

**Non-goals:**
- No native Android or iOS app — PWA only.
- No trading, marketplace, or exchange features.
- No alcohol/drinking incentives or health warnings about consumption.
- No friend requests or private groups — one shared group sees everything.
- No GPS location tracking — place is optional free text + country only.
- No background jobs, polling loops, or websockets on the server.
- No server-side search, Open Food Facts calls, or image processing — all phone-side.
- No email/SMS service for invites or recovery.
- No multi-group or multi-tenant support.
- No music/streaming integration.
- English only for now; German can be added later via i18n module (`frontend/src/i18n/en.ts` → `de.ts`). No hardcoded English strings in components.

---

## 2. Architecture

```mermaid
graph LR
    Phone[Phone/PWA] -->|HTTPS/JSON| App[App container :8080 (host :24751)]
    Phone -->|Direct HTTPS| OFF[Open Food Facts API]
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

**Components:**

| Component | Responsibility |
|---|---|
| **Phone browser/PWA** | Camera scanning (ZXing WASM), photo resizing/compression, on-device search (IndexedDB catalogue copy), Open Food Facts lookups (direct from phone), offline outbox, delta sync, WebAuthn passkeys, Web Push subscriptions. |
| **App container (Spring Boot)** | Serve API + embedded React SPA + photos; SQLite database; validate uploads (type, size, dimensions, no location metadata); enforce permissions; compute rarity/points/achievements; generate feed events; send push notifications; serve `/health`. |
| **SQLite file** | Single-writer database storing all metadata: users, sessions, passkeys, invites, recovery tokens, brands, flavours, editions, EANs, content revisions, edition merges, photos metadata, finds, wishlist items, push subscriptions, notification preferences, achievements, user achievements, feed events, client mutations, sync changes, wrapped snapshots. |
| **Photos volume** | Host directory storing full-size and preview images; private to logged-in users; never trusted by filename. |
| **Reverse proxy** | Terminate HTTPS; forward requests to the app host port 24751 (container 8080); pass `Host` and `X-Forwarded-Proto` headers. |
| **Push services (Apple/Google/Mozilla)** | Deliver Web Push notifications to iOS home-screen apps; Scanister sends generic payloads with event type and id. |

**No other services.** Single container, no database container, no background workers, no message queues.

**Key principles:**
- Phone does scan, resize, search, Open Food Facts lookups, and offline work; server stores only small data and photos.
- Sync pulls changes only (delta cursor); client initiates all requests; server never pushes data except Web Push notifications (opt-in, bundled with cooldown).
- Mutations trigger synchronous evaluation (rarity, achievements) and push notifications.
- Single instance only — do not run multiple app containers against the same database.

---

## 3. Stack

| Technology | Choice | Rationale |
|---|---|---|
| Java | 25 LTS Eclipse Temurin + Maven wrapper (`mvnw`) | Long-term support, modern language features, Spring Boot compatibility; group `ch.sprudello`, artifact `scanister`. |
| Spring Boot | 4.2.1 + Spring JDBC (no JPA/Hibernate) | Web framework; embedded server simplifies deployment; direct SQL access keeps memory footprint small and queries explicit. |
| Database | SQLite + sqlite-jdbc + Flyway + flyway-database-nc-sqlite | Single-file database; no separate DB container; single-writer PRAGMAs enforce consistency; versioned migrations applied automatically on startup. |
| Frontend | React 19 + Vite + TypeScript + Tailwind CSS 4 | UI framework with functional components and hooks; fast build tool; type safety; utility-first CSS with design tokens in `@theme`. |
| Barcode scanning | barcode-detector / zxing-wasm served locally from app origin, lazy loaded | Barcode scanning in the browser without external dependencies; WASM served from own origin for offline capability. |
| Client storage | IndexedDB via a small wrapper (or Dexie if chosen in story); avoid unnecessary deps; use `fake-indexeddb` for tests | Phone-side catalogue copy and outbox; IndexedDB is native to browsers, no server dependency. |
| Passkeys | WebAuthn4J (pinned version; confirm in E0-S5) | Passkey authentication; no passwords/TOTP; Face ID/Touch ID/security keys. |
| Push notifications | web-push 5.1.2 + BouncyCastle for VAPID | Web Push with VAPID for iOS home-screen apps; opt-in per category, bundled with cooldown. |
| Frontend testing | Vitest + Testing Library + ESLint + Prettier | Fast test runner compatible with Jest API; component testing; linting and formatting. |
| Java formatting | Spotless with Google Java Format | Consistent code style across the backend codebase. |
| Deployment | Docker Compose single container, port 24751 exposed to host | Single-container deployment; only app exposed; reverse proxy terminates HTTPS externally. |
| CI | GitHub Actions | Build, test, format checks on every push. |
| Docs check | Python stdlib (`scripts/check-docs.py`) | Validate doc links/anchors and ADR index without external dependencies. |
| Open Food Facts | v3 API (phone-side only) | Product lookups called directly from phone; server never calls OFF; 15 requests/min/IP rate limit respected by client-side caching and queueing. |

**No DB server, no cache/queue servers, no websockets.**

---

## 4. Data model

All timestamps are UTC ISO-8601 strings in SQLite (`TEXT` type). UUIDs are stored as `TEXT`. Booleans are `INTEGER` (0/1). Foreign keys enforce referential integrity.

**SQLite conventions:**
- TEXT UUID primary keys
- TEXT ISO-8601 UTC timestamps
- INTEGER booleans (0/1)
- WAL journal mode, foreign_keys ON, synchronous NORMAL, busy_timeout 5000
- Connection pool size 1 (single-writer)
- Migrations named `V<N>__description.sql`

### Core tables

| Table | Key fields | Notes |
|---|---|---|
| **app_metadata** | key PK, value, updated_at | Schema version, sync cursors, system config. Also `off_app_uuid_salt`: random install salt used to derive the per-member OFF contribution `app_uuid` (HMAC-SHA256 over user id); OFF write credentials live only in `.env`, never here. |
| **users** | id UUID PK, display_name, role ADMIN\|MEMBER, disabled_at, deleted_at, created_at | Invite-only accounts; passkeys only; self-delete keeps discoveries as "Former member". |
| **user_sessions** | id UUID PK, user_id FK, token_hash (SHA-256), expires_at, created_at | HttpOnly SameSite=Lax cookie; 30d TTL default. |
| **passkeys** | id UUID PK, user_id FK, credential_id UNIQUE, public_key, algorithm, label, sign_count, created_at, last_used_at | WebAuthn credentials; no passwords/TOTP. |
| **webauthn_challenges** | id UUID PK, challenge_hash, kind REGISTRATION\|AUTHENTICATION, user_id nullable, invite_id/recovery_id?, origin, rp_id, expires_at, consumed_at, attempts | Short TTL (5 min); single-use; hashed challenges. |
| **user_invites** | id UUID PK, token_hash, expires_at, revoked_at, consumed_at, created_by FK users, created_at | Single-use hashed tokens; 168h default TTL. |
| **recovery_tokens** | id UUID PK, user_id FK, token_hash, expires_at, consumed_at, created_by FK users, created_at | Single-use; 60min default TTL; revokes old passkeys on use. |
| **brands** | id UUID PK, name, normalized_name, source OURS\|OPEN_FOOD_FACTS, created_by FK users, created_at, updated_at, deleted_at, deleted_by | Normalized names for duplicate detection; soft delete admin-only. |
| **flavours** | id UUID PK, brand_id FK brands, name, normalized_name, source, created_by FK users, timestamps, deleted_at/deleted_by | Multiple flavours can have same name under different brands. |
| **editions** | id UUID PK, flavour_id FK flavours, name, normalized_name, source, created_by FK users, timestamps, merged_into_id NULL FK editions, deleted_at/deleted_by | Merges reversible; soft delete admin-only. |
| **eans** | code PK (EAN string), flavour_id NULL FK flavours, edition_id NULL FK editions, source, created_by FK users, created_at, CHECK exactly one target | Unique EAN code; maps to flavour or edition; conflict returns existing target. |

### Content and history

| Table | Key fields | Notes |
|---|---|---|
| **content_revisions** | id UUID PK, entity_type BRAND\|FLAVOUR\|EDITION, entity_id, field_name, old_value, new_value, changed_by FK users, changed_at | Typo corrections with revision history. |
| **edition_merges** | id UUID PK, source_edition_id FK editions, target_edition_id FK editions, merged_by FK users, merged_at, undone_by FK users nullable, undone_at nullable | Reversible merges; keep all data. |

### Photos and finds

| Table | Key fields | Notes |
|---|---|---|
| **photos** | id UUID PK, edition_id FK editions, user_id FK users, find_id NULL FK finds, file_key (random UUID name), preview_key, bytes, preview_bytes, width, height, is_title INTEGER, created_at, deleted_at | JPEG only; full ≤300KB, preview ≤30KB; 64–2048px dimensions; no EXIF/GPS/location metadata; never trust filename. |
| **finds** | id UUID PK, edition_id FK editions, user_id FK users, photo_id FK photos, client_found_at, effective_found_at (clamped), received_at, place_text NULL, place_country NULL (ISO 3166-1 alpha-2), discovery_bonus INTEGER default 0, created_at | One active find per user/edition; discoverer = earliest effective find with photo; `effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS, received_at)`. Discovery bonus (10 points) awarded to earliest effective find; on merge only earliest effective find in canonical cluster keeps it, other cluster bonuses suspended while merged; undo restores all original bonuses. Account deletion removes from active ranking. |

### Collection and sync

| Table | Key fields | Notes |
|---|---|---|
| **wishlist_items** | user_id FK users, edition_id FK editions, created_at, PK (user_id, edition_id) | Wish list per user. |
| **client_mutations** | user_id FK users, client_mutation_id UUID PK, result_json, created_at | Offline outbox idempotency keys; exactly-once processing. |
| **sync_changes** | seq INTEGER PK AUTOINCREMENT, entity_type BRAND\|FLAVOUR\|EDITION\|EAN\|FIND\|USER, entity_id, changed_at | Delta sync cursor for catalogue and user changes. |

### Push and notifications

| Table | Key fields | Notes |
|---|---|---|
| **push_subscriptions** | id UUID PK, user_id FK users, endpoint UNIQUE, p256dh, auth, created_at, last_success_at, failure_count, disabled_at | Web Push subscriptions; opt-in per category. |
| **notification_preferences** | user_id PK FK users, discoveries INTEGER default 0, finds INTEGER default 0, achievements INTEGER default 0, ranking INTEGER default 0 | Opt-in off by default per category. |

### Achievements and feed

| Table | Key fields | Notes |
|---|---|---|
| **achievements** | code PK, name, description, icon, tier BRONZE\|SILVER\|GOLD, secret INTEGER, rule_type, rule_config JSON, active INTEGER, sort_order | 50 data-driven definitions (11 secret); rules are data not code. |
| **user_achievements** | user_id FK users, achievement_code FK achievements, earned_at, trigger_event_id nullable, PK (user_id, achievement_code) | Earned rows never revoked on merge/undo. |
| **feed_events** | id UUID PK, type DISCOVERY\|FIND\|ACHIEVEMENT\|FIRST_PLACE_TAKEOVER, actor_user_id NULL FK users, actor_name_snapshot, edition_id NULL FK editions, edition_name_snapshot, meta_json, created_at | Feed events with name snapshots for deleted entities. |
| **wrapped_snapshots** | user_id FK users, year INTEGER, payload_json, created_at, PK (user_id, year) | Computed lazily on first request after year ends; immutable once created. |

**Leader/rank computed not stored.** Ranking is calculated on read from finds and points; no separate ranking table. Feed takeover events are computed in mutation handlers.

---

## 5. API

All endpoints return JSON. Error responses use the shape `{"error":{"code":"...","message":"..."}}`. Public endpoints are marked 🔓; all others require a session cookie or passkey authentication. Search is client-side only (no server search endpoint). Open Food Facts lookups are never called by the server; the only exception is the opt-in OFF contribution preflight read per ADR-016. Pagination uses cursors where applicable. Photos are private to logged-in users.

### Public

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/health` | 🔓 Returns `{"status":"ok"}` or 503 degraded. |
| GET | `/invite/{token}` | 🔓 Public invite page; returns invite details or error if expired/revoked. |
| POST | `/invite/{token}/accept` | 🔓 Accept invite; creates account with passkey. |
| GET | `/recover/{token}` | 🔓 Public recovery page; returns user details or error if expired/used. |
| POST | `/recover/{token}/complete` | 🔓 Complete recovery; revokes old passkeys, allows new passkey registration. |

### Auth

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/auth/status` | 🔓 Returns `{authenticated: boolean, user?: {...}}`. |
| POST | `/api/auth/setup` | 🔓 First-run admin setup; creates first admin with passkey (only when no users exist). |
| POST | `/api/auth/passkeys/options` | 🔓 Generate WebAuthn registration/authentication options. |
| POST | `/api/auth/passkeys/complete` | 🔓 Complete WebAuthn registration/authentication. |
| POST | `/api/auth/logout` | Revoke current session. |
| GET | `/api/auth/me` | Get current user profile. |

### Account

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/account` | Get own account details. |
| PATCH | `/api/account` | Update own account (display_name, notification preferences). |
| DELETE | `/api/account` | Self-delete account (discoveries kept as Former member; removes collection/sessions/passkeys/push/wishlist/extra photos). |
| GET | `/api/account/passkeys` | List own passkeys. |
| POST | `/api/account/passkeys/options` | Generate WebAuthn registration options for new passkey. |
| POST | `/api/account/passkeys/complete` | Complete WebAuthn registration for new passkey. |
| PATCH | `/api/account/passkeys/{id}` | Rename passkey label. |
| DELETE | `/api/account/passkeys/{id}` | Delete a passkey. |

### Admin

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/admin/users` | List all users. |
| POST | `/api/admin/users/invites` | Create invite (returns token). |
| DELETE | `/api/admin/users/{id}/invite` | Revoke user's pending invite. |
| POST | `/api/admin/users/{id}/recovery` | Generate recovery link for user (returns token). |
| PUT | `/api/admin/users/{id}` | Update user (`{disabled: boolean, role: "ADMIN"|"MEMBER"}`). |
| DELETE | `/api/admin/users/{id}` | Delete user permanently. |
| POST | `/api/admin/editions/{id}/delete` | Soft-delete edition (admin only). |
| POST | `/api/admin/editions/{id}/restore` | Restore soft-deleted edition (admin only). |

### Catalogue

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/catalog/brands` | List all brands with edition counts. |
| GET | `/api/catalog/brands/{id}` | Get brand details with flavours. |
| POST | `/api/catalog/brands` | Create brand (any member). |
| GET | `/api/catalog/flavours/{id}` | Get flavour details with editions. |
| POST | `/api/catalog/flavours` | Create flavour (any member). |
| GET | `/api/catalog/editions/{id}` | Get edition details (photo, discoverer, owners, places, points). |
| POST | `/api/catalog/editions` | Create edition (any member). |
| PATCH | `/api/catalog/editions/{id}` | Correct edition name (creates content revision). |
| POST | `/api/catalog/editions/{id}/merge` | Merge two editions (any member; reversible). |
| POST | `/api/catalog/merges/{mergeId}/undo` | Undo a merge (any member). |
| GET | `/api/catalog/merges` | List merge history. |
| GET | `/api/catalog/editions/{id}/revisions` | Get revision history for edition. |

### EANs

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/eans/{code}` | Look up EAN; returns flavour or edition. |
| POST | `/api/eans` | Create EAN mapping (any member); conflict returns existing target. |

### Open Food Facts contribution (optional)

Optional, opt-in contributions of missing products to Open Food Facts through the server (ADR-016). Disabled by default; enabled only when `OPEN_FOOD_FACTS_WRITE_USER_ID` and `OPEN_FOOD_FACTS_WRITE_PASSWORD` are set in `.env`. Both endpoints require authentication.

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/catalog/editions/{id}/off-contribution` | Returns `{enabled, eligible, reason}` (eligibility / already-exists / disabled). |
| POST | `/api/catalog/editions/{id}/off-contribution` | Body `{size, includePhoto, photoId?, photoConsent?}`; returns status `sent` / `already-exists` / `failed` / `disabled`. Create-only; never overwrites existing OFF data. |

### Photos

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/photos` | Upload photo (multipart/form-data); validates type, size, dimensions, no location metadata. |
| GET | `/api/photos/{id}` | Get full-size photo (authenticated only). |
| GET | `/api/photos/{id}/preview` | Get preview thumbnail (authenticated only). |

### Finds / Collections

| Method | Endpoint | Notes |
|---|---|---|
| POST | `/api/finds` | Create find (edition_id, client_found_at, place_text?, place_country?). |
| GET | `/api/collections/me` | Get own collection (editions I own). |
| GET | `/api/collections/{userId}` | Get user's collection. |

### Sync

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/sync/catalog?cursor=<cursor>` | Delta sync catalogue changes since cursor. |
| POST | `/api/sync/mutations` | Submit offline outbox mutations (client UUID idempotency). |

### Wish list

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/wishlist` | Get own wish list. |
| PUT | `/api/wishlist/{editionId}` | Add edition to wish list. |
| DELETE | `/api/wishlist/{editionId}` | Remove edition from wish list. |

### Points / ranking

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/points/me` | Get own points and rank. |
| GET | `/api/ranking` | Get group ranking (all active members). |

### Achievements

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/achievements` | List all achievements (secret ones hidden until earned). |
| GET | `/api/achievements/me` | Get own earned achievements. |

### Feed

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/feed?before=<cursor>&limit=20` | Get feed events (paginated). |

### Push

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/push/preferences` | Get notification preferences. |
| PATCH | `/api/push/preferences` | Update notification preferences. |
| POST | `/api/push/subscriptions` | Register push subscription (endpoint, keys). |
| DELETE | `/api/push/subscriptions/{id}` | Unregister push subscription. |
| POST | `/api/push/test` | Send test push notification. |

### Wrapped

| Method | Endpoint | Notes |
|---|---|---|
| GET | `/api/wrapped/years` | List completed years with Wrapped snapshots. |
| GET | `/api/wrapped/{year}` | Get Wrapped snapshot for year (computed lazily on first request). |

---

## 6. Epics & user stories

All remaining epics are planned below. Stories are implemented one at a time in milestone order; the next story is the first not-yet-done story whose dependencies are done.

### Epic 0 — Foundation

Completed (2026-12-30) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 1 — Core catalogue, scanning and collection (M1)

Completed (2026-12-30) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 2 — Offline-first (Milestone M2)

Completed (2026-12-30) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 3 — Editions, duplicates, corrections, merges and delete (Milestone M3)

**Goal:** Avoid duplicates, allow corrections with history and reversible merges, admin-only soft delete; any member may correct/merge/undo, admin-only delete.

#### E3-S1 — Duplicate warnings and similar-name detection — `[x]` done

**Priority:** Should  
**Size:** M  
**Dependencies:** E1-S6, E2-S2  

**Goal:** Implement client-side similarity detection against local catalogue while typing edition/flavour/brand names to warn users about potential duplicates without blocking creation.

**Design:**
- Client-side similarity (normalize case/diacritics/whitespace/punctuation, token overlap + trigram/Levenshtein) against local catalogue while typing edition/flavour/brand names.
- Non-blocking warning listing similar existing editions (with preview/placeholder, brand/flavour) and explanation that "Call of Duty Edition" vs "Call of Duty Black Ops 4 Edition" may or may not be the same.
- Show existing editions with photos first in scan/create flow; allow proceed.
- Never blocks creation except exact normalized duplicate.

**Areas and files:** `frontend/src/catalog/SimilarityDetector.ts`, update edition/flavour/brand create forms, focused tests, docs.

**Shared contracts:** Similarity algorithm (normalize, token overlap, trigram/Levenshtein); warning UI component; non-blocking behavior.

**Acceptance criteria:** Client-side similarity detection implemented with normalization (case/diacritics/whitespace/punctuation), token overlap + trigram/Levenshtein; non-blocking warning lists similar existing editions with preview/placeholder, brand/flavour; explanation shown that names may or may not be the same; existing editions with photos shown first in scan/create flow; user can proceed; never blocks creation except exact normalized duplicate; tests verify similarity unit cases including example, UI warning shows/hides, non-blocking creation, offline.

**Edge cases:** Very similar names (trigram score >0.9) show strong warning; completely different names show no warning; user types quickly (debounce similarity check); offline (similarity works against local catalogue).

**Tests:** Unit test similarity algorithm with various inputs including "Call of Duty Edition" vs "Call of Duty Black Ops 4 Edition"; test UI warning shows/hides based on similarity score; test non-blocking creation; test offline similarity.

**Docs:** docs/features.md editions section, docs/design.md warning UI patterns.

**Parallel notes:** Depends on E1-S6 known editions and E2-S2 catalogue store; can run after both complete.

**Done notes:** Added `frontend/src/catalog/SimilarityDetector.ts` (pure normalization/metrics/detection and exact-duplicate helper) and `SimilarNamesWarning.tsx` (gold-accent advisory card), added `en.similarity` keys and integrated into `CreateEditionFlow` while typing brand/flavour/edition names. Client-side only against local `CatalogueStore` (works offline, includes pending overlays; no network for matching). Names normalized with `normalizeName` (clamped to 120 Unicode code points, prefilled inputs clamped), scored with unique-token overlap (intersection/min set size), char-trigram Dice (`<3` chars use string itself), normalized Levenshtein (`1 - distance/max`), weighted `0.4/0.35/0.25`; threshold 0.5, strong when trigram > 0.9, default max 8, exact first then score desc then normalized name (editions photo-present-first tie-break before limit); excludeId filtered before matching/limit; `detectSimilarFlavours` scoped to selected brand; `detectSimilarEditions` searches all local editions with brand·flavour context. 200ms debounce with timer cancellation/stale discard; similar state cleared on input change and step/brand transitions; detection failures warn and clear. Warning UI shows heading/explanation, preview (`/api/photos/{id}/preview`, decorative alt, with placeholder fallback on no-photo or image load error) or grey "Not discovered yet" placeholder, brand·flavour subtitle, "Already exists"/"Very similar" badges, `role=status`/`aria-live=polite`; non-blocking near matches never disable creation/offline queueing. Exact normalized duplicates block only at their scope (brand global, flavour same brand, edition same selected flavour; exact edition under another flavour allowed): submit handlers guard double-submit, await full-scope `hasExactLocalDuplicate` (independent of debounce/display top-8, includes pending/waiting-to-sync entries) before API/outbox so offline duplicates are not queued; check failure blocks with `similarityCheckFailed` and logs a warning; derived flags disable buttons/show blocked messages (edition scoped exact flag checks full scoped set); blocked messages mention outbox for pending items. Server fallbacks preserved (`DUPLICATE_BRAND` auto-select, `DUPLICATE_FLAVOUR` error, `DUPLICATE_EDITION` redirect). Existing editions with photos first in scan/create flow was already implemented by `EditionList` and remains covered. Docs updated: `docs/features.md` editions/similar-name warning sections and `docs/design.md` warning pattern/strings/i18n. Verified: frontend format:check, lint (0 errors, 3 pre-existing Scanner warnings), tests 64 files / 1319 tests (detector metrics/normalization/example Call of Duty/clamp/astral/tie/limit/exclude/error, `hasExactLocalDuplicate` scopes/pending/errors, real CatalogueStore fake-indexeddb integration, warning UI photo/placeholder/error fallback/badges/exact message, create flow debounce/stale/non-blocking/exact immediate+offline/double-submit/scoped top-8/prefilled/step hide/offline queueing, no fixed sleeps, fake timers scoped) and build; backend unchanged since E2-S6 (316 tests green); `python3 scripts/check-docs.py` passed. Two reviews (correctness/tests/docs + security/privacy/data) and re-review after fixes completed; real-browser phone-size check for Epic 3 deferred to end of Epic 3.

#### E3-S2 — Typo corrections with visible revision history — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S1, E2-S1  

**Goal:** Implement typo correction endpoints for brands/flavours/editions with visible revision history so any member can fix names and see who changed what.

**Design:**
- Migration `content_revisions`; PATCH `/api/catalog/brands/{id}`, `/api/catalog/flavours/{id}`, `/api/catalog/editions/{id}` for name corrections (any member).
- Validate non-empty/length/normalized uniqueness; no-op rejected or 200 no revision? define (choose: no-op returns 200 with no revision appended).
- Append revision old/new/editor/time/field; update normalized_name.
- Merged alias resolves to canonical or edits canonical (define: edits on canonical only, merged alias redirect/409).
- GET revision history endpoint (`/api/catalog/editions/{id}/revisions` or generic) + UI history list showing who/when/old→new.
- Sync change entry.

**Areas and files:** Migration for `content_revisions`, `src/main/java/ch/sprudello/scanister/catalog/CorrectionController.java`, `CorrectionService.java`, `frontend/src/catalog/RevisionHistory.tsx`, focused tests, docs.

**Shared contracts:** Correction endpoints (PATCH brands/flavours/editions); revision history endpoint; content_revisions table schema; merged alias handling (409 or redirect to canonical).

**Acceptance criteria:** Migration creates content_revisions table; PATCH endpoints for brand/flavour/edition name corrections work for any member; validation enforces non-empty/length/normalized uniqueness; no-op returns 200 with no revision appended; revision appended with old/new/editor/time/field; normalized_name updated; merged alias edits resolve to canonical or return 409; GET revision history endpoint works; UI history list shows who/when/old→new; sync change entry created; tests cover permissions, validation, history order, normalized update, no-op, merged/delete interactions.

**Edge cases:** User tries to edit merged alias (redirect to canonical or 409); user tries to edit deleted edition (404); name correction creates exact duplicate (409); very long name rejected with clear error.

**Tests:** Temp SQLite file per test context; test permissions (any member can correct); test validation (empty/too long/duplicate rejected); test history order (newest first); test normalized update; test no-op returns 200 without revision; test merged alias handling; test deleted edition interaction.

**Docs:** docs/features.md editions section, ADR-010 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S1 catalogue and E2-S1 sync; can run after both complete.

**Done notes:** Added migration `V10__content_revisions.sql` (append-only `content_revisions`: id, entity_type CHECK BRAND/FLAVOUR/EDITION, entity_id, field_name, old_value, new_value, changed_by FK users, changed_at; index `(entity_type, entity_id, changed_at DESC)`; V1–V9 untouched), `ContentRevisionRepository` (insert, newest-first query with rowid tie-break, `changedByName` via users join showing "Former member" for deleted editors), `CorrectionService`, `CorrectionController` (PATCH `/api/catalog/brands|flavours|editions/{id}` body `{name}` and GET `.../revisions`, any authenticated member) and repository `updateName`/fan-out helpers. Name validation via `CatalogService.validateName` (trim, non-empty, ≤120 code points, letters/digits; validation runs before existence checks); no-op same trimmed name returns 200 current DTO with no update/revision/sync row/updated_at change; case/diacritics/punctuation change allowed with revision and normalized_name recomputed (duplicate lookup excludes self); duplicates scoped (brand global, flavour same brand, edition same flavour with details `{existingEditionId}`; cross-flavour edition names allowed); DataIntegrityViolation requery only maps to duplicate for another row else rethrows; deleted own entity or soft-deleted ancestor returns 404 (`BRAND_NOT_FOUND`/`FLAVOUR_NOT_FOUND`/`EDITION_NOT_FOUND`); merged edition alias PATCH and revisions return 409 `EDITION_MERGED` with `canonicalEditionId` (merge chain followed max 50 hops, cycle/missing-target deterministic; own-entity deleted checked first); corrected entity updated + revision `field_name=name` old/new/editor/time appended + sync changes in one transaction; brand/flavour renames record entity plus EDITION changes for affected active non-deleted/non-merged editions under active flavours (so phone deltas rebuild denormalized brandName/flavourName/searchText); revision history endpoints return newest-first `{id,entityType,entityId,fieldName,oldValue,newValue,changedBy,changedByName,changedAt}`. Merged alias names stay reserved by the existing unique index until E3-S3 undo policy (documented and tested: canonical rename to merged alias name -> 409 DUPLICATE_EDITION existingEditionId alias); pre-merge alias history aggregation into canonical history and canonical-link UI in merged 409 responses are explicitly deferred to E3-S3 (documented). Frontend: added API functions/types (`updateBrandName/FlavourName/EditionName`, `getBrand/Flavour/EditionRevisions`, `ContentRevision`) with API tests; `NameEditor` inline edit form (client-side ≤120 code-point validation/nameTooLong, no HTML maxLength UTF-16 mismatch, saving/cancel, server error message or fallback, onSaved reload) and `RevisionHistory` card (request-key derived loading reset on entity/refresh, loading/error+retry/empty/newest-first list showing editor, DD.MM.YYYY date, field Name, old → new) rendered on EditionPage, FlavourPage and brand detail (`FlavourList` route `/catalog/brands/{id}`), reachable by tapping; i18n `corrections` keys. Docs updated: features Typo corrections/permissions/sync cursor, architecture content_revisions/Catalogue API rows (incl brand/flavour revisions)/corrections-and-sync note, design Name editor & revision history pattern. Verified: backend `./mvnw -B spotless:apply test` 337 tests / 0 failures (new CorrectionIntegrationTest 22 tests: schema/index, auth, member corrections, revision payload/order/Former member, no-op incl updated_at, case change, validation precedence, duplicates/cross-flavour, rollback, merged chain 3-hop and exactly-50-edge canonical resolution, merged name reservation, deleted and partial-parent deletion 404s, sync changes + delta for all three, active-only fan-out excluding deleted/merged/under-deleted-flavour editions); frontend format:check, lint (0 errors, 3 pre-existing Scanner warnings), tests 66 files / 1365 tests, build; `python3 scripts/check-docs.py` passed. Two reviews (correctness/tests/docs + security/privacy/data) and re-reviews after fixes completed. Observed a pre-existing intermittent `FindForm.test.tsx` ordering flake during full runs (passed targeted and final green run; not changed in this story).

#### E3-S3 — Reversible edition merge — `[x]` done

**Priority:** Must  
**Size:** L  
**Dependencies:** E3-S2, E2-S1  

**Goal:** Implement reversible edition merge so any member can merge duplicate editions (same flavour only), keeping all data/finds/photos/EANs attached to the canonical edition, with owner count and discoverer/title recomputed across the cluster.

**Design:**
- Migration `edition_merges`; `POST /api/catalog/editions/{id}/merge` with body `{targetEditionId}` where `{id}` is the source edition being merged away; any member.
- Validation: no self/cycles/target merged/deleted, same flavour? define allow only same flavour (brand/flavour merge can be correction or future) or allow across flavour? Requirement editions duplicates likely same flavour; allow only same flavour to avoid ambiguity (document) and no-op if already merged.
- Sets source.merged_into_id=target, inserts merge row; canonical resolution helper used by all queries.
- All finds/photos/EANs kept attached; owner count distinct active users across cluster; discoverer/title = earliest effective find across cluster (points/achievements later use canonical); **discoverer bonus reallocation:** after merge only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus, other finders' bonuses in that cluster are suspended while merged.
- EAN lookup/attribution resolves canonical; sync change entries for source/target/finds? include both.
- Merge history endpoint; UI merge action with confirmation preview (collectors/photos/EANs that move, discoverer change).

**Areas and files:** Migration for `edition_merges`, `src/main/java/ch/sprudello/scanister/catalog/MergeController.java`, `MergeService.java`, `CanonicalResolver.java`, `frontend/src/catalog/MergeDialog.tsx`, focused tests, docs.

**Shared contracts:** Merge endpoint `POST /api/catalog/editions/{id}/merge` with body `{targetEditionId}`; edition_merges table schema; canonical resolution logic; same-flavour-only constraint; owner count/discoverer recomputation across cluster.

**Acceptance criteria:** Migration creates edition_merges table; POST /api/catalog/editions/{id}/merge works for any member with body {targetEditionId}; validation rejects self/cycles/target merged/deleted/cross-flavour; no-op if already merged; sets source.merged_into_id=target and inserts merge row; canonical resolution helper used by all queries; all finds/photos/EANs kept attached; owner count distinct active users across cluster; discoverer/title = earliest effective find across cluster; **discoverer bonus reallocation:** after merge only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus, other finders' bonuses in that cluster are suspended while merged; EAN lookup/attribution resolves canonical; sync change entries for source/target/finds included; merge history endpoint works; UI merge action with confirmation preview shows collectors/photos/EANs that move and discoverer change; tests cover merge data preservation, duplicate owners (same user owns both clusters) counted once, discoverer/title update, bonus reallocation on merge, EAN canonical, disallow cycles/self/cross-flavour/deleted, permissions, history.

**Edge cases:** Same user owns both source and target (counted once); source has no finds (merge still works); target already merged (reject); cross-flavour merge attempted (reject with clear error); merge during active sync (transactional consistency). Finds on merged-away editions must resolve to the canonical edition in ownership counts, points, discoverer/title and collection queries (see architecture owned-count note).

**Tests:** Temp SQLite file per test context; test merge preserves all data/finds/photos/EANs; test duplicate owner counted once; test discoverer/title update across cluster; test EAN canonical resolution; test disallow cycles/self/cross-flavour/deleted; test permissions (any member); test history.

**Docs:** docs/features.md editions section, ADR-010 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E3-S2 corrections and E2-S1 sync; central Epic 3 story.

**Done notes:** Added migration `V11__edition_merges.sql` (`edition_merges`: id UUID PK, source_edition_id/target_edition_id FK editions, merged_by FK users, merged_at, undone_by nullable FK users, undone_at nullable, CHECK source<>target; indexes on source and target; V1–V10 untouched). Added `CanonicalResolver` (`resolveCanonicalId` follows `merged_into_id` max 50 hops with cycle/missing deterministic fallback; `clusterIds` resolves aliases first and returns canonical plus all non-deleted cluster editions), `EditionMergeRepository`, `MergeService` and `MergeController`. Endpoints (authenticated, any member): `POST /api/catalog/editions/{id}/merge` body `{targetEditionId}` and `GET /api/catalog/merges` (full active+undone history newest first, keys `{id, sourceEditionId, sourceEditionName, targetEditionId, targetEditionName, canonicalEditionId, mergedBy, mergedByName, mergedAt, undoneAt}`, Former member masking). Merge validation order: blank/missing target 400 VALIDATION_ERROR; source/target missing or soft-deleted 404 EDITION_NOT_FOUND; self 400; cross-flavour 400 (same-flavour only, targets must be canonical so no cycles); source already merged: same direct target or resolved final canonical → 200 no-op existing record (no new row/recompute/sync), other target → 409 EDITION_MERGED `{canonicalEditionId}`; target already merged → 409 `{canonicalEditionId}`. Success in one transaction sets source `merged_into_id`/`updated_at`, inserts merge row, recomputes cluster: discoverer/title = earliest effective find with photo across cluster ordered effective_found_at, received_at, id; clears title flags across cluster photos and sets discoverer photo; sets discovery bonus 10 for discoverer and 0 for every other cluster find (no suspended column; E3-S4 undo will recompute per split cluster); records `FIND` for each cluster find and `EDITION` for each cluster edition including source/target; all finds/photos/EANs remain attached. Read paths cluster-aware: `GET /api/catalog/editions/{id}` resolves merged alias to canonical detail (canonical id/name, mergedIntoId null; ownerCount/owners distinct active users cluster-wide; discoverer/title cluster-wide; `discovererEffectiveFoundAt`; places union; `eans` sorted string array union; `photoCount` active cluster photos; `myFind` earliest cluster find with canonical editionId); EAN lookup `GET /api/eans/{code}` resolves canonical in top-level/nested edition; `POST /api/eans` with merged alias stores canonical edition_id (deleted target 404); `POST /api/finds` still requires active canonical edition (merged alias 404), duplicate ownership cluster-wide 409 FIND_ALREADY_EXISTS, creating find recomputes cluster discoverer/title/bonuses; collection endpoints group finds by canonical edition keeping earliest (effective, received, id) one per user with canonical editionId/name and cluster title/discoverer, canonical deletion hides cluster; brand/flavour owned counts via recursive CTE count distinct canonical editions owned through any non-deleted cluster edition, `editionCount` remains active canonical count, flavour edition summaries cluster-aware (ownerCount/discoverer/title/owned); sync snapshot/delta canonical edition DTO carries cluster ownerCount/discoverer/title/places/EAN union, alias/deleted DTOs keep own fields plus mergedIntoId/canonicalId, `myFinds` maps merged aliases to canonical and dedupes earliest effective/received/id with cluster discoverer flags and DB bonus, canonicalId delegates to CanonicalResolver (50-hop consistent); edition revision history `GET .../revisions` resolves merged alias to canonical cluster (200) and returns revisions across all non-deleted cluster editions globally newest first (changedAt DESC, rowid DESC), while PATCH alias still 409 EDITION_MERGED. Frontend: API `mergeEditions`/`getMerges` and `EditionDetail` optional `eans`/`photoCount`/`discovererEffectiveFoundAt`; `MergeDialog` modal on EditionPage (secondary Merge edition button hidden when merged; kebab? no) with same-flavour candidate list via getFlavour excluding current (loading/error+retry/empty), target preview via getEdition showing collectors/photos/EANs/discoverer change from effective timestamps (best-effort on exact ties; server uses received_at/id), confirm disabled until preview, merging state, navigates to canonicalEditionId (fallback target), server error alert/fallback, Cancel + close button + Escape disabled while merging, role dialog/aria-modal/labelled; EditionPage uses canonical `edition.id` for NameEditor/RevisionHistory; `merge` i18n keys. Docs updated: features Merges/collection/finds/typo revisions/sync/owned counts/EANs, architecture edition_merges table (`undone_by`), merge endpoints + read/EAN/collection/sync/revision rows and owned-counts note, design Merge dialog + canonical id note, operations merge wording. Verified: backend `./mvnw -B spotless:apply test` 360 tests / 0 failures (new MergeIntegrationTest 9 tests + expanded CatalogIntegrationTest 57, FindIntegrationTest 42, SyncIntegrationTest 22, CorrectionIntegrationTest 22 covering schema/auth, data preservation, validation/no-op/chains, duplicate owner counted once, cluster discoverer/title/bonus, empty/single-side clusters, EAN canonical, sync changes/delta, revision cluster history, tie-break by received_at, 50-edge chain canonicalId, collection/myFinds/find cluster behaviors); frontend format:check, lint 0 errors/3 pre-existing Scanner warnings, tests 67 files / 1390 tests, build; `python3 scripts/check-docs.py` passed. Two reviews (correctness/tests/docs + security/data) and re-reviews after fixes completed (fixed collection/sync tie-break received_at, SyncService 50-hop canonical delegation, cross-flavour validation precedence, MergeDialog close/Escape and docs wording); additionally stabilized pre-existing `FindForm.test.tsx` saving test by resolving its deferred mock upload instead of leaking a timer-driven stale outbox enqueue into a later test. Explicitly deferred to E3-S4: undo endpoint/UI, merge-history list UI on edition page, split-cluster recompute/bonus restoration after undo; undo of latest active merge only. Residual minor noted: FindRepository cluster `IN` helpers are not chunked beyond 500 event ids (practical clusters tiny), MergeDialog has close/Escape/aria-modal but no full focus trap; recursive CTE owned-count queries rely on merge validation preventing cycles (base roots non-merged).

#### E3-S4 — Undo merge and merge history — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E3-S3  

**Goal:** Implement undo merge so any member can reverse a merge (only if it's the latest active merge in the chain), restoring prior state including discoverer/title/owner counts/EAN resolution, with merge history visible.

**Design:**
- `POST /api/catalog/merges/{mergeId}/undo` any member.
- Undo rules: only non-undone merge; to keep history consistent require it is the latest active merge in the chain (no later active merge whose source or target resolves through it; define and implement).
- Clears source.merged_into_id, sets undone_by/undone_at; discoverer/title/owner counts/EAN resolution restored; **all original discovery bonuses restored** (undo restores all suspended bonuses in the cluster).
- Keeps all data/finds/photos; sync entries; merge history list on edition/merge log page.

**Areas and files:** `src/main/java/ch/sprudello/scanister/catalog/MergeController.java` (undo endpoint), `MergeService.java` (undo logic), `frontend/src/catalog/MergeHistory.tsx`, focused tests, docs.

**Shared contracts:** Undo endpoint `POST /api/catalog/merges/{mergeId}/undo`; undo rules (latest active merge only); merge history endpoint.

**Acceptance criteria:** POST /api/catalog/merges/{mergeId}/undo works for any member; undo only allowed for non-undone merge that is the latest active merge in the chain (no later active merge whose source or target resolves through it); clears source.merged_into_id and sets undone_by/undone_at; discoverer/title/owner counts/EAN resolution restored; **all original discovery bonuses restored** (undo restores all suspended bonuses in the cluster); keeps all data/finds/photos; sync entries created; merge history list shown on edition/merge log page; tests verify undo restores prior state, conflict/ordering, idempotent/used undo error, permissions, no data loss, discoverer/title restore, bonus restoration.

**Edge cases:** User tries to undo old merge (not latest in chain, reject); user tries to undo already-undone merge (reject); merge chain with multiple merges (only latest undoable); undo during active sync (transactional consistency).

**Tests:** Temp SQLite file per test context; test undo restores prior state; test conflict/ordering (latest only); test idempotent/used undo error; test permissions (any member); test no data loss; test discoverer/title restore.

**Docs:** docs/features.md editions section, ADR-010 if needed.

**Parallel notes:** Depends on E3-S3 merge; can run after E3-S3 completes.

**Done notes:** Added `POST /api/catalog/merges/{mergeId}/undo` (authenticated, any member, no body; `MergeController`/`MergeService`), `EditionMergeRepository.markUndone`, `EditionRepository.clearMerged(source,target,now)` conditional on alias still matching target. Undoable rule applied consistently by endpoint validation, `mergeMap`/history `undoable` flag and docs: record active (`undoneAt` null), source and target exist and not soft-deleted, source `merged_into_id` equals record direct target, target `merged_into_id` null (still canonical). Only latest active merge in chain undoable (reverse-order undo); side merges into same canonical and earlier child merges into source do not block (child merges stay active and rejoin restored source cluster). Errors: unknown merge 404 `MERGE_NOT_FOUND`; already undone 409 `MERGE_ALREADY_UNDONE`; not undoable/not latest/deleted source or target/alias mismatch 409 `MERGE_NOT_LATEST` with `canonicalEditionId` detail; all errors leave DB/aliases/sync unchanged (transaction; markUndone conditional update guards race). Success transaction sets `undone_by`/`undone_at`, clears source `merged_into_id` and updates source `updated_at`, recomputes BOTH split clusters (source cluster incl child merges; target cluster excl source incl side branches): discoverer/title earliest effective find with photo per cluster ordered effective_found_at, received_at, id; clears/sets title flags per cluster; bonuses 10 discoverer / 0 others per cluster (original cluster bonuses restored by recomputation from stored effective times, no suspended storage); sync `FIND` per cluster find and `EDITION` per cluster edition in both split clusters. Finds/photos/EAN rows untouched; EAN lookup resolves split editions again; collections/myFinds/owned counts split back per canonical edition; history row remains with undoneAt set and undoable false; re-merge creates new row while undone row stays history; `undoable` key added to merge response/undo response/history rows (record keys now `{id, sourceEditionId, sourceEditionName, targetEditionId, targetEditionName, canonicalEditionId, mergedBy, mergedByName, mergedAt, undoneAt, undoable}`). Frontend: API `undoMerge(mergeId)` (`POST /api/catalog/merges/{id}/undo`) and `MergeRecord.undoable?`; new `MergeHistory` card on EditionPage after RevisionHistory using canonical `edition.id`, refreshKey from page reload and `onUndone` parent retry: keyed loading/error+retry/empty states, filters rows relevant by source/target/canonical id preserving newest-first server order, shows source → target with accessible "merged into" label, "Merged by {name} on DD.MM.YYYY", Active/"Undone on DD.MM.YYYY", accessible Undo merge/Confirm undo labels including edition names; active undoable rows show Undo merge button with inline confirmation ("Undo this merge? ...", Confirm undo/Cancel), active non-undoable rows show latest-only hint; Undoing… state disables undo/cancel; success reloads history and parent detail/revision history; ApiError message shown or generic fallback for non-ApiError; all strings in `merge` i18n block. Docs updated: features Merges/undo/undoable/merge history card/permissions/sync/discovery bonus/name reservation wording; architecture undo endpoint + merge record keys + sync notes + edition_merges/undo notes; design Merge history card pattern + canonical id; operations merge undo flow; fixed alias name reservation ("remains taken after undo") and operations "rows never moved" wording. Verified: backend `./mvnw -B spotless:apply test` 367 tests / 0 failures (new MergeUndoIntegrationTest 7 tests: permissions/auth/validation incl deleted source/target 409, restore discoverer/title/bonus/data preservation/sync/delta/EAN split, duplicate-owner collection split + owned counts, reverse-order chain undo, side branch not blocking, empty clusters + re-merge, failed undo leaves no trace + valid undo records sync once); frontend format:check, lint 0 errors/3 pre-existing warnings, tests 68 files / 1419 tests, build; docs check passed. Two reviews (correctness/tests/docs + security/data) no blockers/majors; applied review minors (clearMerged conditional race guard, merge/test Javadocs, rollback baseline assertions, MergeHistory ApiError-only message vs generic fallback, accessible row/action labels, docs wording fixes). E3-S5 soft-delete/restore next; residual minor: MergeHistory on 409 does not auto-refresh stale history (user sees error/retry), history `isUndoable` does per-row edition lookups (small history).

#### E3-S5 — Admin-only soft delete and restore — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E3-S3, E3-S4  

**Goal:** Implement admin-only soft delete and restore for editions (and optionally flavours/brands) so deleted items are hidden from browse/search/sync except tombstone, existing finds/photos preserved and restored, with audit trail.

**Design:**
- `POST /api/admin/editions/{id}/delete` soft delete (deleted_at/deleted_by) and `POST /api/admin/editions/{id}/restore`.
- Brand/flavour maybe soft-delete too if story scope allows (define: edition only now, brand/flavour hide when empty? better implement edition + flavour + brand soft delete? Requirement only says decide who may delete; cover editions and brands/flavours: admin-only soft delete of edition/flavour/brand; restoring flavour/brand restores descendants? Keep scope editions + optional flavour/brand soft-delete? Let's specify edition soft delete first, brands/flavours soft delete supported with cascade rules documented).
- Non-admin 403 ADMIN_REQUIRED; deleted hidden from browse/search/sync except tombstone; existing finds/photos preserved and restored.
- Merged/deleted interactions rejected; audit; admin-only UI control with confirmation.

**Areas and files:** `src/main/java/ch/sprudello/scanister/catalog/AdminCatalogController.java`, `AdminCatalogService.java`, update sync to include tombstones, `frontend/src/admin/AdminCatalogControls.tsx`, focused tests, docs.

**Shared contracts:** Admin delete/restore endpoints (`POST /api/admin/editions/{id}/delete`, `POST /api/admin/editions/{id}/restore`); soft delete fields (deleted_at/deleted_by); tombstone in sync; cascade rules for flavour/brand if implemented.

**Acceptance criteria:** POST /api/admin/editions/{id}/delete soft deletes with deleted_at/deleted_by; POST /api/admin/editions/{id}/restore restores; non-admin gets 403 ADMIN_REQUIRED; deleted hidden from browse/search/sync except tombstone; existing finds/photos preserved and restored; merged/deleted interactions rejected (cannot delete merged edition, cannot restore if target still merged); audit trail; admin-only UI control with confirmation; tests cover permissions/hidden/restore/relations/merged deleted/points/rarity later.

**Edge cases:** Admin tries to delete already-deleted edition (no-op or error); admin tries to restore non-deleted edition (error); deleted edition has finds (preserved, restored on restore); merged edition delete attempted (reject); flavour/brand soft delete cascade rules (if implemented).

**Tests:** Temp SQLite file per test context; test permissions (admin only, member 403); test hidden from browse/search/sync except tombstone; test restore works; test relations preserved (finds/photos); test merged deleted interaction rejected; test audit trail.

**Docs:** docs/features.md editions section, ADR-010 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E3-S3 merge and E3-S4 undo; final Epic 3 story.

**Done notes:** Edition-scoped admin soft delete/restore (`POST /api/admin/editions/{id}/delete`, `POST /api/admin/editions/{id}/restore`, `GET /api/admin/editions/deleted`; `AdminCatalogController`/`AdminCatalogService`; brands/flavours have no admin delete endpoints). All endpoints `AuthContext.requireAdmin`: unauth 401 `UNAUTHENTICATED`, member 403 `ADMIN_REQUIRED`. Delete sets `deleted_at`/`deleted_by`/`updated_at`, records `EDITION` sync change and append-only `catalog_admin_audit` row (`EDITION_DELETE`, actor, timestamp) in one transaction; errors leave state/sync/audit unchanged: unknown 404 `EDITION_NOT_FOUND`, already deleted 409 `EDITION_ALREADY_DELETED`, merged alias 409 `EDITION_MERGED` details `canonicalEditionId`, canonical with active merged children 409 `EDITION_HAS_MERGES` (undo merges first). Restore clears tombstone fields, updates `updated_at`, records `EDITION` change and `EDITION_RESTORE` audit row; errors: 404, not deleted 409 `EDITION_NOT_DELETED`, merged 409 `EDITION_MERGED`, active name collision 409 `DUPLICATE_EDITION` details `existingEditionId` (SQLite unique surfaced as `DataAccessException` mapped, edition stays deleted). Conditional repository updates guard merge/delete races (`markDeleted` requires not deleted, not merged, no active merged children; `restore` requires deleted and not merged; 0-row results re-read and map precise errors). Deleted editions hidden from `GET /api/catalog/editions/{id}` (404 `EDITION_NOT_FOUND`), flavour/brand lists and counts, collections (cluster hidden), EAN lookup 404 `EAN_NOT_FOUND`; `createEan` existing-code conflict (including race fallback) also runs visibility check so deleted targets never leak summaries, new EAN against deleted flavour 404 `FLAVOUR_NOT_FOUND`, visible-target conflict behavior unchanged. Sync full snapshot/delta include the edition tombstone (`deleted: true`, `deletedAt`); restore delta has `deleted: false`, `deletedAt: null`. Finds/photos/EAN rows, bonuses, title photo and discoverer untouched across delete/restore; no cluster recompute (reads hide deleted cluster). Deleted list newest-first (`deleted_at DESC, id DESC`) with brand/flavour names, ISO `deletedAt`, `deletedBy`, `deletedByName` (deleting admin display name, `"Former member"` for deleted user, null if no actor). Migration `V12__catalog_admin_audit.sql` adds append-only `catalog_admin_audit` (`id`, `action` CHECK `EDITION_DELETE`/`EDITION_RESTORE`, `edition_id`, `actor_id`, `created_at`, index `(edition_id, created_at)`); `CatalogAuditRepository` inserts parameterized rows; history retained across restore/repeated cycles and not exposed via an endpoint. `PageController` SPA fallback includes `/admin/recycle` for refresh/deep links. Frontend: API `deleteEditionAdmin`/`restoreEditionAdmin`/`getDeletedEditionsAdmin` + types; `DeleteEditionControl` on `EditionPage` only for admins (`isAdmin` from `user.role === 'ADMIN'`), inline confirmation, canonical edition id, success navigates `/catalog`, errors in alert keep confirm open for retry; `DeletedEditionsAdminSection` at admin-guarded `/admin/recycle` reached from AdminUsers "Deleted editions" button, keyed loading/error+retry/empty states, rows with brand · flavour, "Deleted DD.MM.YYYY", "by {name}" (omitted when null), inline restore confirmation (accessible names include edition name; "Restoring…" while in flight disables other restore buttons), success reload, Back to admin; all strings in `catalogAdmin` i18n block + `admin.deletedEditionsButton`; ≥44px targets. Docs updated: features Soft delete and restore section + roles/permissions/EAN/collection/sync wording; architecture admin endpoints, `catalog_admin_audit` schema, EAN rows, SPA route; design admin delete/recycle controls pattern; operations soft-delete restore + audit. Verified: backend `./mvnw -B spotless:apply test` 376 tests / 0 failures (new `AdminCatalogIntegrationTest` 8 tests: permissions/validation/audit, hidden+restore with data/sync/EAN/collection, merged interactions incl defensive restore-merged, restore name collision, deleted list audit + Former member masking, errors leave no trace, audit trail across delete/restore/delete, EAN visibility on existing conflict/deleted flavour; `SpaPageControllerTest` `/admin/recycle`); frontend format:check, lint 0 errors/3 pre-existing warnings, tests 69 files / 1449 tests, build; docs check passed. Two reviews (correctness/tests/docs + security/data) found blocker `/admin/recycle` missing from SPA fallback and majors mutable audit trail and EAN existing-conflict leak; fixed with V12 append-only audit, EAN visibility helper across all conflict paths, SPA route, race-hardened updates, docs/design fixes; re-reviews clean after final race-path fix. Residual: brands/flavours soft delete not implemented (story note scoped edition-only); delete/restore does not recompute cluster bonuses/titles (reads filter deleted); audit table has no read endpoint/UI (server-side only).

### Epic 4 — Points and ranking (Milestone M4)

**Goal:** Group-relative rarity 1–5, permanent discoverer bonus, transparent ranking per ADR-011.

#### E4-S1 — Rarity and points engine — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S7, E2-S4, E3-S3, E3-S5  

**Goal:** Implement ADR-011 exactly: group-relative rarity 1–5 based on distinct active owners of canonical edition cluster, discoverer bonus 10 points recorded once on earliest effective find (merge exception: only earliest effective find in canonical cluster keeps bonus; others suspended while merged; undo restores all), score = sum current rarity over owned canonical editions + sum active bonuses.

**Design:**
- Implement ADR-011 exactly: active members M = users not disabled and not deleted (role any); k = distinct active owners of canonical edition cluster; rarity R(k,M) = 5 if M=1 and k=1; else 1+floor(4*(M-k)/(M-1)) for k>=1 (M>1), 0 if k=0; clamp 1..5.
- Discoverer bonus 10 points recorded once on earliest effective find at find creation/merge discovery and stored on find (`discovery_bonus` INTEGER 0/10); not removed by later finds or rarity changes; **merge exception:** on merge only the earliest effective find in the canonical cluster keeps the bonus, other finders' bonuses suspended while merged; undo restores all original bonuses.
- Merging cluster: earliest find shown discoverer and keeps the bonus; other finders' bonuses suspended while merged; entering edition without owning no bonus/no points.
- Score = sum current rarity over owned canonical editions (each distinct owned cluster once per user) + sum active bonuses.
- Recompute on mutations (find, merge, undo, delete/restore, user create/disable/enable/delete) and on reads; no background/stored running totals.
- `GET /api/points/me` returns score, rank, per-edition breakdown (rarity, bonus, owners, M), rarity explanation.
- Edition DTO includes points (rarity, ownerCount, activeMembers, discovererBonus).

**Areas and files:** `src/main/java/ch/sprudello/scanister/points/RarityCalculator.java`, `PointsService.java`, `PointsController.java`, update FindService/MergeService to set discovery_bonus, focused tests, docs.

**Shared contracts:** Rarity formula R(k,M); discoverer bonus 10 points permanent; score calculation; GET /api/points/me endpoint; edition DTO with points fields.

**Acceptance criteria:** Active members M = users not disabled and not deleted (role any); k = distinct active owners of canonical edition cluster; rarity R(k,M) = 5 if M=1 and k=1; else 1+floor(4*(M-k)/(M-1)) for k>=1 (M>1), 0 if k=0; clamp 1..5; discoverer bonus 10 points recorded once on earliest effective find at find creation/merge discovery and stored on find (`discovery_bonus` INTEGER 0/10); not removed by later finds or rarity changes; **merge exception:** on merge only the earliest effective find in the canonical cluster keeps the bonus, other finders' bonuses suspended while merged; undo restores all original bonuses; merging cluster: earliest find shown discoverer and keeps the bonus; entering edition without owning no bonus/no points; score = sum current rarity over owned canonical editions (each distinct owned cluster once per user) + sum active bonuses; recompute on mutations (find, merge, undo, delete/restore, user create/disable/enable/delete) and on reads; no background/stored running totals; GET /api/points/me returns score, rank, per-edition breakdown (rarity, bonus, owners, M), rarity explanation; edition DTO includes points (rarity, ownerCount, activeMembers, discovererBonus); tests exact tables M=3/5/15, M=1, k=0/M, new member increases/not decreases, disabled/deleted excluded both M and k, inactive-not-disabled stays, merge cluster distinct owners, duplicate owner both sides once, bonus suspension on merge, bonus restoration on undo, unowned edition zero, normalization denominator zero guard.

**Edge cases:** M=1 (single user, rarity 5 if owned); M=0 (no active members, rarity 0); k=0 (nobody owns, rarity 0); new member joins (M increases, existing owners' rarity may decrease but bonus stays); user disabled/deleted (excluded from both M and k); merge cluster with duplicate owner (counted once); bonus suspension on merge and restoration on undo.

**Tests:** Temp SQLite file per test context; fake clock for effective time; test exact rarity tables M=3/5/15; test M=1 edge case; test k=0/M cases; test new member increases M without decreasing existing rarity incorrectly; test disabled/deleted excluded from both M and k; test inactive-not-disabled stays in M; test merge cluster distinct owners; test duplicate owner both sides counted once; test bonus suspension on merge, restoration on undo, persistence across later finds; test unowned edition zero; test normalization denominator zero guard.

**Docs:** docs/features.md points section, ADR-011, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S7 finds, E2-S4 effective time, E3-S3 merge, E3-S5 delete; central Epic 4 story.

#### E4-S2 — Group ranking API — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E4-S1  

**Goal:** Implement `GET /api/ranking` endpoint returning active members only (not disabled/deleted) with rank, user summary/display name, points, owned count, discoveries count, ordered by points desc, discoveries desc, earliest account created_at asc, user id asc.

**Design:**
- `GET /api/ranking` active members only (not disabled/deleted), each entry rank, user summary/display name, points, owned count, discoveries count.
- Order: points desc, discoveries desc, earliest account created_at asc, user id asc.
- Includes current user's rank; former member/disabled excluded.
- Deterministic; recomputed on read using same engine as E4-S1.

**Areas and files:** `src/main/java/ch/sprudello/scanister/points/RankingController.java`, `RankingService.java`, focused tests, docs.

**Shared contracts:** Ranking endpoint `GET /api/ranking`; ranking entry DTO (rank, user summary, display name, points, owned count, discoveries count); ordering rules.

**Acceptance criteria:** GET /api/ranking returns active members only (not disabled/deleted); each entry includes rank, user summary/display name, points, owned count, discoveries count; order: points desc, discoveries desc, earliest account created_at asc, user id asc; includes current user's rank; former member/disabled excluded; deterministic; recomputed on read using same engine as E4-S1; tests ordering/ties/exclusions, new member/disable/enable/delete/find/merge changes, auth, all members see ranking (single group), no caching/background.

**Edge cases:** All users have same points (tie-break by discoveries, then created_at, then id); user disabled mid-ranking (excluded immediately); new user joins (appears at bottom if 0 points); former member (excluded); empty group (empty list).

**Tests:** Temp SQLite file per test context; test ordering with various point/discovery combinations; test tie-break logic; test exclusions (disabled/deleted/former member); test new member/disable/enable/delete/find/merge changes ranking; test auth required; test all members see same ranking (single group); test no caching/background jobs.

**Docs:** docs/features.md points section, ADR-011, docs/architecture.md API section.

**Parallel notes:** Depends on E4-S1 points engine; can run after E4-S1 completes.

#### E4-S3 — Points and leaderboard UI — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E4-S2  

**Goal:** Build the points and leaderboard UI showing edition page points chip with explanation, Me/profile points breakdown, and leaderboard screen with rank, name, points, owned/discoveries, current user highlighted.

**Design:**
- Edition page points chip + explanation ("Owned by 2 of 5 friends" / rarity 4 + discoverer bonus), owner count.
- Me/profile points breakdown (rarity sum + permanent bonus sum, per-edition list tap).
- Leaderboard screen with rank, name, points, owned/discoveries, current user highlighted.
- One-hand/mobile, gold accents sparingly, loading/empty/error.

**Areas and files:** `frontend/src/points/PointsChip.tsx`, `frontend/src/points/PointsBreakdown.tsx`, `frontend/src/points/Leaderboard.tsx`, focused tests, docs.

**Shared contracts:** Points chip component props; points breakdown component; leaderboard component; API client functions for points/ranking.

**Acceptance criteria:** Edition page shows points chip with explanation ("Owned by 2 of 5 friends" / rarity 4 + discoverer bonus) and owner count; Me/profile shows points breakdown (rarity sum + permanent bonus sum, per-edition list tap); leaderboard screen shows rank, name, points, owned/discoveries, current user highlighted; one-hand/mobile design with gold accents sparingly; loading/empty/error states implemented; tests verify rendering breakdown/ranking/ties/empty/error.

**Edge cases:** User has no points (show 0 or empty state); edition has no owners (rarity 0, no chip or grey chip); leaderboard empty (no active members); ties in ranking (show same rank or sequential? define: sequential with tie-break order).

**Tests:** Mock API responses; test points chip rendering with various rarity/owner combinations; test breakdown rendering; test leaderboard rendering with ties; test empty/error states.

**Docs:** docs/features.md points section, docs/design.md UI patterns.

**Parallel notes:** Depends on E4-S2 ranking API; final Epic 4 story.

### Epic 5 — Search, wish list and compare (Milestone M5)

**Goal:** One on-device typo-tolerant search with filters and sorting, private wish list, member collections and compare, all working offline for search.

#### E5-S1 — On-device typo-tolerant search engine — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E2-S2  

**Goal:** Implement a pure TypeScript module over local catalogue snapshot with typo-tolerant search across brand, flavour, edition, EAN, places/country fields, normalization, scoring (exact > prefix > token > trigram/edit-distance), stable ranking, filters, and sorts, working fully offline.

**Design:**
- Pure TS module over local catalogue snapshot: fields brand, flavour, edition, EAN, places/country.
- Normalization fold case/diacritics/whitespace/punctuation.
- Scoring: exact > prefix > token > trigram/edit-distance typo (define thresholds/min query length, e.g. edit distance ≤1 for 4–6 chars, ≤2 for ≥7; trigram similarity).
- Ranking stable.
- Filters: I have it (my find), I miss it (known edition not mine), nobody has it yet (owner_count=0), rare (rarity >=4 computed locally from owner_count/active members), discovered by me (discoverer_id == me).
- Sorts: newest (discovery/created date? define newest edition created_at or earliest find? use edition created_at/latest find? define newest = newest discovered/first find date then created_at), rarest (rarity/ownerCount), name.
- Works fully offline.

**Areas and files:** `frontend/src/search/SearchEngine.ts`, `frontend/src/search/normalization.ts`, `frontend/src/search/scoring.ts`, focused tests, docs.

**Shared contracts:** Search engine API (query, filters, sort); normalization function; scoring function; filter/sort definitions.

**Acceptance criteria:** Pure TS module implemented over local catalogue snapshot with fields brand/flavour/edition/EAN/places/country; normalization folds case/diacritics/whitespace/punctuation; scoring exact > prefix > token > trigram/edit-distance typo with thresholds (edit distance ≤1 for 4–6 chars, ≤2 for ≥7; trigram similarity); ranking stable; filters implemented: I have it (my find), I miss it (known edition not mine), nobody has it yet (owner_count=0), rare (rarity >=4 computed locally from owner_count/active members), discovered by me (discoverer_id == me); sorts implemented: newest (newest discovered/first find date then created_at), rarest (rarity/ownerCount), name; works fully offline; pure unit tests for typos, EAN digits, place, accents, ranking, filters/sort, empty query, no results, performance with moderate catalogue (hundreds/thousands) without slow loops.

**Edge cases:** Empty query (return all or none? define: return all sorted by newest); query with only punctuation (normalize to empty); very long query (bounded); typo in EAN (edit distance applied); accent in search term (normalized); place search (country code or free text).

**Tests:** Pure unit tests for normalization (case/diacritics/whitespace/punctuation); test scoring with exact/prefix/token/trigram/edit-distance; test ranking stability; test all filters; test all sorts; test empty query; test no results; test performance with hundreds/thousands of editions.

**Docs:** docs/features.md search section, docs/architecture.md API section (note: no server search).

**Parallel notes:** Depends on E2-S2 catalogue store; first Epic 5 story.

#### E5-S2 — Search screen with filters and sort — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E5-S1, E0-S7, E2-S2  

**Goal:** Build the search screen UI with one prominent search field on mobile, debounce/instant local results, result rows showing preview or grey placeholder, brand/flavour/edition, rarity/points hint, owned badge, filter chips, sort control, offline indicator, and tap to open edition page.

**Design:**
- One prominent search field on mobile with debounce/instant local results.
- Result rows show preview or grey placeholder, brand/flavour/edition, rarity/points hint, owned badge.
- Filter chips: I have it / I miss it / nobody has it yet / rare / discovered by me (multi-select or single? define multi-select compatible).
- Sort control: newest / rarest / name.
- Offline indicator; tap opens edition page.
- Accessible labels; empty/no results/loading(? local immediate)/error.
- Search also reachable from scan fallback for damaged barcode.

**Areas and files:** `frontend/src/search/SearchScreen.tsx`, `frontend/src/search/FilterChips.tsx`, `frontend/src/search/SortControl.tsx`, focused tests, docs.

**Shared contracts:** Search screen route; filter chip component; sort control component; search engine API integration.

**Acceptance criteria:** One prominent search field on mobile with debounce/instant local results; result rows show preview or grey placeholder, brand/flavour/edition, rarity/points hint, owned badge; filter chips implemented: I have it / I miss it / nobody has it yet / rare / discovered by me (multi-select compatible); sort control implemented: newest / rarest / name; offline indicator shown; tap opens edition page; accessible labels; empty/no results/loading(? local immediate)/error states handled; search also reachable from scan fallback for damaged barcode; tests verify filters/sort/typos/offline/empty/result navigation.

**Edge cases:** User types very quickly (debounce prevents excessive searches); filter + sort combined (both applied); no results (show empty state with suggestion to try different query); offline (search works against local catalogue); scan fallback route (damaged barcode leads to search).

**Tests:** Mock search engine; test debounce behavior; test filter chips toggle and combine; test sort control changes order; test offline indicator; test result navigation to edition page; test empty/no results states.

**Docs:** docs/features.md search section, docs/design.md mobile-first rules.

**Parallel notes:** Depends on E5-S1 search engine, E0-S7 shell, E2-S2 catalogue store; can run after all three complete.

#### E5-S3 — Wish list — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S7, E2-S2, E2-S3  

**Goal:** Implement private wish list per user with migration, endpoints (GET/POST/DELETE), offline toggle via outbox mutation support, and wish list screen showing wanted editions with preview, who found it and where.

**Design:**
- Migration wishlist_items(user_id, edition_id, created_at, PK pair).
- `GET /api/wishlist`, `PUT /api/wishlist/{editionId}`, `DELETE /api/wishlist/{editionId}`.
- Private to owner (only own list; edition page button "I want it").
- Offline toggle via outbox mutation support (add WISHLIST_ADD/REMOVE mutation types and local sync state).
- Wish list screen shows wanted editions with preview, who found it and where (owners + places from catalogue/local copy), tap to edition.
- Merge resolves canonical (wish on alias maps canonical), deleted hidden/tombstone, restore.

**Areas and files:** Migration for wishlist_items, `src/main/java/ch/sprudello/scanister/collection/WishlistController.java`, `WishlistService.java`, `frontend/src/collection/WishList.tsx`, update outbox for WISHLIST_ADD/REMOVE, focused tests, docs.

**Shared contracts:** Wishlist endpoints (GET /api/wishlist, PUT /api/wishlist/{editionId}, DELETE /api/wishlist/{editionId}); wishlist_items table schema; offline mutation types WISHLIST_ADD/REMOVE; canonical resolution for merged editions.

**Acceptance criteria:** Migration creates wishlist_items table with PK pair (user_id, edition_id); GET /api/wishlist returns own list; PUT /api/wishlist/{editionId} adds to list; DELETE /api/wishlist/{editionId} removes from list; private to owner (only own list visible); edition page button "I want it" toggles wish; offline toggle via outbox mutation support (WISHLIST_ADD/REMOVE mutation types and local sync state); wish list screen shows wanted editions with preview, who found it and where (owners + places from catalogue/local copy), tap to edition; merge resolves canonical (wish on alias maps canonical), deleted hidden/tombstone, restore; tests verify server toggle/duplicates/auth privacy, offline toggle/sync, display who/where, merge/delete behavior.

**Edge cases:** User tries to add same edition twice (no-op or error? define: no-op); user tries to delete non-wished edition (no-op or 404? define: no-op); offline toggle then sync (eventual consistency); wish on merged alias (resolves to canonical); wish on deleted edition (hidden, restored on restore).

**Tests:** Temp SQLite file per test context; fake-indexeddb for offline; test server toggle add/remove; test duplicates no-op; test auth privacy (only own list); test offline toggle/sync; test display who/where; test merge/delete behavior.

**Docs:** docs/features.md wish list section, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S7 finds, E2-S2 catalogue store, E2-S3 outbox; can run after all three complete.

#### E5-S4 — Member collections and comparison — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S9, E2-S2  

**Goal:** Implement view of another active member's collection (`GET /api/collections/{userId}`, logged-in group can view; former member shows empty with label; disabled hidden from active member list but collection view maybe 404) and compare with mine: summary counts both/only me/only them plus lists/filter tabs, computed from local catalogue or collection endpoints.

**Design:**
- View another active member's collection (`GET /api/collections/{userId}`, logged-in group can view; former member shows empty with label; disabled? show or hide? define: disabled hidden from active member list but collection view maybe 404; use ranking active list for navigation).
- Compare with mine: summary counts both/only me/only them plus lists/filter tabs, computed from local catalogue or collection endpoints.
- Entry from member profile/leaderboard; mobile.

**Areas and files:** `src/main/java/ch/sprudello/scanister/collection/CollectionController.java` (update for userId param), `frontend/src/collection/MemberCollection.tsx`, `frontend/src/collection/CompareCollections.tsx`, focused tests, docs.

**Shared contracts:** Collection endpoint `GET /api/collections/{userId}`; compare computation logic (client-side or via existing collection endpoints); former member/disabled handling.

**Acceptance criteria:** GET /api/collections/{userId} returns user's collection for logged-in group members; former member shows empty with label; disabled hidden from active member list but collection view maybe 404 (define: use ranking active list for navigation); compare with mine shows summary counts both/only me/only them plus lists/filter tabs, computed from local catalogue or collection endpoints; entry from member profile/leaderboard; mobile design; tests verify API privacy/auth, compare computation, former member, empty, navigation.

**Edge cases:** User views own collection (works, same as /api/collections/me); user views disabled member (404 or hidden? define: 404); user views former member (empty with label); no overlap in collections (compare shows only me/only them); large collections (pagination/infinite scroll).

**Tests:** Temp SQLite file per test context; test API privacy/auth (logged-in group can view); test compare computation with various overlaps; test former member shows empty with label; test disabled member 404; test empty collections; test navigation from profile/leaderboard.

**Docs:** docs/features.md collection section, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S9 my collection and E2-S2 catalogue store; final Epic 5 story. No server compare endpoint required (computed client-side).

### Epic 6 — Achievements (Milestone M6)

**Goal:** Many data-driven achievements (50 definitions, 11 secret) that reward finding, discovering and catalogue care, never drinking amounts/speed or per-day quantities; adding one later is data-only; earned stay after merge.

#### E6-S1 — Achievement store, rule engine and evaluation — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E4-S2, E3-S3, E3-S4, E3-S5  

**Goal:** Implement achievement store with 50 data-driven definitions (11 secret), rule_type registry covering all 31 rule types from docs/achievements.md, synchronous evaluation after relevant mutations and on GET /api/achievements/me, insert-only user_achievements that never revoke, secret achievements hidden until earned, and expose newly earned codes for feed integration.

**Design:**
- Migrations `achievements` (code PK, name, description, icon, tier BRONZE|SILVER|GOLD, secret INTEGER, rule_type, rule_config JSON, active INTEGER, sort_order) and `user_achievements` (user_id FK, achievement_code FK, earned_at, trigger_event_id nullable, PK pair).
- Seed 50 definitions from docs/achievements.md as data in `src/main/resources/achievements.json` (loaded/upserted idempotently at startup; adding a new achievement for an existing rule type requires only data/JSON change, no Java code; config doc notes new rule types need engine support).
- Implement rule_type registry with config JSON covering all 31 rule types listed in docs/achievements.md: OWNED_COUNT, FIRST_GROUP_FIND, DISCOVERY_COUNT, CREATED_EDITION_COUNT, DISTINCT_DISCOVERED_FLAVOURS, DISTINCT_OWNED_BRANDS, SINGLE_BRAND_OWNED_COUNT, SOLO_OWNED_COUNT, DISCOVERED_EDITION_OWNERS, DISCOVERY_RANK, POINTS_RANK, FLAVOUR_COMPLETE, FLAVOUR_COMPLETE_COUNT, BRAND_COMPLETE, DIRECT_EAN_OWNED_COUNT, FLAVOUR_MULTI_EAN_OWNED, DISTINCT_FIND_COUNTRIES, FINDS_WITH_PLACE_COUNT, TIME_WINDOW, EAN_CONTAINS, **EAN_CONTAINS_PALINDROME**, UPLOAD_DELAY_DAYS, OFFLINE_DISCOVERY_WAIT_DAYS, SOLE_OWNER_DAYS, EXACT_TIME, DISCOVERED_AGE_DAYS, LONE_COUNTRY_FIND, EAN_MAPPINGS_ADDED, CORRECTIONS_MADE, ACTIVE_MERGES_MADE, EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT.
- Evaluate synchronously after relevant mutations (find, edition create/edit/merge/undo/delete/restore, EAN add, correction, photo, account enable/disable) and on GET `/api/achievements/me` (lazy catch-up for newly added achievements and time-based rules like DUST_COLLECTOR, which evaluate based on current time when user reads; no background jobs).
- Evaluation uses Clock injectable and canonical merged data; insert-only `user_achievements` with insert-or-ignore never revoke.
- Secret achievements omitted from DTO until earned (name/description/rule/icon hidden, return locked secret placeholder); earned insert returns newly earned codes for feed integration in E7-S1 (no feed table needed yet; expose an event/hook interface or return list).
- Endpoints `GET /api/achievements` (all defs, secret hidden unless earned by caller, includes earned state/tier/icon/rule text), `GET /api/achievements/me` (earned with earned_at and progress? progress optional; include definitions + earned).
- Transactional same transaction (simpler) for evaluation and mutation.

**Areas and files:** Migration for achievements/user_achievements, `src/main/resources/achievements.json`, `src/main/java/ch/sprudello/scanister/achievement/AchievementController.java`, `AchievementService.java`, `RuleEngine.java`, `src/main/java/ch/sprudello/scanister/achievement/rules/*.java` (one per rule type), update mutation handlers to call evaluation, focused tests, docs.

**Shared contracts:** achievements/user_achievements table schema; 50 seeded definitions from JSON; rule_type registry with 31 types; evaluation hook interface for feed integration; GET /api/achievements and /api/achievements/me endpoints; secret hiding logic.

**Acceptance criteria:** Migrations create achievements and user_achievements tables; 50 definitions seeded from docs/achievements.md as JSON data loaded/upserted idempotently at startup; adding new achievement for existing rule type requires only data change (test with test definition); rule_type registry covers all 31 types (OWNED_COUNT, FIRST_GROUP_FIND, DISCOVERY_COUNT, CREATED_EDITION_COUNT, DISTINCT_DISCOVERED_FLAVOURS, DISTINCT_OWNED_BRANDS, SINGLE_BRAND_OWNED_COUNT, SOLO_OWNED_COUNT, DISCOVERED_EDITION_OWNERS, DISCOVERY_RANK, POINTS_RANK, FLAVOUR_COMPLETE, FLAVOUR_COMPLETE_COUNT, BRAND_COMPLETE, DIRECT_EAN_OWNED_COUNT, FLAVOUR_MULTI_EAN_OWNED, DISTINCT_FIND_COUNTRIES, FINDS_WITH_PLACE_COUNT, TIME_WINDOW, EAN_CONTAINS, **EAN_CONTAINS_PALINDROME**, UPLOAD_DELAY_DAYS, OFFLINE_DISCOVERY_WAIT_DAYS, SOLE_OWNER_DAYS, EXACT_TIME, DISCOVERED_AGE_DAYS, LONE_COUNTRY_FIND, EAN_MAPPINGS_ADDED, CORRECTIONS_MADE, ACTIVE_MERGES_MADE, EXTRA_PHOTO_ON_OTHER_DISCOVERY_COUNT); **minimum active members precondition:** PODIUM, LEADER_OF_THE_PACK, TRENDSETTER, RARE_FIND, RARITY_HUNTER, CROWN_JEWEL, DUST_COLLECTOR can only be earned while the group has at least 5 active members (rule config `minActiveMembers=5`); once earned they stay if the group later drops below 5; **MIRROR_CODE rule:** EAN contains a palindrome of at least 5 consecutive digits (rule type `EAN_CONTAINS_PALINDROME`); evaluation runs synchronously after relevant mutations and on GET /api/achievements/me (lazy catch-up for time-based rules like DUST_COLLECTOR using Clock injectable); evaluation uses canonical merged data; insert-only user_achievements with insert-or-ignore never revoke earned rows; secret achievements omitted from DTO until earned (locked placeholder returned, name/description/rule/icon hidden); earned insert returns newly earned codes for feed integration; GET /api/achievements returns all defs with earned state/tier/icon/rule text and hides secrets unless earned by caller; GET /api/achievements/me returns earned with earned_at and definitions + earned; tests verify 50 seeded defs, 11 secret, each rule type positive/negative/threshold with fixed fixtures/fake clock, data-only add of test definition works for existing rule type, minActiveMembers precondition (group <5 cannot earn PODIUM etc., once earned stays), EAN_CONTAINS_PALINDROME matches ≥5 consecutive digits, secret hiding/reveal, merge/undo/soft-delete not revoking, account disabled preserved, no drinking/per-day rules (data test ensures no rule types for per-day quantities), evaluation failure does not roll back core mutation (transactional same transaction), no Thread.sleep.

**Edge cases:** User earns achievement then edition merged away (earned row stays); user earns achievement then edition soft-deleted (earned row stays); user earns achievement then account disabled/re-enabled (earned rows preserved); time-based rule DUST_COLLECTOR evaluated on read not background; secret achievement earned reveals full details; new achievement definition added for existing rule type works without Java code change; evaluation error does not break mutation.

**Tests:** Temp SQLite file per test context; fake clock for time-based rules; test 50 seeded defs and 11 secret from JSON; test each of 31 rule types with positive/negative/threshold fixtures; test data-only add of test definition works for existing rule type; test secret hiding/reveal on earn; test merge/undo/soft-delete not revoking earned rows; test account disabled preserves achievements; test no drinking/per-day rules in data; test evaluation transactional (failure does not roll back mutation); test lazy catch-up on GET /api/achievements/me for time-based rules.

**Docs:** docs/features.md achievements section, docs/achievements.md definitions, docs/architecture.md API section.

**Parallel notes:** Depends on E4-S2 ranking, E3-S3 merge, E3-S4 undo, E3-S5 delete; central Epic 6 story.

#### E6-S2 — Achievements screen and badge UI — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E6-S1, E0-S7  

**Goal:** Build achievements route/section from Me/profile showing summary count earned/total, grid/list of all 50 achievements grouped or sorted (earned first or definition order), each badge with icon/name/tier color/rule hint/earned date, secret locked show "???" until earned then full reveal, locked non-secret shown with progress hint if available, loading/empty/error states, mobile one-hand design.

**Design:**
- Achievements route/section from Me/profile: summary count earned/total (e.g. "12 of 50 earned").
- Grid/list of all 50 grouped or sorted (define: definition order with earned first, then locked in sort_order).
- Each badge shows icon idea (simple line SVG/emoji-free consistent icons), name, tier color bronze/silver/gold with gold sparingly, rule/description hint, earned date.
- Secret locked show "???" name/description until earned then full reveal.
- Locked non-secret shown with progress hint if available (e.g. "3 of 10 finds").
- Loading/empty/error states; mobile one-hand; accessible labels.

**Areas and files:** `frontend/src/achievement/AchievementsScreen.tsx`, `frontend/src/achievement/AchievementBadge.tsx`, focused tests, docs.

**Shared contracts:** Achievements screen route; achievement badge component props (earned state, tier, secret, progress); API client functions for /api/achievements and /api/achievements/me.

**Acceptance criteria:** Achievements route/section accessible from Me/profile; summary count earned/total shown; grid/list of all 50 achievements in definition order with earned first then locked in sort_order; each badge shows icon (simple line SVG consistent icons), name, tier color bronze/silver/gold with gold sparingly, rule/description hint, earned date; secret locked show "???" name/description until earned then full reveal; locked non-secret shown with progress hint if available; loading/empty/error states implemented; mobile one-hand design; accessible labels; tests verify earned/locked/secret behavior/tier/count/progress hints.

**Edge cases:** User has no achievements earned (show 0 of 50, all locked); secret achievement not yet earned (show ??? with no details); progress hint unavailable for some rule types (hide or show generic); very long achievement name truncated; tier colors consistent across dark/light themes.

**Tests:** Mock API responses; test summary count rendering; test grid/list order (earned first, then locked by sort_order); test badge rendering with all tiers/icons/earned dates; test secret hiding/reveal on earn; test progress hints when available; test empty/error states; test mobile one-hand layout.

**Docs:** docs/features.md achievements section, docs/design.md UI patterns.

**Parallel notes:** Depends on E6-S1 achievement engine and E0-S7 shell; can run after both complete.

#### E6-S3 — Achievement persistence across merges, undo, deletes and account deletion — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E6-S1, E3-S3, E3-S4, E3-S5  

**Goal:** Ensure earned achievements persist correctly through all catalogue operations (merge, undo, soft delete/restore of editions/flavours/brands, corrections, EAN changes) and account lifecycle (disabled/re-enabled keeps achievements, account deletion cascades user_achievements rows per ADR-014 while feed snapshots stay), with concurrent duplicate evaluation inserts once and secrets remain hidden.

**Design:**
- Earned rows never deleted/changed by merge, undo, soft delete/restore of editions/flavours/brands, corrections, EAN changes.
- Disabled then re-enabled account keeps achievements (user_achievements rows preserved).
- Canonical merged evaluation cannot remove an earned row (insert-only with insert-or-ignore).
- Account deletion cascades user_achievements rows (per ADR-014) while feed snapshots (later E7-S1) stay.
- Secrets remain hidden until earned even after account deletion cascade.
- Concurrent duplicate evaluation inserts once (PK pair prevents duplicates).
- Tests cover these scenarios; update docs/features achievements.

**Areas and files:** Update `AchievementService.java` to handle merge/undo/delete/cascade, focused tests, docs updates.

**Shared contracts:** user_achievements table PK pair (user_id, achievement_code) ensures no duplicates; insert-or-ignore logic; cascade delete on account deletion per ADR-014; earned rows immutable through catalogue operations.

**Acceptance criteria:** Earned rows never deleted/changed by merge, undo, soft delete/restore of editions/flavours/brands, corrections, EAN changes (test each operation); disabled then re-enabled account keeps achievements (test disable/enable cycle); canonical merged evaluation cannot remove an earned row (test merge cluster with duplicate earn attempt); account deletion cascades user_achievements rows per ADR-014 while feed snapshots stay (test account delete removes user_achievements but not feed_events); secrets remain hidden until earned even after account deletion cascade (test secret achievement not revealed post-delete); concurrent duplicate evaluation inserts once (test concurrent find triggers single insert via PK pair); tests cover all scenarios; docs/features achievements updated.

**Edge cases:** User earns achievement, edition merged away, then undo merge (earned row stays through both operations); user earns secret achievement, account deleted, new account created with same name (old secret not revealed); concurrent mutations trigger evaluation for same achievement (only one insert succeeds); disabled account has achievements that would still be earned if enabled (rows preserved but not evaluated while disabled).

**Tests:** Temp SQLite file per test context; test earned rows survive merge/undo/soft delete/restore/corrections/EAN changes; test disable/enable preserves achievements; test canonical merged evaluation cannot revoke; test account deletion cascades user_achievements but not feed_events; test secret hidden after cascade; test concurrent duplicate evaluation inserts once via PK pair.

**Docs:** docs/features.md achievements section, ADR-014 if needed.

**Parallel notes:** Depends on E6-S1 achievement engine and E3-S3/E3-S4/E3-S5 catalogue operations; can run after all complete.

### Epic 7 — Feed and push (Milestone M7)

**Goal:** Feed of discoveries, new collection entries, achievements and first-place takeover; opt-in bundled Web Push with no spam and no background jobs.

#### E7-S1 — Feed event log, emission and API — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S7, E4-S2, E6-S1, E3-S3, E3-S4  

**Goal:** Implement feed_events table with event types DISCOVERY (first find for an edition/cluster), FIND (subsequent find), ACHIEVEMENT (newly earned from achievement evaluation hook), FIRST_PLACE_TAKEOVER (new #1 in ranking when a previous #1 exists and changes); emit events transactional with mutation; GET /api/feed?before=<cursor>&limit=20 returns newest first cursor pagination for all active members.

**Design:**
- Migration `feed_events` per section 4: id UUID PK, type DISCOVERY|FIND|ACHIEVEMENT|FIRST_PLACE_TAKEOVER, actor_user_id NULL FK users, actor_name_snapshot, edition_id NULL FK editions, edition_name_snapshot, meta_json (e.g. achievement code/tier, points), created_at.
- Event types: DISCOVERY (first find for an edition/cluster), FIND (subsequent find), ACHIEVEMENT (newly earned, from achievement evaluation hook), FIRST_PLACE_TAKEOVER (new #1 in ranking when a previous #1 exists and changes; no event on initial first ranking or when same leader remains; no spam; define behavior on undo/delete causing leader change — only emit on proactive changes? define deterministic: emit whenever ranked #1 user id changes due to a mutation and both previous and new leader are active and previous exists; tests).
- Store actor_name_snapshot, edition_name_snapshot, meta_json (e.g. achievement code/tier, points); event creation transactional with mutation (if push sending later fails, feed stays).
- Discovery find emits DISCOVERY only (not also FIND); merging/editing/restoring does not rewrite past events; deleted/former member actor displayed via snapshot as "Former member" (update actor_name_snapshot on account deletion per ADR-014).
- `GET /api/feed?before=<cursor>&limit=20` newest first cursor pagination (cursor opaque/id+created_at), all active members see group feed; no websocket/polling.
- Tests event types/no duplicates/takeover/pagination/ordering/snapshots/account deletion/auth; docs architecture/features.

**Areas and files:** Migration for feed_events, `src/main/java/ch/sprudello/scanister/feed/FeedController.java`, `FeedService.java`, update mutation handlers to emit events, focused tests, docs.

**Shared contracts:** feed_events table schema; event types DISCOVERY/FIND/ACHIEVEMENT/FIRST_PLACE_TAKEOVER; emission logic for each event type; FIRST_PLACE_TAKEOVER deterministic rules; GET /api/feed endpoint with cursor pagination; actor_name_snapshot update on account deletion.

**Acceptance criteria:** Migration creates feed_events table; event types DISCOVERY (first find for edition/cluster), FIND (subsequent find), ACHIEVEMENT (newly earned from hook), FIRST_PLACE_TAKEOVER (new #1 when previous #1 exists and changes) emitted correctly; discovery find emits DISCOVERY only not also FIND; FIRST_PLACE_TAKEOVER no event on initial first ranking or same leader remains, emit whenever ranked #1 user id changes due to mutation and both previous and new leader are active and previous exists; store actor_name_snapshot/edition_name_snapshot/meta_json; event creation transactional with mutation (push failure later does not remove feed); merging/editing/restoring does not rewrite past events; deleted/former member actor displayed via snapshot as "Former member" (update actor_name_snapshot on account deletion per ADR-014); GET /api/feed?before=<cursor>&limit=20 returns newest first cursor pagination (cursor opaque/id+created_at), all active members see group feed; no websocket/polling; tests event types/no duplicates/takeover deterministic rules/pagination/ordering/snapshots/account deletion/auth.

**Edge cases:** User creates first find for edition (DISCOVERY emitted); user creates second find for same edition (FIND emitted, not DISCOVERY); leader changes due to mutation (FIRST_PLACE_TAKEOVER if previous and new both active and previous exists); account deleted (actor_name_snapshot updated to "Former member" in past events); cursor pagination with many events; concurrent mutations emit events transactionally.

**Tests:** Temp SQLite file per test context; test DISCOVERY emitted on first find not second; test FIND emitted on subsequent finds; test ACHIEVEMENT emitted from hook; test FIRST_PLACE_TAKEOVER deterministic rules (no event on initial/same leader, emit on change with both active); test actor_name_snapshot/edition_name_snapshot/meta_json stored; test transactional emission (push failure does not remove feed); test merge/edit/restore does not rewrite past events; test account deletion updates snapshot to "Former member"; test cursor pagination/ordering; test auth required.

**Docs:** docs/features.md feed section, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S7 finds, E4-S2 ranking, E6-S1 achievements, E3-S3/E3-S4 merge/undo; central Epic 7 story.

#### E7-S2 — Feed screen — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E7-S1, E0-S7  

**Goal:** Build feed tab/screen mobile with cards showing actor avatar/initials, action text (discovered/new in collection/earned achievement/took first place), edition preview/placeholder link, time, achievement badge; load more pagination; manual refresh/pull-to-refresh only; empty/loading/error states; tap edition/actor navigates to edition page/profile collection.

**Design:**
- Feed tab/screen mobile; cards show actor avatar/initials, action text (discovered/new in collection/earned achievement/took first place), edition preview/placeholder link, time, achievement badge.
- Load more pagination; manual refresh/pull-to-refresh only; no polling.
- Empty/loading/error states.
- Tap edition/actor -> edition page/profile collection.

**Areas and files:** `frontend/src/feed/FeedScreen.tsx`, `frontend/src/feed/FeedCard.tsx`, focused tests, docs.

**Shared contracts:** Feed screen route; feed card component props (event type, actor, edition, time, badge); API client function for GET /api/feed with cursor pagination.

**Acceptance criteria:** Feed tab/screen accessible from navigation; cards show actor avatar/initials, action text (discovered/new in collection/earned achievement/took first place), edition preview/placeholder link, time, achievement badge; load more pagination implemented; manual refresh/pull-to-refresh only (no polling); empty/loading/error states implemented; tap edition navigates to edition page; tap actor navigates to profile collection; tests verify render all event types, links, load more, refresh, empty/error.

**Edge cases:** Feed empty (show empty state with message); load more at end of feed (disable button or show "no more"); actor is former member (show "Former member" label); edition deleted (show placeholder or link to tombstone); pull-to-refresh on iOS PWA works correctly.

**Tests:** Mock API responses; test render all event types (DISCOVERY/FIND/ACHIEVEMENT/FIRST_PLACE_TAKEOVER); test links navigate to edition page/profile collection; test load more pagination; test manual refresh; test empty/error states; test former member label; test deleted edition placeholder.

**Docs:** docs/features.md feed section, docs/design.md mobile-first rules.

**Parallel notes:** Depends on E7-S1 feed API and E0-S7 shell; can run after both complete.

#### E7-S3 — Web Push transport and subscription endpoints — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S10, E0-S5, E0-S8, E7-S1  

**Goal:** Expand minimal push transport from E0-S10 into production with VAPID env keys validated/logged safely, migration push_subscriptions per section 4, service worker push/notificationclick handlers, POST /api/push/subscriptions (upsert per user/endpoint), DELETE /api/push/subscriptions/{id} (own only), POST /api/push/test sends real test push to caller's subscriptions, nl.martijndwars:web-push 5.1.2 + BouncyCastle, generic payload with counts/titles no sensitive details, prune/invalidate subscriptions on 404/410, failure isolation and timeouts; tests with mocked PushService, auth/ownership, invalid payloads, prune, disabled config; iOS standalone/permission after tap checks exposed to UI.

**Design:**
- Expand minimal push transport from E0-S10 into production: VAPID env keys validated/logged safely; if keys unset push endpoints return disabled state (503/409? define) and UI explains.
- Migration `push_subscriptions` per section 4: id UUID PK, user_id FK users, endpoint UNIQUE, p256dh, auth, created_at, last_success_at, failure_count, disabled_at.
- Service worker `push` (show notification from payload, generic text/title/tag/url) and `notificationclick` (focus/open app deep link).
- `POST /api/push/subscriptions` (endpoint, p256dh, auth; upsert per user/endpoint; validate URL/keys), `DELETE /api/push/subscriptions/{id}` (own only) and maybe DELETE by endpoint for unsubscribe.
- `POST /api/push/test` sends a real test push to caller's subscriptions (not a user-facing spam; used by settings/device check).
- `nl.martijndwars:web-push` 5.1.2 + BouncyCastle for VAPID.
- Generic payload with counts/titles no sensitive details.
- Prune/invalidate subscriptions on 404/410; failure isolation and timeouts.
- Tests with mocked PushService, auth/ownership, invalid payloads, prune, disabled config; iOS standalone/permission after tap checks exposed to UI.

**Areas and files:** Migration for push_subscriptions, `src/main/java/ch/sprudello/scanister/push/PushController.java`, `PushService.java`, `frontend/src/sw.js` (push/notificationclick handlers), focused tests, docs.

**Shared contracts:** push_subscriptions table schema; POST /api/push/subscriptions endpoint (upsert); DELETE /api/push/subscriptions/{id} endpoint (own only); POST /api/push/test endpoint; VAPID env keys validation; service worker push/notificationclick handlers; payload format (generic text/title/tag/url, no sensitive details).

**Acceptance criteria:** VAPID env keys validated/logged safely; if keys unset push endpoints return disabled state (503/409) and UI explains; migration creates push_subscriptions table; service worker push handler shows notification from payload (generic text/title/tag/url); notificationclick handler focuses/opens app deep link; POST /api/push/subscriptions upserts per user/endpoint with validation (URL/keys); DELETE /api/push/subscriptions/{id} removes own subscription only; POST /api/push/test sends real test push to caller's subscriptions; nl.martijndwars:web-push 5.1.2 + BouncyCastle added; generic payload with counts/titles no sensitive details; prune/invalidate subscriptions on 404/410; failure isolation and timeouts implemented; tests with mocked PushService verify auth/ownership, invalid payloads, prune, disabled config; iOS standalone/permission after tap checks exposed to UI.

**Edge cases:** VAPID keys not set (endpoints return disabled state); user tries to delete another user's subscription (403); push service returns 404/410 (subscription pruned/disabled); invalid endpoint URL or keys (validation error); iOS PWA not standalone (show install instructions); permission denied after tap (UI explains).

**Tests:** Mock PushService; test VAPID keys validation and disabled state when unset; test POST /api/push/subscriptions upsert/validation; test DELETE own subscription only; test POST /api/push/test sends to caller's subscriptions; test prune on 404/410; test failure isolation/timeouts; test iOS standalone/permission checks.

**Docs:** docs/features.md push section, docs/architecture.md API section, docs/operations.md VAPID env keys.

**Parallel notes:** Depends on E0-S10 scanner module (minimal push), E0-S5 auth, E0-S8 PWA, E7-S1 feed; can run after all complete.

#### E7-S4 — Notification preferences and bundled push on mutations — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E7-S3, E7-S1, E6-S1, E4-S2  

**Goal:** Implement notification_preferences table per section 4 (all categories off default), GET/PATCH /api/push/preferences (discoveries, finds, achievements, ranking); push sent only as side effect of mutation handlers after successful transaction using feed events created; per-user cooldown PUSH_COOLDOWN_MINUTES default 15 using persisted last_notified_at (add column to notification_preferences or users via migration; update section 4 data model + architecture? You may update section 4 table row to include last_notified_at, and mention docs update required in story) and pending events selected from feed_events created after last_notified_at (or first time) for that user's enabled categories, excluding events caused by that user themself; if within cooldown skip and leave events pending; on next qualifying mutation after cooldown send ONE aggregated notification (e.g. "3 new finds and 1 discovery") deep-linking to feed/edition; mark last_notified_at only on successful send or attempt? define; if no eligible events skip; actor never notified about own action; subscriptions of disabled/deleted users skipped; 404/410 disables/prunes subscription; push failure increments failure_count, logs safe error, never breaks mutation; tests fake Clock cooldown/aggregation/categories/actor exclusion/no eligible events/failure isolation/prune/multiple subscriptions; no background scheduler/polling.

**Design:**
- Migration `notification_preferences` per section 4 (all categories off default): user_id PK FK users, discoveries INTEGER default 0, finds INTEGER default 0, achievements INTEGER default 0, ranking INTEGER default 0.
- GET/PATCH `/api/push/preferences` (discoveries, finds, achievements, ranking).
- Push is sent only as a side effect of mutation handlers after successful transaction using the feed events created (no scheduler, no background thread while idle; sending is bounded and must not fail the request).
- Per-user cooldown `PUSH_COOLDOWN_MINUTES` default 15 using a persisted `last_notified_at` (add column to notification_preferences or users via migration; update section 4 data model + architecture? You may update section 4 table row to include last_notified_at, and mention docs update required in story) and pending events selected from feed_events created after last_notified_at (or first time) for that user's enabled categories, excluding events caused by that user themself.
- If within cooldown skip and leave events pending; on next qualifying mutation after cooldown send ONE aggregated notification (e.g. "3 new finds and 1 discovery") deep-linking to feed/edition.
- Mark last_notified_at only on successful send or attempt? define: mark on attempt (even if push fails, to avoid retry spam).
- If no eligible events skip; actor never notified about own action; subscriptions of disabled/deleted users skipped.
- 404/410 disables/prunes subscription; push failure increments failure_count, logs safe error, never breaks mutation.
- Tests fake Clock cooldown/aggregation/categories/actor exclusion/no eligible events/failure isolation/prune/multiple subscriptions; no background scheduler/polling.

**Areas and files:** Migration for notification_preferences with last_notified_at column, `src/main/java/ch/sprudello/scanister/push/PushPreferencesController.java`, `PushPreferencesService.java`, update mutation handlers to send bundled push, focused tests, docs.

**Shared contracts:** notification_preferences table schema (with last_notified_at); GET/PATCH /api/push/preferences endpoints; cooldown logic PUSH_COOLDOWN_MINUTES default 15; pending events selection from feed_events after last_notified_at for enabled categories excluding actor's own events; aggregated notification format ("3 new finds and 1 discovery"); mark last_notified_at on attempt; skip if no eligible events or within cooldown; prune on 404/410.

**Acceptance criteria:** Migration creates notification_preferences table with all categories off default and last_notified_at column; GET/PATCH /api/push/preferences works (discoveries, finds, achievements, ranking); push sent only as side effect of mutation handlers after successful transaction using feed events created (no scheduler/background thread while idle; sending bounded and must not fail request); per-user cooldown PUSH_COOLDOWN_MINUTES default 15 using persisted last_notified_at; pending events selected from feed_events created after last_notified_at (or first time) for user's enabled categories excluding events caused by that user themself; if within cooldown skip and leave events pending; on next qualifying mutation after cooldown send ONE aggregated notification (e.g. "3 new finds and 1 discovery") deep-linking to feed/edition; mark last_notified_at on attempt (even if push fails); if no eligible events skip; actor never notified about own action; subscriptions of disabled/deleted users skipped; 404/410 disables/prunes subscription; push failure increments failure_count, logs safe error, never breaks mutation; tests fake Clock cooldown/aggregation/categories/actor exclusion/no eligible events/failure isolation/prune/multiple subscriptions; no background scheduler/polling.

**Edge cases:** User creates find (no push if within cooldown or own action); user has pending events from before cooldown (sent on next qualifying mutation after cooldown); multiple categories enabled (aggregated notification shows counts for each); push fails (failure_count incremented, last_notified_at marked to avoid retry spam); subscription returns 404/410 (pruned/disabled); actor's own action (no self-notification).

**Tests:** Temp SQLite file per test context; fake Clock for cooldown testing; test cooldown logic (skip within cooldown, send after cooldown); test aggregation ("3 new finds and 1 discovery"); test categories enabled/disabled filtering; test actor exclusion (never notify about own action); test no eligible events skip; test failure isolation (push failure does not break mutation); test prune on 404/410; test multiple subscriptions per user.

**Docs:** docs/features.md push section, docs/architecture.md API section and data model (update notification_preferences table row to include last_notified_at), docs/operations.md PUSH_COOLDOWN_MINUTES env var.

**Parallel notes:** Depends on E7-S3 push transport, E7-S1 feed, E6-S1 achievements, E4-S2 ranking; can run after all complete.

#### E7-S5 — Push settings UI — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E7-S4, E7-S3  

**Goal:** Build Settings "Notifications" section with master/category toggles for Discoveries, New finds, Achievements, Ranking (all off by default); enabling requires direct tap -> Notification.requestPermission() and pushManager.subscribe with VAPID public key (public key served via GET /api/push/config returns enabled+publicKey, update section 5/architecture docs in story); detect iOS not standalone (show install instructions instead of broken subscription), unsupported browser/denied permission states, current subscription status/errors, "Send test notification" button, resubscribe/unsubscribe, PATCH prefs; mobile toggle rows.

**Design:**
- Settings "Notifications" section: master/category toggles for Discoveries, New finds, Achievements, Ranking, all off by default.
- Enabling requires direct tap -> Notification.requestPermission() and pushManager.subscribe with VAPID public key (public key served via GET `/api/push/config` returns enabled+publicKey, update section 5/architecture docs in story).
- Detect iOS not standalone (show install instructions instead of broken subscription), unsupported browser/denied permission states.
- Current subscription status/errors, "Send test notification" button, resubscribe/unsubscribe, PATCH prefs.
- Mobile toggle rows; accessible labels.

**Areas and files:** `frontend/src/push/PushSettings.tsx`, update API table in section 5 to add GET /api/push/config endpoint, focused tests, docs.

**Shared contracts:** Push settings screen route; master/category toggle components; GET /api/push/config endpoint (returns enabled+publicKey); PATCH /api/push/preferences endpoint; POST /api/push/subscriptions endpoint; Notification.requestPermission() and pushManager.subscribe integration.

**Acceptance criteria:** Settings "Notifications" section accessible; master/category toggles for Discoveries, New finds, Achievements, Ranking all off by default; enabling requires direct tap -> Notification.requestPermission() and pushManager.subscribe with VAPID public key (public key served via GET /api/push/config returns enabled+publicKey); detect iOS not standalone (show install instructions instead of broken subscription); unsupported browser/denied permission states handled; current subscription status/errors shown; "Send test notification" button works; resubscribe/unsubscribe buttons work; PATCH prefs saves preferences; mobile toggle rows with accessible labels; tests verify mocked Notification/pushManager/permission denied/not standalone/preferences save/test button.

**Edge cases:** iOS PWA not standalone (show install instructions); browser does not support push (show unsupported message); permission denied (show explanation and link to settings); subscription fails (show error, allow retry); user disables all categories (master toggle reflects state).

**Tests:** Mock Notification/pushManager; test permission request flow; test subscription creation with VAPID public key; test iOS not standalone detection; test unsupported browser message; test permission denied state; test preferences save via PATCH; test send test notification button; test resubscribe/unsubscribe buttons.

**Docs:** docs/features.md push section, docs/design.md mobile-first rules, docs/architecture.md API section (add GET /api/push/config endpoint).

**Parallel notes:** Depends on E7-S4 notification preferences and E7-S3 push transport; final Epic 7 story.

### Epic 8 — Wrapped (Milestone M8)

**Goal:** Yearly Wrapped as swipeable cards; computed lazily into immutable snapshot, no background work.

#### E8-S1 — Yearly Wrapped computation and snapshots — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S7, E4-S2, E6-S1, E3-S3, E3-S4  

**Goal:** Implement migration wrapped_snapshots per section 4; GET /api/wrapped/years returns completed years (years before current year in group timezone) that have Wrapped available for caller (define exactly: completed years from the year of the user's first find/achievement through last completed year where the user has at least one find or achievement, or all completed years with a snapshot; document and test); GET /api/wrapped/{year} for a completed year in group timezone computes once lazily and stores immutable payload_json; reject current/future year with clear error; **year boundaries computed in configurable group timezone (`GROUP_TIME_ZONE`, default `Europe/Zurich`), DST-aware via ZoneId; all timestamps stored/transported as UTC instants; no per-request timezone parameter**; cards data: cans owned count, discoveries, rarest can, favourite brand, best place, achievements earned that year, rank in group; tests fake Clock year boundaries, snapshot immutable/repeat request same payload even if data changes later, no data year, merged/deleted editions, ties, rank, former member excluded, timezone configurable.

**Design:**
- Migration `wrapped_snapshots` per section 4: user_id FK users, year INTEGER, payload_json, created_at, PK (user_id, year).
- `GET /api/wrapped/years` returns completed years (years before current year in group timezone) that have Wrapped available for caller (define exactly: completed years from the year of the user's first find/achievement through last completed year where the user has at least one find or achievement, or all completed years with a snapshot; document and test).
- `GET /api/wrapped/{year}` for a completed year in group timezone computes once lazily and stores immutable payload_json; reject current/future year with clear error.
- **Year boundaries computed in configurable group timezone (`GROUP_TIME_ZONE`, default `Europe/Zurich`), DST-aware via ZoneId; all timestamps stored/transported as UTC instants; no per-request timezone parameter.**
- Cards data: cans owned count (find effective_found_at <= year end, account for former member own? active user), discoveries (finds where user was earliest finder effective_found_at in year, account for merged clusters at computation time), rarest can (among owned by year end, lowest owner_count then lowest rarity or highest rarity points? define: lowest current owner count among canonical editions, tie by rarity then name; include edition summary/photo), favourite brand (most owned editions by brand at year end; tie alphabetically or earliest owned — define), best place (most frequent country then place_text among finds made that year? or owned by year end; define: finds with effective_found_at in year; include place/country and count; if none null), achievements earned that year (from user_achievements earned_at in year), rank in group (points ranking as of year end using finds with effective_found_at <= year end and active members/current canonical editions; document approximation because historical active-member sets not stored, snapshot freezes value on first view).
- Plus counts needed for UI; null/empty fields allowed with UI handling.
- Tests fake Clock (year boundaries 31 Dec 23:59:59/1 Jan), snapshot immutable/repeat request same payload even if data changes later, no data year, merged/deleted editions, ties, rank, former member excluded, timezone UTC documented; update docs/features/architecture/assumptions.

**Areas and files:** Migration for wrapped_snapshots, `src/main/java/ch/sprudello/scanister/wrapped/WrappedController.java`, `WrappedService.java`, focused tests, docs.

**Shared contracts:** wrapped_snapshots table schema; GET /api/wrapped/years endpoint (completed years available); GET /api/wrapped/{year} endpoint (lazy compute once, immutable snapshot); year boundaries in configurable group timezone (`GROUP_TIME_ZONE`); cards data structure (cans owned count, discoveries, rarest can, favourite brand, best place, achievements earned, rank in group).

**Acceptance criteria:** Migration creates wrapped_snapshots table with PK (user_id, year); GET /api/wrapped/years returns completed years (years before current year in group timezone) that have Wrapped available for caller (completed years from the year of user's first find/achievement through last completed year where user has at least one find or achievement, or all completed years with a snapshot; document and test); GET /api/wrapped/{year} for completed year in group timezone computes once lazily and stores immutable payload_json; reject current/future year with clear error; **year boundaries computed in configurable group timezone (`GROUP_TIME_ZONE`, default `Europe/Zurich`), DST-aware via ZoneId; all timestamps stored/transported as UTC instants; no per-request timezone parameter**; cards data includes cans owned count (find effective_found_at <= year end, active user), discoveries (finds where user was earliest finder effective_found_at in year, account for merged clusters at computation time), rarest can (among owned by year end, lowest current owner count among canonical editions, tie by rarity then name; include edition summary/photo), favourite brand (most owned editions by brand at year end; tie alphabetically or earliest owned — define), best place (finds with effective_found_at in year; include place/country and count; if none null), achievements earned that year (from user_achievements earned_at in year), rank in group (points ranking as of year end using finds with effective_found_at <= year end and active members/current canonical editions; document approximation because historical active-member sets not stored, snapshot freezes value on first view); plus counts needed for UI; null/empty fields allowed with UI handling; tests fake Clock (year boundaries 31 Dec 23:59:59/1 Jan in group timezone), snapshot immutable/repeat request same payload even if data changes later, no data year, merged/deleted editions, ties, rank, former member excluded, timezone configurable.

**Edge cases:** User requests current year (reject with clear error); user requests future year (reject with clear error); user has no finds/achievements in a year (return null/empty fields or skip year? define: include year if snapshot exists, show empty cards); edition merged/deleted after year end (use canonical at computation time, document approximation); rank changes after year end (snapshot freezes value on first view); timezone configurable via GROUP_TIME_ZONE env var.

**Tests:** Temp SQLite file per test context; fake Clock for year boundaries (31 Dec 23:59:59/1 Jan in group timezone); test GET /api/wrapped/years returns correct completed years; test GET /api/wrapped/{year} computes once and stores immutable snapshot; test repeat request returns same payload even if data changes later; test reject current/future year; test no data year (null/empty fields); test merged/deleted editions use canonical at computation time; test ties in rarest can/favourite brand; test rank as of year end with approximation documented; test former member excluded from rank.

**Docs:** docs/features.md wrapped section, docs/architecture.md API section and assumptions (configurable group timezone year boundaries), docs/implementation-archive.md when done.

**Parallel notes:** Depends on E1-S7 finds, E4-S2 ranking, E6-S1 achievements, E3-S3/E3-S4 merge/undo; central Epic 8 story.

#### E8-S2 — Wrapped swipeable cards UI — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E8-S1, E0-S7  

**Goal:** Build swipeable card deck mobile with touch/pointer swipe with snap, previous/next buttons and keyboard arrows, progress dots, accessible labels; cards for number of cans, discoveries, rarest can (photo/placeholder + name), favourite brand, best place, achievements earned (badges/count), rank in group; design navy/gold with gold sparingly; entry point from Me/profile and a January banner when previous year's Wrapped is available (client-local seen flag allowed; no background/push needed); year selector for available years; loading/empty/error states; no image export required.

**Design:**
- Swipeable card deck mobile: touch/pointer swipe with snap, previous/next buttons and keyboard arrows, progress dots, accessible labels.
- Cards for number of cans, discoveries, rarest can (photo/placeholder + name), favourite brand, best place, achievements earned (badges/count), rank in group.
- Design navy/gold with gold sparingly; entry point from Me/profile and a January banner when previous year's Wrapped is available (client-local seen flag allowed; no background/push needed).
- Year selector for available years; loading/empty/error states; no image export required.

**Areas and files:** `frontend/src/wrapped/WrappedScreen.tsx`, `frontend/src/wrapped/WrappedCard.tsx`, focused tests, docs.

**Shared contracts:** Wrapped screen route; swipeable card deck component (touch/pointer swipe with snap, prev/next buttons, keyboard arrows, progress dots); card types (cans owned, discoveries, rarest can, favourite brand, best place, achievements earned, rank in group); year selector component; API client functions for GET /api/wrapped/years and GET /api/wrapped/{year}.

**Acceptance criteria:** Swipeable card deck mobile with touch/pointer swipe with snap, previous/next buttons and keyboard arrows, progress dots, accessible labels; cards for number of cans, discoveries, rarest can (photo/placeholder + name), favourite brand, best place, achievements earned (badges/count), rank in group; design navy/gold with gold sparingly; entry point from Me/profile; January banner when previous year's Wrapped is available (client-local seen flag allowed; no background/push needed); year selector for available years; loading/empty/error states implemented; no image export required; tests verify swipe/buttons/keyboard/cards/year switching/empty.

**Edge cases:** User has no Wrapped data for any year (show empty state or hide entry point); January banner already seen (hide banner via client-local flag); rarest can has no photo (show placeholder); best place is null (show "No place data" or skip card); swipe on desktop with mouse/trackpad works; keyboard arrows navigate cards.

**Tests:** Mock API responses; test touch/pointer swipe with snap; test previous/next buttons; test keyboard arrow navigation; test progress dots update; test all card types render correctly (cans/discoveries/rarest can/favourite brand/best place/achievements/rank); test year selector switches years; test January banner shows/hides based on seen flag; test empty/error states.

**Docs:** docs/features.md wrapped section, docs/design.md mobile-first rules and color palette.

**Parallel notes:** Depends on E8-S1 Wrapped computation and E0-S7 shell; final Epic 8 story.

### Epic 9 — Account lifecycle and final polish (Milestone M9)

**Goal:** Member self-deletion policy, final mobile/accessibility/light-theme pass and real-iPhone re-check.

#### E9-S1 — Member account self-deletion and discovery preservation — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S6, E1-S7, E3-S3, E3-S4, E3-S5, E4-S1, E4-S2, E6-S1, E7-S1  

**Goal:** Implement ADR-014 exactly: DELETE /api/account with explicit confirmation body matching display name (and UI confirm), admin delete uses same service path; guards last admin/self-disable; anonymise user row (display_name "Former member" or snapshot with deleted_at; keep row for historical attribution, prevent login, free unique name? define deterministic suffix or keep deleted flag; ensure deleted account cannot authenticate and invite to same name allowed? define; simplest: display_name set to "Former member" may not be unique if multiple deleted; architecture says display_name unique case-insensitive — either drop uniqueness for deleted (partial unique index where deleted_at IS NULL) or snapshot names in finds/feed and hard-delete user row; choose partial unique index on active users and keep unique identifier id; update section 4/architecture note in story), delete sessions/passkeys/push subscriptions/wishlist, remove all collection finds except discovered-edition retention; for each edition they discovered: keep discovery attribution (edition discoverer snapshot "Former member", discovery date, title photo retained in catalogue), remove their ownership from rarity/rank, discovery bonus no longer counts for active ranking; delete extra photos (non-title) they uploaded; other members' finds/photos untouched; recompute points/rarity/rankings; user_achievements cascade delete (earned gone with account) while feed events keep actor_name_snapshot updated to "Former member"; feed historical events stay; compare/collections show former member no collection.

**Design:**
- Implement ADR-014 exactly: `DELETE /api/account` with explicit confirmation body matching display name (and UI confirm), admin delete uses same service path.
- Guards last admin/self-disable.
- Anonymise user row (display_name "Former member" or snapshot with deleted_at; keep row for historical attribution, prevent login, free unique name? define deterministic suffix or keep deleted flag; ensure deleted account cannot authenticate and invite to same name allowed? define; simplest: display_name set to "Former member" may not be unique if multiple deleted; architecture says display_name unique case-insensitive — either drop uniqueness for deleted (partial unique index where deleted_at IS NULL) or snapshot names in finds/feed and hard-delete user row; choose partial unique index on active users and keep unique identifier id; update section 4/architecture note in story).
- Delete sessions/passkeys/push subscriptions/wishlist.
- Remove all collection finds except discovered-edition retention; for each edition they discovered: keep discovery attribution (edition discoverer snapshot "Former member", discovery date, title photo retained in catalogue), remove their ownership from rarity/rank, discovery bonus no longer counts for active ranking.
- Delete extra photos (non-title) they uploaded; other members' finds/photos untouched.
- Recompute points/rarity/rankings; user_achievements cascade delete (earned gone with account) while feed events keep actor_name_snapshot updated to "Former member"; feed historical events stay.
- Compare/collections show former member no collection.

**Areas and files:** Update `src/main/java/ch/sprudello/scanister/account/AccountController.java`, `AccountService.java`, update migration for partial unique index on users.display_name where deleted_at IS NULL, focused tests, docs.

**Shared contracts:** DELETE /api/account endpoint with confirmation body; admin delete uses same service path; guards last admin/self-disable; partial unique index on active users (deleted_at IS NULL); user row anonymised (display_name "Former member", deleted_at set); sessions/passkeys/push subscriptions/wishlist deleted; collection finds removed except discovered-edition retention; discovery attribution kept ("Former member" snapshot, discovery date, title photo retained); extra photos deleted; points/rarity/rankings recomputed; user_achievements cascade delete; feed events actor_name_snapshot updated to "Former member".

**Acceptance criteria:** DELETE /api/account with explicit confirmation body matching display name works (and UI confirm); admin delete uses same service path; guards last admin/self-disable implemented; user row anonymised (display_name "Former member", deleted_at set, keep row for historical attribution, prevent login, partial unique index on active users where deleted_at IS NULL allows invite to same name); sessions/passkeys/push subscriptions/wishlist deleted; all collection finds removed except discovered-edition retention; for each edition they discovered: discovery attribution kept (edition discoverer snapshot "Former member", discovery date, title photo retained in catalogue), ownership removed from rarity/rank, discovery bonus no longer counts for active ranking; extra photos (non-title) uploaded by user deleted; other members' finds/photos untouched; points/rarity/rankings recomputed; user_achievements cascade delete (earned gone with account); feed events actor_name_snapshot updated to "Former member"; feed historical events stay; compare/collections show former member no collection; tests complete deletion consequences, retention, points/rarity changes, conversions on merge cluster, admin delete, guards, auth fails after delete, feed snapshot, last admin.

**Edge cases:** Last admin tries to self-delete (reject with clear error); user tries to delete without confirmation body matching display name (reject); deleted account tries to login (authentication fails); new invite created with same display_name as deleted user (allowed via partial unique index); edition discovered by user then merged away (discovery attribution kept on canonical cluster); title photo uploaded by user retained in catalogue even after deletion; extra photos deleted but other members' photos untouched.

**Tests:** Temp SQLite file per test context; test DELETE /api/account with confirmation body matching display name; test admin delete uses same service path; test guards last admin/self-disable; test user row anonymised (display_name "Former member", deleted_at set, prevent login); test partial unique index allows invite to same name; test sessions/passkeys/push subscriptions/wishlist deleted; test collection finds removed except discovered-edition retention; test discovery attribution kept ("Former member" snapshot, discovery date, title photo retained); test ownership removed from rarity/rank; test discovery bonus no longer counts for active ranking; test extra photos deleted but other members' photos untouched; test points/rarity/rankings recomputed; test user_achievements cascade delete; test feed events actor_name_snapshot updated to "Former member"; test compare/collections show former member no collection.

**Docs:** docs/features.md account section, ADR-014, docs/architecture.md data model (partial unique index note).

**Parallel notes:** Depends on E0-S6 invites/recovery, E1-S7 finds, E3-S3/E3-S4/E3-S5 catalogue operations, E4-S1/E4-S2 points/ranking, E6-S1 achievements, E7-S1 feed; central Epic 9 story.

#### E9-S2 — Mobile, one-hand, accessibility and light-theme polish with real iPhone re-check — `[ ]` todo

**Priority:** Should  
**Size:** M  
**Dependencies:** All UI stories  

**Goal:** Polish pass across main flows (invite/install, scan, edition, catalogue, search, wishlist, achievements, feed, push settings, wrap/leaderboard, delete account): touch targets ≥44px, safe areas, thumb reach primary actions bottom, no zoom inputs (>=16px), Focus-visible, contrast in dark and light themes (WCAG AA), reduced motion, loading/empty/error/offline states, one-handed scanner full-screen, desktop centred phone-width layout; update docs/device-testing.md checklist and re-run on real iPhone; record results.

**Design:**
- Polish pass across main flows: invite/install, scan, edition, catalogue, search, wishlist, achievements, feed, push settings, wrap/leaderboard, delete account.
- Touch targets ≥44px, safe areas, thumb reach primary actions bottom, no zoom inputs (>=16px), Focus-visible, contrast in dark and light themes (WCAG AA), reduced motion, loading/empty/error/offline states.
- One-handed scanner full-screen, desktop centred phone-width layout.
- Update docs/device-testing.md checklist and re-run on real iPhone; record results.

**Areas and files:** Update all frontend components for touch targets/safe areas/thumb reach/contrast/reduced motion/states, update docs/device-testing.md checklist, focused tests, docs updates.

**Shared contracts:** Touch target size ≥44px; safe area insets respected; primary actions at bottom for thumb reach; input font-size >=16px to prevent zoom; Focus-visible styles; WCAG AA contrast in dark and light themes; prefers-reduced-motion respected; loading/empty/error/offline states consistent across all screens; scanner full-screen one-handed; desktop centred phone-width layout.

**Acceptance criteria:** Polish pass completed across main flows (invite/install, scan, edition, catalogue, search, wishlist, achievements, feed, push settings, wrap/leaderboard, delete account); touch targets ≥44px verified; safe areas respected; thumb reach primary actions bottom; no zoom inputs (>=16px font-size); Focus-visible styles implemented; contrast in dark and light themes meets WCAG AA; prefers-reduced-motion respected; loading/empty/error/offline states consistent; one-handed scanner full-screen; desktop centred phone-width layout; docs/device-testing.md checklist updated and re-run on real iPhone; results recorded; tests component/theme/a11y basics.

**Edge cases:** iPhone with notch/home indicator (safe areas respected); user has prefers-reduced-motion enabled (animations disabled or reduced); high contrast mode (text remains readable); desktop browser (centred phone-width layout, not full-width); dark and light theme switching (contrast maintained in both).

**Tests:** Component tests for touch targets/safe areas/thumb reach/contrast/reduced motion/states; theme tests for dark/light contrast; accessibility tests for Focus-visible/keyboard navigation; manual iPhone re-check with checklist.

**Docs:** docs/device-testing.md checklist updated, docs/design.md if needed, results recorded in Done notes.

**Parallel notes:** Depends on all UI stories (E0-S7, E1-S4/S5/S6/S7/S8/S9, E2-S5, E3-S1, E4-S3, E5-S2, E6-S2, E7-S2/S5, E8-S2); final story in Epic 9 and entire plan.

### Epic 10 — Optional Open Food Facts contributions (backlog after M3)

**Goal:** Optional, private-by-default contributions of missing products to Open Food Facts through the server, without touching the core offline flow. Priority Could; scheduled after milestone M3 in the backlog. The dependencies below are available after M1/M3; this epic is scheduled after M3.

#### E10-S1 — Contribute missing products to Open Food Facts — `[ ]` todo

**Priority:** Could  
**Size:** M  
**Dependencies:** E1-S5, E1-S7 (EAN lookup + finds/edition)  

**Goal:** After a saved edition/find for an EAN that was not found in Open Food Facts, offer members an explicit, opt-in "Add to Open Food Facts" action that contributes the missing product through the Scanister server using one shared app account — private by default, never automatic, and completely independent of saving in Scanister.

**Design:**
- After a saved edition/find for an EAN not found in OFF, offer "Add to Open Food Facts"; always opt-in per product, never automatic, no default on, never offered before the save completes. Disabled/hidden by default when server credentials are absent; missing credentials must never cause a startup failure.
- Writes go through the Scanister server with one shared app account; credentials only in `.env`: `OPEN_FOOD_FACTS_WRITE_USER_ID`, `OPEN_FOOD_FACTS_WRITE_PASSWORD`, optional `OPEN_FOOD_FACTS_WRITE_BASE_URL` (default `https://world.openfoodfacts.org`; manual checks use staging `https://world.openfoodfacts.net` only, never production). Reuse `OPEN_FOOD_FACTS_APP_NAME` and `OPEN_FOOD_FACTS_APP_VERSION`. Credentials never in DB/DTO/logs. Disabled when either credential is blank: API returns a clear disabled error/status and the UI hides/disables the action.
- Send only whitelisted fields: EAN, brand, product name (flavour/product name; never edition names), size (member-entered/confirmed quantity text), optionally one front photo. Never send finder, place, time, edition names, collection/ownership, or arbitrary client fields; the server constructs the OFF payload itself.
- Identification: `app_name`, `app_version`, and a salted random `app_uuid` per member: derive `app_uuid` from HMAC-SHA256 over user id with a random 32-byte install salt stored in `app_metadata` (or store a random per-member UUID), stable per member, different per member, never exposed/logged/sent for other members; add an `off_app_uuid_salt` app_metadata note in data model/architecture (no new table required unless the implementation chooses; credentials never stored).
- Photo: optional at most one front photo; only the member who took it can send it (server checks photo.user_id/ownership); before sending show explicit consent text that the photo becomes public on Open Food Facts under CC BY-SA and require confirmation (server requires an explicit consent flag); strip metadata again / re-encode + reject EXIF/GPS/location before sending; never send the original filename; the Scanister private photo stays private; OFF photos are never stored on Scanister.
- Never overwrite existing product data: server preflight GET/check against the configured write base URL; if the product exists (even partial) refuse/disable and show "already exists in Open Food Facts"; create-only path, no field updates/overwrites; an OFF "already exists"/conflict response is treated as exists. Normal scan lookups remain phone-direct; server OFF read is allowed only in this opt-in contribution preflight (ADR-016).
- Failure/timeout/OFF down/rate limit never blocks saving in Scanister and never triggers automatic retries; show the error and allow later retry; bounded timeout; contribution is independent of find/edition save. Verification of current official OFF API docs v3 (auth, write/create semantics, image upload, app params, limits, licence) required in this story before implementation.
- API endpoints: `GET /api/catalog/editions/{id}/off-contribution` returns `{enabled, eligible, reason}` (eligibility/exists/disabled); `POST /api/catalog/editions/{id}/off-contribution` body `{size, includePhoto, photoId?, photoConsent?}` → status sent/already-exists/failed/disabled; both authenticated.

**Areas and files:** Server `src/main/java/ch/sprudello/scanister/off/` or `catalog/contribution/` (e.g. `OffContributionService`, `OffContributionClient`, controller), frontend contribution dialog/action after save, tests with fake server, `.env.example`, docs/operations.md staging runbook, ADR-016.

**Shared contracts:** OFF contribution endpoints (`GET/POST /api/catalog/editions/{id}/off-contribution`); whitelisted payload fields (EAN, brand, product name, size, optional front photo); env vars `OPEN_FOOD_FACTS_WRITE_USER_ID`, `OPEN_FOOD_FACTS_WRITE_PASSWORD`, `OPEN_FOOD_FACTS_WRITE_BASE_URL`; per-member `app_uuid` derivation via `off_app_uuid_salt`; disabled state when credentials blank.

**Acceptance criteria:** After a saved edition/find for an EAN not found in OFF, "Add to Open Food Facts" is offered as opt-in only (never automatic, no default on, never before save completes); action hidden/disabled by default when server credentials are absent with no startup failure; writes go through the server with one shared app account using env-only credentials (`OPEN_FOOD_FACTS_WRITE_USER_ID`, `OPEN_FOOD_FACTS_WRITE_PASSWORD`, optional `OPEN_FOOD_FACTS_WRITE_BASE_URL` default `https://world.openfoodfacts.org`; staging `https://world.openfoodfacts.net` for manual checks only, never production), reusing `OPEN_FOOD_FACTS_APP_NAME`/`OPEN_FOOD_FACTS_APP_VERSION`; credentials never in DB/DTO/logs and disabled when either credential is blank (clear disabled API error/status, UI hides/disables); payload contains only whitelisted fields (EAN, brand, product name — never edition names, size text, optional one front photo) with the server constructing the OFF payload itself; finder/place/time/edition names/collection/ownership/arbitrary client fields never sent; `app_name`, `app_version` and salted per-member `app_uuid` (HMAC-SHA256 over user id with random 32-byte install salt in `app_metadata` or stored random per-member UUID) sent, stable per member, different per member, never exposed/logged/used for other members; photo optional at most one front photo, only the member who took it can send (server checks ownership), explicit CC BY-SA public-photo consent text shown and confirmed with server requiring an explicit consent flag, metadata stripped again / re-encode + reject EXIF/GPS/location before sending, original filename never sent, Scanister private photo stays private, OFF photos never stored on Scanister; server preflight GET/check against configured write base URL refuses when product exists (even partial) showing "already exists in Open Food Facts", create-only with no field updates/overwrites, OFF "already exists"/conflict treated as exists; normal scan lookups remain phone-direct (server OFF read only for this opt-in preflight, ADR-016); failure/timeout/OFF down/rate limit never blocks saving and never triggers automatic retries, error shown with later retry allowed, bounded timeout, contribution independent of find/edition save; current official OFF API docs v3 verified before implementation (auth, write/create semantics, image upload, app params, limits, licence); GET returns `{enabled, eligible, reason}` and POST accepts `{size, includePhoto, photoId?, photoConsent?}` returning sent/already-exists/failed/disabled, both authenticated.

**Edge cases:** Credentials blank (API disabled status, UI hidden, no startup failure); EAN already exists in OFF even partially (refused with "already exists"); member tries to send another member's photo (rejected by ownership check); consent flag missing (server rejects); photo still contains EXIF/GPS after re-encode attempt (rejected before sending); OFF timeout/5xx/rate limit during contribution (error shown, save unaffected, no automatic retry); user retries later (allowed); edition name would leak into payload (never sent — only product/flavour name).

**Tests:** Fake OFF HTTP server only (WireMock/MockWebServer): assert whitelist payload has no finder/place/time/edition/owner/arbitrary fields; app params present; per-member `app_uuid` stable and different between members; existing product refused with no overwrite; owner-only photo; consent required; metadata stripped; missing credentials disabled; OFF failures/timeouts do not affect save; no production calls. Manual checks only against staging `https://world.openfoodfacts.net` (never production), documented in docs/operations.md.

**Docs:** docs/features.md optional contributions subsection, docs/architecture.md API summary/diagram/assumptions/data model note, docs/operations.md env vars + admin runbook with staging warning, AGENTS.md invariant/testing rules, ADR-016.

**Parallel notes:** Priority Could backlog story scheduled after M3; depends on E1-S5 EAN lookup and E1-S7 finds/edition (available after M1/M3). Does not touch the offline flow; safe to implement independently of later epics.

---

## 7. Milestones

Completed milestones are archived in [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-milestones) (M0 Foundation done 2026-12-30; M1 Core catalogue, scanning and collection done 2026-12-30; M2 Offline-first done 2026-12-30).

| Milestone | Scope | Exit checkpoint |
|---|---|---|
| M1 Usable for friends | Epic 1 (E1-S1 to E1-S10) | All stories done; tests/lint/check-docs pass; Done notes updated; first friend can scan, create catalogue entries, upload photos, and view collection on real iPhone. |
| M2 Offline-first | Epic 2 (E2-S1 to E2-S6) | All stories done; tests/lint/check-docs pass; Done notes updated; offline scanning/outbox/sync works on real iPhone with airplane mode. |
| M3 Editions, duplicates and corrections | Epic 3 (E3-S1 to E3-S5) | All stories done; tests/lint/check-docs pass; Done notes updated; merge/undo/delete/correction flows tested with real data. |
| M4 Points and ranking | Epic 4 (E4-S1 to E4-S3) | All stories done; tests/lint/check-docs pass; Done notes updated; rarity formula verified against ADR-011 tables; leaderboard visible on real iPhone. |
| M5 Search, wish list and compare | Epic 5 (E5-S1 to E5-S4) | All stories done; tests/lint/check-docs pass; Done notes updated; typo-tolerant search works offline; wish list persists through sync. |
| M6 Achievements | Epic 6 (E6-S1 to E6-S3) | All stories done; tests/lint/check-docs pass; Done notes updated; 50 achievements seeded and earned correctly; secret achievements hidden until earned. |
| M7 Feed and push | Epic 7 (E7-S1 to E7-S5) | All stories done; tests/lint/check-docs pass; Done notes updated; feed events emitted correctly; push notifications delivered on real iPhone home-screen PWA with cooldown/aggregation. |
| M8 Wrapped | Epic 8 (E8-S1 to E8-S2) | All stories done; tests/lint/check-docs pass; Done notes updated; yearly Wrapped computed lazily and immutable; swipeable cards work on real iPhone. |
| M9 Account lifecycle and final polish | Epic 9 (E9-S1 to E9-S2) | All stories done; tests/lint/check-docs pass; Done notes updated; account self-deletion preserves discoveries as "Former member"; full mobile/accessibility/light-theme polish completed with real iPhone re-check. |
| Optional backlog (after M3) | Epic 10 (E10-S1) | Priority Could; scheduled after M3; all tests/lint/check-docs pass; Done notes updated; fake-server tests pass; manual staging check on world.openfoodfacts.net only (never production). |

---

## 8. Non-functional requirements

### Security

- Passkeys only (no passwords/TOTP); WebAuthn4J pinned version.
- Rate limit auth attempts (`AUTH_RATE_LIMIT_MAX_FAILURES` per `AUTH_RATE_LIMIT_WINDOW_SECONDS` window).
- CSRF protection via SameSite cookies; reverse proxy must pass Host/X-Forwarded-Proto headers.
- Validate all uploads (type, size, dimensions, no location metadata); never trust filenames from clients.
- Public endpoints limited to `/health`, `/invite/{token}`, and `/recover/{token}`; all other endpoints require session cookie or passkey authentication.
- Never log secrets, tokens, passwords, invite/recovery tokens, login/WebAuthn challenges, or passkey assertions.
- Photos private to logged-in users; no public photo endpoints (photos served only to authenticated users).
- Open Food Facts contribution exception (ADR-016): normal lookups stay phone-direct; only opt-in contributions are proxied through the server. Credentials env-only (never DB/DTO/logs); payload whitelisted fields only; photo requires owner check + explicit CC BY-SA consent and metadata stripping; never overwrite existing OFF products; disabled without credentials; tests use a fake HTTP server; manual checks against staging `https://world.openfoodfacts.net` only, never production.

### Performance / host load / memory

- Memory limit 256 MiB enforced in Compose (`mem_limit: 256m`); target idle RSS ≤150 MiB measured in E0-S1 and recorded in Done notes.
- Single container with SQLite; no background jobs, polling loops, or websockets.
- Scanning, photo resizing, search, and Open Food Facts lookups run on the phone; server stores only small data and photos. Exception: optional member-initiated OFF contributions are proxied through the server per ADR-016 (whitelisted fields only, env-only credentials, disabled without credentials, never overwrite, photo consent/owner, staging only for manual checks).
- JVM flags `-XX:MaxRAMPercentage=60 -XX:+UseSerialGC` to minimize memory footprint.
- SQLite single-writer PRAGMAs enforced (`foreign_keys=ON`, `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`); connection pool size 1.

### Offline and compatibility

- Offline-first: catalogue delta sync and outbox with client UUID idempotency (nothing lost or sent twice).
- Effective scan time clamped against wrong clock (`effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS, received_at)`).
- Pending items always visible in the UI.
- PWA service worker never intercepts `/api`, `/photos`, `/health`, `/invite`, or `/recover`; it may cache wasm/scanner assets and shell; never API/photo responses.
- iPhone Safari/home-screen focus; iOS standalone detection for push notifications.

### Logging and error handling

- Console logs are ECS JSON (`logging.structured.format.console=ecs`).
- Request logs include method, path, status, duration, and `correlation_id` (from `X-Correlation-ID`/MDC).
- Public invite/recovery token paths must stay redacted as `/invite/{token}` and `/recover/{token}`.
- Error responses use the shape `{"error":{"code":"...","message":"..."}}`.
- Push failures increment failure_count, log safe error, never break mutation.

### Testing

- Tests must never use `Thread.sleep` to wait for async work or for time to pass; wait for the actual condition with a bounded timeout (Awaitility or the existing `awaitTrue` helper), and use an injectable `Clock` or a fake timer for time-dependent code.
- Backend tests use temp SQLite file per test context; no shared database state between tests.
- Mock Open Food Facts and Web Push fetch calls in tests; OFF contribution writes use a fake HTTP server (WireMock/MockWebServer); never hit external services during automated testing; manual OFF checks use staging `https://world.openfoodfacts.net` only, never production.
- Frontend tests use Vitest + Testing Library; mock API responses and IndexedDB via `fake-indexeddb`.

### Accessibility and i18n

- Mobile-first, deep navy (#141C30 canvas) / cards (#1F2A47) / gold accent (#F5A623).
- All texts in i18n module (`frontend/src/i18n/en.ts`), English only for now.
- Dark and light themes; WCAG AA contrast in both.
- One-hand use (primary actions bottom, thumb reach, camera scanner full screen, big tap targets ≥44px).
- Touch targets ≥44px, safe areas respected, no zoom inputs (>=16px font-size), Focus-visible styles, prefers-reduced-motion respected.

### Backup/restore

- SQLite file and photos on single data volume; backup command copies both.
- Restore tested in E1-S10; restore procedure documented in docs/operations.md.
- No automatic backups; manual backup before upgrades recommended.

### Privacy/attribution

- No GPS location tracking; place only optional free text + country.
- Open Food Facts: normal lookups are called directly from the phone only (server must never call OFF for lookups); 15 requests/min/IP rate limit respected; source stored and shown per entry; OFF photos never stored (hotlink remote images with attribution or show placeholder). Optional member-initiated contributions go through the server per ADR-016 (whitelisted fields only, app account credentials env only, disabled without credentials, never overwrite existing products, photo CC BY-SA consent + owner-only, staging only for manual checks).
- Photos compressed on phone before upload, validated server-side (type, size, dimensions, no location metadata), private to logged-in users and never trusted by filename. Maximum 300 KiB per photo, 2048px max dimension; previews generated at 30 KiB max.
- Member self-delete keeps discoveries as "Former member" with title photo/attribution preserved, but removes collection/sessions/passkeys/push/wishlist/extra photos; feed shows Former member.

---

## 9. Decisions & assumptions

### ADRs

| ADR | Title | Topic | Status | Link |
|---|---|---|---|---|
| ADR-001 | Java 25 LTS (Eclipse Temurin) and Maven | stack | Accepted | [ADR-001](docs/adr/ADR-001-java-25-lts-temurin-and-maven.md) |
| ADR-002 | Spring Boot 4.2.1 and React + Vite + TypeScript + Tailwind | stack | Accepted | [ADR-002](docs/adr/ADR-002-spring-boot-and-react-stack.md) |
| ADR-003 | SQLite with JDBC and Flyway migrations | backend | Accepted | [ADR-003](docs/adr/ADR-003-sqlite-with-jdbc-and-flyway-migrations.md) |
| ADR-004 | Single container on port 24751 with a memory limit | operations | Accepted | [ADR-004](docs/adr/ADR-004-single-container-on-port-24751-with-memory-limit.md) |
| ADR-005 | Offline-first client catalogue and idempotent outbox | offline | Accepted | [ADR-005](docs/adr/ADR-005-offline-first-client-catalogue-and-idempotent-outbox.md) |
| ADR-006 | Open Food Facts called directly from the phone | food-data | Accepted | [ADR-006](docs/adr/ADR-006-open-food-facts-called-directly-from-the-phone.md) |
| ADR-007 | Barcode scanning with ZXing WebAssembly served locally | scanning | Accepted | [ADR-007](docs/adr/ADR-007-barcode-scanning-with-zxing-wasm-served-locally.md) |
| ADR-008 | Phone-side photo compression and server-side photo validation | photos, security | Accepted | [ADR-008](docs/adr/ADR-008-phone-side-photo-compression-and-server-side-validation.md) |
| ADR-009 | Passkey-only accounts with invite and recovery links | auth, security | Accepted | [ADR-009](docs/adr/ADR-009-passkey-only-accounts-with-invite-and-recovery-links.md) |
| ADR-010 | Edition corrections, merges, undo and delete permissions | catalogue | Accepted | [ADR-010](docs/adr/ADR-010-edition-corrections-merges-undo-and-delete-permissions.md) |
| ADR-011 | Points, rarity and permanent discoverer bonus | points | Accepted | [ADR-011](docs/adr/ADR-011-points-rarity-and-permanent-discoverer-bonus.md) |
| ADR-012 | Achievements defined as data-driven rules | achievements | Accepted | [ADR-012](docs/adr/ADR-012-achievements-defined-as-data-driven-rules.md) |
| ADR-013 | Web Push with VAPID, opt-in categories and no background bundling | push | Accepted | [ADR-013](docs/adr/ADR-013-web-push-with-vapid-opt-in-categories-and-bundling.md) |
| ADR-014 | Account deletion keeps discoveries as former member | accounts | Accepted | [ADR-014](docs/adr/ADR-014-account-deletion-keeps-discoveries-as-former-member.md) |
| ADR-015 | Group time zone for Wrapped year boundaries | wrapped, config | Accepted | [ADR-015](docs/adr/ADR-015-group-time-zone-for-wrapped-year-boundaries.md) |
| ADR-016 | Opt-in Open Food Facts contributions through the server | food-data | Accepted | [ADR-016](docs/adr/ADR-016-opt-in-open-food-facts-contributions-through-the-server.md) |

### Assumptions

- Single instance trusted friends group; no multi-group or multi-tenant support.
- iPhone Safari/home-screen focus; most users have iPhones and install the web app as a PWA.
- **Group timezone for Wrapped year boundaries:** configurable via `GROUP_TIME_ZONE` (default `Europe/Zurich`, IANA zone validated); all timestamps stored/transported as UTC instants; year boundaries computed in group timezone (DST-aware via ZoneId); no per-request timezone parameter.
- Open Food Facts ODbL/CC BY-SA attribution; no OFF photos stored; browser identification via query params because UA not settable.
- Device clock clamp: effective scan time clamped against wrong clocks (`effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS, received_at)`).
- Active member definition: users not disabled and not deleted (role any); former members excluded from ranking/rarity calculations.
- No passwords/TOTP; passkeys only (WebAuthn); **RP ID/domain must be final before friends register** (changing it invalidates all existing passkeys).
- No email/SMS service for invites or recovery; admin generates invite/recovery links manually; **admin CLI command available:** `docker compose exec app java -jar /app/app.jar --create-recovery-link <admin-display-name>` (prints once to stdout, never logged).
- Phone does Open Food Facts lookups, search, photo resizing, and barcode scanning; server never calls OFF for lookups and stores only small data and photos. Exception: optional member-initiated OFF contributions are proxied through the server per ADR-016 (whitelisted fields only, credentials env-only, disabled without credentials, never overwrite, photo consent/owner, staging only for manual checks).
- SQLite file and photos on single data volume; backup copies both.
- No Android app/music features; PWA only.
- German can be added later via i18n module (`frontend/src/i18n/en.ts` → `de.ts`); English only for now.

### Owner decisions (resolved)

All owner questions resolved as of December 2026:

1. **Any-member merge/undo + admin-only delete.** Confirmed: any member can merge and undo merges; only admins can soft-delete editions/flavours/brands. This encourages collaborative cleanup while preventing accidental data loss.

2. **Discoverer bonus on merge (ADR-011 exception).** Resolved: after a merge, only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus; other finders' bonuses in that cluster are suspended while merged. Undo restores all original bonuses. This replaces the previous "both bonuses stay permanent" assumption.

3. **Passkeys-only with admin recovery link.** Confirmed: no passwords/TOTP; lost phones use admin-generated single-use recovery links. Admin CLI command available for when only admin loses phone. RP ID/domain must be final before friends register (changing it invalidates all passkeys).

4. **Account deletion keeps discoveries/title photo as Former member.** Confirmed per ADR-014: discovered editions keep discovery attribution (snapshot "Former member", discovery date, title photo retained), but collection finds removed, extra photos deleted, ownership removed from rarity/rank.

5. **Wrapped year boundaries use configurable group timezone.** Resolved via ADR-015: Wrapped uses `GROUP_TIME_ZONE` env var (default `Europe/Zurich`) for year boundaries; all timestamps stored/transported as UTC instants; year boundaries computed in group timezone (DST-aware via ZoneId); no per-request timezone parameter.

---

## 10. Open questions

None currently blocking. All earlier owner questions were resolved and are recorded in section 9.