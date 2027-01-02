# Scanister — Implementation Plan

> **Single source of truth for progress.** When documents disagree, this file wins on *progress* and `AGENTS.md` wins on *how to work*. Update this file as part of every story.

## Status overview

Epic 0, Epic 1, Epic 3, Epic 4, Epic 5, Epic 6, Epic 7, Epic 8, Epic 9, Epic 10 and Epic 11 are complete (Epic 9 done 2027-01-02, not yet archived; Epic 11 feedback stories done before Epic 6; M7 real iPhone push verification and M8 Wrapped check completed in E9-S2); **Epic 2 is reopened** after the first real-iPhone offline test failed (offline screens still relied on API calls, see E2-S7 done); later stories below are `[ ]` todo unless marked otherwise.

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
| E2-S7 | Offline-first screens, pending UI and real offline browser E2E | `[x]` done |
| E3-S1 | Duplicate warnings and similar-name detection | `[x]` done |
| E3-S2 | Typo corrections with visible revision history | `[x]` done |
| E3-S3 | Reversible edition merge | `[x]` done |
| E3-S4 | Undo merge and merge history | `[x]` done |
| E3-S5 | Admin-only soft delete and restore | `[x]` done |
| E4-S1 | Rarity and points engine | `[x]` done |
| E4-S2 | Group ranking API | `[x]` done |
| E4-S3 | Points and leaderboard UI | `[x]` done |
| E5-S1 | On-device typo-tolerant search engine | `[x]` done |
| E5-S2 | Search screen with filters and sort | `[x]` done |
| E5-S3 | Wish list | `[x]` done |
| E5-S4 | Member collections and comparison | `[x]` done |
| E11-S1 | Robust multi-frame barcode scanner and scan confirmation | `[x]` done (before Epic 6) |
| E11-S2 | Create edition with photo saves find atomically | `[x]` done (before Epic 6) |
| E11-S3 | Standard edition type, flavour-scoped duplicates and migration | `[x]` done (before Epic 6) |
| E11-S4 | Searchable one-hand country picker | `[x]` done (before Epic 6) |
| E11-S5 | Known barcode edition choice, multiple editions per EAN and Add edition entry points | `[x]` done (before Epic 6) |
| E6-S1 | Achievement store, rule engine and evaluation | `[x]` done |
| E6-S2 | Achievements screen and badge UI | `[x]` done |
| E6-S3 | Achievement persistence across merges, undo, deletes and account deletion | `[x]` done |
| E7-S1 | Feed event log, emission and API | `[x]` done |
| E7-S2 | Feed screen | `[x]` done |
| E7-S3 | Web Push transport and subscription endpoints | `[x]` done |
| E7-S4 | Notification preferences and bundled push on mutations | `[x]` done |
| E7-S5 | Push settings UI | `[x]` done |
| E8-S1 | Yearly Wrapped computation and snapshots | `[x]` done |
| E8-S2 | Wrapped swipeable cards UI | `[x]` done |
| E9-S1 | Member account self-deletion and discovery preservation | `[x]` done |
| E9-S2 | Mobile, one-hand, accessibility and light-theme polish with real iPhone re-check | `[x]` done |
| E9-S3 | Admin wipe all data (keeping user data) with multi-step confirmation | `[x]` done |
| E10-S1 | Contribute missing products to Open Food Facts | `[x]` done |
| E12-S1 | Catalogue clarity: labelled counts, brand rows and flavour headings | `[x]` done |
| E12-S2 | Navigation and layout cleanup: Me, Points and Settings pages | `[x]` done |
| E12-S3 | Members can create invite links | `[x]` done |
| E12-S4 | Accept photos with metadata by sanitising on the server (iPhone upload fix) | `[x]` done |
| E12-S6 | Host security audit | `[x]` done |
| E12-S5 | Re-encode existing stored photos without metadata (clean-up) | `[ ]` todo |
| E12-S7 | Cap request body size on public endpoints | `[x]` done |
| E12-S8 | Security response headers and HSTS | `[ ]` todo |
| E12-S9 | Resolve-and-recheck push endpoint host (SSRF) | `[ ]` todo |
| E12-S10 | Per-user photo storage budget and disk guard | `[ ]` todo |
| E12-S11 | Container hardening and log rotation in Compose | `[ ]` todo |
| E12-S12 | Upgrade web-push transitive libraries | `[ ]` todo |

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
- No server-side search, Open Food Facts calls, or photo resizing/compression — resizing stays on the phone; the server only sanitises every uploaded photo (decode, EXIF rotation, sRGB conversion, metadata-free re-encode; ADR-019).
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
| **App container (Spring Boot)** | Serve API + embedded React SPA + photos; SQLite database; sanitise uploads (content-based type, size, dimensions/pixel limit, decode, EXIF rotation, sRGB conversion, metadata-free re-encode; ADR-019); enforce permissions; compute rarity/points/achievements; generate feed events; send push notifications; serve `/health`. |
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
| **notification_preferences** | user_id PK FK users, discoveries INTEGER default 0, finds INTEGER default 0, achievements INTEGER default 0, ranking INTEGER default 0, last_notified_at TEXT nullable, last_notified_rowid INTEGER nullable | Opt-in off by default per category; last_notified_at drives cooldown, last_notified_rowid is the feed_events rowid watermark for pending events. |

### Achievements and feed

| Table | Key fields | Notes |
|---|---|---|
| **achievements** | code PK, name, description, icon, tier BRONZE\|SILVER\|GOLD, secret INTEGER, rule_type, rule_config JSON, active INTEGER, sort_order | 50 data-driven definitions (11 secret); rules are data not code. |
| **user_achievements** | user_id FK users, achievement_code FK achievements, earned_at, trigger_event_id nullable, PK (user_id, achievement_code) | Earned rows never revoked on merge/undo. |
| **feed_events** | id UUID PK, type DISCOVERY\|FIND\|ACHIEVEMENT\|FIRST_PLACE_TAKEOVER, actor_user_id NULL FK users, actor_name_snapshot, edition_id NULL FK editions, edition_name_snapshot, meta_json, created_at | Feed events with name snapshots for deleted entities. |
| **wrapped_snapshots** | user_id FK users ON DELETE CASCADE, year INTEGER, payload_json, created_at, PK (user_id, year) | Computed lazily on first request after year ends; immutable once created. |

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
| GET | `/api/wrapped/years` | List completed years available for caller (earliest find/achievement year through previous year, completed snapshot rows unioned; [] when no activity/snapshots). |
| GET | `/api/wrapped/{year}` | Get immutable Wrapped snapshot for a completed year (computed lazily on first request; current/future/invalid year 400). |

---

## 6. Epics & user stories

All remaining epics are planned below. Stories are implemented one at a time in milestone order; the next story is the first not-yet-done story whose dependencies are done.

### Epic 0 — Foundation

Completed (2026-12-30) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 1 — Core catalogue, scanning and collection (M1)

Completed (2026-12-30) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 2 — Offline-first (Milestone M2) — REOPENED after device feedback

Original stories and Done notes are in [`docs/implementation-archive.md`](docs/implementation-archive.md#epic-2--offline-first-milestone-m2). Reopened on 2026-12-30 because the first real-iPhone offline test failed: catalogue browse, edition pages and My collection call REST APIs directly, and online changes were not guaranteed to be in the local store before going offline. Closed by E2-S7 (2026-12-30): E2-S2, E2-S3, E2-S5 and E2-S6 are `[x]` done again after the real offline browser E2E passed; the screen/action offline audit is in `docs/features.md` → Offline screen behavior (E2-S7).

#### E2-S7 — Offline-first screens, pending UI and real offline browser E2E — `[x]` done

**Priority:** Must (blocker before any next story claiming offline support)  
**Size:** L  
**Dependencies:** E2-S2, E2-S3, E2-S5, E2-S6, E1-S7, E1-S8, E1-S9  

**Goal:** Make real screens use the phone's local catalogue/finds/outbox so the app works with the network off: catalogue browse, edition pages, My collection, local find creation with photos, known/unknown scans, pending state counts, clear "needs network" notices before input, and a real-browser production-build service-worker E2E proving nothing is lost or duplicated.

**Acceptance criteria:**
- Catalogue tab, brand/flavour/edition lists, edition pages and My collection read from the local IndexedDB catalogue first (including pending outbox overlays) and refresh on `CATALOGUE_UPDATED_EVENT`; offline they show saved data rather than API error screens; online mutations reach local store reliably (write-through or immediate sync trigger) so closing the app right after creating an edition/find still has it offline.
- Offline edition page shows truthful locally available data (names, EANs, owner count/discoverer/title/photo state, places, my find/places, local rarity/points info); data not present locally is not fabricated; unsupported network-only actions (merge/name edit/admin/revisions/leaderboard/points fetch/etc.) clearly say they need network *before* the user fills input, with controls disabled/hidden and explanation.
- Adding a find with photo works offline for known editions: photo blobs retained in IndexedDB, pending find visible in My collection/edition/outbox; known can scanned offline opens local edition; unknown can saved as pending scan; no input or photo lost; retry never duplicates finds/photos.
- Pending count + "waiting for network" indicator globally visible (e.g. app shell/banner and pending links) whenever outbox/pending scans are non-empty; updates on enqueue/flush; pending items clearly listed.
- Known and unknown scans offline with photos work end-to-end; when online, outbox flushes exactly once (client mutation idempotency verified).
- Every screen/action offline behavior documented in a table in `docs/features.md` (works offline / needs network + why); all network-only forms warn before input.
- Real-browser E2E test (production runtime build, real service worker, no mocks, phone viewport) covers: sign in → create edition and find → go offline → close/reopen app → catalogue and collection visible → scan known and unknown cans with photos → go online → both are on server exactly once. Script under repo/e2e or documented `/tmp` path plus CI/documented command as feasible.
- AGENTS.md rule added: a story claiming offline support is only done after such a real-browser offline test.
- Tests: component/unit tests for local-first screens, offline warnings, pending counts, idempotent retry; full backend/frontend suites; docs check; two knobler reviews.

**Done notes:** Root cause of the reopened offline defect confirmed by real-browser repro: screens called REST APIs directly and online mutations did not trigger catalogue sync. Implemented `frontend/src/offline/localCatalog.ts` read adapters (brands, brand/flavours, flavour/editions, edition detail, collection, sync check) mapping `CatalogueStore` + pending outbox overlays to API DTO shapes; collection resolves canonical merged ids, dedupes to earliest find per canonical and hides deleted canonical clusters; edition detail includes `myFindPending`/`editionPending`, owner list unavailable (`ownersUnavailable`) offline, synced optional `edition.points` or derived rarity fallback, local places/myFind, no fabricated data; `pending` markers preserved on local brand/flavour/edition summaries. `useOnlineStatus` tracks navigator state. BrandList/FlavourList/FlavourPage/EditionPage/MyCollection read API online and local offline, silently fall back to local only on network errors (EditionPage also for a pending offline-created edition on 404; HTTP/API errors show normal error state), show calm unsynced notices with Retry when never synced, and silently refresh on `CATALOGUE_UPDATED_EVENT`/`OUTBOX_CHANGED_EVENT`; online successful reads merge local `pending: true` overlays (pending brands/flavours/editions/collection items, pending myFind) without merging non-pending stale rows. EditionPage hides edit/merge/admin/revision/merge-history controls with notices before input offline, catches local read failures, clears stale notices on reconnect, passes canonical `edition.id` to FindForm, keeps "Saved offline..." card visible after pending overlay reload and shows pending badge. FindForm offline/network-failure path queues `CREATE_FIND` with photo blobs, keeps offline hint, no input/photo lost. CreateEditionFlow/FindForm/NameEditor/MergeDialog/MergeHistory/AdminCatalogControls (delete/restore) call `notifyCatalogueMutation()` after successful online mutations to trigger sync. New global `PendingBanner` on authenticated screens below OfflineBanner (`active={Boolean(user)}`, request-id race guard, text-only `role=status`, ≥44px View waiting items -> `/outbox` or `/pending-scans`) counts outbox + pending scans, refreshes on outbox/pending-scans/catalogue-updated/online/offline/visibility events; logout/401 clears data then dispatches outbox-changed. `PENDING_SCANS_CHANGED_EVENT` dispatched after pending scan save/update/delete/clear; `OUTBOX_CHANGED_EVENT` dispatched on enqueue/retry/delete even offline; `flushOutbox` accepts `dispatchEvent:false`. SyncManager skips network work while `navigator.onLine === false` (no failed attempts/backoff), sets phase offline, passes `force:true, dispatchEvent:false` to flush (retryable backoff items retried on next trigger, no self-triggered rerun, failed items stay manual), and manual `syncNow()` bypasses the offline skip. Offline behavior table + design/architecture/development/AGENTS docs updated; new durable script `e2e/offline-e2e.cjs` + Compose `e2e-offline` service + freshness guard; AGENTS rule requires real-browser offline test. Verified: frontend `npm run format:check`, lint 0 errors/3 pre-existing Scanner warnings, 83 files / 1778 tests, build; backend `./mvnw -B spotless:apply test` 423 tests; `python3 scripts/check-docs.py`; production runtime build + real service worker offline E2E passed (sign in, create edition/find, offline close/reopen, catalogue/collection/edition, known EAN find with photo queued, unknown EAN pending scan, reopen pending badge, online exactly-once server counts `{created:1,collected:1,classic:1,total:2}`, pending scan preserved; screenshots `e2e/screenshots/`); two knobler reviews + re-reviews applied fixes (canonical alias find id, strict network-only fallback, synced-empty fallback, canonical collection semantics, online mutation sync triggers, pending overlays online, PendingBanner gating/race/logout/accessibility, sync rerun/manual retry, E2E freshness/waits, pending marker ghost filtering) and final correctness/security re-reviews clean. Residual: local points fallback without synced `edition.points` derives only current user's discoverer bonus (other discoverer bonus may show 0 until sync); pending outbox count includes failed items needing manual retry; pre-existing failed outbox item blocks later queued items; direct online `POST /api/finds` has no idempotency key (addressed in E11-S2); synced photos are not service-worker cached (placeholders offline); unknown scan offline saves a pending scan without photo (create-with-photo E11-S2); browser `navigator.onLine` false positives handled by network fallback/force retry/manual sync, remaining stuck-false UI gating is a browser limitation.

### Epic 3 — Editions, duplicates, corrections, merges and delete (Milestone M3)

Completed (2026-12-30) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 4 — Points and ranking (Milestone M4)

Completed (2026-12-30) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 5 — Search, wish list and compare (Milestone M5)

Completed (2026-12-31) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

### Epic 6 — Achievements (Milestone M6)

Completed (2026-12-31) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#epic-6--achievements-milestone-m6).

### Epic 7 — Feed and push (Milestone M7)

Completed (2026-12-31) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#epic-7--feed-and-push-milestone-m7). Real iPhone home-screen PWA push delivery was checked in the E9-S2 manual re-check (done 2027-01-02).

---

### Epic 8 — Wrapped (Milestone M8)

Completed (2026-12-31) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#epic-8--wrapped-milestone-m8). Real iPhone Wrapped swipe and January banner verification were checked in the E9-S2 manual re-check (done 2027-01-02).

---

### Epic 9 — Account lifecycle and final polish (Milestone M9)

**Goal:** Member self-deletion policy, final mobile/accessibility/light-theme pass and real-iPhone re-check.

#### E9-S1 — Member account self-deletion and discovery preservation — `[x]` done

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

**Done notes:** `V20__users_active_display_name_unique.sql` drops `idx_users_display_name_nocase`, anonymises pre-existing deleted users (`display_name='Former member'`, `disabled_at=COALESCE(disabled_at,deleted_at)`), creates partial unique index `idx_users_display_name_nocase` on `display_name COLLATE NOCASE WHERE deleted_at IS NULL` (multiple deleted Former member rows allowed, active uniqueness case-insensitive); `UserRepository.findByDisplayNameIgnoreCase` active-only so old names can be reused; migration count assertions updated to 20; `AccountDeletionMigrationTest` covers upgrade/fresh/legacy anonymisation/partial index. Package `account/`: `AccountController` `DELETE /api/account` (auth 401; malformed/missing/non-object body → 400 `INVALID_REQUEST`; missing key/non-string/inexact display name → 400 `CONFIRMATION_MISMATCH`; confirmation body never logged), `AccountDeletionService` single `@Transactional` deletion shared by admin `DELETE /api/admin/users/{id}` (admin self-modify `CANNOT_MODIFY_SELF`/404/last-admin preserved; no confirm body needed): discoverer retention per active canonical cluster earliest find with photo ordered effective_found_at/received_at/id, kept discoverer find retains attribution/effective time/title photo/is_title and clears place_text/place_country, other finds deleted (clearFindLink before delete, title recomputed across clusters), extra photos = user photos excluding kept title photos (rows deleted in tx, files deleted after commit via `TransactionSynchronization.afterCommit` with non-sync fallback, failures logged exception class only, kept title row+full/preview files retained), deletes sessions/passkeys/push_subscriptions/wishlist/user_achievements (explicit; soft delete does not cascade)/notification_preferences/wrapped_snapshots/client_mutations/recovery_tokens/webauthn_challenges, anonymises user row Former member/disabled_at/deleted_at, records affected USER/EDITION/FIND sync changes incl canonical edition for kept finds on merged aliases, feed anonymises actor_name_snapshot Former member/actor_user_id NULL, last active admin 409 LAST_ADMIN; old cookie 401 and recovery link 404 RECOVERY_INVALID; invites created by deleted admin remain valid (documented); legacy pre-existing admin-deleted accounts' old finds/photos/prefs/wrapped rows not retroactively cleaned (documented ops note); read-time points/rarity/rank/ownership exclude former member, collection/compare show former member empty collection. Frontend: `frontend/src/api/account.ts` (`deleteAccount` DELETE body `{confirmDisplayName}`, credentials/401/204), `frontend/src/account/DeleteAccount.tsx` warning, exact-match display-name input, ≥44px, disabled-until-match, loading/errors (ApiError message/LAST_ADMIN/mismatch/network), Back to Me, success clears cached user/catalogue store/outbox/pending scans/country prefs/EAN cache/OFF app UUID/wrapped-seen keys (theme kept) and returns to auth; authenticated `/account/delete` route with Back, Me tab Delete account button; `PageController`/`SpaPageControllerTest` route; `en.deleteAccount`+`en.me.deleteAccount`. Tests: `AccountDeletionIntegrationTest` (13: confirmation variants, self-delete removes sessions/passkeys/push/wishlist/achievements/prefs/wrapped/client_mutations/recovery tokens/challenges and extra find/photo rows+files while keeping discoverer find/title/attribution with place cleared, other users' finds+photos rows/files untouched, edition detail Former member/discovery date, points/rank/rarity/bonus recomputed, collection/compare former member empty, old cookie 401, recovery link invalid, name reuse via invite, duplicate Former member rows, last admin, admin shared path, feed anonymisation, merged-alias discoverer retention + canonical sync delta, disk photo deletion after commit real files, rollback keeps rows/files), `AccountDeletionMigrationTest` (2), updated `AdminUsersIntegrationTest`/migration count tests, frontend `account.test.ts`/`DeleteAccount.test.tsx`/`App.test.tsx`/`SpaPageControllerTest`. Docs: features/architecture/operations account deletion, ADR-014 updated, legacy-data note. Verified: full backend 835 tests 0 failures BUILD SUCCESS; full frontend 110 files 2588 tests + format:check/lint/build pass; Spotless clean; check-docs OK; two knobler reviews + two re-reviews after two fix rounds (client_mutations High privacy fix, after-commit photo files+rollback test, V20 legacy anonymisation, kept place clearing, canonical sync delta, recovery/challenges deletion, frontend local cleanup, test gaps, ADR-014). Residual: legacy pre-existing admin-deleted accounts not retroactively scrubbed beyond anonymised name/disabled; real-browser DeleteAccount route check belongs with E9-S2 polish.

#### E9-S2 — Mobile, one-hand, accessibility and light-theme polish with real iPhone re-check — `[x]` done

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

**Parallel notes:** Depends on all UI stories (E0-S7, E1-S4/S5/S6/S7/S8/S9, E2-S5, E3-S1, E4-S3, E5-S2, E6-S2, E7-S2/S5, E8-S2); final polish story in Epic 9 (E9-S3 admin wipe follows separately).

**Done notes:** Audit found most polish already present (44px Button, shell/bottom-nav safe areas, global 16px input rule, focus-visible, prefers-reduced-motion, max-w-[480px] shell). Fixed concrete gaps: `frontend/src/index.css` adds text-only tokens `--color-accent-text` (light `#8C6200`), `--color-danger` (light `#B91C1C`), `--color-warning-text` (light `#92400E`) in dark `@theme` + light override (gold `--color-accent` stays fill with navy text); migrated all text `text-accent`/`text-red-400`/`text-yellow-200|400` usages to text tokens, `border-white/10`→`border-text/25`, `hover:bg-white/5`→`hover:bg-text/5`, `ring-white/40`→`ring-text/40`; light hover link opacity `/80` removed for AA; explicit `text-base` added to text-like inputs/selects/textareas (17 controls incl. CreateEditionFlow, PendingScansScreen, PasskeyList, FindForm, DeleteAccount, ManualEntry, SortControl, CountryPicker, AuthScreen, NameEditor now `w-full min-h-11 text-base`); `ManualEntry` `focus:outline-none` removed; global `:focus-visible` uses accent-text; `CapturePhoto` focus-within ring uses accent-text; `InstallGuide` docs link `min-h-11`; `MergeDialog` bottom safe-area padding; `.shell` top safe-area padding `calc(24px + env(safe-area-inset-top))` and About main top safe area; reduced-motion media query sets `scroll-behavior:auto`; Scanner scan-frame border kept gold `border-accent/50` over video. Tests: new `frontend/src/index.css.test.ts` (parses real CSS tokens, WCAG contrast math AA for text/muted/accent-text/danger/warning on canvas/card dark+light, gold-fill/navy pair, 16px inputs, focus-visible, reduced motion, shell top+bottom safe areas) and `frontend/src/a11y/polish.test.tsx` (ManualEntry/NameEditor/DeleteAccount/CapturePhoto classes), updated PointsChip test. Docs: `docs/design.md` token/contrast tables (light text on card 16.96, canvas 16.08), focus/reduced-motion/touch/input/safe-area rules; `docs/device-testing.md` §9 manual/real-iPhone checklist for Me scroll, Wrapped, Feed, Push settings, Leaderboard, Achievements, Delete account, light theme, reduced motion, safe areas, 44px targets, input zoom, focus + recorded automated smoke results. Automated verification: full frontend format:check/lint/112 files 2600 tests/build pass; check-docs OK; Docker runtime image build passed; real-browser phone-size smoke (390×844) passed (admin setup, Me scroll, Wrapped, Feed, Push settings, Leaderboard, Achievements, Delete-account route without deleting, light theme toggle data-theme=light, no console/page errors; 8 screenshots `/tmp/opencode/browser-e9/screenshots/`, log script `/tmp/opencode/browser-e9/check.cjs`, scratch-app-e9 stopped); two knobler reviews + fix pass (scanner frame border, hover contrast, focus ring, top safe area, docs accuracy). Real-iPhone re-check completed by the owner on 2027-01-02 (push delivery/cooldown on home-screen PWA, Wrapped swipe feel + January banner, populated Feed/Wrapped/Leaderboard readability, input zoom, sunlight readability/contrast, torch/camera indicator, keyboard/focus, reduced motion, safe areas, touch targets, Delete-account disabled-until-match, offline flows with real service worker, plus existing device checklist); story marked done.

#### E9-S3 — Admin wipe all data (keeping user data) with multi-step confirmation — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E0-S6, E0-S9, E2-S1, E3-S5, E7-S1, E8-S1  

**Goal:** Let an admin wipe all catalogue/content/activity data from the admin panel while keeping user accounts and sign-in data, with a multi-step confirmation in the UI and a server-side confirmation phrase, so the group can reset the catalogue without losing members, passkeys, invites or notification settings. Clients must resynchronise to an empty catalogue automatically.

**Design:**
- Backend `POST /api/admin/wipe` (admin only via `AuthContext.requireAdmin`, 401 `UNAUTHENTICATED` without session, 403 `ADMIN_REQUIRED` for members). JSON body `{confirmPhrase: string}`; malformed/missing/non-object body → 400 `INVALID_REQUEST`; missing key, non-string or value not exactly `WIPE ALL DATA` (case-sensitive, no trim) → 400 `CONFIRMATION_MISMATCH`; no data changed on rejected requests. Success 200 `{ok: true}` with `Cache-Control: private, no-store`.
- Wipe runs in one `@Transactional` service. Deleted: `feed_events`, `wrapped_snapshots`, `user_achievements`, `wishlist_items`, `catalog_admin_audit`, `edition_merges`, `content_revisions`, `edition_standard_migration_report`, `eans`, `finds`, `photos`, `editions`, `flavours`, `brands`, `client_mutations`, and all old `sync_changes`. Kept user data: `users`, `user_sessions`, `passkeys`, `webauthn_challenges`, `user_invites`, `recovery_tokens`, `push_subscriptions`, `notification_preferences`; kept system/reference data: `app_metadata`, `achievements` definitions. `feed_events` has no AUTOINCREMENT so its rowids restart at 1 after deletion: reset only notification dispatch bookkeeping (`last_notified_at = NULL`, `last_notified_rowid = NULL`) while keeping the preference flags, so a kept old watermark cannot hide all new events. FK-safe child-first order (`UPDATE photos SET find_id = NULL`; `DELETE FROM finds`; `DELETE FROM photos`; then `editions`, `flavours`, `brands`; audit/merges/revisions/report before editions; feed/events before editions/users).
- Photo files: collect all photo records before delete, delete rows in the transaction, delete full + preview files after commit via `TransactionSynchronization.afterCommit` (fallback if no sync active), best-effort via `PhotoService.discardUploadedFiles` (quiet delete); unexpected exceptions escaping the helper are logged class-only, never paths/keys (same after-commit pattern as `AccountDeletionService`).
- Sync resync fence: clearing `sync_changes` alone would let existing clients miss the wipe or keep stale cached rows. After deleting all old `sync_changes`, rely on AUTOINCREMENT monotonicity: insert a dummy `USER` row (gets `oldHigh + 1`), insert exactly one fence row `sync_changes(entity_type='USER', entity_id=<admin caller id>, changed_at=<now formatted>)` (gets `oldHigh + 2`), then delete `seq < (SELECT MAX(seq) ...)` so only the fence remains. Every old client cursor `<= oldHigh` then satisfies `cursor < minSeq - 1` and receives `fullReset: true` snapshot (empty catalogue, users kept) on next sync if it has no pending outbox; new clients receive `cursor = oldHigh + 2` and normal deltas afterwards. Test old cursor before/after wipe and a mutation after wipe. Residual documented, not solved by this story: other clients' local outbox/pending scans are untouched, and SyncManager flushes the outbox before fetching the catalogue, so queued offline mutations on another device can create new brands/flavours/editions/finds/photos after the wipe.
- No new migration; `achievements` definitions are already re-seeded at startup and are kept as reference data.
- Frontend admin panel (`/admin`, `frontend/src/app/AdminUsers.tsx`): add a Danger zone section (new `frontend/src/admin/AdminWipeData.tsx`, rendered near the bottom of the admin page) with a clearly destructive "Wipe all data (except user data)" button. Multi-step/triple confirmation: (1) tap button opens confirmation panel/dialog; (2) warning lists exactly what is deleted (catalogue, photos, finds, wishlist, achievements earned, feed, Wrapped, sync/outbox state) and what is kept (accounts, sign-in/passkeys, sessions, invites, recovery links, push subscriptions, notification preferences), cannot be undone; user must type `WIPE ALL DATA` exactly; (3) final "Wipe all data permanently" button disabled until exact phrase matches and while busy; Cancel resets/closes. On success show `role="status"` message that all data was wiped and accounts are unchanged; clear local cached catalogue/outbox/pending scans (`getCatalogueStore().then(store => store.clearAll())`, `clearPendingScans()`, dispatch outbox-changed which triggers the catalogue resync) while keeping the signed-in user, and reset the panel/input. Errors shown (`role="alert"`: server `ApiError` message, the shared `en.common.networkError` for network failures, or generic `en.adminWipe.errorGeneric` fallback), panel stays open, local data not cleared. All strings in new `adminWipe` i18n block; ≥44px targets, dark/light tokens, no browser `confirm()`; accessible dialog/heading/labels; loading state.
- Frontend API client `frontend/src/api/admin.ts` with `wipeAllData(confirmPhrase: string)` -> POST `/api/admin/wipe` via `apiJson` (credentials include, 401 handling); export `WIPE_CONFIRMATION_PHRASE = 'WIPE ALL DATA'` shared with component/tests.
- Tests backend `AdminWipeIntegrationTest` (temp SQLite + temp photos dir + MutableClock + MockMvc): 401/403; invalid body/missing/wrong phrase rejected without deletions; successful wipe empties every wiped table and keeps every preserved table/user data (users, sessions, passkeys, invites, recovery tokens, push subscriptions, notification preference flags with dispatch bookkeeping reset, app_metadata, achievements definitions); new feed event after wipe is countable for a recipient; admin session still works after wipe; photo rows and real full+preview files removed after commit; old sync cursor gets `fullReset: true` empty snapshot and new client cursor fence works; mutation after wipe included for old client snapshots/new client deltas; empty DB wipe works and old cursor 0 gets fullReset; feed/collection/wrapped/achievements/feed endpoints consistent after wipe; no changes to E9-S2 UI files.
- Tests frontend `admin.test.ts` (URL/method/body/credentials/200/401/403/400/network error), `AdminWipeData.test.tsx` (button opens panel, phrase disabled state including wrong case/whitespace, final call with exact phrase, loading/disable, success message + local cache/outbox cleared + resync triggered once, error keeps panel and no clear, Cancel resets, a11y labels/roles, no window.confirm), `AdminUsers.test.tsx` renders wipe section. Existing AdminUsers tests stay green.
- Docs: `docs/features.md` admin wipe section (entry point, exact three-step confirmation, wiped/kept lists, admin-only, server phrase validation, sync fence/resync, photo files, irreversible); `docs/architecture.md` admin API row `POST /api/admin/wipe` + data-model wipe/resync fence note; `docs/operations.md` admin wipe consequences (what is kept/wiped, clients resync full snapshot, backup recommendation, no undo); `docs/design.md` admin danger-zone multi-step confirmation guidance.

**Areas and files:** `src/main/java/ch/sprudello/scanister/admin/{AdminWipeController,AdminWipeService}.java` (new package), `src/main/java/ch/sprudello/scanister/photos/PhotoRepository.java` (find-all helper), tests `src/test/java/ch/sprudello/scanister/admin/AdminWipeIntegrationTest.java` (new), frontend `src/api/admin.ts`(+test), `src/admin/AdminWipeData.tsx`(+test), `src/app/AdminUsers.tsx`(+test), `src/i18n/en.ts`, docs.

**Shared contracts:** `POST /api/admin/wipe` body `{confirmPhrase: "WIPE ALL DATA"}` → 200 `{ok: true}`; admin only; wiped/kept table lists above; sync fence `seq = oldHigh + 2` single USER row actor admin; frontend API `wipeAllData`.

**Acceptance criteria:** Admin panel has a wipe-all-data (except user data) button reachable by tapping from home/Me → Admin; destructive action requires triple/multi-step confirmation (open panel, type exact phrase, final confirm) and cannot be triggered by accident; server enforces admin role and exact confirmation phrase with clear errors; all catalogue/content/activity tables wiped and all user/system tables kept per contract; photo rows and files removed; admin session remains valid; clients with old sync cursors receive fullReset empty snapshot and subsequent mutations sync correctly; UI success/error/loading/Cancel states accessible and localized; tests cover backend wiped/kept tables, auth/validation, sync fence, photo files, frontend confirmation flow/API/clear/resync; docs updated.

**Edge cases:** Member calls endpoint (403) and unchanged data; wrong/missing phrase or lowercase/extra whitespace (400, no deletion); admin session cookie still valid after wipe; already-empty database wipes cleanly; photo file deletion failure does not fail wipe and logs only exception class; old client cursor equals prior high-water sync seq; new mutation right after wipe before old client syncs; download/other tab with stale local cache resyncs via fullReset; double-tap/duplicate submit while busy prevented; network error shown without clearing local data; no undo.

**Tests:** as listed above; full backend/frontend suites; check-docs; two knobler reviews (correctness + security/data).

**Docs:** docs/features.md admin wipe (including notification bookkeeping reset and other-device outbox residual), docs/architecture.md API/data model/resync fence, docs/operations.md wipe runbook/consequences, docs/design.md danger-zone confirmation.

**Parallel notes:** Independent of E9-S2 real-iPhone check; depends on admin auth/panel and sync protocol already implemented.

**Done notes:** Backend package `admin/`: `AdminWipeController` `POST /api/admin/wipe` checks `AuthContext.requireAdmin` before reading the body (member with malformed/oversized body gets 403 `ADMIN_REQUIRED`, no session 401 `UNAUTHENTICATED`), reads the body through a bounded stream (100,000-byte cap on `Content-Length` and streamed bytes → 400 `INVALID_REQUEST` "Request body too large"), rejects blank/missing body (`INVALID_REQUEST`), parses with `JsonBody.parse` (strict trailing-token rejection, 100,000-character cap, non-object → `INVALID_REQUEST`), and requires `{confirmPhrase}` to be a string exactly `WIPE ALL DATA` (case-sensitive, no trim, otherwise 400 `CONFIRMATION_MISMATCH`); rejected requests change no rows/sync/files; success 200 `{ok: true}` with `Cache-Control: private, no-store`; request body never logged. `AdminWipeService` single `@Transactional`: deletes `feed_events`, `wrapped_snapshots`, `user_achievements`, `wishlist_items`, `catalog_admin_audit`, `edition_merges`, `content_revisions`, `edition_standard_migration_report`, `eans`, `finds`, `photos`, `editions`, `flavours`, `brands`, `client_mutations` and all old `sync_changes` rows; keeps `users`, `user_sessions`, `passkeys`, `webauthn_challenges`, `user_invites`, `recovery_tokens`, `push_subscriptions`, `notification_preferences`, `app_metadata` and `achievements` definitions; resets `notification_preferences.last_notified_at`/`last_notified_rowid` to NULL (flags kept) because `feed_events` rowids restart at 1 after deletion; sync fence uses ordinary DML relying on AUTOINCREMENT monotonicity (delete old `sync_changes`; dummy `USER` row at `oldHigh + 1`; real fence `USER` row at `oldHigh + 2`; delete rows with `seq < MAX(seq)`) leaving exactly one fence row so old cursors get `fullReset: true` empty snapshot and fence/new clients get normal deltas; photo records collected via `PhotoRepository.findAll()` before deletion, rows deleted in tx, full/preview files deleted after commit via `TransactionSynchronization.afterCommit` (immediate fallback if no sync active) through `PhotoService.discardUploadedFiles` (quiet best-effort), unexpected escaping exceptions logged class-only without keys/paths; rollback keeps rows/sync/files. Frontend: `frontend/src/api/admin.ts` exports `WIPE_CONFIRMATION_PHRASE` and `wipeAllData` via `apiJson`; `frontend/src/admin/AdminWipeData.tsx` rendered at the bottom of `/admin` (`AdminUsers`) with triple confirmation (open panel, exact-phrase input, final confirm disabled until match and while busy), wiped/kept lists, irreversible warning, dialog/status/alert roles, 44px/text-base targets, all labels in `en.adminWipe` (shared `en.common.networkError` for network failures); success clears local catalogue store/outbox/pending scans and dispatches `outbox-changed` once (triggers resync) while keeping the signed-in user; errors keep panel/local data; Cancel resets; no `window.confirm`. Tests: `AdminWipeIntegrationTest` 9 tests (401/403 incl. member bad/oversized body; invalid bodies/phrases incl. trailing tokens/oversized rejected unchanged rows/seq/files; successful wipe with non-zero preconditions, self-referential merged edition FK, all wiped tables zero, preserved tables/prefs flags/bookkeeping, admin session, derived endpoints empty, photo files gone; new feed event after wipe countable at rowid 1; old cursor fullReset/new cursor delta/post-wipe mutation/fresh client; empty DB fence seq 2 and cursor 0 fullReset; catalogue rebuild after wipe; rollback keeps rows/sync/files; photo deletion failure 200 + other files removed + class-only log without keys/paths); frontend `admin.test.ts` (5), `AdminWipeData.test.tsx` (12), `AdminUsers.test.tsx` render test. Docs updated `docs/features.md`, `docs/architecture.md`, `docs/operations.md`, `docs/design.md` (wipe lists, bounded body/auth order, notification bookkeeping reset, sync fence, photo quiet deletion, other-device outbox residual, history/audit/sync pruning exceptions). Verified after last change: full backend 899 tests 0 failures BUILD SUCCESS; full frontend format:check/lint/116 files 2634 tests/build pass; Spotless clean; `python3 scripts/check-docs.py` OK; design, correctness, security and focused fix re-review clean. Residual: other clients' pending local outbox can apply after the wipe and create new data (documented; server wipe cannot cancel other devices' offline actions); quiet IO failures inside `PhotoService.discardUploadedFiles` are swallowed (only escaping exceptions class-only logged); implementation/unit docs covered, no separate real-browser click-through of the danger zone.

### Epic 10 — Optional Open Food Facts contributions (backlog after M3)

Completed (2026-12-31) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#epic-10--optional-open-food-facts-contributions-backlog-after-m3). Manual staging verification remains in `docs/operations.md`.

---

### Epic 11 — Real-device feedback follow-ups (priority before Epic 6)

Completed (2026-12-31) — moved unchanged to [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-epics).

---

### Epic 12 — Cleanup

#### E12-S1 — Catalogue clarity: labelled counts, brand rows and flavour headings (cleanup point 8: Catalogue) — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E1-S8, E2-S7, E11-S3  

**Goal:** Make it always clear what every catalogue number counts, present brand rows and the brand page with an explicit flavour → edition hierarchy, and use the words flavour and edition consistently with correct singular and plural across the app. The existing "{owned} of {total}" values already count editions (verified in BrandRepository/FlavourRepository stats and FlavourPage); keep those semantics and change only presentation plus the brand detail payload.

**Design:**
- Verified counts: `BrandRepository.statsForActiveBrands` and `FlavourRepository.statsByBrand` count active non-deleted non-merged editions under active flavours/deleted checks; owned counts are distinct canonical active editions owned by active users; `FlavourPage` total is `flavour.editions.length`. No count semantics change.
- Shared wording helper `frontend/src/catalog/catalogueCounts.ts` using new `en.catalogBrowse` templates: `formatFlavourCount` ("1 flavour"/"2 flavours"), `formatEditionCount` ("1 edition"/"2 editions"), `brandSummaryLine` ("2 flavours · 3 editions"; zero editions "1 flavour · No editions yet"), `brandProgressText` ("You have 2 of 3 editions" / "You have 1 of 1 edition" / complete "All 3 editions collected" / "All 1 edition collected" / zero "No editions yet"), `editionProgressShort` ("1 of 2 editions" / "1 of 1 edition" / zero "No editions yet"). Remove the bare `progress: '{owned} of {total}'`; all user-facing strings stay in en.ts.
- Brand row (`BrandList`): name, then `brandSummaryLine`, then when `editionCount === 0` no progress bar (valid state, no error); when complete show a check mark (✓, aria-hidden) with `brandProgressText` ("All 3 editions collected"); otherwise a progress bar (8px rounded, `bg-text/25` track, `bg-accent` fill width clamped 0–100%, aria-hidden) plus `brandProgressText` ("You have 2 of 3 editions"). No bare "3 of 3". Accessible name includes open action, brand name, summary and progress.
- Brand page (`FlavourList`, `/catalog/brands/{id}`): header shows brand name, summary line and labelled progress (same bar/complete/no-editions rules), name editor/offline notices/revision history unchanged. Small info icon button at top (≥44px, `aria-label` from i18n, `aria-expanded`/`aria-controls`, default collapsed) toggles the exact explanation: "Flavour = the taste, for example Mate. Edition = a different can design of that flavour, for example a limited edition." Flavours are rendered as sections: a heading showing `"{name} · {editionProgressShort(owned, total)}"` (e.g. "Mate · 1 of 2 editions"; tapping opens `/catalog/flavours/{id}`), with that flavour's editions rendered below via `EditionList` (photos/placeholders, owner count, source badge, Yours and edition navigation as on the flavour page); empty flavour is the neutral "No editions yet for this flavour." state. Online pending local-only flavours and pending local-only editions are merged into the API brand; non-pending missing rows are not resurrected. Offline/network fallback, loading/error+retry/offline-notice states, name editing, revisions and refresh events stay as before.
- Brand detail API (`GET /api/catalog/brands/{id}`): each flavour additionally carries `editions`, the same cluster-aware edition summaries as `GET /api/catalog/flavours/{id}` (`editionSummaryClusterAware`: id, flavourId, name, normalizedName, editionType, source, createdBy, createdAt, updatedAt, titlePhotoId, discovererId, discovererName, discovered, ownerCount, points, owned), ordered by name case-insensitive then id, active non-deleted non-merged only. Uses bulk `EditionRepository.findByBrandIdActive` and `findEditionIdsOwnedByUserInBrand` in `CatalogService.getBrandDetail` (no per-flavour queries); existing fields unchanged.
- Offline `readLocalBrand` builds matching per-flavour `editions` summaries from the local store including owned/pending flags (no N+1).
- Flavour page (`FlavourPage`): progress uses the labelled `brandProgressText` (no bare "x of y"); edition list, add-edition, name editor, revisions and offline states unchanged.
- Create flow (`CreateEditionFlow`): brand and flavour rows use `formatEditionCount` so "1 edition" is singular; "N editions" stays plural.
- Tests: backend `CatalogIntegrationTest` brand detail editions payload (order, active/non-deleted/non-merged only, cluster-aware owner/discoverer/title/points/owned); frontend `catalogueCounts.test.ts`; `BrandList.test.tsx` (summary line, partial bar+text, complete check+text, no-edition row no bar, singular forms, existing offline/refresh/error cases updated); `FlavourList.test.tsx` (header summary/progress, info icon toggle explanation text, flavour headings with counts + editions below + navigation/Yours, empty flavour, pending local editions merge online, offline fallback with editions, existing states/name editor/revisions/refresh); `FlavourPage.test.tsx` labelled progress; `CreateEditionFlow.test.tsx` singular/plural; `localCatalog.test.ts` per-flavour editions and pending flags; `en.test.ts` unaffected keys.
- Docs: `docs/features.md` Browse catalogue section (brand row wording/progress/check/no-editions, brand page flavour headings/editions/info icon, singular/plural wording, brand detail editions field), `docs/design.md` Catalogue browse section (replace bare progress rule with labelled progress, bar/check/no-editions, info icon/explanation, heading format), `docs/architecture.md` GET `/api/catalog/brands/{id}` row includes per-flavour `editions` summaries. No ADR.

**Areas and files:** `src/main/java/ch/sprudello/scanister/catalog/{CatalogService,EditionRepository}.java`, `src/test/java/ch/sprudello/scanister/catalog/CatalogIntegrationTest.java`; `frontend/src/catalog/catalogueCounts.ts` (+test), `frontend/src/catalog/{BrandList,FlavourList,FlavourPage,CreateEditionFlow}.tsx` (+tests), `frontend/src/api/catalog.ts`, `frontend/src/offline/localCatalog.ts` (+test), `frontend/src/i18n/en.ts`; docs.

**Shared contracts:** brand detail flavour `editions` array; helper functions/signatures and `en.catalogBrowse` templates in `/tmp/opencode/e12-contracts.md`.

**Acceptance criteria:** Every number in catalogue progress is labelled with what it counts; brand rows show name, "N flavour(s) · M edition(s)" (or "No editions yet"), labelled progress bar/text or complete check text, no bar for zero editions; brand page shows info icon explanation and flavours as headings with own counts and editions below; flavour and edition wording and singular/plural are consistent across catalogue screens and create flow; existing edition counts verified unchanged; brand detail API returns per-flavour editions; offline uses local editions and pending overlays; tests and docs updated; full checks pass.

**Edge cases:** brand with zero editions (valid, no bar); flavour with zero editions; singular one flavour/one edition; owned count above total clamped bar; complete at 0 of 0 is not shown (no editions state); pending local edition merged under matching API flavour; non-pending missing local edition not shown; offline brand missing/cold sync; special characters in ids/names; accessible names include counts; long names/wrapping; light/dark tokens only.

**Tests:** scoped backend/frontend tests above; full backend/frontend suites; check-docs; knobler review.

**Docs:** docs/features.md, docs/design.md, docs/architecture.md.

**Parallel notes:** Backend brand-detail editions payload and frontend shared helper/types/localCatalog can run in parallel; BrandList and brand page/flavour page/create flow after the shared helper lands; docs after code.

**Done notes:** Verified existing "{owned} of {total}" values already counted editions (`BrandRepository.statsForActiveBrands`/`FlavourRepository.statsByBrand` count active non-deleted non-merged editions under active flavours, owned counts distinct canonical editions of active users; `FlavourPage` total `flavour.editions.length`), so no count semantics changed. Backend: `EditionRepository.findByBrandIdActive`/`findEditionIdsOwnedByUserInBrand` bulk queries; `CatalogService.getBrandDetail` groups repo-ordered editions per flavour and adds cluster-aware `editions` summaries identical to flavour detail (existing fields/counts unchanged); `CatalogIntegrationTest` 85 tests incl. new `brandDetailIncludesClusterAwareEditionsPerFlavour` (ordering, active/deleted/merged exclusion, cluster owner/discoverer/title/points/owned parity) and `brandDetailExcludesDeletedFlavourAndItsEditions`. Frontend: new `frontend/src/catalog/catalogueCounts.ts` helpers (`formatFlavourCount`, `formatEditionCount`, `brandSummaryLine`, `brandProgressText`, `editionProgressShort`) with singular/plural `en.catalogBrowse` templates; removed bare `catalogBrowse.progress` and unused `createEdition.editionsCount`; `BrandList` rows show name, summary ("2 flavours · 3 editions"; zero editions "1 flavour · No editions yet" with no bar), complete check mark + "All N editions collected" or 8px bar + "You have X of Y editions", accessible name includes summary/progress; `FlavourList` brand page shows header summary/progress, ≥44px info icon toggle with exact explanation text, `h3` flavour heading buttons `"{name} · {owned} of {total} edition(s)"` with `EditionList` below (edition/Yours navigation, neutral empty state), online pending local flavour/edition merge with owned counts adjusted for pending owned editions/flavours, offline local editions; `FlavourPage` labelled progress; `CreateEditionFlow` singular/plural edition count; `localCatalog.readLocalBrand` includes per-flavour editions via shared mapper (owned/pending preserved); `api/catalog.ts` `FlavourWithCounts.editions?`. Tests: `catalogueCounts.test.ts` 13, `BrandList.test.tsx` 24, `FlavourList.test.tsx` 33, `FlavourPage.test.tsx` 30, `CreateEditionFlow.test.tsx` 136, `localCatalog.test.ts` 54 (incl. real-store pending `CREATE_EDITION_FIND` and `CREATE_EDITION`+`CREATE_FIND` owned flags), `CatalogIntegrationTest` 85. Docs updated `docs/features.md` (Browse catalogue, local read adapters), `docs/design.md` (Catalogue browse), `docs/architecture.md` (brand detail API row); no ADR. Verified after last change: full backend 901 tests 0 failures BUILD SUCCESS; full frontend 117 files / 2673 tests + `format:check`/lint/build pass; Spotless clean; `python3 scripts/check-docs.py` OK; knobler final review + focused re-review clean (pending owned overlay count Medium fixed; deleted-flavour test gap fixed). Accepted residuals: brand detail still calls `editionSummaryClusterAware` per edition (cluster resolver/find/points queries per edition, same as flavour detail; bulk queries remove per-flavour queries only); progress rendering is duplicated between `BrandList` and `FlavourList` (not extracted into a shared component); no new real-browser phone check for the wording/layout.

---

#### E12-S2 — Navigation and layout cleanup: Me, Points and Settings pages — `[x]` done

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S9, E4-S3, E7-S5, E8-S2, E9-S1, E9-S2, E9-S3  

**Goal:** Rebuild the Me page as a short dashboard (at most two phone screens), move the points breakdown to its own Points page, and replace the stack of full-width buttons with a grouped Settings page plus Passkeys and Sync subpages. Every control that lived on the Me page stays reachable from its new place: profile → Points, latest cans → My collection, tiles → Achievements/Leaderboard/Wish list/Wrapped, Settings → Account (Passkeys, Notifications), App (Appearance, Sync, Install guide, Install app when available), Help (Device check, About & attribution), Administration (Admin, admins only), Log out and red Delete account.

**Design:**
- **Me page (`frontend/src/me/MeScreen.tsx`, rendered in the Me tab at `/`):** only (1) a profile card showing display name (`data-testid="signed-in-name"`), points score, rank and discoveries from `getMyPoints()` and opening `/points` (loading/error text inside the tappable card; the Points page owns retry); (2) a "Latest cans" photo row of up to 6 latest non-deleted collection items (newest `effectiveFoundAt` first, tie `findId` asc), previews via `photoUrl(titlePhotoId ?? photoId, true)` with the can-outline placeholder when missing/failed, each tile opening `/editions/{id}`, a "See all" button opening `/collection`, online API + pending local-only merge (same rules as `MyCollection`), offline/network fallback to `readLocalCollection()`, silent refresh on `CATALOGUE_UPDATED_EVENT`/`OUTBOX_CHANGED_EVENT`, and loading/error+retry/empty states; (3) four tiles in a 2×2 grid: Achievements (`/achievements`), Leaderboard (`/leaderboard`), Wish list (`/wishlist`), Wrapped (`/wrapped`); (4) one Settings row opening `/settings`. No edition list, no rarity formula, no passkey form, no stack of full-width buttons, no `WrappedBanner`, no `PointsBreakdown` on the Me tab. The global shell header and bottom navigation stay unchanged; there is no global sync status bar in the shell (sync status and Sync now live only on `/settings/sync`).
- **Points page (`/points`, authenticated member route):** back button ("← Back", sets tab `me` and navigates `/`) and the existing `PointsBreakdown` (score, rank, rarity sum, bonus sum, discoveries, plain-words rarity explanation, editions list with navigation to `/editions/{id}`). `en.points.rarityExplanation` becomes a short plain-words explanation (no formula text); the API `rarityExplanation` field stays unchanged.
- **Settings page (`frontend/src/settings/SettingsScreen.tsx`, `/settings`, authenticated member route; back sets tab `me` and navigates `/`):** title "Settings", grouped rows built from `SettingsRow` (`frontend/src/components/ui/SettingsRow.tsx`) inside cards with small group headings: Account (Passkeys → `/settings/passkeys`; Notifications → `/settings/notifications`); App (Appearance toggles dark/light and shows the current theme value; Sync → `/settings/sync`; Install guide → `/install-guide`; Install app action row only when `installPromptAvailable`); Help (Device check → `/device-check`; About & attribution → `/about`); Administration (Admin → `/admin`, only when `user.role === 'ADMIN'`); then Log out action row and, clearly separated below, a red Delete account row → `/account/delete`. All rows are ≥44px, full-width buttons with accessible names from their visible text; the Appearance row includes the current theme value in its accessible name.
- **Passkeys subpage (`/settings/passkeys`):** back button to `/settings` plus the existing `PasskeyList` (list, rename, delete, "Add passkey"); nothing passkey-related remains on the Me page.
- **Sync subpage (`frontend/src/settings/SyncScreen.tsx`, `/settings/sync`):** back button to `/settings`; shows sync phase, last sync with date and time (`formatDateTime`, `en.sync.lastSynced`), `memoryOnly` warning, "Sync now"/"Retry sync" (`manager.syncNow()`, disabled while syncing), and always-visible "Waiting to sync" (`/outbox`) and "Pending scans" (`/pending-scans`) rows, even when nothing is waiting. The home shell has no global sync bar; the Sync now button is compact (`self-start`), not full-width.
- **Back navigation:** Settings subpages (`/settings/passkeys`, `/settings/sync`, `/settings/notifications`, `/install-guide`, `/device-check`, `/about`, `/admin`, `/account/delete`) return to `/settings` (or `/` only when an unauthenticated visitor used the public `/install-guide`/`/device-check` routes); `/outbox` and `/pending-scans` return to `/settings/sync`; `/points` and `/settings` return to the Me tab; `/collection` and `/wishlist` back also set the Me tab. `DeviceCheck` and `AdminUsers` gain an optional `onBack` prop (default keeps `window.location.assign('/')`) so App can return to Settings.
- **Routing:** add `/points`, `/settings`, `/settings/passkeys`, `/settings/sync` to `PageController` and `SpaPageControllerTest`; App handles them after the auth guards, so unauthenticated direct visits show the auth screen. `deleteAccount.back` and device/admin back labels stay in i18n; add only the new keys listed in the shared contracts.

**Areas and files:** `frontend/src/App.tsx` (+ `App.test.tsx`), `frontend/src/me/MeScreen.tsx` (+test), `frontend/src/settings/{SettingsScreen,SyncScreen}.tsx` (+tests), `frontend/src/components/ui/SettingsRow.tsx` (+test), `frontend/src/components/settings/PasskeyList.tsx` (unchanged unless heading wrapper needed), `frontend/src/lib/formatDate.ts` (+test), `frontend/src/i18n/en.ts` (+ `en.test.ts` if keys asserted), `frontend/src/app/{DeviceCheck,AdminUsers}.tsx` (+tests), `frontend/src/points/PointsBreakdown.tsx` (only if needed; explanation comes from i18n), `src/main/java/ch/sprudello/scanister/config/PageController.java`, `src/test/java/ch/sprudello/scanister/config/SpaPageControllerTest.java`; docs.

**Shared contracts:** `SettingsRow` props/classes, new `en.me`/`en.settings`/`en.sync.title` strings, plain-words `en.points.rarityExplanation`, and `formatDateTime(value: string | Date): string` (`DD.MM.YYYY HH:MM`, local time, `''` for invalid) are fixed in `/tmp/opencode/e12s2-contracts.md`.

**Acceptance criteria:** Me page shows only profile card, latest-cans photo row with See all, four tiles and Settings row within two phone screens; no edition list, formula, passkey form or button stack on Me; profile card shows name, points, rank, discoveries and opens `/points`; See all opens `/collection`; four tiles open Achievements/Leaderboard/Wish list/Wrapped; Settings groups Account/App/Help/Administration exactly as listed, admin row only for admins; Appearance toggles theme; Passkeys subpage holds list/rename/delete/Add passkey; Sync subpage always shows last sync with time, Sync now, Waiting to sync and Pending scans; Log out and red Delete account clearly separated; all 15 old Me controls plus passkey form and install app are reachable; back works in all states; all new strings in `en.ts`; tests, docs and real-browser phone check pass.

**Edge cases:** points loading/error/offline on the profile card (still opens Points); null rank ("Not ranked"), singular/plural score and discoveries; collection loading/error+retry/empty, pending local items, deleted edition skipped, image failure placeholder, offline local fallback, long names wrap; theme dark/light values; member without admin row; non-admin direct `/admin` unchanged; smallest phone height and 390×844; long lists in Passkeys; Sync idle/syncing/synced/offline/error/retry/memoryOnly with and without pending items; unauthenticated direct visits to new routes; admin/member guards; special characters in display names/edition ids; screen-reader names include labels/values.

**Tests:** backend `SpaPageControllerTest` new paths; frontend `MeScreen.test.tsx`, `SettingsScreen.test.tsx`, `SyncScreen.test.tsx`, `SettingsRow.test.tsx`, `formatDate.test.ts`, updated `App.test.tsx`, `DeviceCheck.test.tsx`, `AdminUsers.test.tsx`, `PointsBreakdown.test.tsx` (plain-words explanation), existing route/back tests; full backend/frontend suites; Spotless; check-docs; knobler diff review; real-browser phone-size tap-through of every old Me control with before/after screenshots.

**Docs:** `docs/features.md` (Me page, Points page, Settings page/subpages, back behavior, reachability wording), `docs/design.md` (Me/Points/Settings layouts, tiles, settings rows, red danger row), `docs/architecture.md` (client routes list and PageController note). No ADR.

**Parallel notes:** Backend routes, shared foundation (i18n keys, `SettingsRow`, `formatDateTime`), then MeScreen, SettingsScreen and SyncScreen in parallel, then App integration/tests, then docs.

**Done notes:** Me tab now renders only `frontend/src/me/MeScreen.tsx`: tappable profile card with display name (`data-testid="signed-in-name"`), points score, rank and discoveries from `getMyPoints()` (loading/`pointsUnavailable` inside the card; always opens `/points`), "Latest cans" horizontal photo row of the 6 newest non-deleted collection items (`effectiveFoundAt` desc, `findId` asc; previews via `titlePhotoId ?? photoId`, can-outline placeholder when missing/failed, pending local-only merge online, network/offline fallback to `readLocalCollection()`, silent refresh on catalogue/outbox events, loading/error+retry/"No cans yet." states) with See all → `/collection`, 2×2 tiles Achievements/Leaderboard/Wish list/Wrapped, and one Settings row → `/settings`. No edition list, rarity explanation, passkey form, `WrappedBanner`, `PointsBreakdown` or old button stack on Me; real-browser height 1040px at 390×844 (was 2104px). Router/Settings: new routes `/points`, `/settings`, `/settings/passkeys`, `/settings/sync` added to `App.tsx`, `PageController` and `SpaPageControllerTest` (authenticated member routes after the `!user` guard; non-admin `/admin` guard unchanged); back rules: points/settings → Me tab (sets tab `me`), settings subpages/passkeys/sync/notifications/install-guide/device-check/about/admin/account-delete → `/settings`, outbox/pending-scans → `/settings/sync`, collection/wishlist → Me tab, unauthenticated `/install-guide`/`/device-check` → `/`. `DeviceCheck`/`AdminUsers` gained optional `onBack` (default keeps `window.location.assign('/')`), `InstallGuide` gained optional `dismissLabel` (default `en.installGuide.skip`); `en.deleteAccount.back` is "Back to Settings". Points page `/points` renders the existing `PointsBreakdown` (its title is now the page `h1`) with `en.points.rarityExplanation` replaced by short plain words (rarer cans earn more, 5 down to 1, 10-point discovery bonus); API `rarityExplanation` remains the formula string. Settings page (`frontend/src/settings/SettingsScreen.tsx` + shared `SettingsRow`) groups Account (Passkeys → `/settings/passkeys`, Notifications → `/settings/notifications`), App (Appearance row showing Dark/Light and toggling the theme, Sync → `/settings/sync`, Install guide → `/install-guide`, Install app action row only when the install prompt is available), Help (Device check → `/device-check`, About & attribution → `/about`), Administration (Admin → `/admin`, admins only), then Log out and below a `border-t` separator the red Delete account row → `/account/delete` using `text-danger`/`--color-danger`. `/settings/passkeys` shows the existing `PasskeyList` (now top `h1`; list, rename, delete, Add passkey); `/settings/sync` (`frontend/src/settings/SyncScreen.tsx`) shows sync phase, last sync with local date and time via new `formatDateTime` (`DD.MM.YYYY HH:MM`), `memoryOnly` warning, Sync now/Retry sync, and always-visible Waiting to sync (`/outbox`) and Pending scans (`/pending-scans`) rows even when idle/nothing waits; the old global `SyncStatus` bar was removed from the app shell and its unused component/test deleted, so sync status/Sync now (compact `self-start` button) live only on `/settings/sync`. Accessible names fixed with whitespace separators between `SettingsRow` label/description/value and between profile-card name/score/rank/discoveries. `WrappedBanner` is no longer rendered on Me (component file stays because `WrappedScreen` imports `markWrappedSeen`); docs updated (features/design/architecture, README, operations, device-testing + public copy). Tests: new `MeScreen.test.tsx` (28), `SettingsScreen.test.tsx` (8), `SyncScreen.test.tsx` (13), `SettingsRow.test.tsx` (10), `formatDate.test.ts` (10); updated `App.test.tsx` (116), `en.test.ts`, `PointsBreakdown.test.tsx` (14), `PasskeyList.test.tsx` (15), `DeviceCheck.test.tsx` (31), `AdminUsers.test.tsx` (22), `InstallGuide.test.tsx` (19), `offlineStartup.test.tsx` (6, logout now Me → Settings → Log out), `SpaPageControllerTest.java` (32). Verified after last change: full backend 905 tests 0 failures BUILD SUCCESS; full frontend `npm run format:check && npm run lint && npm test && npm run build` exit 0 with 120 files / 2756 tests after the SyncStatus shell removal (earlier 121 files / 2767 tests before deleting `SyncStatus.test.tsx`); Spotless clean after last Java edit; `python3 scripts/check-docs.py` OK after the final edit; knobler review no High/Med, Low/Nit findings fixed (accessible-name whitespace + tightened tests, stale navigation docs, h1 headings on `/points` and `/settings/passkeys`, App comments). Real-browser phone-size (390×844, production build, virtual WebAuthn admin, seeded 2 finds with photos) tap-through passed with 0 console/page errors and screenshots: before `/tmp/opencode/browser-e13-before/screenshots/me-before-{top,full}.png`; after `/tmp/opencode/browser-e13-after/screenshots/{me-after-top,me-after-full,points-after-top,points-after-full,settings-after-top,settings-after-full,passkeys-after,sync-after}.png` (log `/tmp/opencode/e13-browser-after.log`), covering profile → Points, See all → My collection, four tiles, Passkeys, Notifications, Appearance toggle, Sync + Waiting to sync + Pending scans, Install guide, Device check, About & attribution, Admin, Delete account and Log out. Residuals: Install app row only appears when `beforeinstallprompt` is available and was verified in App/unit tests, not in headless Chromium (which does not fire the prompt); `WrappedBanner` is unused markup (kept for `markWrappedSeen`) and its January banner no longer appears on Me; E9-S2 real-iPhone re-check completed by the owner on 2027-01-02.

---

#### E12-S3 — Members can create invite links — `[x]` done

**Priority:** Must  
**Size:** S  
**Dependencies:** E0-S6, E12-S2  

**Goal:** Let any signed-in member (not only admins) create a single-use invite link for a friend, from Settings > Account > Invite someone. Admin invite listing/revocation stays admin-only; the existing Admin invite UI keeps working unchanged.

**Design:**
- **Backend endpoint:** new authenticated `POST /api/invites` (`auth/MemberInviteController.java`) available to any valid session (MEMBER or ADMIN; disabled/deleted users have no valid session via `SessionService`). Uses `AuthContext.require(request)` then `inviteService.create(user.id(), inviteService.baseUrl(request))` — same single-use hashed token, `AUTH_INVITE_TTL_HOURS` TTL and URL format as admin invites. Returns 200 `{id, token, url, expiresAt}` with `Cache-Control: private, no-store` (`CacheControl.noStore()`); the raw token is returned once and never logged (request logging logs method/path/status only; `/invite/{token}` stays redacted on accept). Admin endpoints `GET/POST /api/admin/users/invites` and `DELETE /api/admin/users/{id}/invite` stay `AuthContext.requireAdmin` (members get 403 `ADMIN_REQUIRED`); existing admin invite creation is unchanged. `created_by` stores the member's user id; soft-deleted creators do not invalidate their invites.
- **Frontend API:** `frontend/src/api/invites.ts` exports `type CreatedInvite = { id: string; token: string; url: string; expiresAt: string }` and `createInvite(): Promise<CreatedInvite>` via `apiFetch<CreatedInvite>('/api/invites', { method: 'POST' })` (credentials, 401 `notifyUnauthorized`, `ApiError`/`NetworkError` handling come from the shared client).
- **Invite screen (`frontend/src/settings/InviteScreen.tsx`, route `/settings/invite`):** `h1` "Invite someone", a short description and a "Create invite link" button (disabled + "Creating…" while busy). On success a card shows the read-only invite URL input (id for the label, `min-h-11`, `text-base`), Copy/Copied button (clipboard), Share button (`navigator.share({title, url})`, falling back to clipboard copy when Web Share is unavailable; share-sheet dismiss (`AbortError`) is ignored, other share errors show the share error), and an expiry line with `formatDateTime(expiresAt)` (`DD.MM.YYYY HH:MM`). Errors use `role="alert"` with `userFacingError(err, en.inviteCreate.errors.createFailed)` (ApiError message, shared `en.common.networkError` for network errors, generic fallback); the Create button remains available for retry. Tapping Create again replaces the shown link with a fresh one. Back button in App goes to `/settings`.
- **Settings row:** `SettingsScreen` Account group adds `Invite someone` (`en.inviteCreate.title`) → `/settings/invite` after Notifications, visible to all signed-in users (including admins); the Admin screen remains admin-only.
- **Routing:** add `/settings/invite` to `App.tsx` (authenticated member route after the `!user` guard, standard back header to `/settings` using `en.settings.back`) and to `PageController` + `SpaPageControllerTest`. All new text in `en.ts` (`en.inviteCreate`; reuse `en.common.copy`/`copied` and `en.settings.back`).

**Areas and files:** `src/main/java/ch/sprudello/scanister/auth/MemberInviteController.java`, `src/test/java/ch/sprudello/scanister/auth/MemberInviteIntegrationTest.java`, `src/main/java/ch/sprudello/scanister/config/PageController.java`, `src/test/java/ch/sprudello/scanister/config/SpaPageControllerTest.java`; `frontend/src/api/invites.ts` (+test), `frontend/src/settings/InviteScreen.tsx` (+test), `frontend/src/settings/SettingsScreen.tsx` (+test), `frontend/src/App.tsx` (+test), `frontend/src/i18n/en.ts` (+test if needed); docs.

**Shared contracts:** endpoint/request/response/Cache-Control, `createInvite` signature, `en.inviteCreate` keys (exact strings), route/back behavior and Settings row order are fixed in `/tmp/opencode/e12s3-contracts.md`.

**Acceptance criteria:** any signed-in member can create an invite link from Settings > Account > Invite someone; the created link can be accepted once to create a new MEMBER account; admins can also create via the same endpoint/UI and via the existing Admin screen; members cannot list or revoke invites (403 `ADMIN_REQUIRED`); admin can list/revoke member-created invites; token stored hashed only and never logged; response `private, no-store`; UI shows created link/copy/share/expiry and all error/loading states; route/back/guards and docs updated; tests pass.

**Edge cases:** unauthenticated direct POST → 401; member and admin both allowed; disabled/deleted user session rejected; Web Share missing vs present vs dismissed vs failing; clipboard failure; network error/offline and retry; ApiError vs generic create failure; invalid/expired/used/revoked invite flows unchanged; member-created invite after creator soft-delete stays usable; special characters/display names on invitee; long invite URL input; back from screen works with keyboard/screen reader; light/dark tokens; tap targets ≥44px.

**Tests:** backend `MemberInviteIntegrationTest` (401, member create + response/headers/DB hash/created_by, invite accepted once creating MEMBER, second use 410, admin create via `/api/invites`, member 403 on admin list/revoke, admin revoke member-created invite then 410); `SpaPageControllerTest` new path; frontend `invites.test.ts`, `InviteScreen.test.tsx` (all states/actions), `SettingsScreen.test.tsx` new row, `App.test.tsx` route/guard/back; full backend/frontend suites; Spotless; check-docs; knobler diff review; real-browser check as member creating an invite link.

**Docs:** `docs/features.md` (Invite-only accounts + Me/Points/Settings Account rows + UI section), `docs/design.md` (Settings Account row + Invite screen layout), `docs/architecture.md` (client routes, API table `POST /api/invites`, accounts/privacy roles/summary), `docs/operations.md` (how invites are created/revoked), `README.md` (accounts summary), ADR-009 (member-created invites, admin list/revoke) and `docs/adr.md` index row text if needed. No new ADR file.

**Parallel notes:** Backend endpoint/tests and frontend core (i18n/API/InviteScreen/Settings row) in parallel; App route/tests and docs after frontend core.

**Done notes:** Backend: new `auth/MemberInviteController.java` exposes authenticated `POST /api/invites` for any valid session (MEMBER or ADMIN; disabled/deleted users have no valid session via `SessionService.validate`), calls `AuthContext.require` then `inviteService.create(user.id(), inviteService.baseUrl(request))` (single-use hashed token, `AUTH_INVITE_TTL_HOURS` TTL, URL `/invite/{token}`), returns 200 `{id, token, url, expiresAt}` with `Cache-Control: no-store` (`CacheControl.noStore()`), reads no request body and never logs the token; `created_by` stores the caller id and soft-deleted creators do not invalidate invites. `AdminController` unchanged: `GET/POST /api/admin/users/invites` and `DELETE /api/admin/users/{id}/invite` remain admin-only (`ADMIN_REQUIRED` for members). `PageController`/`SpaPageControllerTest` add `/settings/invite`; `SpaPageControllerTest` now 33 tests. Frontend: `frontend/src/api/invites.ts` (`createInvite()` via `apiFetch('/api/invites', {method:'POST'})`); `frontend/src/settings/InviteScreen.tsx` with h1 "Invite someone", description, "Create invite link" button (busy "Creating…"), created card with labelled read-only URL input (`id="invite-url"`), Copy/Copied button (2s reset), Share (Web Share with clipboard fallback, `AbortError` ignored), expiry via `formatDateTime` (`DD.MM.YYYY HH:MM`), `role="alert"` errors through `userFacingError` (ApiError/network/generic; Create remains for retry), second create replaces the link; `SettingsScreen` Account group adds "Invite someone" → `/settings/invite` for all users; `App.tsx` adds authenticated `/settings/invite` route after the `!user` guard with back to `/settings` (all strings in `en.inviteCreate`, reusing `en.common.copy/copied` and `en.settings.back`). Tests: `MemberInviteIntegrationTest` 8 (401 unauthenticated; member create response/url/expiry/DB `created_by` + `Crypto.hashToken` hashed token + `no-store`; member-created invite accepted once creating MEMBER then 410 `INVITE_USED`; admin also via `/api/invites`; member 403 `ADMIN_REQUIRED` on admin list/create/revoke while invite stays valid; admin lists PENDING + revokes member-created invite → 204 then 410 `INVITE_REVOKED`; invite stays usable and acceptable after creator soft-deleted; disabled/deleted member old session gets 401 `UNAUTHENTICATED`), `SpaPageControllerTest` 33, `frontend/src/api/invites.test.ts` 3, `InviteScreen.test.tsx` 15, `SettingsScreen.test.tsx` 8, `App.test.tsx` 119 (3 new route/row tests), `en.test.ts` 2. Docs updated `docs/features.md`, `docs/design.md`, `docs/architecture.md`, `docs/operations.md`, `README.md`, `docs/adr/ADR-009-passkey-only-accounts-with-invite-and-recovery-links.md`, `docs/adr/ADR-014-account-deletion-keeps-discoveries-as-former-member.md`, `docs/device-testing.md` and `frontend/public/docs/device-testing.md`; `docs/adr.md` unchanged. Verified after last change: full backend 914 tests 0 failures BUILD SUCCESS; full frontend (after last frontend change) `npm run format:check && npm run lint && npm test && npm run build` exit 0 with 122 files / 2777 tests; Spotless clean (`MemberInviteIntegrationTest` 8 tests scoped + full run); `python3 scripts/check-docs.py` OK; knobler review clean of High/Med, Low/Nit docs wording fixed and disabled/deleted-session test added. Real-browser phone-size check passed: admin Alice created an invite, Bob accepted it via passkey, member Settings showed Invite someone and no Administration/Admin, Bob created an invite link (URL format, expiry, Copy → Copied!, Back to Settings) and the link was valid via public GET, 0 console errors (screenshots `/tmp/opencode/browser-e12s3/screenshots/{settings-member,invite-initial,invite-created}.png`, log `/tmp/opencode/e12s3-browser.log`). Accepted residual: existing admin `POST /api/admin/users/invites` response has no explicit `Cache-Control` header (unchanged per story scope; POST responses are not normally cached); `created_by` on admin list is not displayed in UI.

---

#### E12-S4 — Accept photos with metadata by sanitising on the server (iPhone Safari upload fix) — `[x]` done

**Priority:** Must  
**Size:** L  
**Dependencies:** E1-S2, E1-S3, E2-S3, E11-S2  

**Goal:** Fix photo uploads from iPhone/Safari. Safari/WebKit `canvas.toBlob('image/jpeg')` adds its own small EXIF APP1 block (ColorSpace, PixelXDimension, PixelYDimension; no GPS), and the server rejects it with HTTP 400 `PHOTO_METADATA_REJECTED` ("Photos with EXIF/XMP/GPS metadata are rejected"); the user cannot do anything about it. Android/Chromium works because its canvas JPEG has only APP0 JFIF + APP2 ICC. Scanister must remove metadata itself and accept the photo, keeping the privacy goal that no location or other metadata is ever stored or shown: the server decodes every uploaded photo, applies EXIF rotation to the pixels, converts an embedded colour profile (iPhone Display P3) to sRGB before dropping it, re-encodes to a metadata-free JPEG and stores only the new bytes. Metadata alone is never a reason to reject a photo; other protections stay (content-based type check, size, pixel/dimension limit against decompression bombs, login). HEIC from an iPhone works by browser-side conversion where the browser can decode it (Safari 17+ decodes HEIC via `createImageBitmap`; iOS Safari also transcodes HEIC→JPEG on file input); server-side HEIC decoding is explained in ADR-019. Use one sanitising path for every photo upload (direct multipart and offline-synced mutations); photos already waiting in the outbox that failed with `PHOTO_METADATA_REJECTED` are retried automatically.

**Why the rejection existed:** E1-S2 / ADR-008 added the server-side JPEG segment walk (reject APP1..APP15/COM, only APP0 JFIF and an APP2 with the 12-byte `ICC_PROFILE\0` signature allowed) plus an Exif/XMP signature scan as defence in depth, to guarantee the privacy invariant (no EXIF/GPS/location metadata ever stored) without trusting the phone-side canvas re-encode (older/other browsers, crafted uploads). It assumed only Chromium-style canvas JPEGs occur, which broke Safari/WebKit canvas JPEGs; the check is replaced by sanitising on the server, so the privacy guarantee is now enforced by construction (the original bytes are never stored).

**Design:**
- **Backend (`photos/PhotoSanitizer.java`, new; `PhotoValidator.java` deleted):** one `sanitize(byte[] input, boolean isPreview)` returning `SanitizedImage(byte[] jpeg, int width, int height)`, called from `PhotoService.prepareUploadBytesInternal` (the single funnel for `POST /api/photos` and `POST /api/sync/mutations` photos; `OffContributionService` stays as is). Content sniffing on bytes only: JPEG, PNG, WebP accepted (WebP via Twelvemonkeys `imageio-webp`, pure Java); HEIC/HEIF/AVIF and everything else rejected with `PHOTO_INVALID_TYPE` and a clear next-step message. Header dimensions checked before decode (JPEG SOF walk as before, PNG IHDR, WebP VP8X/VP8/VP8L) against 64–2048 px full / 1–2048 px preview, then ImageIO decode with `MemoryCacheImageInputStream` and metadata ignored. EXIF orientation read best-effort from JPEG APP1/PNG eXIf/WebP EXIF and applied for all 8 orientations; broken/unusual EXIF or orientation means orientation 1 and the image is used as it is. Embedded ICC profile read best-effort (JPEG APP2 chunks, PNG iCCP bounded inflate, WebP ICCP) and converted to sRGB with `ColorConvertOp`; broken profile means assume sRGB. Re-encode to JPEG (quality 0.85 stepping down by 0.10 to 0.40 until the encoded size fits `PHOTO_MAX_BYTES` / `PHOTO_PREVIEW_MAX_BYTES`; otherwise `PHOTO_TOO_LARGE`), writing with null metadata/thumbnail so only JFIF APP0 plus image segments remain (no EXIF/GPS/XMP/IPTC/comments/embedded thumbnails/ICC). Broken files return `PHOTO_INVALID_IMAGE` with a clear message; all error messages are user-friendly and say what to do (`PHOTO_INVALID_TYPE`, `PHOTO_TOO_LARGE`, `PHOTO_INVALID_IMAGE`, `PHOTO_DIMENSION_INVALID`; `PHOTO_METADATA_REJECTED` is gone). `PhotoService` writes only the sanitised full and preview bytes and stores the sanitised lengths and oriented width/height in the `photos` row. HEIC or other unsupported content gets the same clear `PHOTO_INVALID_TYPE` message; the browser converts HEIC where it can decode it (Safari 17+), and browsers that cannot decode it show an actionable client message. No new server dependency except `imageio-webp`; no schema migration.
- **Frontend photo capture (`photos/compressImage.ts`, `photoCapture` i18n):** keep phone-side scaling and JPEG re-encode (data saving, target ~100 KiB, 1024 px, preview 200 px). When `createImageBitmap` fails, sniff the 12-byte head: HEIC/HEIF/AVIF brand → new `UNSUPPORTED_FORMAT` error mapped to the actionable message (take the photo with the camera or choose a JPG); other decode failures keep `DECODE_FAILED`. Safari's small EXIF block on canvas output is accepted and stripped by the server; `createImageBitmap(..., { imageOrientation: 'from-image' })` applies EXIF orientation once and canvas output has no orientation tag, so the server never rotates a browser-compressed photo a second time. Error mapping in `en.outbox.errors` updated to user-friendly texts; `PHOTO_METADATA_REJECTED` key removed.
- **Automatic retry of waiting failed photos (`offline/schema.ts`, `offline/CatalogueStore.ts`):** bump `CATALOGUE_DB_VERSION` 2 → 3 and run a once-only, idempotent migration (same marker pattern as the v1→v2 eans migration) that resets every outbox record with `status === 'failed' && error === 'PHOTO_METADATA_REJECTED'` to `pending` (`error: null`, `attempts: 0`, `nextRetryAt: null`, blobs kept). The next normal sync flush retries them automatically; other failed items are untouched.
- **Real-file tests:** committed fixtures generated by `scripts/generate-photo-fixtures.py` (also used by the browser tests) under `src/test/resources/photos/` and `e2e/fixtures/photos/`: Safari-canvas JPEG with small EXIF block, iPhone JPEG with GPS, Display P3 JPEG, all 8 EXIF orientations (quadrant colour pattern), broken EXIF, XMP + IPTC + comment JPEG, PNG with metadata and orientation, WebP with EXIF/XMP/ICC, no-metadata JPEG, real HEIC, too-big dimensions, truncated header, non-image bytes. Tests inspect the stored files (segments, signature scan, dimensions, pixel colours, size caps), not only the response.
- **Browser tests:** new `e2e/photo-upload-e2e.cjs` + compose service `e2e-photo` at phone size in Chromium and Playwright WebKit, online and offline: upload via the real UI, HEIC/broken file friendly messages, stored-file metadata/dimension inspection (orientation applied once), offline outbox sync; session cookie taken from a Chromium virtual-WebAuthn login and reused in WebKit.
- **Stored photos check:** local project data dir (`./data`) has 0 photo files; throwaway local test data under `/tmp/opencode/*/photos` has 229 photo files: 0 with EXIF/XMP/IPTC and 226 with an embedded ICC profile (Chromium canvas sRGB ICC, allowed by the old validator). Existing stored photos are not changed now; clean-up is planned as E12-S5.
- **Manual iPhone test:** Playwright WebKit Linux is not a real iPhone and cannot decode HEIC, so `docs/device-testing.md` gets a short manual checklist marked "needs manual test" (camera photo, library HEIC, library JPEG, Display P3, portrait orientation, stored photo has no metadata, no Safari-EXIF error).

**Areas and files:** `src/main/java/ch/sprudello/scanister/photos/{PhotoSanitizer.java,PhotoService.java}` (delete `PhotoValidator.java`), `pom.xml`, `src/test/resources/photos/*`, `scripts/generate-photo-fixtures.py`, `src/test/java/ch/sprudello/scanister/photos/PhotosIntegrationTest.java`, `src/test/java/ch/sprudello/scanister/sync/MutationEditionFindIntegrationTest.java`; `frontend/src/photos/{compressImage.ts,usePhotoCapture.ts}` (+tests), `frontend/src/offline/{schema.ts,CatalogueStore.ts}` (+ `outboxMigration.test.ts`), `frontend/src/i18n/en.ts` (+test if needed); `e2e/photo-upload-e2e.cjs`, `e2e/fixtures/photos/*`, `docker-compose.yml`; docs.

**Shared contracts:** exact class/record signatures, error codes and user-facing messages, filename/style rules, fixture list, DB migration rules and e2e script/service are fixed in `/tmp/opencode/e12s4-contracts.md`.

**Acceptance criteria:** a Safari-canvas JPEG (small EXIF block, no GPS), an iPhone JPEG with GPS, a Display P3 JPEG, PNG and WebP with metadata and a photo without metadata all upload successfully and the stored full and preview files contain no EXIF/GPS/XMP/IPTC/comments/thumbnails/ICC; all 8 EXIF orientations produce correctly rotated pixels and width/height stored once; broken EXIF never rejects and uses the image as it is; Display P3 colours are converted to sRGB; HEIC from an iPhone works via browser conversion (Safari) with the decision in ADR-019, and browsers that cannot decode HEIC show an actionable message, never a technical error; other protections stay (content-based type, input and output size caps, dimension/pixel limit before decode, login); broken files get a clear next-step message; every upload path including offline-synced photos uses the same sanitising code; waiting outbox photos that failed with `PHOTO_METADATA_REJECTED` retry automatically once after the schema upgrade; browser tests pass in Chromium and WebKit online and offline at phone size; manual iPhone checklist added; stored-photo count reported and cleanup story E12-S5 added; tests, full suites, Spotless, check-docs and knobler review pass.

**Edge cases:** Safari EXIF block without GPS; GPS + orientation + XMP + IPTC + comment in one file; EXIF with huge/broken offsets or count; orientation 5–8 swapped dimensions; EXIF orientation on a preview; PNG with eXIf + iCCP (inflate bomb capped) + tEXt; WebP VP8/VP8L/VP8X with EXIF/ICC; truncated/garbage bytes; non-image bytes with `image/jpeg` filename/Content-Type; JPEG with trailing bytes after EOI (accepted, dropped); re-encode output above maxBytes at lowest quality → `PHOTO_TOO_LARGE`; quality step-down fitting the cap; input > 300 KiB; dimensions 64 min / 2048 max; HEIC in Chromium/WebKit Linux; broken file in client decode; client never rotates twice; second open after migration does not reset newly failed items; logout/clearAll during migration; offline photo upload then sync exactly once; special characters in edition names during upload flow.

**Tests:** backend `PhotosIntegrationTest` (real-file matrix above incl. stored-file inspection, orientations, P3, HEIC, broken/garbage, size caps, output cap, auth/edition/path cases) and `MutationEditionFindIntegrationTest` section 18 updated; frontend `compressImage.test.ts`, `usePhotoCapture.test.tsx`, `outboxMigration.test.ts`, `en.test.ts`; full backend/frontend suites; Spotless; `python3 scripts/check-docs.py`; `e2e/photo-upload-e2e.cjs` in Chromium and WebKit (online + offline, stored-file checks, orientation-once check, friendly errors); knobler correctness + security review; manual iPhone test list (needs manual test, not run here).

**Docs:** `docs/adr/ADR-019-server-side-photo-sanitising.md` (new) + `docs/adr.md` index + ADR-008 update; `docs/features.md` (Photos section, client compression/HEIC, server sanitising, error codes, outbox auto-retry); `docs/architecture.md` (photo API row, sync mutation photo note, photos table note, host-load wording); `docs/operations.md` (sanitised storage, existing stored photos cleanup reference); `docs/device-testing.md` + `frontend/public/docs/device-testing.md` (manual iPhone photo checklist); `AGENTS.md` and `IMPLEMENTATION.md` wording (phone still resizes, server sanitises; lead edits IMPLEMENTATION); `README.md` if affected.

**Parallel notes:** Backend sanitizer core, frontend HEIC/error package, outbox migration package and docs run in parallel; backend fixtures/tests after the sanitizer compiles; e2e script after fixtures exist; full checks, browser runs, reviews and commit by the lead.

**Done notes:** Backend: new `photos/PhotoSanitizer.java` replaces `PhotoValidator.java` (deleted); `PhotoService` sanitises full and preview through it and writes only the sanitised bytes, storing the sanitised lengths and oriented width/height. Content sniff JPEG/PNG/WebP (HEIC/HEIF/AVIF and other content -> `PHOTO_INVALID_TYPE`); header dimensions before decode (JPEG SOF, PNG IHDR, WebP VP8X/VP8/VP8L; full 64–2048 px, preview 1–2048 px); best-effort EXIF orientation all 8 (broken -> 1); embedded colour profile conversion to sRGB: JDK JPEG and TwelveMonkeys WebP readers already convert embedded ICC during decode, so only PNG (`iCCP`, ignored by the JDK reader) is converted with `ColorConvertOp` via the Raster overload (RGB profiles only, broken profile -> as-is), verified with a Display P3 JPEG and the new Display P3 PNG fixture (`png-displayp3.png`); JPEG re-encode at quality 0.85 stepping down to 0.40 to fit `PHOTO_MAX_BYTES`/`PHOTO_PREVIEW_MAX_BYTES` (else `PHOTO_TOO_LARGE`), null metadata/thumbnail so output has only JFIF APP0 plus image segments; orientation writes directly into the result raster. Exact user-facing messages for `PHOTO_INVALID_TYPE`, `PHOTO_TOO_LARGE`, `PHOTO_INVALID_IMAGE`, `PHOTO_DIMENSION_INVALID` in `PhotoSanitizer`, `PhotoService`, `MutationService.decodePhoto` and `ApiExceptionHandler`; `PHOTO_METADATA_REJECTED` no longer produced or mapped. `pom.xml` adds `com.twelvemonkeys.imageio:imageio-webp:3.12.0` (explicit SPI registration for the Spring Boot jar); WebP and PNG were already ImageIO/plugin supported. Frontend: `compressImage.ts` adds `'UNSUPPORTED_FORMAT'` (12-byte `ftyp` HEIF/AVIF brand sniff only after `createImageBitmap` failed; Safari 17+ HEIC decoding unchanged), `usePhotoCapture.ts` maps it to the new `en.photoCapture.errors.unsupportedFormat`; `en.outbox.errors` texts updated, `PHOTO_METADATA_REJECTED` removed; client still scales/re-encodes and emits no orientation tag (EXIF orientation applied once, no double rotation). Outbox auto-retry: `CATALOGUE_DB_VERSION` 2 -> 3 with a once-only marker-guarded migration (`outboxPhotoMetadataRetryMigrated` in the meta store) resetting failed `PHOTO_METADATA_REJECTED` records to `pending` (blobs preserved raw; other failed items untouched; later failures after the marker stay failed), applied only when the requested version is >= 3; tests in `frontend/src/offline/outboxMigration.test.ts` (3). Fixtures: `scripts/generate-photo-fixtures.py` generates 21 real fixtures into `src/test/resources/photos/` and `e2e/fixtures/photos/` (Safari canvas EXIF JPEG, iPhone GPS JPEG, Display P3 JPEG and PNG, orient-1..8, broken EXIF, XMP+IPTC+COM, PNG metadata/eXIf/iCCP, WebP EXIF/XMP/ICC, no-metadata, real HEIC, too-big dims, truncated header, non-image). Tests: `PhotosIntegrationTest` 44 (real-file matrix, stored-file segment/signature/dimension/pixel checks incl. all 8 orientations and P3 JPEG/PNG, output size cap/step-down in `PhotoSanitizerTest` 3, exact messages), `MutationEditionFindIntegrationTest` 30 (EXIF/GPS accepted + sanitised, broken image rejected cleanly), `MutationIntegrationTest` 42 (non-image bytes for `PHOTO_INVALID_TYPE`, no-side-effects/retry intent kept); full backend 933 tests 0 failures BUILD SUCCESS (`/tmp/opencode/e12s4-be-full3.log`); full frontend after last frontend change `npm run format:check && npm run lint && npm test && npm run build` exit 0, 123 files / 2788 tests (`/tmp/opencode/e12s4-fe-full2.log`); Spotless clean (230 files); `python3 scripts/check-docs.py` OK. Browser: `e2e/photo-upload-e2e.cjs` + compose service `e2e-photo` (Playwright 1.66.1, Chromium and WebKit, 390x844, fresh runtime server on 24752): sign-in via Chromium virtual WebAuthn with cookie reuse in both contexts; online 7 fixtures in both browsers with stored full+preview inspected in Node (APP0-only segments, no EXIF/XMP/IPTC/ICC byte strings, SOF dims; orientation-6 JPEG stored 300x400 in both, WebP 300x400, PNG 400x300 in Chromium and 300x400 in WebKit because WebKit Linux does not apply PNG eXIf while Chromium does not apply WebP EXIF); HEIC and broken file show only the friendly `photoCapture` messages with Retry and create no server photo; offline queue in both browsers syncs exactly once with sanitized stored bytes; Chromium-only seeded schema-v2 failed `PHOTO_METADATA_REJECTED` outbox item (with matching meta userId) is reset by the v3 migration and flushed exactly once — 52 PASS / 0 FAIL, exit 0 (`/tmp/opencode/e12s4-f3run-legacy.log`). Docs: ADR-019 (new), ADR-008, `docs/adr.md`, features/architecture/operations/device-testing (+ public copy with manual iPhone checklist marked "needs manual test"), AGENTS.md, IMPLEMENTATION wording. Reviews: two knobler passes — first found PNG `iCCP` not converted (Med) + old messages (Low) + orientation buffer (Low) + comment nit (fixed and tested, then re-verified by the final review with a JVM harness); final review found a stale photo-count baseline in the e2e legacy step (Med, fixed) and a flaky whole-file `"GPS"` ASCII scan in the tests (Low, fixed by restricting ASCII scans to the pre-SOS header, plus a `false`->`true` assertion nit). Accepted residuals: no server-side HEIC/HEIF decoding (ADR-019: no pure-Java decoder, nightmonkeys requires native libheif), existing stored photos not rewritten (E12-S5), regenerating `png-metadata.png`/`webp-metadata.webp` is byte-nondeterministic in this environment though semantically identical (all tests pass), Playwright WebKit Linux is not a real iPhone so the manual iPhone checklist remains to be done by hand.

---

#### E12-S6 — Host security audit — `[x]` done

**Priority:** Must  
**Size:** M  
**Dependencies:** E12-S4 (ran before E12-S5 by user decision)

**Goal:** Find out whether someone without an account can get into, crash, fill up or reach through the host that runs Scanister. Account-only issues and container hardening checked second. Audit only; no production-disrupting tests; fixes deferred to their own stories.

**Done notes:** Read-only review of `src/main` (auth/photo/push/sync/admin), `Dockerfile`, `docker-compose.yml`, `docker-entrypoint.sh`, `scripts/`, CI. Swept all 110 mapped routes anonymously on a throwaway container (localhost:24752, empty data, 256 MiB, since removed): only page shells, `/health`, auth/setup and invite/recovery respond; every other `/api/**` returns 401; `/actuator*`, `/swagger-ui`, `/v3/api-docs`, `/h2-console`, `/.env`, `/static/*` → 404. Path traversal blocked by `AuthFilter` (`;`, `//`, `..`, `\`, `%`, empty segment) and `PhotoService.resolveSafe`. All SQL parameterized incl. dynamic `IN (...)` placeholders. Tokens are 32-byte `SecureRandom`, SHA-256-hashed, single-use; passkey UV + sign-count + challenge single-use verified; admin guards incl. last-admin; logs redact invite/recovery tokens. Dependency scan (OSV, name+version only): Spring Boot 4.2.1 / Spring 7.1.1 / Tomcat 11.0.30 / WebAuthn4J 0.32.1 / Jackson 3.1.9 / sqlite-jdbc 3.53.4 / BouncyCastle 1.87 clean; only jose4j 0.7.9 and async-http-client 2.12.4 (transitive via web-push) carry advisories. Live `cans.sprudello.ch` checks (ordinary reads only): first-run setup closed, raw app ports 24751/8080 not externally reachable, HTTP→HTTPS 301, valid Let's Encrypt cert — but no security response headers (no HSTS/CSP/X-Frame-Options/nosniff) and `/service-worker.js` served without `Cache-Control`. No way found for an anonymous user to authenticate, read private data, or touch the DB/files. Detailed report with exploit steps kept outside the repo at `~/scanister-security-audit.md` (not committed). Findings → fix stories E12-S7..E12-S12; host-side checks for OpenResty header sanitisation and `AUTH_TRUST_PROXY_HEADERS` handed to the operator. No code changed in this story; only `IMPLEMENTATION.md`.

---

#### E12-S7 — Cap request body size on public endpoints — `[x]` done

**Priority:** Must  
**Size:** S  
**Dependencies:** E12-S6

**Goal:** (Audit F1, anonymous availability.) The private `parseBody` in `AuthController`, `InviteController`, `RecoveryController` and `PushController` reads an unbounded `@RequestBody String` into memory before parsing, unlike `common/JsonBody.parse` (100 KiB cap) and `MutationController`/`AdminWipeController` (bounded streaming). In a 256 MiB container (~150 MiB heap) an anonymous caller can exhaust memory via large bodies on `/api/auth/setup`, `/api/auth/passkeys/options`, `/api/auth/passkeys/complete`, `/invite/{token}/accept`, `/recover/{token}/complete`.

**Acceptance criteria:** every public JSON endpoint rejects a body over a small cap with 400 before buffering it whole; shared through `JsonBody` (or a bounded read) rather than per-controller copies; a test drives an oversized body to each and asserts 400 without OOM; a Tomcat/connector max request size is set as a second layer. Document the cap.

**Areas and files:** `auth/AuthController.java`, `auth/InviteController.java`, `auth/RecoveryController.java`, `push/PushController.java`, `common/JsonBody.java`, `application.yml`; tests; `docs/architecture.md` / `docs/development.md`.

**Done notes:** Shared bounded body read in `common/JsonBody`: `MAX_BODY_BYTES = 100_000`, `MAX_MUTATION_BODY_BYTES = 750_000`, `readBounded(HttpServletRequest, int)` (declared `Content-Length` or streamed bytes over the cap → 400 `INVALID_REQUEST` "Request body too large" before the body is buffered whole, 8192-byte chunks) and `read(HttpServletRequest)` (`parse(readBounded(request, MAX_BODY_BYTES), MAX_BODY_LENGTH)`). Every JSON controller now reads its body through the shared API; all `@RequestBody(required = false) String rawBody` parameters and private `parseBody`/`readBoundedBody` copies were removed from 15 controllers (`AuthController`, `InviteController`, `RecoveryController`, `PushController`, `AccountController`, `AccountPasskeyController`, `AdminController`, `CatalogController`, `CorrectionController`, `EanController`, `MergeController`, `FindController`, `OffContributionController`, plus `MutationController` 750,000-byte and `AdminWipeController` 100,000-byte shared reads); blank-body required checks/messages, auth and rate-limit ordering, cache headers and transaction boundaries are unchanged. New `common/RequestBodyLimitFilter` (`@Component`, `@Order(HIGHEST_PRECEDENCE + 5)`, after `RequestLoggingFilter`, before `AuthFilter`) early-caps only the five public JSON POST endpoints (`/api/auth/setup`, `/api/auth/passkeys/options`, `/api/auth/passkeys/complete`, `/invite/{token}/accept`, `/recover/{token}/complete`): declared `Content-Length > 100,000` → 400 JSON `{"error":{"code":"INVALID_REQUEST","message":"Request body too large"}}` without calling the chain, otherwise wraps the request with a bounded `ServletInputStream`/`BufferedReader` (chunked bodies); all other requests pass through untouched so protected endpoints keep 401 `UNAUTHENTICATED`/403 `ADMIN_REQUIRED` ordering and are capped in-controller after auth. Tomcat connector bounds in `application.yml`: `server.tomcat.max-swallow-size: 1MB` (above the 750,000-byte mutations cap and 524,288-byte multipart request cap, below Tomcat's 2 MB default) and `max-http-form-post-size: 100KB`; Tomcat 11 has no raw JSON body size limit. Review fix (High): reading the body inside `@Transactional` controller methods would hold the single SQLite connection during a slow client read, so `AuthController.passkeyComplete`, `RecoveryController.complete`, `AccountPasskeyController.complete` and `AdminController.updateUser` read/validate the body first and wrap only the DB work in `TransactionTemplate` (`PlatformTransactionManager` constructor parameter, same pattern as `MutationService`; `AccountPasskeyController.delete` keeps `@Transactional`). Behaviour note: endpoints converted from the old private `parseBody` now use `JsonBody.parse` strict trailing-token and non-object rejection. Tests: `common/JsonBodyTest` (8), `common/RequestBodyLimitFilterTest` (9), `auth/PublicBodyLimitIntegrationTest` (9: oversized body to all five public endpoints → 400 with no state change, filter covered in the MockMvc chain, chunked/reader paths, authenticated PATCH preferences, unauthenticated oversized `/api/catalog/brands` → 401 and member oversized `/api/admin/wipe` → 403, small setup happy path), `auth/TransactionalBodyReadTest` (4: body read with no active transaction and transaction closed afterwards); updated `AdminWipeIntegrationTest` and other suites stay green. Docs: `docs/architecture.md` request-body cap paragraph + admin wipe/sync mutations rows, `docs/development.md` controller body rule, `AGENTS.md` security rule. Verified after last change: full backend `timeout 900 docker compose --profile test run --build --rm --name scratch-e12s7-fulltest2 test ./mvnw test` 963 tests, 0 failures, 0 errors, 0 skipped, BUILD SUCCESS (`/tmp/opencode/e12s7-full-backend2.log`); `./mvnw -B spotless:apply spotless:check` clean (235 files); `python3 scripts/check-docs.py` OK; production image rebuilt and real-container smoke (fresh data dir, port 24752, stopped): 3 MB body to all five public endpoints → 400 `INVALID_REQUEST` "Request body too large", chunked 3 MB → same 400, unauthenticated 3 MB to `/api/catalog/brands` and `/api/admin/wipe` → 401 `UNAUTHENTICATED`, small setup → 200, `/health` ok; knobler review found High (transactional body read) + Medium (filter before auth) + Low/Nits, all fixed and re-review clean (2 non-blocking nits noted below). Residuals: Tomcat has no raw JSON body cap so the "second layer" is the swallow/form connector bounds (only drains rejected bodies); a non-existent path like `/invite/a/b/accept` gets the filter's 400 instead of 404; the former private-`parseBody` endpoints now reject trailing tokens; `TransactionalBodyReadTest` proves read-outside-transaction but not transaction presence (covered by the passkey/recovery/admin integration suites).

---

#### E12-S8 — Security response headers and HSTS — `[ ]` todo

**Priority:** Should  
**Size:** S  
**Dependencies:** E12-S6

**Goal:** (Audit F2/F3.) The live site returns no `Strict-Transport-Security`, `Content-Security-Policy`, `X-Frame-Options`/`frame-ancestors`, `X-Content-Type-Options` or `Referrer-Policy`, and `/service-worker.js` has no `Cache-Control`. Without HSTS the first hop is SSL-strippable; without frame/nosniff the authenticated UI is clickjackable and MIME-sniffable.

**Acceptance criteria:** the app (or documented reverse-proxy config) sets HSTS (long max-age), a CSP compatible with the SPA and wasm scanner, `X-Frame-Options: DENY`/`frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, a `Referrer-Policy`, and no-cache for `/service-worker.js`; decide app-filter vs proxy and document it in `docs/operations.md`; verify headers present; confirm the PWA, camera and scanner still work under the CSP.

**Areas and files:** a new `config` response-header filter or `docs/operations.md` OpenResty block; `frontend` CSP compatibility; tests if implemented in-app.

---

#### E12-S9 — Resolve-and-recheck push endpoint host (SSRF) — `[ ]` todo

**Priority:** Should  
**Size:** S  
**Dependencies:** E12-S6

**Goal:** (Audit F5, account-required.) `PushService.validateEndpoint` blocks private/special IP *literals* but not hostnames that resolve to private, loopback or link-local addresses (e.g. cloud metadata `169.254.169.254`). A logged-in member can make the server send an outbound request toward an internal host.

**Acceptance criteria:** before connecting, resolve the endpoint host and re-check every resolved address against the existing non-public blocklist, rejecting on any private/loopback/link-local result; keep https+port+no-userinfo checks; ideally connect to the vetted resolved address to avoid DNS-rebinding; tests cover a hostname resolving to a blocked address. No server OFF/lookups added.

**Areas and files:** `push/PushService.java` (`isLocalOrPrivateHost`/`validateEndpoint`), `push/WebPushTransport.java`; tests.

---

#### E12-S10 — Per-user photo storage budget and disk guard — `[ ]` todo

**Priority:** Should  
**Size:** M  
**Dependencies:** E12-S6

**Goal:** (Audit F6, account-required availability.) Per-photo caps exist but nothing bounds how many photos/finds a user creates, so a member or leaked session can fill `/data` and stop SQLite writes for everyone.

**Acceptance criteria:** a per-user photo/find budget (count or bytes) enforced at upload/mutation with a clear error, and/or a free-space guard that refuses new photo writes below a threshold; offline outbox surfaces the error without losing queued items; tests cover the limit; documented in `docs/operations.md` with host disk-monitoring guidance. Stay within existing host-load invariants (no background jobs).

**Areas and files:** `photos/PhotoService.java`, `collection/FindService.java`/`sync/MutationService.java`, `photos/PhotoProperties.java`, `application.yml`, `.env.example`; tests; `docs/features.md`/`docs/operations.md`.

---

#### E12-S11 — Container hardening and log rotation in Compose — `[ ]` todo

**Priority:** Should  
**Size:** S  
**Dependencies:** E12-S6

**Goal:** (Audit F7, blast-radius.) The `app` service has `mem_limit` but no `pids_limit`, `no-new-privileges`, `cap_drop`, log rotation or read-only root FS; json-file logging is unbounded and MemorySwap is double the limit. These widen any breach and let logs fill the host disk.

**Acceptance criteria:** Compose `app` gains `security_opt: [no-new-privileges:true]`, `cap_drop: [ALL]`, a `pids_limit`, logging `max-size`/`max-file`, and a memswap bound; evaluate `read_only: true` with tmpfs for scratch while keeping `/data` writable; the stack still builds, starts healthy, passes the documented suite, and photo upload/DB writes still work; documented in `docs/operations.md`. Keep uid 1000 non-root and port 24751 unchanged.

**Areas and files:** `docker-compose.yml`, `docs/operations.md`.

---

#### E12-S12 — Upgrade web-push transitive libraries — `[ ]` todo

**Priority:** Should  
**Size:** S  
**Dependencies:** E12-S6

**Goal:** (Audit F4.) `web-push:5.1.2` pulls `jose4j:0.7.9` (DoS/weak-alg advisories) and `async-http-client:2.12.4` (14 advisories incl. a CRITICAL credential-replay and decompression-bomb DoS). Outbound push only; redirects already disabled and VAPID uses the sign path, so exploitability is limited, but the versions should not ship.

**Acceptance criteria:** bump `web-push` to a release pulling jose4j ≥0.9.6 and async-http-client ≥2.16.1, or pin those two transitively; `mvn dependency:tree` confirms the new versions; OSV re-scan clean for them; push subscribe/test/dispatch still work (fake-server tests, no real push service); documented in ADR if the transport changes.

**Areas and files:** `pom.xml`, `push/WebPushTransport.java` if APIs shift; tests; `docs/adr/` if decisions change.

---

#### E12-S5 — Re-encode existing stored photos without metadata (clean-up) — `[ ]` todo

**Priority:** Should  
**Size:** S  
**Dependencies:** E12-S4  

**Goal:** Existing stored photos were accepted under the old validator, which allowed APP0 JFIF and an APP2 ICC profile and rejected every other metadata segment, so stored files can carry an embedded colour profile (Chromium canvas sRGB ICC; no EXIF/XMP/IPTC/GPS was ever stored). Check the photos on the real server data dir with a small read-only scan (count files with metadata/ICC segments), then clean them up safely with an admin-run command/script that re-encodes each photo and preview through the E12-S4 `PhotoSanitizer` and replaces the files only after the new bytes are written and validated (no data loss, backup before clean-up, idempotent, reports counts, never touches DB rows except stored `bytes`/`preview_bytes`/width/height if the re-encode changes them, skips files already clean). Plan and decide in this story whether the clean-up runs automatically at startup (not allowed: no background jobs) or as documented manual maintenance with backup/restore steps; local test data in `/tmp/opencode/*/photos` is throwaway and not part of this story.

**Areas and files:** `scripts/scan-stored-photos.py` (or Java command), operator docs; to be designed when picked up.

---

## 7. Milestones

Completed milestones are archived in [`docs/implementation-archive.md`](docs/implementation-archive.md#completed-milestones) (M0 Foundation done 2026-12-30; M1 Core catalogue, scanning and collection done 2026-12-30; M2 Offline-first done 2026-12-30; M3 Editions, duplicates and corrections done 2026-12-30; M4 Points and ranking done 2026-12-30; M5 Search, wish list and compare done 2026-12-31; M6 Achievements done 2026-12-31; M7 Feed and push done 2026-12-31 — stories complete and archived, real iPhone push verification completed in E9-S2 (done 2027-01-02); M8 Wrapped done 2026-12-31 and archived, real iPhone Wrapped check completed in E9-S2 (done 2027-01-02); Optional backlog (Epic 10) done 2026-12-31 archived (manual staging check documented)).

| Milestone | Scope | Exit checkpoint |
|---|---|---|
| M1 Usable for friends | Epic 1 (E1-S1 to E1-S10) | All stories done; tests/lint/check-docs pass; Done notes updated; first friend can scan, create catalogue entries, upload photos, and view collection on real iPhone. |
| M2 Offline-first | Epic 2 (E2-S1 to E2-S6) | All stories done; tests/lint/check-docs pass; Done notes updated; offline scanning/outbox/sync works on real iPhone with airplane mode. |
| M3 Editions, duplicates and corrections | Epic 3 (E3-S1 to E3-S5) | All stories done; tests/lint/check-docs pass; Done notes updated; merge/undo/delete/correction flows tested with real data. |
| M4 Points and ranking | Epic 4 (E4-S1 to E4-S3) | All stories done; tests/lint/check-docs pass; Done notes updated; rarity formula verified against ADR-011 tables; leaderboard visible on real iPhone. |
| M5 Search, wish list and compare | Epic 5 (E5-S1 to E5-S4) | All stories done; tests/lint/check-docs pass; Done notes updated; typo-tolerant search works offline; wish list persists through sync. |
| M7 Feed and push | Epic 7 (E7-S1 to E7-S5) | All stories done; tests/lint/check-docs pass; Done notes updated; feed events emitted correctly; push notifications delivered on real iPhone home-screen PWA with cooldown/aggregation. |
| M8 Wrapped | Epic 8 (E8-S1 to E8-S2) | All stories done; tests/lint/check-docs pass; Done notes updated; yearly Wrapped computed lazily and immutable; swipeable cards work on real iPhone. |
| M9 Account lifecycle and final polish | Epic 9 (E9-S1 to E9-S3) | All stories done; tests/lint/check-docs pass; Done notes updated; account self-deletion preserves discoveries as "Former member"; admin wipe resets catalogue/activity data while keeping user data; full mobile/accessibility/light-theme polish completed with real iPhone re-check. |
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
- Scanning, photo resizing, search, and Open Food Facts lookups run on the phone; server stores only small data and photos. Exception: every uploaded photo is sanitised on the server (decode, EXIF orientation, sRGB conversion, metadata-free re-encode; ADR-019), and optional member-initiated OFF contributions are proxied through the server per ADR-016 (whitelisted fields only, env-only credentials, disabled without credentials, never overwrite, photo consent/owner, staging only for manual checks).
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
- Photos compressed on phone before upload, validated and sanitised server-side (content-based type, size, dimensions, decode, EXIF rotation, sRGB conversion, metadata-free re-encode; metadata never stored, never rejected for metadata alone; ADR-019), private to logged-in users and never trusted by filename. Maximum 300 KiB per photo, 2048px max dimension; previews generated at 30 KiB max.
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
- Phone does Open Food Facts lookups, search, photo resizing, and barcode scanning; server never calls OFF for lookups and stores only small data and photos. Exception: every uploaded photo is sanitised on the server (decode, EXIF orientation, sRGB conversion, metadata-free re-encode; ADR-019), and optional member-initiated OFF contributions are proxied through the server per ADR-016 (whitelisted fields only, credentials env-only, disabled without credentials, never overwrite, photo consent/owner, staging only for manual checks).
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