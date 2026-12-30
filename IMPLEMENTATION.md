# Scanister — Implementation Plan

> **Single source of truth for progress.** When documents disagree, this file wins on *progress* and `AGENTS.md` wins on *how to work*. Update this file as part of every story.

## Status overview

Epic 0 is in progress; all other stories below are `[ ]` todo.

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
| E0-S10 | Scanner module, device check and real iPhone capability test | `[~]` in progress |
| E0-S11 | Install guide with pictures and onboarding polish | `[~]` in progress |
| E0-S12 | Fix Compose env passthrough and default runtime image | `[x]` done |
| E0-S13 | Fix Epic 0 reachability, bottom nav, passkey UX and date formatting | `[x]` done |
| E1-S1 | Catalogue schema and creation APIs (brands, flavours, editions, EANs) | `[ ]` todo |
| E1-S2 | Photo storage, validation and authenticated delivery | `[ ]` todo |
| E1-S3 | Client photo capture, compression and preview | `[ ]` todo |
| E1-S4 | Scanner screen and manual EAN entry | `[ ]` todo |
| E1-S5 | EAN lookup, Open Food Facts and source attribution | `[ ]` todo |
| E1-S6 | Known editions, placeholders and edition creation with existing-editions-first | `[ ]` todo |
| E1-S7 | Finds, discoverer, title photo, place and edition page | `[ ]` todo |
| E1-S8 | Catalogue browse with progress and edition pages | `[ ]` todo |
| E1-S9 | My collection view | `[ ]` todo |
| E1-S10 | Backup and restore command with tested restore | `[ ]` todo |
| E2-S1 | Catalogue change log and snapshot/delta sync API | `[ ]` todo |
| E2-S2 | Client catalogue store and sync lifecycle | `[ ]` todo |
| E2-S3 | Offline outbox, photo queue and idempotent mutation sync | `[ ]` todo |
| E2-S4 | Effective scan time and clock-skew protection | `[ ]` todo |
| E2-S5 | Offline unknown scans and pending scan resolution | `[ ]` todo |
| E2-S6 | Service worker offline assets and private-data hardening | `[ ]` todo |
| E3-S1 | Duplicate warnings and similar-name detection | `[ ]` todo |
| E3-S2 | Typo corrections with visible revision history | `[ ]` todo |
| E3-S3 | Reversible edition merge | `[ ]` todo |
| E3-S4 | Undo merge and merge history | `[ ]` todo |
| E3-S5 | Admin-only soft delete and restore | `[ ]` todo |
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
| **sync_changes** | seq INTEGER PK AUTOINCREMENT, entity_type BRAND\|FLAVOUR\|EDITION\|EAN, entity_id, changed_at | Delta sync cursor for catalogue changes. |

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

All epics are planned and all stories are `[ ]` todo. Stories are implemented one at a time in milestone order; the next story is the first not-yet-done story whose dependencies are done.

### Epic 0 — Foundation

**Goal:** Get the app running on a phone: Docker container, database, passkey login, PWA installation, scanner module, and iPhone capability verification.

#### E0-S1 — Walking skeleton, single container and memory baseline — `[x]` done

**Priority:** Must  
**Size:** L  
**Dependencies:** none  

**Goal:** Stand up the Docker Compose stack with a Spring Boot backend serving `/health` and an embedded React shell, measure idle memory usage, and establish the baseline for all future stories.

**Design:**
- Docker Compose single container `app` exposed on port 24751 (`"${HOST_PORT:-24751}:8080"`); `.env` copied from `.env.example`; app runs as non-root user with healthcheck; no secrets in image or logs.
- Spring Boot application serving `/health` returning `{"status":"ok"}`; embedded React empty shell opens at `/` on phone (minimal HTML/JS bundle).
- Backend test for `/health` endpoint; frontend smoke test verifying shell loads.
- Memory limit 256m in Compose; JVM flags `-XX:MaxRAMPercentage=60 -XX:+UseSerialGC`; measure idle RSS with `docker stats` after startup and record value in Done notes; target idle RSS ≤150 MiB (if above target, tune/record before done).
- `.gitignore` covers `.env`; no secrets committed.
- Documentation: update commands in AGENTS.md and README.md for Docker Compose usage.

**Areas and files:** `docker-compose.yml`, `Dockerfile`, `.env.example`, `.gitignore`, `src/main/java/ch/sprudello/scanister/ScanisterApplication.java`, `src/main/java/ch/sprudello/scanister/health/HealthController.java`, `src/test/java/ch/sprudello/scanister/health/HealthControllerTest.java`, `frontend/package.json`, `frontend/vite.config.ts`, `frontend/src/App.tsx`, `frontend/src/main.tsx`, `frontend/index.html`, focused tests, docs.

**Shared contracts:** Docker Compose service name `app`; health endpoint `/health` returning `{"status":"ok"}`; embedded React shell at `/`.

**Acceptance criteria:** Container starts via `docker compose up --build`; `.env` copied from `.env.example`; app non-root with healthcheck; only app exposed on port 24751; `/health` returns `{"status":"ok"}`; embedded React empty shell opens at `/` on phone; one backend test for `/health` and one frontend smoke test pass; memory limit 256m enforced in Compose; JVM flags applied; idle RSS measured with `docker stats` after startup and recorded in Done notes (target ≤150 MiB); no secrets committed; `.gitignore` covers `.env`; docs commands updated.

**Edge cases:** Container restart preserves health check; memory measurement reproducible; React shell loads on mobile Safari without errors.

**Tests:** Backend integration test for `/health` endpoint (no shared state); frontend smoke test verifying shell renders; no `Thread.sleep`.

**Docs:** AGENTS.md commands section, README.md quickstart, docs/operations.md deployment notes.

**Parallel notes:** First story in Epic 0; all other stories depend on this foundation.

**Done notes:** Added Spring Boot 4.2.1 / Java 25 Maven project (`ch.sprudello:scanister`), `/health` controller and test, React 19 + Vite 8 + TypeScript shell with Vitest smoke test, Maven wrapper, multi-stage non-root Dockerfile (frontend embedded into static resources), Compose `app` (256m memory limit, port 24751→8080, healthcheck, `-XX:MaxRAMPercentage=60 -XX:+UseSerialGC`), `test` and `tools` frontend services, `.dockerignore`, and generated `frontend/package-lock.json`. Verified: backend test `docker compose --profile test run --build --rm --name scratch-e0s1-test test ./mvnw -B test` — 1 run, 0 failed, 0 skipped; frontend `docker compose run --rm --name scratch-e0s1-frontend frontend npm test` — 1 file / 1 test passed; `docker compose up -d --build app` healthy, `/health` returned `{"status":"ok"}`, `/` served the React shell (HTTP 200), health survived restart, container runs as non-root `scanister`, memory limit 256 MiB, idle RSS measured via `docker stats`: 112.4–119.2 MiB (target ≤150 MiB).

#### E0-S2 — Java formatting, frontend lint and CI — `[x]` done

**Priority:** Should  
**Size:** M  
**Dependencies:** E0-S1  

**Goal:** Establish code formatting, linting, and continuous integration so every push is automatically checked for style and test failures.

**Design:**
- Spotless with Google Java Format configured in `pom.xml`; `./mvnw spotless:check` and `./mvnw spotless:apply` commands work via Docker Compose (`docker compose run --rm app ./mvnw spotless:check`).
- ESLint 9+ and Prettier 3+ configured for frontend; `npm run lint`, `npm run format:check`, `npm run format` commands work via Docker Compose (`docker compose run --rm frontend npm run lint`).
- `.github/workflows/ci.yml` with two jobs: backend job (build app image, spotless check, backend tests via compose) and frontend job (format:check, lint, test); docs check step added in E0-S3.
- No secrets in CI; matches AGENTS.md commands exactly.

**Areas and files:** `pom.xml` (Spotless plugin), `.github/workflows/ci.yml`, `frontend/eslint.config.js`, `frontend/.prettierrc.json`, `frontend/package.json` (scripts), focused tests, docs.

**Shared contracts:** CI job names and commands; Spotless and ESLint/Prettier configuration files.

**Acceptance criteria:** `docker compose run --rm app ./mvnw spotless:check` passes on clean codebase and fails on unformatted code; `docker compose run --rm frontend npm run format:check` and `npm run lint` pass and fail appropriately; `.github/workflows/ci.yml` runs backend job (build, spotless check, tests) and frontend job (format, lint, test) on push; no secrets in CI config; AGENTS.md commands match actual behavior.

**Edge cases:** Spotless fails on new unformatted Java files; ESLint catches common React/TypeScript issues; Prettier formatting is consistent across team members.

**Tests:** CI workflow tests run backend and frontend test suites; spotless/lint/format checks are part of CI pipeline.

**Docs:** AGENTS.md commands section, docs/development.md CI notes.

**Parallel notes:** Depends on E0-S1 Docker setup; can run in parallel with E0-S3 after E0-S1 completes.

**Done notes:** Added Spotless 3.12.0 (Google Java Format) to `pom.xml`; ESLint 10 flat config, Prettier 3 config/ignore and lint/format scripts in `frontend/`; updated `frontend/package-lock.json`; added `.github/workflows/ci.yml` with backend (build app, Spotless check, backend tests, compose down) and frontend (build tooling image, format:check, lint, tests) jobs; formatted Java and CSS. Verified: `docker compose run --rm --no-deps app ./mvnw -B spotless:check` passed (3 files clean after apply); `docker compose run --rm --no-deps frontend sh -c 'npm run format:check && npm run lint && npm test'` passed (1 test file / 1 test); `docker compose --profile test run --build --rm test ./mvnw -B test` — 1 run, 0 failed, 0 skipped. CI workflow itself was not executed locally (GitHub Actions).

#### E0-S3 — Documentation check in CI and baseline verification — `[x]` done

**Priority:** Should  
**Size:** S  
**Dependencies:** E0-S2  

**Goal:** Validate documentation links, anchors, and ADR index automatically in CI so broken references are caught before merge.

**Design:**
- `python3 scripts/check-docs.py` passes on current repo state; script validates all markdown links, anchors, and ADR index consistency (one row per ADR file).
- Script runs in CI as part of backend job or separate docs-check job; fails on broken link, missing anchor, or ADR index mismatch.
- Verify via temp fixture outside repo (no destructive repo edits): create test markdown files with intentional broken links/ADR mismatches and confirm script catches them.
- Update docs/workflow.md, docs/development.md, and AGENTS.md to note documentation check requirement.

**Areas and files:** `scripts/check-docs.py` (verify existing), `.github/workflows/ci.yml` (add docs-check step), test fixture markdown files (temp outside repo), docs updates.

**Shared contracts:** Script exit code 0 on success, non-zero on failure; CI job name `docs-check` or integrated into backend job.

**Acceptance criteria:** `python3 scripts/check-docs.py` passes on current repo; script runs in CI and fails on broken link/anchor/ADR mismatch (verified via temp fixture); docs/workflow.md, docs/development.md, and AGENTS.md note documentation check requirement.

**Edge cases:** Script handles relative paths correctly; ADR index row count matches file count; anchors are case-insensitive or exact match per markdown spec.

**Tests:** Temp fixture test outside repo with intentional broken links and ADR mismatches; script exits non-zero on fixtures.

**Docs:** docs/workflow.md, docs/development.md, AGENTS.md.

**Parallel notes:** Can run in parallel with E0-S2 after E0-S1 completes; both are CI improvements.

**Done notes:** Added `docs-check` job to `.github/workflows/ci.yml` running `python3 scripts/check-docs.py` on push and pull requests; documented the requirement and CI job in `AGENTS.md`, `docs/workflow.md`, and `docs/development.md`. Verified: `python3 scripts/check-docs.py` passed on the repo (16 ADRs consistent, 29 Markdown files checked); temp fixtures outside the repo under `/tmp/opencode/e0s3-fixture-v2` confirmed a valid fixture exits 0, a broken Markdown link exits 1, and an ADR index number mismatch exits 1. CI workflow itself was not executed locally.

#### E0-S4 — SQLite, JDBC and Flyway foundation — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S1  

**Goal:** Set up the SQLite database with JDBC (no ORM) and Flyway migrations so the app has a persistent data layer.

**Design:**
- `pom.xml` dependencies: sqlite-jdbc, flyway-core, flyway-database-nc-sqlite; Hikari connection pool max size 1 (single-writer).
- PRAGMAs per connection: `foreign_keys=ON`, `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`.
- DB file `/data/scanister.db` on data volume (Docker named volume or bind mount); Flyway runs at startup applying migrations automatically.
- V1 baseline migration creates `app_metadata` table (key PK, value, updated_at) with initial schema version row.
- Temp-file DB tests verify fresh migration applies cleanly and restart is idempotent (Flyway does not re-run applied migrations); FK enforcement tested (insert orphan row fails).
- No ORM; direct SQL via Spring JDBC `JdbcTemplate` or `NamedParameterJdbcTemplate`.
- Update docs/operations.md storage and backup notes.

**Areas and files:** `pom.xml`, `src/main/java/ch/sprudello/scanister/config/DatabaseConfig.java`, `src/main/resources/db/migration/V1__baseline.sql`, `src/test/java/ch/sprudello/scanister/config/DatabaseMigrationTest.java`, docs updates.

**Shared contracts:** Flyway migration naming `V<N>__description.sql`; DB file path `/data/scanister.db`; Hikari pool size 1; PRAGMAs applied per connection.

**Acceptance criteria:** Maven dependencies added and resolve; Hikari max pool 1 enforced; PRAGMAs applied on every connection; DB file created at `/data/scanister.db` on data volume; Flyway runs at startup applying V1 migration; temp-file DB tests verify fresh migration + restart idempotence + FK enforcement; no ORM used; docs/operations.md updated with storage and backup notes.

**Edge cases:** Migration fails cleanly on invalid SQL; restart does not re-run applied migrations; FK constraint violation throws clear error; concurrent write attempts blocked by single-writer pool.

**Tests:** Temp SQLite file per test context (no shared state); fresh migration test; restart idempotence test; FK enforcement test (orphan insert fails); no `Thread.sleep`.

**Docs:** docs/operations.md storage and backup notes, ADR-003 if needed.

**Parallel notes:** Depends on E0-S1 Docker setup; can run in parallel with E0-S5 after E0-S1 completes.

**Done notes:** Added `spring-boot-starter-jdbc`, `spring-boot-starter-flyway`, `flyway-database-nc-sqlite` 12.11.0 and managed `sqlite-jdbc` to `pom.xml`; `DatabaseConfig` builds a `SQLiteDataSource` with `SQLiteConfig` PRAGMAs (`foreign_keys=ON`, `journal_mode=WAL`, `synchronous=NORMAL`, `busy_timeout=5000`) wrapped in a HikariCP pool with max/min pool size 1; Flyway enabled in `application.yml` with `scanister.db-file` defaulting to `/data/scanister.db`; `V1__baseline.sql` creates `app_metadata` with `schema_version=1`; Compose mounts `${SCANISTER_DATA_DIR:-./data}:/data:z` and passes `DATA_DIR`/`DB_FILE`; `docker-entrypoint.sh` prepares `/data` ownership and drops from root to non-root `scanister` (fixes `SQLITE_CANTOPEN` on a fresh root-owned bind directory; Java process verified running as uid 1000); `/data` created in `Dockerfile`; `docs/operations.md` and `.env.example` updated (host bind, WAL/single-instance note, backup path). Verified: `docker compose --profile test run --build --rm --name scratch-e0s4-test test ./mvnw -B test` — 4 tests run (3 in `DatabaseMigrationTest`: fresh migration + PRAGMAs + pool size, restart idempotence 0 migrations, FK orphan insert rejected; 1 health test), 0 failed, 0 skipped; `docker compose run --rm --no-deps app ./mvnw -B spotless:check` passed; `docker compose up -d --build app` healthy, `/health` `{"status":"ok"}`, `/data/scanister.db` created with WAL files, restart preserved health.

#### E0-S5 — Passkeys, first-run admin and sessions — `[x]` done

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S4  

**Goal:** Implement passkey-only authentication with WebAuthn4J, first-run admin setup, session management, and rate limiting.

**Design:**
- Migration V2 creates tables: `users`, `user_sessions`, `passkeys`, `webauthn_challenges` per data model spec.
- WebAuthn4J library pinned to specific version (confirm in story); RP ID and allowed origins from env/PUBLIC_ORIGIN; only HTTPS or localhost allowed. **RP ID/domain must be final before friends register:** changing the passkey RP ID later invalidates all existing passkeys; members must re-register via recovery links. Document this constraint in docs/operations.md and startup/config guidance.
- Endpoints: `GET /api/auth/status` (returns `{authenticated, user?}`), `POST /api/auth/setup` (only when no users exist; creates first admin with passkey registration), `POST /api/auth/passkeys/options` (generate WebAuthn registration/authentication options), `POST /api/auth/passkeys/complete` (verify assertion and create session or register passkey), `POST /api/auth/logout` (revoke session), `GET /api/auth/me` (current user profile).
- Session: 256-bit random token, SHA-256 hash stored in DB; HttpOnly SameSite=Lax cookie with Secure flag via config/forwarded proto; 30d TTL default.
- Rate limiter: failed login attempts tracked per client IP; `AUTH_RATE_LIMIT_MAX_FAILURES` per `AUTH_RATE_LIMIT_WINDOW_SECONDS` window (e.g., 5 failures per 15 minutes).
- Invalid/unknown/replay/counter failures return generic error messages (no user enumeration); no passwords/TOTP supported.
- Frontend: `AuthScreen` component with setup flow (first-run admin) and login flow; `auth/webauthn.ts` helper for WebAuthn API calls; account passkey list/rename/delete UI in settings.
- Logs redact challenges, tokens, and passkey assertions; ECS JSON logging with correlation_id.

**Areas and files:** Migration V2 SQL, `src/main/java/ch/sprudello/scanister/auth/` (controllers, services, repositories), `src/main/java/ch/sprudello/scanister/config/WebAuthnConfig.java`, `frontend/src/auth/AuthScreen.tsx`, `frontend/src/auth/webauthn.ts`, `frontend/src/components/settings/PasskeyList.tsx`, focused tests, docs.

**Shared contracts:** Auth endpoints (`/api/auth/status`, `/setup`, `/passkeys/options`, `/passkeys/complete`, `/logout`, `/me`); session cookie name and attributes; rate limit env vars; WebAuthn RP ID and origin config.

**Acceptance criteria:** Migration V2 creates all auth tables; WebAuthn4J pinned version confirmed in story; first-run setup works only when no users exist; passkey registration and login work with Face ID/Touch ID; session cookie is HttpOnly SameSite=Lax Secure; 30d TTL enforced; rate limiter blocks after max failures; invalid/replay/counter failures return generic errors; logs redact secrets; frontend AuthScreen renders setup/login flows; account passkey list/rename/delete UI works; docs/operations.md and startup/config guidance document that RP ID/domain must be final before friends register (changing later invalidates passkeys); tests cover all flows.

**Edge cases:** Setup fails when users already exist; expired challenges rejected; replayed assertions rejected; counter reset detected; rate limit resets after window; session expires cleanly; logout revokes session immediately.

**Tests:** Temp SQLite file per test context; mock WebAuthn attestation/assertion; fake clock for TTL/rate-limit testing; no `Thread.sleep`; test setup/login/logout/recovery flows.

**Docs:** docs/features.md auth section, ADR-009 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E0-S4 database foundation; can run in parallel with E0-S6 after E0-S4 completes.


**Done notes:** Added WebAuthn4J `0.32.1.RELEASE` (core + test), migration `V2__auth.sql` (`users`, `user_sessions`, `passkeys`, `webauthn_challenges`), `auth` package (controllers, services, repositories, `AuthFilter`, `RequestLoggingFilter`, `RateLimiter`, `SessionService`, `WebAuthnService`), `/api/auth/status`, `/setup`, `/passkeys/options`, `/passkeys/complete`, `/logout`, `/me`, `/api/account/passkeys/*` list/rename/delete; 256-bit session token hashed SHA-256, HttpOnly SameSite=Lax cookie with Secure from PUBLIC_ORIGIN/forwarded proto/config, 30d TTL; failed-login rate limiting; passkey-only (no passwords/TOTP); `AuthScreen`, `webauthn.ts`, `PasskeyList` UI. Security review completed; fixes: fail-closed WebAuthn origin/RP config (localhost-only dev fallback), `@Transactional` setup/registration/complete with in-transaction challenge consumption, UV/UP required with nullable BE/BS/UV flags, unknown/replay/counter checks, startup rejection of suspicious paths, logout requires session, log redaction of `/invite/{token}` and `/recover/{token}`, last-passkey delete guard `LAST_PASSKEY`, duplicate credential `PASSKEY_ALREADY_REGISTERED`, consistent `{id,label,createdAt,lastUsedAt}` summary shape. Verified in final suite: `docker compose --profile test run --rm --name scratch-final-test test ./mvnw -B test` — 109 tests, 0 failures (includes `AuthFlowIntegrationTest` 11, `AccountPasskeyIntegrationTest` 7, `RateLimitIntegrationTest` 2, `RateLimiterTest` 13, `RequestLoggingFilterTest` 8); frontend `docker compose run --rm --no-deps frontend sh -c 'npm run format:check && npm run lint && npm run build && npm test'` — 21 files / 227 tests passed, lint 0 errors. Real Face ID/Touch ID verification belongs to E0-S10 (OPEN). Docs: `docs/operations.md` RP ID/domain finality and setup exposure notes, `docs/architecture.md`, `docs/features.md`.

#### E0-S6 — Invites, recovery links, roles and admin users — `[x]` done

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S5  

**Goal:** Implement invite-only account creation, admin recovery links for lost phones, role-based permissions (ADMIN/MEMBER), and admin user management.

**Design:**
- Migration V3 creates tables: `user_invites`, `recovery_tokens` per data model spec; users table may need pending state column.
- Admin endpoints: `POST /api/admin/users/invites` (create invite, returns token), `DELETE /api/admin/users/{id}/invite` (revoke pending invite), `POST /api/admin/users/{id}/recovery` (generate recovery link, returns token), `GET /api/admin/users` (list all users), `PUT /api/admin/users/{id}` (disable/enable, change role), `DELETE /api/admin/users/{id}` (delete user permanently).
- Public invite flow: `GET /invite/{token}` (public page/JSON with invite details or error if expired/revoked), `POST /invite/{token}/accept` (creates member account and registers passkey).
- Public recovery flow: `GET /recover/{token}` (public page/JSON with user details or error if expired/used), `POST /recover/{token}/complete` (new passkey registration, revokes all old passkeys).
- Single-use hashed tokens: invite 168h default TTL, recovery 60min default TTL; tokens stored as SHA-256 hashes, never raw.
- Roles: ADMIN and MEMBER; admin-only endpoints return 403 `ADMIN_REQUIRED` for members; cannot modify self or last admin (last-admin guard).
- Logs redact invite/recovery tokens as `/invite/{token}` and `/recover/{token}`.
- Tests cover full flows: create invite → accept → login; expired/revoked/used invites; recovery link generation → use → old passkeys revoked; rate limiting on failed attempts; pending user state if needed.

**Areas and files:** Migration V3 SQL, `src/main/java/ch/sprudello/scanister/auth/admin/` (admin controllers/services), `src/main/java/ch/sprudello/scanister/auth/invite/`, `src/main/java/ch/sprudello/scanister/auth/recovery/`, `frontend/src/app/AdminUsers.tsx`, `frontend/src/app/InviteAccept.tsx`, `frontend/src/app/RecoveryComplete.tsx`, focused tests, docs.

**Shared contracts:** Admin endpoints (`/api/admin/users/*`); public invite/recovery routes; token TTL env vars; role enum ADMIN/MEMBER; last-admin guard logic.

**Acceptance criteria:** Migration V3 creates invite/recovery tables; admin can create/list/revoke invites and recovery links; invite acceptance creates member with passkey; recovery link use revokes old passkeys and allows new registration; single-use tokens enforced (second use fails); expired/revoked/used tokens return clear errors; roles enforced (member gets 403 on admin endpoints); last-admin guard prevents demoting/deleting last admin; logs redact tokens; tests cover all flows.

**Edge cases:** Invite accepted after expiry fails cleanly; recovery link used twice fails; admin disables self (blocked by last-admin guard); member tries to promote self (403); invite token collision (UUID ensures uniqueness).

**Tests:** Temp SQLite file per test context; fake clock for TTL testing; mock WebAuthn for passkey registration in invite/recovery flows; no `Thread.sleep`; test expired/revoked/used/pending states.

**Docs:** docs/features.md accounts section, ADR-009 and ADR-014 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E0-S5 auth foundation; can run in parallel with E0-S7 after E0-S5 completes.


**Done notes:** Added migration `V3__invite_recovery.sql` (`user_invites`, `recovery_tokens`), admin endpoints (`/api/admin/users` list/update/delete, `/api/admin/users/invites` create/list/revoke, `/api/admin/users/{id}/recovery`), public invite/recovery endpoints (`/invite/{token}`, `/invite/{token}/accept`, `/recover/{token}`, `/recover/{token}/complete`), hashed single-use tokens (invite 168h, recovery 60min, SHA-256 only), roles ADMIN/MEMBER with 403 `ADMIN_REQUIRED`, last-admin guard, self-modify/delete guards, admin UI `AdminUsers.tsx`, `InviteAccept.tsx`, `RecoveryComplete.tsx`, CLI `--create-recovery-link` (prints link once, never logs). Security review completed; fixes: `@Transactional` admin update/delete and passkey delete (atomic last-admin/last-passkey guards), structural log redaction for empty/encoded/traversal paths and `%` path rejection, `ClientIpResolver` with opt-in `AUTH_TRUST_PROXY_HEADERS` for rate-limit client IP, request-rate limited challenge-issuing endpoints plus opportunistic expired/consumed challenge pruning, completing one recovery link invalidates all other outstanding links and creating a new link rotates old ones, recovery response shape `{authenticated,user}` aligned with frontend, disabled users rejected on recovery GET/admin link creation (409 `USER_DISABLED`), duplicate credential maps to 409 `PASSKEY_ALREADY_REGISTERED`, link base URL ignores client `Origin` and requires HTTPS non-localhost / `PUBLIC_ORIGIN` for CLI, admin UI two-step delete confirmation and `USED` invite status. Verified in final suite: backend 109 tests / 0 failures (includes `InviteRecoveryIntegrationTest` 13, `AdminUsersIntegrationTest` 4, `RecoveryCliTest` 1, `RecoveryCliWithoutOriginTest` 1), `spotless:check` passed, docs check passed; frontend 227 tests passed.

#### E0-S7 — App shell, design system, theme and i18n — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S5/E0-S6 (auth UI)  

**Goal:** Build the app shell with navigation, design tokens from docs/design.md, dark/light theme toggle, and internationalization module so all future UI stories have a consistent foundation.

**Design:**
- Tailwind CSS 4 design tokens in `@theme`: navy #141C30 canvas, cards #1F2A47, gold accent #F5A623, white text; light theme variant; dark default with toggle remembered per device (localStorage).
- Centred phone-width layout (~480px max) on desktop with navy background; mobile-first responsive design.
- Bottom navigation bar: Scan (centre primary action), Catalogue, Feed, Me tabs; 44px tap targets minimum; safe area insets for iPhone home indicator.
- Loading/empty/error states for all async operations; skeleton loaders or spinners.
- All UI texts in `frontend/src/i18n/en.ts` with typed keys (no hardcoded strings in components); German can be added later by creating `de.ts` and switching based on user preference or device locale.
- Native PWA feel: no browser chrome, smooth transitions, touch-friendly interactions.
- Tests verify theme toggle persists, i18n keys are used (no hardcoded strings), navigation works, shell renders correctly.

**Areas and files:** `frontend/src/index.css` (Tailwind tokens), `frontend/src/App.tsx`, `frontend/src/app/BottomNav.tsx`, `frontend/src/i18n/en.ts`, `frontend/src/components/ui/` (Button, Card, LoadingState, ErrorState), focused tests, docs.

**Shared contracts:** Design token names and values; i18n key structure; bottom nav tab order and icons; theme toggle storage key.

**Acceptance criteria:** Tailwind tokens match docs/design.md colors exactly; dark/light theme toggle works and persists per device; phone-width layout centred on desktop; bottom nav has 4 tabs with Scan as primary centre action; all tap targets ≥44px; safe area insets respected; loading/empty/error states implemented for async operations; all texts in i18n module (no hardcoded UI strings); tests verify theme/i18n/nav/shell.

**Edge cases:** Theme toggle on first load defaults to dark; i18n keys missing fallback to English; navigation state preserved across route changes; error states show retry button.

**Tests:** Vitest + Testing Library for component rendering; mock localStorage for theme persistence test; verify no hardcoded strings via ESLint rule or manual review.

**Docs:** docs/design.md (confirm tokens), AGENTS.md UI invariants section.

**Parallel notes:** Depends on E0-S5/E0-S6 auth UI being complete; can run in parallel with E0-S8 after auth is done.


**Done notes:** Added Tailwind CSS 4 tokens (`#141C30` canvas, `#1F2A47` card, `#F5A623` accent) with dark/light theme persisted under `scanister.theme`, phone-width shell with safe-area insets, 5-tab `BottomNav` with Scan centre action, `Button`/`Card`/`LoadingState`/`ErrorState`/`UpdateBanner` UI components, and all texts in `frontend/src/i18n/en.ts` with tests. Verified in final frontend run: `format:check`, `lint` (0 errors, 2 warnings), `build`, `npm test` — 21 files / 227 tests passed (includes `BottomNav.test.tsx`, `ui.test.tsx`, `en.test.ts`).

#### E0-S8 — PWA installation, manifest, service worker and offline page — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S7  

**Goal:** Make the app installable as a PWA on iPhone home screen with manifest, icons, service worker for offline shell caching, and an offline fallback page.

**Design:**
- `manifest.json` with app name, short_name, start_url `/`, display `standalone`, theme_color and background_color matching design tokens (#141C30), icons 192x192 and 512x512 plus maskable variant.
- Icons: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` in `frontend/public/`.
- `offline.html` fallback page shown when network is unavailable and shell is not cached.
- Service worker (`service-worker.js`) with network-first strategy for app shell; precache shell assets, manifest, icons, offline page on install; bypass `/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET requests, range requests, and SW itself (never intercept these).
- Service worker registration in production and secure contexts only (`'serviceWorker' in navigator && window.isSecureContext`); install prompt handling and install instructions helper for users who dismiss the prompt.
- Update revalidation: check for new SW version on app load; prompt user to reload when update is available.
- Tests verify SW bypass list, precache behavior, and offline page fallback.

**Areas and files:** `frontend/public/manifest.json`, `frontend/public/icon-192.png`, `frontend/public/icon-512.png`, `frontend/public/icon-maskable-512.png`, `frontend/public/offline.html`, `frontend/public/service-worker.js`, `frontend/src/app/registerServiceWorker.ts`, focused tests, docs.

**Shared contracts:** Manifest fields and icon paths; SW bypass list (`/api`, `/photos`, `/health`, `/invite`, `/recover`); offline page path `/offline.html`.

**Acceptance criteria:** manifest.json valid with all required fields; icons 192/512/maskable present and correctly sized; theme/background colors match design tokens; offline.html renders gracefully; service worker precaches shell/manifest/icons/offline on install; SW bypasses `/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET, range requests; SW registration only in prod+secure context; install prompt and instructions helper work; update revalidation prompts reload; tests verify SW bypass/precache.

**Edge cases:** SW update does not break active session; offline page shows when network fails and shell not cached; install prompt dismissed by user still allows manual install via browser menu; maskable icon safe area respected.

**Tests:** Mock service worker registration; test bypass list with various request types; verify precache includes all shell assets; test offline fallback.

**Docs:** docs/features.md PWA section, AGENTS.md PWA invariants.

**Parallel notes:** Depends on E0-S7 app shell; can run in parallel with E0-S9 after E0-S7 completes.


**Done notes:** Added `frontend/public/manifest.json`, real 192/512/maskable PNG icons (Pillow-generated), `offline.html`, and `service-worker.js` (network-first shell precache; explicitly bypasses `/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET, range requests and the SW itself; SKIP_WAITING updates), `serviceWorkerCore.ts`, `registerServiceWorker.ts` (prod + secure context only, update revalidation and reload prompt), `installPrompt.ts`, `UpdateBanner`, `App` integration and tests (`serviceWorkerCore.test.ts`, `registerServiceWorker.test.ts`, `UpdateBanner.test.tsx`). Verified in final frontend run (227 tests) and smoke check: `/service-worker.js` 200, `/manifest.json` 200.

#### E0-S9 — Invite-to-install onboarding flow (iPhone) — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S6/E0-S8  

**Goal:** Guide iPhone users through installing the PWA to home screen before accepting an invite, ensuring they understand Safari and home-screen app have separate storage.

**Design:**
- Detect iOS Safari not in standalone mode (`navigator.standalone === false` and user agent contains iPhone/iPad/Safari); show install-first guidance with copyable invite code/link.
- Standalone app (installed PWA) shows welcome screen with invite-code entry field.
- Warning message: "Safari and home screen app have separate storage. Install the app before accepting your invite or scanning cans to avoid losing data."
- No lost waiting scans: future outbox warning explains that scans made in Safari will not appear in the installed app.
- Link to `docs/device-testing.md` checklist for users who need help.
- Tests mock user agent and display-mode to verify install guidance shows/hides correctly; test copy-code functionality; test standalone path shows invite entry.

**Areas and files:** `frontend/src/app/Onboarding.tsx`, `frontend/src/app/InstallGuide.tsx`, `frontend/src/lib/deviceDetect.ts`, focused tests, docs.

**Shared contracts:** Device detection logic (iOS Safari vs standalone); install guidance copy text; invite-code entry field behavior.

**Acceptance criteria:** iOS Safari not standalone shows install-first guidance with copyable invite code/link; standalone app shows welcome/invite-code entry; warning about separate storage displayed; future outbox warning explains lost scans; link to device-testing.md checklist present; tests mock UA/display-mode and verify install guidance/copy code/standalone path.

**Edge cases:** Android users skip iOS-specific guidance; user dismisses install prompt but returns later; invite code copied to clipboard successfully; standalone detection works after PWA update.

**Tests:** Mock `navigator.standalone` and user agent strings; test copy-to-clipboard API; verify guidance shows/hides based on device mode.

**Docs:** docs/device-testing.md, README.md installation section.

**Parallel notes:** Depends on E0-S6 invite flow and E0-S8 PWA installation; can run in parallel with E0-S10 after both complete.


**Done notes:** Added `deviceDetect.ts` (iOS Safari non-standalone vs standalone detection), `Onboarding.tsx` (install-first guidance with copyable invite code/link, separate-storage warning, dismissed install guide still allows Safari use with warning, welcome/invite-code entry in standalone, link to device-testing checklist), `InstallGuide.tsx`, and `frontend/public/docs/device-testing.md` copy for in-app serving; updated `docs/device-testing.md` and README installation section. Tests (`deviceDetect.test.ts`, `Onboarding.test.tsx`, `InstallGuide.test.tsx`) pass in the final frontend run (227 tests). Real iPhone end-to-end install/accept verification remains OPEN as recorded in `docs/device-testing.md` and E0-S10/E0-S11 Done notes.

#### E0-S10 — Scanner module, device check and real iPhone capability test — `[~]` in progress

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S5/E0-S7/E0-S8/E0-S9 plus minimal push transport (VAPID env, push_subscriptions, real test send via web-push, SW push/notificationclick)  

**Goal:** Implement the reusable barcode scanner module with ZXing WASM, build a device-check page to verify all capabilities on a real iPhone, and run the checklist to confirm torch availability, offline WASM, passkey, and push work.

**Design:**
- Scanner module (`frontend/src/scanner/`): `barcode-detector` API if available, fallback to zxing-wasm served locally from `/wasm/` (lazy-load on first scan); support EAN-13/EAN-8/UPC formats; camera loop with `getUserMedia`; torch toggle only when `track.getCapabilities().torch` exists; stop tracks on unmount/background.
- Device-check page (`/device-check` or settings): test standalone mode, camera permission, BarcodeDetector absence (fallback to WASM), WASM loaded from own origin, torch shown/hidden based on capability, passkey registration/login, push subscription after tap + real test notification, service worker active.
- Minimal push transport: VAPID keys in env (`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`), `push_subscriptions` table (migration if needed), real test send via web-push library, SW `push` and `notificationclick` event handlers.
- Run checklist on a real iPhone (iOS 16.4+ Safari and home-screen PWA) and record results including torch availability, offline WASM loading, passkey Face ID/Touch ID, push notification delivery; fix issues found during testing.
- Update `docs/device-testing.md` with friend checklist for future device tests.

**Areas and files:** `frontend/src/scanner/Scanner.tsx`, `frontend/src/scanner/useBarcodeDetector.ts`, `frontend/public/wasm/` (zxing-wasm files), `frontend/src/app/DeviceCheck.tsx`, migration for `push_subscriptions` if needed, `src/main/java/ch/sprudello/scanister/push/` (test send endpoint), SW push handlers, focused tests, docs.

**Shared contracts:** Scanner module API (start/stop/torch toggle); device-check test list; VAPID env var names; push subscription endpoint `/api/push/subscriptions`.

**Acceptance criteria:** Scanner module works with BarcodeDetector or zxing-wasm fallback; WASM served from own origin and lazy-loaded; EAN-13/EAN-8/UPC supported; torch toggle appears only when supported; camera stops on unmount/background; device-check page tests all capabilities; VAPID keys configured in env; push subscription works after user tap; real test notification delivered on iPhone; checklist run on real iPhone with results recorded (torch, offline WASM, passkey, push); issues found are fixed; docs/device-testing.md updated.

**Edge cases:** BarcodeDetector not available (fallback to WASM); camera permission denied shows clear error; torch not supported hides toggle; WASM fails to load shows error; push subscription fails gracefully; SW push event fires only when subscribed.

**Tests:** Mock `getUserMedia` and BarcodeDetector API; test WASM loading from local path; mock push subscription and test send; no real camera or push service in automated tests.

**Docs:** docs/device-testing.md, docs/features.md scanning section, ADR-007 if needed.

**Parallel notes:** Depends on E0-S5 auth, E0-S7 shell, E0-S8 PWA, E0-S9 onboarding; this is the last Epic 0 story before moving to Epic 1.


**Done notes (in progress — real iPhone checks OPEN):** Implemented scanner module (`frontend/src/scanner/useBarcodeDetector.ts`, `Scanner.tsx`: native `BarcodeDetector` with `barcode-detector` 3.2.6 ponyfill lazy-loaded from own-origin `/wasm/zxing_reader.wasm`, real zxing-wasm 3.1.9 WASM asset, EAN-13/EAN-8/UPC formats, camera loop, torch toggle only when `getCapabilities().torch`, tracks stopped on unmount/background, clear permission/load errors); device-check page `/device-check` (`DeviceCheck.tsx`) covering standalone, camera permission, BarcodeDetector/WASM fallback, own-origin WASM load, torch capability, passkey support, service worker active, push subscribe/test; minimal push transport (`V4__push_subscriptions.sql`, `push` package with `PushProperties`/`PushConfig`/`PushSubscriptionRepository`/`PushTransport`/`WebPushTransport` using `web-push` 5.1.2, VAPID env `VAPID_PUBLIC_KEY`/`VAPID_PRIVATE_KEY`/`VAPID_SUBJECT`, `/api/push/vapid-public-key`, `/api/push/subscriptions` POST/DELETE, `/api/push/test`; BouncyCastle provider registered lazily on first send; logs never contain subscription secrets); SW `push` and `notificationclick` handlers; push client `pushClient.ts`; `en.ts` keys; tests (`useBarcodeDetector.test.ts`, `Scanner.test.tsx`, `DeviceCheck.test.tsx`, `pushClient.test.ts`, backend `PushIntegrationTest` 6, `PushNotConfiguredIntegrationTest` 2, `PushServiceTest` 22, `WebPushTransportTest` 9). Verified: backend `docker compose --profile test run --rm --name scratch-final-test test ./mvnw -B test` — 109 tests, 0 failures; frontend `npm run format:check && npm run lint && npm run build && npm test` — 227 tests passed; app rebuilt and smoke-tested (`/health` 200, `/` 200, `/wasm/zxing_reader.wasm` 200, auth status `setupRequired:true`), idle RSS measured via `docker stats` 145.8 MiB (target ≤150 MiB). OPEN (not run here, listed in `docs/device-testing.md`): real iPhone torch availability, offline WASM loading in airplane mode, Face ID/Touch ID passkey, push notification delivery/lock-screen tap, and full real-device checklist; until these are recorded this story stays `[~]`. CI workflows not executed locally.

**Follow-up fixes (2026-12-30, still `[~]` — real iPhone re-test OPEN):** Added live scanner test page `/device-check/scan` (also `/settings/device-check/scan`, served by `PageController` with `SpaPageControllerTest` coverage) clearly marked `TEST PAGE: Scanner test`, reachable from Device check (`Live scanner test` card) and the central Scan button until E1-S4; offline startup caches last known user in localStorage (`authCache.ts`) and restores it with `OfflineBanner` hint when the network is unavailable (never logout/crash/raw `Load failed`), clears on logout and real `UNAUTHENTICATED` 401 (`notifyUnauthorized` code-gated in webauthn/pushClient/admin/account actions; passkey registration 401 `REGISTRATION_FAILED`/`CHALLENGE_INVALID` does not log out), while the server still enforces valid sessions; camera tracks stop on torch check success/error, detector errors, unmount/background and scanner navigation (`DeviceCheck.tsx`, `Scanner.tsx`, `onDetected` callback kept in ref so parent re-renders do not restart camera, torch state reset on background); visible Button styles with loading spinner/disabled/aria-busy and success/error messages directly below actions, friendly localized network errors across Device check/auth/invite/recovery/passkey/admin (`errors.ts`, `userFacingError`, hardened TypeError/WebKit network patterns); offline hint rendered inside the scanner test page bottom panel so it stays visible over the fixed full-screen preview; automated offline startup tests (`offlineStartup.test.tsx`, `App.test.tsx`, `webauthn.test.ts`, `pushClient.test.ts`, `authCache.test.ts`, `OfflineBanner.test.tsx`, `errors.test.ts`, `Scanner.test.tsx`, `ScannerTestPage.test.tsx`). Verified after final review fixes: frontend `format:check && lint && build && npm test` 27 files / 355 tests passed (2 pre-existing Scanner lint warnings, 0 errors); backend `docker compose --profile test run --build --rm --name scratch-e0s10s11-test test ./mvnw -B test` 125 tests passed; spotless:check passed; `python3 scripts/check-docs.py` passed; headless Chromium 390x844 at `/tmp/opencode/browser-test/e0s10s11-chromium.js` (CDP virtual passkey + fake camera) all checks passed: setup/sign-in, central Scan test page live video, background track stop, torch-check stream stop, Device check link, SW shell, offline reload restores Alice + offline hint, offline Scan test page with visible offline hint, online hint clear, `/api/admin/users` 401 without session clears cache -> passkey login, offline logout clears cache, WhatsApp in-app invite shows Safari-first guidance and no images; Playwright WebKit (`/tmp/opencode/browser-test/e0s10s11-webkit.js` in Playwright container with real ECDSA P-256 software authenticator verified by server) all checks passed: setup/sign-in, SW shell, offline reload restores WebKitAdmin + hint, offline scan test page with visible offline hint, online hint clear, 401 without cookie clears cache, passkey login; screenshots `/tmp/opencode/e0s10s11-browser-shots/` (01-11, not committed). Real-device results recorded in `docs/device-testing.md`: iPhone 15 Pro Max iOS 26 passed install/invite/passkey sign-in/push permission/camera permission/WASM own-origin/torch detected; barcode scanning, torch toggle, offline startup, camera indicator off, messenger guidance and real screenshots still need real iPhone re-test (OPEN, story stays `[~]`).

**Black-preview fix (2026-12-30, still `[~]` — real-device re-test OPEN):** Root cause proven in code and reproduced with real Chromium + fake camera before the fix: while `status === 'loading'` the Scanner rendered `LoadingState` instead of the `<video>` element, so when `getUserMedia` resolved `videoRef.current` was null and `srcObject`/`play()` were never called; after background→visible the effect re-ran with the video already mounted, which is why the picture appeared then (pre-fix probe: first open `videoWidth=0, readyState=0, paused=true, hasSrcObject=false`; after hidden→visible `640x480, readyState=4` with bright pixels and `4006381333931` detected). Fix: `<video>` is always rendered from the first render (loading/error overlays on top); one single stable `startCamera` is used for first open, return from background and "Try again"; run-id invalidation cancels stale promises/timers; concurrent `getUserMedia` calls are serialized via an in-flight ref (no duplicate streams, stale stream stopped); `video.play()` rejection is recorded in debug "Last error" instead of ignored (run-id guarded); 3 s no-frame timeout (via `requestVideoFrameCallback` or fallback poll on `readyState >= 2 && videoWidth > 0`) stops the camera and shows `en.scanner.frameTimeout` with a `Try again` button; decoder reads only the same running video element; stream is video-only with `audio: false`; open camera streams are tracked and stopped on hidden/inactive/unmount/torch check; torch button reads real state via `getSettings().torch` and ignores stale `applyConstraints` results; test page shows only debug values (video size, readyState, paused, track state, open streams, frames decoded, last error, mode Installed app/Browser tab) and the exact notice `The camera is only used to read the barcode. Nothing is recorded.` Searched app code, `public/` WASM and `barcode-detector`/`zxing-wasm` packages: no `MediaRecorder`, `captureStream` or `getDisplayMedia` in app/scanner libs; red camera icon research was inconclusive (no reliable source confirms every installed web app shows it), so the notice is shown and real-iPhone behavior remains to verify. Tests added/updated: `Scanner.test.tsx` (29 tests incl. first-start mounted video, 3 s timeout + Try again, play rejection, concurrent `getUserMedia` serialization, stale torch, debug, stream count), `ScannerTestPage.test.tsx` (15 tests incl. debug panel values, notice, clear detection on background), `DeviceCheck.test.tsx` (29 tests incl. multi-track stop/open-stream cleanup); new real-Chromium fake-camera EAN-13 E2E under `e2e/` (`scanner-test-page.cjs`, `generate-ean13-video.cjs`, `package.json`/`package-lock.json`, optional Compose `e2e` service in `tools` profile with `network_mode: host`, `npm ci`, Playwright image). Verified after final changes: frontend `format:check && lint && build && test` — 27 files / 378 tests passed, lint 0 errors (3 `react-refresh` warnings in Scanner.tsx), build OK; backend `docker compose --profile test run --rm --name scratch-scanner-backend-test test ./mvnw -B test` — 125 tests, 0 failures; `python3 scripts/check-docs.py` passed; real Chromium E2E `docker compose --profile tools run --rm --name scratch-scanner-e2e e2e` all passed: first open live picture + `Detected code: 4006381333931` + camera notice + healthy debug values (640×480, readyState 4, paused no, track live, open streams 1, frames decoded > 0, last error `—`, Browser tab) without background switch; open→Back→open works again; background hidden stops camera (`srcObject` null, open streams 0) and clears stale detection, return restarts picture and freshly detects the code with open streams 1. Screenshots `e2e/screenshots/scanner-first-open.png`, `scanner-reopen.png`, `scanner-background-return.png` (gitignored, not committed). Pre-fix the same E2E failed against the old image with black-preview diagnostics. Docs updated (`docs/device-testing.md` + `frontend/public/docs/device-testing.md`, `docs/features.md`, `AGENTS.md` commands). Real iPhone/Android re-test of first-open preview, torch state, background return, debug values, timeout and camera notice is still OPEN; E0-S10/E0-S11 stay `[~]`.

#### E0-S11 — Install guide with pictures and onboarding polish — `[~]` in progress

**Priority:** Should  
**Size:** M  
**Dependencies:** E0-S9/E0-S10  

**Goal:** Create a polished in-app install guide with real screenshots from device testing, ensuring the invite→install→accept→first scan path works without stuck states or lost scans.

**Design:**
- In-app install instructions component with short real screenshots under `docs/images/install/` (captured from device test or newly captured) for: Safari Add to Home Screen, invite code copy, passkey registration, push notification permission.
- Ensure invite→install→accept→first scan path works end-to-end without stuck state or lost scans; test on real iPhone.
- Update README.md, docs/operations.md, and docs/device-testing.md with installation instructions and screenshots.
- Tests verify link/content integrity and that all image paths resolve.

**Areas and files:** `frontend/src/app/InstallGuide.tsx` (polish), `docs/images/install/*.png`, README.md, docs/operations.md, docs/device-testing.md, focused tests.

**Shared contracts:** Image file paths under `docs/images/install/`; install guide component props.

**Acceptance criteria:** In-app install instructions show real screenshots for Safari Add to Home Screen, invite code copy, passkey registration, push permission; screenshots captured from device test or newly captured and stored in `docs/images/install/`; invite→install→accept→first scan path works without stuck state or lost scans (verified on real iPhone); README/docs/operations/device-testing updated with instructions and screenshots; tests verify link/content integrity.

**Edge cases:** Screenshots load correctly on slow connections; install guide dismissible but re-accessible from settings; user skips install but can still use Safari version (with warning).

**Tests:** Verify image files exist and paths resolve; test install guide renders with images; manual device test recorded in Done notes.

**Docs:** README.md, docs/operations.md, docs/device-testing.md.

**Parallel notes:** Final Epic 0 story; depends on E0-S9 onboarding and E0-S10 device check being complete.

**Done notes (in progress — real screenshots/iPhone path OPEN):** Added clearly marked PNG placeholder screenshots (750x1334, "PLACEHOLDER" banner + replacement instructions) under `docs/images/install/` and `frontend/public/docs/images/install/` for `safari-add-to-home.png`, `invite-code-copy.png`, `passkey-registration.png`, `push-permission.png`; polished `InstallGuide.tsx` with the 4 screenshots + captions + placeholder notice and dismissible "Skip for now" (`onDismiss`), `Onboarding.tsx` Safari fallback after skip with warnings and re-open link, `/install-guide` route and Me tab link in `App.tsx`, i18n keys; updated `README.md`, `docs/operations.md`, `docs/device-testing.md` (screenshot list, placeholder status, explicit OPEN E0-S10/E0-S11 real-device checks). Tests: `InstallGuide.test.tsx`, `Onboarding.test.tsx`, `App.test.tsx`, `InstallGuideImages.test.ts` pass in final frontend run (227 tests); `python3 scripts/check-docs.py` passed (16 ADRs consistent, 29 Markdown files). OPEN: replace placeholder screenshots with real iPhone captures and run invite→install→accept→first scan path on a real iPhone; story stays `[~]` until then.

**Follow-up fixes (2026-12-30, still `[~]` — real screenshots/re-test OPEN):** `InstallGuide.tsx` now hides placeholder screenshots from users until real iPhone captures exist and shows prominent `Open this link in Safari first` guidance when opened in a messenger in-app browser (`isInAppBrowser` in `deviceDetect.ts`, i18n keys); README/operations placeholder links replaced with note; `docs/device-testing.md` (and public copy) updated with test steps and results; browser verification confirmed WhatsApp in-app invite renders guidance and zero images; tests updated (`InstallGuide.test.tsx`, `deviceDetect.test.ts`). Real iPhone screenshots and invite→install→accept→scan real-device re-test remain OPEN; story stays `[~]`.

#### E0-S12 — Fix Compose env passthrough and default runtime image — `[x]` done

**Priority:** Must  
**Size:** S  
**Dependencies:** E0-S1/E0-S4/E0-S5

**Goal:** Fix two deployment defects found on a real server: Compose did not pass `.env` runtime settings to the app container (first admin setup failed with "WebAuthn is not configured"), and `docker compose up --build` used the heavyweight `dev` stage instead of the small JRE runtime image.

**Acceptance criteria:** `docker compose config` shows every runtime variable from `.env.example` (including `PUBLIC_ORIGIN`, `WEBAUTHN_*`, `AUTH_*`, VAPID and future feature env vars) in the `app` environment with `.env` interpolation; Spring placeholder names match; blank values keep the documented derivation defaults; missing required settings are logged at startup without secrets; a backend test fails when a `.env.example` variable is missing from the Compose app environment; default `app` image uses the JRE-only non-root runtime stage with healthcheck while `dev`/`test` stages stay only in the test profile; image size and idle RSS are re-measured and docs numbers corrected; verified by starting the real stack with a filled `.env` and requesting passkey registration options.


**Done notes:** `docker-compose.yml` `app` now passes every runtime variable from `.env.example` (`PUBLIC_ORIGIN`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ALLOWED_ORIGINS`, all `AUTH_*`, `VAPID_*`, `PHOTO_*`, `SCAN_MAX_BACKDATE_DAYS`, `OPEN_FOOD_FACTS_*`, `PUSH_COOLDOWN_MINUTES`, `SWAGGER_UI_ENABLED`, `GROUP_TIME_ZONE`, `SCANISTER_VERSION`, `DATA_DIR`, `DB_FILE`) via quoted `.env` interpolation with documented defaults, and keeps `HOST_PORT`/`SCANISTER_DATA_DIR` host-side; blank `WEBAUTHN_RP_ID`/`WEBAUTHN_ALLOWED_ORIGINS` derive from `PUBLIC_ORIGIN` (`/api/auth/setup` with filled `.env` returned 200 passkey registration options with `rp.id=cans.example.com`). Added `StartupConfigLogger` (logs configured/not-configured booleans and warnings for missing `PUBLIC_ORIGIN`, WebAuthn and VAPID settings without logging secret values); added `ComposeEnvironmentTest` (fails if any non-host `.env.example` variable is missing from Compose `app.environment` or loses `.env` interpolation, checks Spring placeholder names match app env, and checks `app` builds `runtime` with no source mounts while `dev` stays in the `test` profile) and `StartupConfigLoggerTest`. Default Compose `app` now builds the JRE-only non-root `runtime` stage (jar only, healthcheck); added `dev` service under the `test` profile for Maven/Spotless commands and updated AGENTS/README/development/CI commands accordingly. Verified: `docker compose config --format json` shows 31 app env keys, `target=runtime`, no default `dev`; `docker compose up -d --build app` healthy, container process uid 1000, `/data` owned by `scanister`, startup logs show `public_origin_configured=true webauthn_rp_id_configured=false` and Web Push disabled warning (no secrets); `POST /api/auth/setup` returned 200 with `publicKey`; runtime image size 395.0 MiB (414,153,505 bytes) vs previous dev image 2222.0 MiB (~82% smaller); idle RSS via `docker stats scanister-app-1 --no-stream` 136.5 MiB (target ≤150 MiB); backend `docker compose --profile test run --rm --name scratch-e0s12-test2 test ./mvnw -B test` — 115 tests, 0 failures (including `ComposeEnvironmentTest` 3, `StartupConfigLoggerTest` 3); `docker compose --profile test run --rm --no-deps --name scratch-e0s12-spotless dev ./mvnw -B spotless:apply` passed; docs check passed. Docs numbers corrected in `docs/operations.md`.
#### E0-S13 — Fix Epic 0 reachability, bottom nav, passkey UX and date formatting — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S5..E0-S9

**Goal:** Fix real-device/UI defects found after Epic 0: admin management was unreachable from the Me tab (E0-S6 reopened), bottom navigation items were misaligned and touched the iPhone safe area, passkey deletion lacked confirmation/clear last-passkey UX, dates were not consistently DD.MM.YYYY, and finished Epic 0 features with no tap-through entry point must be exposed.

**Acceptance criteria:** Me tab shows an Admin entry only when `user.role === ADMIN` and opens the admin screen (create/copy/share/revoke invites, list members, disable, recovery links, role/delete); server still enforces admin role (403 for members); bottom nav items aligned on one baseline with scan centred and safe area respected; last passkey cannot be deleted (server 409 `LAST_PASSKEY`, clear UI message) and deleting any other passkey requires confirmation; all displayed dates use DD.MM.YYYY; invite-code entry/Onboarding and install prompt are reachable by tapping from home; reachability audit of all finished Epic 0 stories documented and gaps fixed; AGENTS.md Definition of Done includes reachability check; full browser flow at phone size with virtual passkey (first admin -> invite -> second user accepts/signs in) tested with screenshots.



**Done notes:** Reopened E0-S6 while admin management was unreachable. Fixed Me tab: Admin entry shown only when `user.role === 'ADMIN'` (server still returns 403 for members; verified in real browser with member session); Admin screen reachable at `/admin` with Back, Create/Copy/Share (Web Share or clipboard fallback)/Revoke invites, member list with roles/disable/enable/delete confirmation/recovery links. Added SPA serving (`PageController` + `SpaPageService`) for `/admin`, `/admin/users`, `/device-check`, `/settings/device-check`, `/install-guide`, and content negotiation on `GET /invite/{token}` and `GET /recover/{token}` (browser `Accept: text/html` gets `index.html`; fetch gets JSON). Wired previously unreachable install-prompt helper in Me (`Install app` when available), and invite-code entry (`I have an invite code` on AuthScreen -> Onboarding with Back to sign in). Bottom nav aligned with equal-height items on one baseline, centred scan button (3rd of 5 columns, raised by transform only) and safe-area padding. Passkeys: sole passkey Delete disabled with hint, server still 409 `LAST_PASSKEY` mapped to clear message, confirmation before deleting other passkeys. Dates centralized in `formatDate` as DD.MM.YYYY (PasskeyList, AdminUsers) and admin invite/user dates displayed. Added reachability check to AGENTS.md Definition of Done. Reachability audit (finished E0 stories): AdminUsers screen (unreachable from Me), Onboarding invite-code entry from signed-out home, install prompt UI, deep-link routes returning 404, invite/recovery link browser navigation returning JSON, all fixed; `Scanner.tsx` remains intentionally unreachable until E0-S10 completes/E1-S4 scanner screen (S10 still `[~]`, real iPhone checks open). Verified: frontend `npm run format:check && npm run lint && npm run build && npm test` — 22 files / 254 tests passed, lint 0 errors (2 warnings in Scanner.tsx); backend `docker compose --profile test run --build --rm --name scratch-e0s13-test test ./mvnw -B test` — 123 tests, 0 failures (including `SpaPageControllerTest` 6 and invite/recovery SPA serving tests); `spotless:check`/apply passed; `scripts/check-docs.py` passed; real headless Chromium at 390x844 with CDP virtual passkey authenticator: first admin setup -> Admin me/invite create/copy/share -> second user install guide/skip/welcome/accept passkey -> signed in as Bob (no Admin entry; `/api/admin/users` 403) -> logout/login with passkey -> invite-code entry from home -> admin page shows Bob MEMBER and Used invite with dates -> invite revoke; screenshots in `/tmp/opencode/e0s13-browser-shots/` (01..13).
### Epic 1 — Core catalogue, scanning and collection (M1)

**Goal:** Usable for friends: log in, scan, choose or create edition with photo, own EANs, my collection, catalogue browse.

#### E1-S1 — Catalogue schema and creation APIs (brands, flavours, editions, EANs) — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S4/E0-S5/E0-S7  

**Goal:** Create the catalogue data model (brands, flavours, editions, EANs) with normalized names, source tracking, and creation APIs so users can build the shared catalogue.

**Design:**
- Migration V4 creates tables: `brands`, `flavours`, `editions`, `eans` per data model spec; include `merged_into_id` and `deleted_at` fields now to avoid rebuild in E3 (document decision).
- Normalized names: lowercase, trim whitespace, remove punctuation for duplicate detection; exact normalized duplicates rejected with 409 CONFLICT; similar names allowed (no fuzzy matching yet).
- Source tracking: `OURS` or `OPEN_FOOD_FACTS`; `created_by` FK to users for attribution.
- EANs: unique code PK; maps to exactly one target (flavour_id OR edition_id, CHECK constraint); conflict returns existing target instead of error.
- Endpoints: `GET /api/catalog/brands`, `POST /api/catalog/brands`, `GET /api/catalog/flavours/{id}`, `POST /api/catalog/flavours`, `GET /api/catalog/editions/{id}`, `POST /api/catalog/editions`, `GET /api/eans/{code}`, `POST /api/eans`.
- All members can create (no admin-only restriction); DTOs for request/response; validation for required fields.

**Areas and files:** Migration V4 SQL, `src/main/java/ch/sprudello/scanister/catalog/` (controllers, services, repositories), `frontend/src/api/client.ts` (catalogue API functions), focused tests, docs.

**Shared contracts:** Catalogue endpoints (`/api/catalog/*`, `/api/eans/*`); normalized name algorithm; source enum OURS/OPEN_FOOD_FACTS; EAN target constraint.

**Acceptance criteria:** Migration V4 creates all catalogue tables with correct fields and constraints; normalized names computed on create (lowercase, trim, remove punctuation); exact duplicates rejected 409; similar names allowed; source tracking works; created_by attribution stored; EAN lookup returns existing target on conflict; all endpoints work for any member; DTOs validate required fields; tests cover validation/duplicates/EAN targets/permissions/attribution.

**Edge cases:** Empty name rejected; very long name truncated or rejected with clear error; EAN code format validated (13 digits); flavour created under non-existent brand fails; edition created under non-existent flavour fails.

**Tests:** Temp SQLite file per test context; test normalized duplicate detection; test EAN conflict returns existing target; test permissions (any member can create); test attribution stored correctly.

**Docs:** docs/features.md catalogue section, docs/architecture.md data model and API sections.

**Parallel notes:** Depends on E0-S4 database, E0-S5 auth, E0-S7 shell; first Epic 1 story.

#### E1-S2 — Photo storage, validation and authenticated delivery — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S1  

**Goal:** Implement secure photo upload with strict validation (JPEG only, size limits, dimension checks, no location metadata) and authenticated delivery so photos are private to logged-in users.

**Design:**
- Migration V5 creates `photos` table per data model spec (id, edition_id, user_id, find_id nullable, file_key random UUID name, preview_key, bytes, preview_bytes, width, height, is_title, created_at, deleted_at).
- Files stored under `DATA_DIR/photos` with random UUID filenames; never trust client filename or Content-Type header.
- `POST /api/photos` multipart upload: validate JPEG magic bytes (FFD8FF), full size ≤300KB, preview ≤30KB, dimensions 64–2048px both axes, decode with ImageIO to verify integrity, reject EXIF/XMP/GPS/location metadata (including APP segments).
- `GET /api/photos/{id}` and `GET /api/photos/{id}/preview` require session cookie; private cache headers (`Cache-Control: private`); no static file serving; path safety (prevent directory traversal).
- Tests cover crafted GPS/oversized/fake/corrupt images, auth 401 for unauthenticated requests, temp data dir for isolation.

**Areas and files:** Migration V5 SQL, `src/main/java/ch/sprudello/scanister/photos/` (controller, service, repository), `frontend/src/api/client.ts` (photo upload function), focused tests, docs.

**Shared contracts:** Photo endpoints (`POST /api/photos`, `GET /api/photos/{id}`, `GET /api/photos/{id}/preview`); JPEG magic bytes validation; size/dimension limits; metadata rejection logic.

**Acceptance criteria:** Migration V5 creates photos table; files stored with random UUID names under DATA_DIR/photos; JPEG magic bytes validated (FFD8FF); full ≤300KB and preview ≤30KB enforced; dimensions 64–2048px checked; ImageIO decode verifies integrity; EXIF/XMP/GPS/location metadata rejected; client filename/Content-Type never trusted; GET endpoints require session; private cache headers set; no static serving; path safety prevents directory traversal; tests cover crafted GPS/oversized/fake/corrupt images and auth 401.

**Edge cases:** PNG or GIF upload rejected (not JPEG); image with EXIF GPS data rejected; oversized image rejected with clear error; corrupt image fails ImageIO decode; unauthenticated GET returns 401; path traversal attempt blocked.

**Tests:** Temp data dir per test context; craft test images with GPS metadata, oversized dimensions, fake JPEG headers, corrupt data; mock session for authenticated tests; no real filesystem pollution.

**Docs:** docs/features.md photos section, ADR-008 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S1 catalogue; can run in parallel with E1-S3 after E1-S1 completes.

#### E1-S3 — Client photo capture, compression and preview — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S7 (parallel with E1-S2)  

**Goal:** Implement client-side photo capture with canvas resize and JPEG compression to ensure photos meet server limits (≤300KB full, ≤30KB preview, 64–2048px dimensions) before upload.

**Design:**
- Frontend photos module/component: file input with `accept=image/* capture=environment` for camera access on mobile.
- Decode via `createImageBitmap`, canvas resize longest edge to 1024px (maintain aspect ratio), adaptive JPEG quality aiming ~100KB and always ≤300KB (loop decreasing quality until size target met).
- Preview: resize to 200px longest edge, JPEG quality targeting ≤30KB.
- Re-encode strips EXIF/GPS metadata automatically (canvas does not preserve metadata).
- Object URLs revoked after upload to prevent memory leaks.
- Loading states during capture/resize/compress; error states for invalid images or compression failures.
- UI preview with retake button before confirming upload.
- Unit tests mock canvas/bitmap APIs, test size fallback logic (quality decrease loop), verify metadata stripping.

**Areas and files:** `frontend/src/photos/CapturePhoto.tsx`, `frontend/src/photos/compressImage.ts`, `frontend/src/photos/usePhotoCapture.ts`, focused tests, docs.

**Shared contracts:** Photo capture component API; compression function signature; size targets (300KB full, 30KB preview); dimension limits (64–2048px).

**Acceptance criteria:** File input accepts image/* with capture=environment; createImageBitmap decodes successfully; canvas resize maintains aspect ratio and targets longest edge 1024px; adaptive JPEG quality loop aims ~100KB and always ≤300KB; preview resized to 200px and ≤30KB; re-encode strips EXIF/GPS; object URLs revoked after upload; loading/error states implemented; UI preview with retake button works; unit tests mock canvas/bitmap and test size fallback.

**Edge cases:** Image already smaller than limits (no resize needed); image too small (<64px) shows error; compression fails after max quality decrease attempts shows error; camera permission denied shows clear message; user cancels capture returns to previous state.

**Tests:** Mock `createImageBitmap`, canvas `toBlob`, and `File` API; test quality decrease loop with various input sizes; verify metadata stripped by checking output has no EXIF; test object URL revocation.

**Docs:** docs/features.md photos section, docs/design.md UI patterns.

**Parallel notes:** Depends on E0-S7 shell; can run in parallel with E1-S2 after E0-S7 completes.

#### E1-S4 — Scanner screen and manual EAN entry — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S10/E1-S1  

**Goal:** Build the full-screen scanner route using the scanner module from E0-S10, with manual EAN-8/EAN-13 entry fallback and search link for users who cannot scan.

**Design:**
- Full-screen scan route (`/scan`) using scanner module from E0-S10; torch toggle only when supported (check `track.getCapabilities().torch`).
- Manual EAN-8/EAN-13 entry: text input with validation (digits only, correct length); submit button triggers EAN lookup.
- Search fallback link to catalogue search for users who prefer browsing or cannot scan.
- Permission denied/no camera/error states show clear messages with retry button.
- Stop camera on leave/background (`visibilitychange` event) to save battery and privacy.
- One-hand UI: primary actions at bottom (thumb reach), big tap targets ≥44px.
- Tests mock `getUserMedia`, BarcodeDetector, and manual entry validation.

**Areas and files:** `frontend/src/scanner/ScanScreen.tsx`, `frontend/src/scanner/ManualEntry.tsx`, focused tests, docs.

**Shared contracts:** Scan route path `/scan`; manual EAN validation rules (EAN-8: 8 digits, EAN-13: 13 digits); torch toggle visibility logic.

**Acceptance criteria:** Full-screen scan route uses scanner module; torch toggle appears only when supported; manual EAN-8/EAN-13 entry validates digits and length; search fallback link works; permission denied/no camera/error states show clear messages with retry; camera stops on leave/background; one-hand UI with bottom actions and ≥44px targets; tests mock getUserMedia/detector/entry.

**Edge cases:** Camera permission denied shows retry button; EAN entry with wrong length shows error; EAN entry with non-digits rejected; scanner finds multiple barcodes (pick first or show picker); user switches app to background (camera stops).

**Tests:** Mock `getUserMedia` and BarcodeDetector API; test manual entry validation with valid/invalid EANs; test camera stop on visibilitychange; no real camera in automated tests.

**Docs:** docs/features.md scanning section, docs/design.md mobile-first rules.

**Parallel notes:** Depends on E0-S10 scanner module and E1-S1 catalogue; can run after both complete.

#### E1-S5 — EAN lookup, Open Food Facts and source attribution — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S1/E1-S4  

**Goal:** Implement local EAN lookup first, then Open Food Facts v3 API direct from phone with rate limiting, caching, and source attribution so users can quickly identify products.

**Design:**
- Local EAN lookup first: `GET /api/eans/{code}` checks database; if found, return flavour or edition immediately.
- If unknown, fetch OFF v3 direct from phone: `https://world.openfoodfacts.org/api/v3/product/{ean}.json?fields=...` with query params `app_name=Scanister&app_version=...&app_uuid=<random install uuid>`.
- No typing search; client-side rate limiter ≤15 product requests/min/IP (queue/drop with message); cache responses locally (IndexedDB or localStorage, TTL e.g., 7 days).
- Handle 404/429/5xx/offline gracefully: show error message, allow manual entry fallback.
- Prefill brand/flavour from OFF product name/brands fields; user confirms or creates new entries.
- Persist scanned EAN mapping (flavour or edition) with source OURS or OPEN_FOOD_FACTS.
- Source badge shown in UI (OURS vs OPEN_FOOD_FACTS); ODbL/CC BY-SA attribution page/About section; remote OFF image hotlink only with attribution, never stored locally.
- If OFF doesn't know EAN, user enters brand/flavour manually and EAN saved with source OURS; second EAN of existing flavour allowed.
- App fully works when OFF down (local catalogue + manual entry).
- Tests mock fetch, rate limiter, source tracking, fallback behavior; verify no server OFF calls.

**Areas and files:** `frontend/src/scanner/EanLookup.ts`, `frontend/src/offline/eanCache.ts`, `frontend/src/lib/rateLimiter.ts`, `frontend/src/app/About.tsx` (attribution), focused tests, docs.

**Shared contracts:** OFF API endpoint and query params; rate limit 15 req/min/IP; cache TTL; source enum OURS/OPEN_FOOD_FACTS; attribution text.

**Acceptance criteria:** Local EAN lookup checked first; OFF v3 fetched directly from phone with app_name/app_version/app_uuid params; no typing search; client-side rate limiter ≤15 req/min/IP with queue/drop message; responses cached locally with TTL; 404/429/5xx/offline handled gracefully; brand/flavour prefilled from OFF product name/brands; user confirms/creates entries; EAN mapping persisted with source; source badge shown in UI; ODbL/CC BY-SA attribution page present; remote OFF image hotlinked with attribution never stored; manual entry works when OFF unknown; second EAN of existing flavour allowed; app works when OFF down; tests mock fetch/rate limiter/source/fallback and verify no server OFF calls.

**Edge cases:** OFF returns 404 (product not found); OFF returns 429 (rate limited, show message and wait); OFF returns 5xx (server error, fallback to manual); offline (show cached data if available, else manual entry); rate limit exceeded (queue or drop with message); cache expired (refetch).

**Tests:** Mock `fetch` for OFF API; test rate limiter with rapid requests; test cache TTL expiration; test source tracking (OURS vs OPEN_FOOD_FACTS); test fallback to manual entry; verify no server-side OFF calls in backend tests.

**Docs:** docs/features.md scanning and Open Food Facts sections, ADR-006 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S1 catalogue and E1-S4 scanner screen; can run after both complete.

#### E1-S6 — Known editions, placeholders and edition creation with existing-editions-first — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S1/E1-S5  

**Goal:** Show all known editions of a flavour first (with photos), allow creating stub editions without owning them, and prevent exact duplicates when users add new editions.

**Design:**
- Create edition without owning (stub) from scan or manual entry; grey placeholder card with can outline until first find.
- Show all known editions of flavour with photos first (existing-editions-first UI); user taps "Yours" or "Add new" with photo/name.
- Exact duplicate detection: normalized name match within same flavour prevents creation and redirects to existing edition.
- API/UI: `POST /api/catalog/editions` checks for exact normalized duplicate before creating; returns 409 CONFLICT with existing edition ID if duplicate found.
- Placeholder card UI: grey background, can outline icon, "Not yet found by anyone" text until first find.

**Areas and files:** `src/main/java/ch/sprudello/scanister/catalog/EditionService.java` (duplicate check), `frontend/src/catalog/EditionList.tsx`, `frontend/src/catalog/PlaceholderCard.tsx`, focused tests, docs.

**Shared contracts:** Edition creation endpoint with duplicate check; placeholder card component; normalized name comparison logic.

**Acceptance criteria:** Stub editions can be created without owning; grey placeholder card with can outline shown until first find; all known editions of flavour shown with photos first; user can tap "Yours" or "Add new"; exact duplicate redirects/prevented with 409 CONFLICT and existing edition ID; API/UI works for any member; tests cover duplicate detection and placeholder rendering.

**Edge cases:** User tries to create exact duplicate (redirected to existing); user creates similar but not exact name (allowed); placeholder card shown for editions with no finds; edition list sorted by photo availability or alphabetical.

**Tests:** Test normalized duplicate detection (exact match rejected, similar allowed); test placeholder card renders correctly; test edition list shows known editions first.

**Docs:** docs/features.md editions section, docs/design.md placeholder card design.

**Parallel notes:** Depends on E1-S1 catalogue and E1-S5 EAN lookup; can run after both complete.

#### E1-S7 — Finds, discoverer, title photo, place and edition page — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S1/E1-S2/E1-S3/E1-S4/E1-S6  

**Goal:** Implement finds (users claiming ownership of editions), discoverer logic (earliest effective find with photo), title photo selection, optional place tracking, and the edition detail page showing all information.

**Design:**
- Migration adds `finds` table link to photos; `POST /api/finds` requires edition_id + photo_id + optional place_text (≤100 chars) + place_country (ISO 3166-1 alpha-2 from fixed list) + client_found_at.
- Effective time calculation in E2-S4; initial use server received time if no client_found_at provided.
- One active find per user/edition (UNIQUE constraint on edition_id + user_id for active finds; note former member/cluster handling).
- Discoverer = earliest effective find with photo; title photo = discoverer's first photo.
- Others add own find/photo to same edition; edition DTO/page shows title photo or placeholder, discoverer name, owners list, places visited, whether "I have it", source attribution.
- Non-owners see everything (public within group); `GET /api/collections/me` for own collection (E1-S9).
- Place optional: free text + country code; no GPS.

**Areas and files:** Migration for finds/photos link, `src/main/java/ch/sprudello/scanister/collection/FindService.java`, `FindController.java`, `frontend/src/collection/EditionPage.tsx`, `frontend/src/collection/FindForm.tsx`, focused tests, docs.

**Shared contracts:** Find endpoints (`POST /api/finds`, `GET /api/collections/me`); discoverer logic; title photo selection; place_text/place_country validation.

**Acceptance criteria:** Migration links finds to photos; POST /api/finds requires edition + photo + optional place; one active find per user/edition enforced; discoverer = earliest effective find with photo; title photo = discoverer's first photo; others can add own find/photo; edition page shows title photo or placeholder, discoverer, owners, places, "I have it" status, source; non-owners see everything; place_text ≤100 chars; place_country ISO 3166-1 alpha-2 validated; tests cover discoverer/title/places/validation/duplicate find/non-owner view.

**Edge cases:** User tries to create second find for same edition (rejected or updates existing); place_text too long rejected; invalid country code rejected; edition with no finds shows placeholder; former member's finds kept as "Former member".

**Tests:** Temp SQLite file per test context; test discoverer logic with multiple finds at different times; test title photo selection; test place validation; test duplicate find rejection; test non-owner view.

**Docs:** docs/features.md editions and finds sections, ADR-014 if needed, docs/architecture.md data model section.

**Parallel notes:** Depends on E1-S1/S2/S3/S4/S6; central Epic 1 story connecting catalogue, photos, and collection.

#### E1-S8 — Catalogue browse with progress and edition pages — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S6/E1-S7  

**Goal:** Build the catalogue browse UI (brand list → flavour list → edition list) with progress indicators showing "34 of 52" owned editions, grey placeholders for unowned editions, and edition detail pages.

**Design:**
- UI navigation: brand list → flavour list → edition list; progress "34 of 52" = my owned distinct editions of known editions (brand aggregates unique editions across flavours).
- Grey placeholder cards for editions not yet found by anyone or not owned by current user.
- Edition page route (`/editions/{id}`) with all details: title photo or placeholder, discoverer, owners list, places visited, source attribution, "I have it" status, add find button.
- Empty/loading/error states for each level; pagination or infinite scroll if catalogue grows large.
- Tests verify counts update after find is created.

**Areas and files:** `frontend/src/catalog/BrandList.tsx`, `frontend/src/catalog/FlavourList.tsx`, `frontend/src/catalog/EditionList.tsx`, `frontend/src/collection/EditionPage.tsx`, focused tests, docs.

**Shared contracts:** Catalogue navigation routes; progress calculation logic; edition page route `/editions/{id}`.

**Acceptance criteria:** Brand list → flavour list → edition list navigation works; progress "34 of 52" shows owned distinct editions (brand aggregates unique editions across flavours); grey placeholders shown for unowned editions; edition page route shows all details (title photo, discoverer, owners, places, source, "I have it", add find button); empty/loading/error states implemented; tests verify counts update after find.

**Edge cases:** Brand with no flavours shows empty state; flavour with no editions shows empty state; edition with no finds shows placeholder; progress count updates immediately after find creation.

**Tests:** Test navigation between levels; test progress calculation with various owned/unowned combinations; test edition page renders all details; test counts update after find.

**Docs:** docs/features.md catalogue browse section, docs/design.md navigation patterns.

**Parallel notes:** Depends on E1-S6 known editions and E1-S7 finds; can run after both complete.

#### E1-S9 — My collection view — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S7  

**Goal:** Build the "My collection" route showing a grid of editions the user owns, with preview images, brand/flavour/edition names, found date, and place; tap to navigate to edition page.

**Design:**
- My collection route (`/collection` or `/me/collection`) with grid layout; each card shows preview image, brand/flavour/edition name, found date, place (if provided).
- Tap card navigates to edition page (`/editions/{id}`).
- Empty state when user owns no editions ("Scan your first can to start your collection").
- API: `GET /api/collections/me` returns list of user's finds with edition details.
- Loading/error states; pagination or infinite scroll if collection grows large.

**Areas and files:** `frontend/src/collection/MyCollection.tsx`, `frontend/src/api/client.ts` (fetchCollectionsMe function), focused tests, docs.

**Shared contracts:** Collection route path; API endpoint `GET /api/collections/me`; card component props.

**Acceptance criteria:** My collection route shows grid of owned editions; each card shows preview, brand/flavour/edition name, found date, place; tap navigates to edition page; empty state shown when no editions owned; API GET /api/collections/me works; loading/error states implemented; tests verify rendering and navigation.

**Edge cases:** User owns many editions (pagination/infinite scroll); edition deleted after find (show "Edition removed" or hide); place not provided (hide place field); preview image fails to load (show placeholder).

**Tests:** Mock API response; test grid rendering with various data; test navigation to edition page; test empty state.

**Docs:** docs/features.md collection section, docs/design.md grid layout.

**Parallel notes:** Depends on E1-S7 finds; can run after E1-S7 completes.

#### E1-S10 — Backup and restore command with tested restore — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S2/E1-S7/E0-S4  

**Goal:** Create a backup script that captures a consistent SQLite copy and photos directory, document the restore procedure, and verify restore works by comparing known DB row and photo hash.

**Design:**
- `scripts/backup.sh` creating one timestamped archive of consistent SQLite copy + photos (stop app or use SQLite backup API/VACUUM INTO; documented one command).
- Restore steps in docs/operations.md: stop app, replace DB file and photos directory, restart app.
- Verify restore into temp data dir/throwaway container and compare known DB row + photo hash; document validation procedure.
- No data loss: backup includes all tables and photos; restore is atomic (all or nothing).
- Backup excludes `.env` (document copy separately); archive format tar.gz or zip.

**Areas and files:** `scripts/backup.sh`, docs/operations.md (backup/restore section), test verification script or manual procedure, docs.

**Shared contracts:** Backup script path and usage; archive format; restore procedure steps.

**Acceptance criteria:** `scripts/backup.sh` creates timestamped archive of SQLite + photos; restore steps documented in docs/operations.md; restore verified into temp data dir/throwaway container with known DB row and photo hash comparison; no data loss (all tables and photos included); backup excludes `.env` (documented separately); validation procedure documented.

**Edge cases:** App running during backup (use SQLite backup API or stop app); disk full during backup (clear error message); restore to different host (path adjustments documented); corrupted backup archive (validation fails clearly).

**Tests:** Manual verification recorded in Done notes: create backup, restore into temp dir, compare known DB row and photo hash; no automated tests for shell script (manual procedure).

**Docs:** docs/operations.md backup/restore section, README.md quickstart mention.

**Parallel notes:** Depends on E1-S2 photos, E1-S7 finds, E0-S4 database; final Epic 1 story.

### Epic 2 — Offline-first (Milestone M2)

**Goal:** The app works without network: scans, photos and new entries wait on the phone and are sent later; nothing lost or sent twice; phone keeps catalogue copy and only asks for changes.

#### E2-S1 — Catalogue change log and snapshot/delta sync API — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S1, E1-S7  

**Goal:** Implement a server-side change log and delta sync API so the phone can keep a full catalogue copy and only request changes since its last cursor.

**Design:**
- Migration creates `sync_changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, entity_type BRAND|FLAVOUR|EDITION|EAN|FIND|USER, entity_id TEXT, changed_at TEXT)`; append on create/update/merge/delete/find/owner count/discoverer/place/EAN/user display changes.
- Decide whether owner-count/places changes create edition change entries so client search/edition data stays fresh (include them); include tombstones/merged aliases (deleted or merged editions get change entries with flags).
- `GET /api/sync/catalog?cursor=<cursor>` (cursor blank/absent = full snapshot) returns compact DTO: cursor, server time, current user id/role, users (id, display_name, active/former member), brands/flavours/editions (id, parent ids, names, normalized names, merged_into_id, deleted flag, canonical id, eans, owner_count, discoverer_id, discoverer_name snapshot, places list with place_text/country, source, source photo flags, pointers to photo preview IDs? include photoId/titlePhotoId), personal state needed offline (my find per edition with dates/place, wishlist ids, my achievements? maybe separate sync/me not needed; include my finds+wishlist in catalog sync response scoped to auth user, and note achievements can be fetched separately).
- Cursor monotonic and stable; no missed changes across transaction boundaries.
- No server search endpoint (search is client-side only per architecture.md).

**Areas and files:** Migration for `sync_changes`, `src/main/java/ch/sprudello/scanister/sync/SyncController.java`, `SyncService.java`, `SyncRepository.java`, `SyncDtos.java`, focused tests, docs.

**Shared contracts:** Sync endpoint `GET /api/sync/catalog?cursor=`; sync_changes table schema; DTO shape with cursor/server time/users/brands/flavours/editions/personal state; tombstone/merged alias flags.

**Acceptance criteria:** Migration creates sync_changes table; change entries appended on create/update/merge/delete/find/owner count/discoverer/place/EAN/user display changes; owner-count/places changes included so client data stays fresh; tombstones/merged aliases included; GET /api/sync/catalog?cursor= returns full snapshot when cursor absent, incremental changes when cursor provided; DTO includes all required fields (cursor, server time, user id/role, users, brands/flavours/editions with parent ids/names/normalized names/merged_into_id/deleted flag/canonical id/eans/owner_count/discoverer info/places/source/photo flags, personal state: my finds+wishlist); cursor monotonic and stable; tests cover full snapshot then incremental changes, no missed changes across transaction, merge/delete/restore, EAN change, find owner count/place change, user display change, auth, payload bounded.

**Edge cases:** Cursor older than oldest retained change (force full snapshot); concurrent writes during sync (transactional consistency); empty catalogue (valid empty snapshot); large catalogue (payload size bounded, pagination if needed).

**Tests:** Temp SQLite file per test context; fake clock for changed_at; test full snapshot vs incremental; test no missed changes across transaction boundaries; test merge/delete/restore/EAN/find/user changes all create entries; test auth required; test payload size bounded.

**Docs:** docs/features.md offline and sync section, ADR-005 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S1 catalogue and E1-S7 finds; first Epic 2 story.

#### E2-S2 — Client catalogue store and sync lifecycle — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E0-S8, E2-S1  

**Goal:** Build the IndexedDB client catalogue store with initial snapshot + delta sync applied atomically, local EAN lookup, searchable text/places, and sync triggers on app open/online/visible/after mutation/manual pull-to-refresh only (never polling/websocket/Background Sync).

**Design:**
- IndexedDB (plain wrapper or Dexie; state choice in story) stores normalized brands/flavours/editions/eans/users/my collection/wishlist plus meta cursor/schema.
- Initial snapshot + delta applied atomically; local EAN lookup uses stored eans table.
- Local searchable text/places included for client-side search (E5-S1).
- Sync triggers: app open (authenticated), online event, visibilitychange to visible, after successful mutation, manual pull-to-refresh only; never setInterval/polling/websocket/Background Sync.
- Sync status UI (last synced, offline, syncing, error retry); optimistic local overlay for pending outbox items.
- Tests fake-indexeddb: snapshot, delta apply idempotent, cursor persisted, tombstone/merge resolution, offline queue overlay, no polling timers.

**Areas and files:** `frontend/src/offline/CatalogueStore.ts`, `frontend/src/offline/SyncManager.ts`, `frontend/src/offline/schema.ts`, `frontend/src/app/SyncStatus.tsx`, focused tests, docs.

**Shared contracts:** IndexedDB schema (object stores for brands/flavours/editions/eans/users/collection/wishlist/meta); sync trigger events; optimistic overlay logic.

**Acceptance criteria:** IndexedDB store created with all required object stores; initial snapshot + delta applied atomically; local EAN lookup works; searchable text/places stored; sync triggers on app open (authenticated), online event, visibilitychange to visible, after successful mutation, manual pull-to-refresh only; no setInterval/polling/websocket/Background Sync; sync status UI shows last synced/offline/syncing/error retry; optimistic local overlay for pending outbox items; tests fake-indexeddb verify snapshot, delta apply idempotent, cursor persisted, tombstone/merge resolution, offline queue overlay, no polling timers.

**Edge cases:** IndexedDB unavailable (fallback to memory-only with warning); sync fails mid-transaction (rollback to previous cursor); cursor reset (force full snapshot); large catalogue (memory bounded, lazy load if needed).

**Tests:** fake-indexeddb for all tests; test snapshot apply, delta idempotent, cursor persistence, tombstone/merge resolution, offline overlay; verify no setInterval/polling timers via spy.

**Docs:** docs/features.md offline and sync section, ADR-005 if needed.

**Parallel notes:** Depends on E0-S8 PWA and E2-S1 sync API; can run after both complete.

#### E2-S3 — Offline outbox, photo queue and idempotent mutation sync — `[ ]` todo

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S2, E1-S3, E1-S7, E2-S2  

**Goal:** Implement an IndexedDB outbox with client UUID per mutation, ordered queue records for offline actions (CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION/ATTACH_EAN/CREATE_FIND with compressed JPEG + preview blobs), statuses pending/sending/failed, and idempotent `POST /api/sync/mutations` server endpoint that ensures exactly-once processing.

**Design:**
- IndexedDB outbox: client UUID per mutation, ordered queue records for CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION/ATTACH_EAN/CREATE_FIND (with compressed JPEG + preview blobs, edition/local temp ids, scan time, optional place), statuses pending/sending/failed, error.
- `POST /api/sync/mutations` server accepts one mutation (or batch with per-item results; choose single or small batch with multipart JSON+blobs; define exact contract) with `client_mutation_id` unique per user.
- Server table `client_mutations(user_id, client_mutation_id, result_json, created_at)` stores result; replay returns same result without duplicate effect (exactly once); transactional per mutation.
- Temp local IDs mapped to server IDs in response and client reconciles/replaces local records.
- Retry only network/5xx/408/429 with bounded exponential backoff+jitter, never validation 4xx; photo blobs removed from outbox only after ack.
- Pending/waiting UI (badge/outbox screen) lists item name/type/scan time/error with retry.
- Sync only app open/online/visible/after mutation/manual (no background sync).

**Areas and files:** Migration for `client_mutations`, `src/main/java/ch/sprudello/scanister/sync/MutationController.java`, `MutationService.java`, `frontend/src/offline/Outbox.ts`, `frontend/src/app/OutboxScreen.tsx`, focused tests, docs.

**Shared contracts:** Outbox schema (mutation_id, type, payload, blobs, status, error); `POST /api/sync/mutations` endpoint with client_mutation_id; client_mutations table; retry policy (network/5xx/408/429 only).

**Acceptance criteria:** Migration creates client_mutations table; IndexedDB outbox stores mutations with client UUID/type/payload/blobs/status/error; POST /api/sync/mutations accepts mutation(s) with client_mutation_id unique per user; server stores result in client_mutations; replay returns same result without duplicate effect (exactly once); transactional per mutation; temp local IDs mapped to server IDs in response and client reconciles; retry only network/5xx/408/429 with bounded exponential backoff+jitter, never validation 4xx; photo blobs removed from outbox only after ack; pending/waiting UI shows item name/type/scan time/error with retry; sync only app open/online/visible/after mutation/manual; tests cover duplicate replay, offline create find+photo then sync, offline new edition/EAN, partial failure/photo error, temp ID reconciliation, ordering, no double find/photo, blob cleanup, no background sync.

**Edge cases:** Mutation fails validation (4xx, no retry); network timeout (retry with backoff); photo upload fails but mutation succeeds (mark photo failed, keep mutation acked); outbox grows large (bounded queue size or pagination); client_mutation_id collision (UUID ensures uniqueness).

**Tests:** Temp SQLite file per test context; fake-indexeddb for outbox; mock fetch for network errors; test duplicate replay returns same result; test offline create find+photo then sync succeeds; test temp ID reconciliation; test retry policy (network/5xx retry, 4xx no retry); test blob cleanup after ack; verify no background sync timers.

**Docs:** docs/features.md offline and sync section, ADR-005 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E1-S2 photos, E1-S3 client capture, E1-S7 finds, E2-S2 catalogue store; central offline story.

#### E2-S4 — Effective scan time and clock-skew protection — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S7, E2-S3  

**Goal:** Implement server-side effective scan time calculation that clamps client_found_at against received_at to protect against wrong phone clocks, ensuring discoverer/title photo selection is accurate.

**Design:**
- Server stores client_found_at + received_at; computes `effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS days, received_at)` (future phone clock -> received_at; older than max backdate -> lower bound).
- Applies on direct and outbox finds.
- Discoverer/title photo selection uses effective_found_at, tie-break received_at then id.
- UI shows scan time for pending and found date based on effective time.
- Tests fake Clock with future/past/exact/boundary/tie, env days config, discoverer with offline scan older/newer, merge recomputation.

**Areas and files:** `src/main/java/ch/sprudello/scanister/collection/EffectiveTimeCalculator.java`, update FindService to compute effective_found_at, focused tests, docs.

**Shared contracts:** Effective time formula; SCAN_MAX_BACKDATE_DAYS env var; discoverer/title selection logic using effective_found_at.

**Acceptance criteria:** Server stores client_found_at + received_at; effective_found_at computed as clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS days, received_at); future phone clock clamped to received_at; older than max backdate clamped to lower bound; applies on direct and outbox finds; discoverer/title photo selection uses effective_found_at with tie-break received_at then id; UI shows scan time for pending and found date based on effective time; tests fake Clock verify future/past/exact/boundary/tie, env days config, discoverer with offline scan older/newer, merge recomputation.

**Edge cases:** Client clock exactly at boundary (inclusive); client clock in future by seconds/minutes/hours/days; client clock in past beyond max backdate; two finds at same effective time (tie-break received_at then id); merge changes discoverer (recompute across cluster).

**Tests:** Fake Clock injection; test future clock clamped to received_at; test past clock clamped to lower bound; test exact boundary inclusive; test tie-break logic; test discoverer selection with offline scans; test merge recomputation.

**Docs:** docs/features.md offline and sync section (formula already documented), ADR-005 if needed.

**Parallel notes:** Depends on E1-S7 finds and E2-S3 outbox; can run after both complete.

#### E2-S5 — Offline unknown scans and pending scan resolution — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E2-S2, E2-S3, E2-S4  

**Goal:** Save offline scans whose EAN is not in local catalogue (and OFF unavailable) as pending scans in IndexedDB without loss, show them in a pending scans screen, and allow users to resolve them later when online.

**Design:**
- Offline scan whose EAN is not in local catalogue (and OFF unavailable) is saved as a pending scan (EAN, scanned_at, optional local brand/flavour/edition/find draft) in IndexedDB outbox/local pending scans without loss.
- Pending scans screen shows them; user can resolve later: when online sync first then local lookup then OFF lookup, show candidate flavour/edition, continue to choose/create edition and find.
- Automatic resolution does not silently create junk (user confirms) unless user already entered brand/flavour offline.
- Pending scans persist across app restarts.

**Areas and files:** `frontend/src/offline/PendingScans.ts`, `frontend/src/app/PendingScansScreen.tsx`, update outbox to include pending scan type, focused tests, docs.

**Shared contracts:** Pending scan schema (ean, scanned_at, optional brand/flavour/edition/find draft); resolution flow (sync → local lookup → OFF lookup → user confirms).

**Acceptance criteria:** Offline unknown scan saved as pending scan in IndexedDB with EAN/scanned_at/optional draft; survives app reload; pending scans screen shows them; resolution flow when online: sync first, then local lookup, then OFF lookup, show candidate flavour/edition, user chooses/creates edition and find; automatic resolution does not silently create junk (user confirms) unless user already entered brand/flavour offline; pending scans persist across app restarts; tests verify offline unknown scan saved, survives reload, resolves online, no duplicate, clear after handled.

**Edge cases:** User scans same unknown EAN twice offline (deduplicate or show both); user enters brand/flavour offline then resolves (auto-create allowed); OFF still unavailable when resolving (show error, keep pending); user deletes pending scan (confirm before delete).

**Tests:** fake-indexeddb for persistence; test offline unknown scan saved; test survives reload; test resolution flow with mocked sync/OFF; test no duplicate on re-scan; test clear after handled.

**Docs:** docs/features.md offline and sync section, docs/design.md pending scans UI.

**Parallel notes:** Depends on E2-S2 catalogue store, E2-S3 outbox, E2-S4 effective time; can run after all three complete.

#### E2-S6 — Service worker offline assets and private-data hardening — `[ ]` todo

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S8, E0-S10, E2-S2  

**Goal:** Harden the service worker to precache app shell, scanner chunk and local zxing wasm (so scanner works offline after install/update), icons/offline page, with versioned cache name and update/revalidation, strict bypass of `/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET, Range requests, and never cache API/photo responses.

**Design:**
- Service worker precaches app shell, scanner chunk and local zxing wasm (so scanner works offline after install/update), icons/offline page.
- Versioned cache name and update/revalidation; old caches cleaned up on SW update.
- Strict bypass of `/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET, Range requests; never caches API/photo responses (private data).
- Tests verify SW bypass/precache/version cleanup; verify offline scanner + no private data cached via automated SW test and device checklist item.

**Areas and files:** `frontend/public/service-worker.js` (update), focused tests, docs/operations.md, docs/device-testing.md.

**Shared contracts:** SW cache name versioning strategy; bypass list (`/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET, Range); precache asset list.

**Acceptance criteria:** SW precaches app shell, scanner chunk, local zxing wasm, icons/offline page; versioned cache name and update/revalidation implemented; old caches cleaned up on SW update; strict bypass of `/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET, Range requests; never caches API/photo responses; tests verify SW bypass/precache/version cleanup; offline scanner works verified via automated SW test and device checklist item; docs/operations.md and docs/device-testing.md updated.

**Edge cases:** SW update fails (keep old cache); precache quota exceeded (show warning, skip non-critical assets); scanner chunk not yet cached (lazy load on first scan); private data accidentally cached (test catches this).

**Tests:** Mock service worker registration; test bypass list with various request types; verify precache includes shell/scanner/wasm/icons/offline; test version cleanup removes old caches; test no API/photo responses cached.

**Docs:** docs/operations.md deployment notes, docs/device-testing.md checklist item for offline scanner.

**Parallel notes:** Depends on E0-S8 PWA, E0-S10 scanner module, E2-S2 catalogue store; final Epic 2 story.

### Epic 3 — Editions, duplicates, corrections, merges and delete (Milestone M3)

**Goal:** Avoid duplicates, allow corrections with history and reversible merges, admin-only soft delete; any member may correct/merge/undo, admin-only delete.

#### E3-S1 — Duplicate warnings and similar-name detection — `[ ]` todo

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

#### E3-S2 — Typo corrections with visible revision history — `[ ]` todo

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

#### E3-S3 — Reversible edition merge — `[ ]` todo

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

**Edge cases:** Same user owns both source and target (counted once); source has no finds (merge still works); target already merged (reject); cross-flavour merge attempted (reject with clear error); merge during active sync (transactional consistency).

**Tests:** Temp SQLite file per test context; test merge preserves all data/finds/photos/EANs; test duplicate owner counted once; test discoverer/title update across cluster; test EAN canonical resolution; test disallow cycles/self/cross-flavour/deleted; test permissions (any member); test history.

**Docs:** docs/features.md editions section, ADR-010 if needed, docs/architecture.md API section.

**Parallel notes:** Depends on E3-S2 corrections and E2-S1 sync; central Epic 3 story.

#### E3-S4 — Undo merge and merge history — `[ ]` todo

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

#### E3-S5 — Admin-only soft delete and restore — `[ ]` todo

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

| Milestone | Scope | Exit checkpoint |
|---|---|---|
| M0 Foundation | Epic 0 (E0-S1 to E0-S11) | All stories done; tests/lint/check-docs pass; Done notes updated; real iPhone check for scanner/PWA installation. |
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