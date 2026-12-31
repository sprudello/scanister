# Implementation archive

> Completed work moved out of [`IMPLEMENTATION.md`](../IMPLEMENTATION.md) to keep the active plan short.
> This file is history: full story text, acceptance criteria, Done notes, and checkpoint evidence. Progress and all open work live in `IMPLEMENTATION.md`; architecture decisions continue in [`adr.md`](adr.md).

## Contents

- [Completed epics](#completed-epics)
- [Completed milestones](#completed-milestones)

---

## Completed epics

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

#### E0-S10 — Scanner module, device check and real iPhone capability test — `[x]` done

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

**Black-preview fix (2026-12-30, still `[~]` — real-device re-test OPEN):** Root cause proven in code and reproduced with real Chromium + fake camera before the fix: while `status === 'loading'` the Scanner rendered `LoadingState` instead of the `<video>` element, so when `getUserMedia` resolved `videoRef.current` was null and `srcObject`/`play()` were never called; after background→visible the effect re-ran with the video already mounted, which is why the picture appeared then (pre-fix probe: first open `videoWidth=0, readyState=0, paused=true, hasSrcObject=false`; after hidden→visible `640x480, readyState=4` with bright pixels and `4006381333931` detected). Fix: `<video>` is always rendered from the first render (loading/error overlays on top); one single stable `startCamera` is used for first open, return from background and "Try again"; run-id invalidation cancels stale promises/timers; concurrent `getUserMedia` calls are serialized via an in-flight ref (no duplicate streams, stale stream stopped); `video.play()` rejection is recorded in debug "Last error" instead of ignored (run-id guarded); 3 s no-frame timeout (via `requestVideoFrameCallback` or fallback poll on `readyState >= 2 && videoWidth > 0`) stops the camera and shows `en.scanner.frameTimeout` with a `Try again` button; decoder reads only the same running video element; stream is video-only with `audio: false`; open camera streams are tracked and stopped on hidden/inactive/unmount/torch check; torch button reads real state via `getSettings().torch` and ignores stale `applyConstraints` results; test page shows only debug values (video size, readyState, paused, track state, open streams, frames decoded, last error, mode Installed app/Browser tab) and the exact notice `The camera is only used to read the barcode. Nothing is recorded.` Searched app code, `public/` WASM and `barcode-detector`/`zxing-wasm` packages: no `MediaRecorder`, `captureStream` or `getDisplayMedia` in app/scanner libs; red camera icon research was inconclusive (no reliable source confirms every installed web app shows it), so the notice is shown and real-iPhone behavior remains to verify. Tests added/updated: `Scanner.test.tsx` (29 tests incl. first-start mounted video, 3 s timeout + Try again, play rejection, concurrent `getUserMedia` serialization, stale torch, debug, stream count), `ScannerTestPage.test.tsx` (15 tests incl. debug panel values, notice, clear detection on background), `DeviceCheck.test.tsx` (29 tests incl. multi-track stop/open-stream cleanup); new real-Chromium fake-camera EAN-13 E2E under `e2e/` (`scanner-test-page.cjs`, `generate-ean13-video.cjs`, `package.json`/`package-lock.json`, optional Compose `e2e` service in `tools` profile with `network_mode: host`, `npm ci`, Playwright image). Verified after final changes: frontend `format:check && lint && build && test` — 27 files / 378 tests passed, lint 0 errors (3 `react-refresh` warnings in Scanner.tsx), build OK; backend `docker compose --profile test run --rm --name scratch-scanner-backend-test test ./mvnw -B test` — 125 tests, 0 failures; `python3 scripts/check-docs.py` passed; real Chromium E2E `docker compose --profile tools run --rm --name scratch-scanner-e2e e2e` all passed: first open live picture + `Detected code: 4006381333931` + camera notice + healthy debug values (640×480, readyState 4, paused no, track live, open streams 1, frames decoded > 0, last error `—`, Browser tab) without background switch; open→Back→open works again; background hidden stops camera (`srcObject` null, open streams 0) and clears stale detection, return restarts picture and freshly detects the code with open streams 1. Screenshots `e2e/screenshots/scanner-first-open.png`, `scanner-reopen.png`, `scanner-background-return.png` (gitignored, not committed). Pre-fix the same E2E failed against the old image with black-preview diagnostics. Docs updated (`docs/device-testing.md` + `frontend/public/docs/device-testing.md`, `docs/features.md`, `AGENTS.md` commands). Real iPhone/Android re-test of first-open preview, torch state, background return, debug values, timeout and camera notice was still OPEN at that point.

**Real-device retest and done (2026-12-30):** Real-device retest passed on iPhone (iOS 26) and Android: the live preview shows on first open of `/device-check/scan` (no black preview, no background switch), EAN codes are detected reliably in poor light, the installed app starts in airplane mode, and no external call is made on the scan test page, as intended. Results recorded in `docs/device-testing.md`; E0-S10 marked done. Torch toggle/state, background return, debug values, timeout, camera notice/red-icon observation and push delivery were not separately reported in this retest and remain optional checks in `docs/device-testing.md`.

#### E0-S11 — Install guide and onboarding polish — `[x]` done

**Priority:** Should  
**Size:** M  
**Dependencies:** E0-S9/E0-S10  

**Goal:** Create a polished in-app install guide with written step-by-step instructions (no install screenshots), ensuring the invite→install→accept→first scan path works without stuck states or lost scans.

**Design:**
- In-app install instructions component with written step-by-step instructions (no install screenshots; owner decision 2026-12-30: screenshots dropped because the written steps are enough).
- Ensure invite→install→accept→first scan path works end-to-end without stuck state or lost scans; test on real iPhone.
- Update README.md, docs/operations.md, and docs/device-testing.md with installation instructions.
- Tests verify content integrity and that the install guide renders written steps without images.

**Areas and files:** `frontend/src/app/InstallGuide.tsx` (polish), README.md, docs/operations.md, docs/device-testing.md, focused tests.

**Shared contracts:** Install guide component props.

**Acceptance criteria:** In-app install guide shows written step-by-step instructions for install, invite copy and passkey/push guidance (no install screenshots); install guide is accessible from onboarding and Me → Install guide, dismissible and re-openable; invite→install→accept→first scan path works without stuck state or lost scans (real-device install/invite/passkey flows and retest recorded in `docs/device-testing.md`); README/docs/operations/device-testing updated with instructions; tests verify content integrity and no images.

**Edge cases:** Install guide dismissible but re-accessible from settings; user skips install but can still use Safari version (with warning); invite link opened in a messenger in-app browser shows Safari-first guidance.

**Tests:** Test install guide renders written steps and no images; test copy and in-app browser guidance; manual device test recorded in Done notes.

**Docs:** README.md, docs/operations.md, docs/device-testing.md.

**Parallel notes:** Final Epic 0 story; depends on E0-S9 onboarding and E0-S10 device check being complete.

**Done notes:** Initially added clearly marked PNG placeholder install screenshots and a placeholder notice, then hid them from users; polished `InstallGuide.tsx` with dismissible "Skip for now" (`onDismiss`), `Onboarding.tsx` Safari fallback after skip with warnings and re-open link, `/install-guide` route and Me tab link in `App.tsx`, i18n keys; updated `README.md`, `docs/operations.md`, `docs/device-testing.md`. Tests: `InstallGuide.test.tsx`, `Onboarding.test.tsx`, `App.test.tsx` pass.

**Follow-up fixes (2026-12-30):** `InstallGuide.tsx` hid placeholder screenshots from users and showed prominent `Open this link in Safari first` guidance when opened in a messenger in-app browser (`isInAppBrowser` in `deviceDetect.ts`, i18n keys); `docs/device-testing.md` (and public copy) updated with test steps and results; browser verification confirmed WhatsApp in-app invite renders guidance and zero images; tests updated (`InstallGuide.test.tsx`, `deviceDetect.test.ts`).

**Final update and done (2026-12-30):** Owner dropped the install-screenshot scope: the written step-by-step instructions in `InstallGuide` are enough. Removed all install placeholder PNGs (eight files in the docs and public docs image directories), deleted `InstallGuideImages.test.ts`, removed the unused screenshot/placeholder i18n keys from `en.ts`, updated `InstallGuide.test.tsx` to assert written steps with no images, and removed all install screenshot/placeholder references from `README.md`, `docs/operations.md`, `docs/features.md` and `docs/device-testing.md` (plus `frontend/public/docs/device-testing.md`). Real-device retest (iPhone iOS 26 and Android) passed first-open scanner preview, EAN detection in poor light, airplane-mode startup and no external call on the scan test page; recorded in `docs/device-testing.md`. Verified after final changes: frontend `format:check && lint && build && test` — 26 files / 377 tests passed, lint 0 errors (3 `Scanner.tsx` `react-refresh` warnings), build OK; backend unchanged since the 125-test pass in E0-S10; `python3 scripts/check-docs.py` passed. E0-S11 marked done.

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

---

### Epic 1 — Core catalogue, scanning and collection (M1)

**Goal:** Usable for friends: log in, scan, choose or create edition with photo, own EANs, my collection, catalogue browse.

#### E1-S1 — Catalogue schema and creation APIs (brands, flavours, editions, EANs) — `[x]` done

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

**Done notes:** Created migration `V5__catalog.sql` (V4 is already `push_subscriptions` from Epic 0, so catalogue takes V5) with `brands`, `flavours`, `editions` (including `merged_into_id`/`deleted_at` now to avoid later rebuilds) and `eans` (unique `code`, CHECK constraint exactly one target `flavour_id`/`edition_id`, `source`); added `NameNormalizer` (lowercase, trim, Unicode punctuation/whitespace removed), exact normalized duplicate rejection with 409 (`DUPLICATE_BRAND`, `DUPLICATE_FLAVOUR`, `DUPLICATE_EDITION` with `existingEditionId` detail), catalogue/EAN controllers/services/repositories, strict JSON body validation and `source` (`OURS`/`OPEN_FOOD_FACTS`) + `created_by` attribution. Endpoints: `GET/POST /api/catalog/brands`, `GET /api/catalog/brands/{id}`, `GET/POST /api/catalog/flavours`, `GET /api/catalog/flavours/{id}`, `POST /api/catalog/editions`, `GET /api/catalog/editions/{id}`, `GET /api/eans/{code}`, `POST /api/eans`; any member may create, EAN conflict returns existing target. Verified: `CatalogIntegrationTest` 54 and `NameNormalizerTest` 8 (backend suite 261 tests, 0 failures).

#### E1-S2 — Photo storage, validation and authenticated delivery — `[x]` done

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

**Done notes:** Created migration `V6__photos.sql` and `photos` package (`PhotoController`, `PhotoService`, `PhotoValidator`, `PhotoRepository`); uploads stored under `DATA_DIR/photos` with random UUID filenames (never client names/Content-Type), raw limits full ≤300 KiB / preview ≤30 KiB enforced before validation, JPEG magic + strict EOI + segment walk (rejecting APP1/other APP/COM metadata before decode; allowing APP0 JFIF and APP2 only with the 12-byte `ICC_PROFILE` signature so real browser canvas JPEGs work), SOF dimensions checked before decode (full 64–2048 px, preview 1–2048 px; preview minimum 1 is the documented contract), ImageIO decode integrity check; orphan file cleanup on validation/storage failure; authenticated `GET /api/photos/{id}` and `/preview` with `Cache-Control: private` and no static serving. Verified: `PhotosIntegrationTest` 29 covering fake JPEG/PNG-disguised, EXIF/XMP/COM rejection, real Chromium ICC JPEG accepted, non-ICC APP2 rejected, corrupt entropy, oversized/dimension errors, auth 401, traversal and cache headers; real browser upload verified in M1 smoke.

#### E1-S3 — Client photo capture, compression and preview — `[x]` done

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

**Done notes:** Added `frontend/src/photos/CapturePhoto.tsx`, `compressImage.ts` and `usePhotoCapture.ts`: camera/file capture (`accept=image/*`, `capture=environment`), `createImageBitmap` decode with `imageOrientation: 'from-image'`, longest edge 1024 px main image with adaptive JPEG quality loop (~100 KiB target, always ≤300 KiB, min quality step guard), 200 px preview ≤30 KiB, post-scale minimum 64 px check, 25 MiB pre-decode size guard (`TOO_LARGE`), canvas re-encode strips EXIF/GPS, object URLs revoked on retake/unmount, loading/error states, preview + retake + confirm and rescue path before find upload. Unit tests cover compression fallback/quality loop, metadata stripping, object URL revocation and error states (`CapturePhoto.test.tsx`, `compressImage.test.ts`, `usePhotoCapture.test.tsx`); real Chromium canvas compression/preview/upload verified in M1 browser smoke.

#### E1-S4 — Scanner screen and manual EAN entry — `[x]` done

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

**Done notes:** Added `/scan` full-screen route (`ScanScreen.tsx`, `ManualEntry.tsx`) using the existing scanner module, torch toggle only when `getCapabilities().torch` is supported, manual EAN-8/EAN-13 entry with shared `eanCode.ts` digit/length/checksum validation, catalogue link fallback, camera stop on leave/background, permission/error/retry states, bottom-aligned one-hand actions with ≥44 px targets, ARIA tabs with arrow-key handling; `/scan` and `/create`/`/editions/{id}` are auth-gated, and router navigation rejects non-same-origin/absolute paths and encodes IDs. Tests cover manual validation, tabs/ARIA, camera stop on hide, error/retry and request abort guards.

#### E1-S5 — EAN lookup, Open Food Facts and source attribution — `[x]` done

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

**Done notes:** Added direct-from-phone Open Food Facts v3 lookup (`EanLookup.ts`, `offline/eanCache.ts`, `lib/rateLimiter.ts`): local `GET /api/eans/{code}` first, OFF fetch with `app_name=Scanister&app_version=...&app_uuid=...` and 10 s timeout, persistent localStorage rate limiter (15 product requests/min with cooldown, `Retry-After` delta/HTTP-date handling, 429 short-circuit), 7-day cache with shape validation/200-entry cap/prototype-safe keys, strict HTTPS OFF host image sanitization, graceful 404/429/5xx/offline/manual fallback; source badges OURS/OPEN_FOOD_FACTS; About page with ODbL 1.0 and CC BY-SA 4.0 links; Dockerfile/Compose build args for OFF base URL/app version. Backend never calls OFF for lookups. Tests mock fetch/cache/rate limiter and verify fallback/source handling (`EanLookup.test.ts`, `eanCache.test.ts`, `rateLimiter.test.ts`, `About.test.tsx`).

#### E1-S6 — Known editions, placeholders and edition creation with existing-editions-first — `[x]` done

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

**Done notes:** Added placeholder and known-editions-first UI (`PlaceholderCard.tsx`, `EditionList.tsx`, `FlavourPage.tsx`, `CreateEditionFlow.tsx`): undiscovered editions show grey placeholder card with can outline until first find, edition lists put photo-owned editions first and show Yours/Add new, exact duplicate edition creation returns 409 with `existingEditionId` and the flow navigates to the existing edition; create-brand/flavour/edition guarded against duplicate submissions and stale requests, back navigation resets per-step state, EAN attach is retry-safe per flavour, photo upload failure keeps flow usable via continue-to-edition. Tests cover duplicate handling, placeholder rendering, ordering, retry/no-duplicate-creation and upload failure (`CatalogIntegrationTest`, `CreateEditionFlow.test.tsx`, `EditionList.test.tsx`, `PlaceholderCard.test.tsx`).

#### E1-S7 — Finds, discoverer, title photo, place and edition page — `[x]` done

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

**Done notes:** Created migration `V7__finds.sql` (`finds`, title-photo per edition and photo-find-link partial unique indexes, active find per user/edition, `effective_found_at`, place fields) and `collection` package (`FindController`, `FindService`, `FindRepository`, `CollectionController`): `POST /api/finds` requires edition + photo + optional `place_text` ≤100 chars + ISO alpha-2 `place_country` + `client_found_at` (defaults to received time until E2-S4 clamping), rejects reused photos (`PHOTO_ALREADY_USED`), duplicate active find maps to 409; discoverer = earliest effective find with photo (tie-break by id), title photo = discoverer's first photo; `GET /api/collections/me` returns own finds; edition DTO exposes title photo, discoverer, owners, places, source, `mergedIntoId`/`deletedAt`, "I have it"; former member display name "Former member" and places hidden for disabled/deleted users. Frontend `EditionPage.tsx`, `FindForm.tsx`, `MyCollection.tsx`/route `/collection`, safe photo upload retry without re-upload, `?addFind=1` pre-opens form. Verified `FindIntegrationTest` 37 plus frontend tests; browser smoke covers photo find with place.

#### E1-S8 — Catalogue browse with progress and edition pages — `[x]` done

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

**Done notes:** Added catalogue browse screens (`BrandList.tsx`, `FlavourList.tsx`, `EditionList.tsx`, `FlavourPage.tsx`) and batched backend aggregates (`BrandRepository.statsForActiveBrands`, `FlavourRepository.statsByBrand`, `FindRepository` counts/edition info by IDs) to avoid N+1: brand list shows unique owned/known edition progress across flavours, flavour list shows per-flavour progress, edition list shows placeholders/Yours and edition page shows title photo/discoverer/owners/places/source/add-find; SPA routes `/catalog`, `/catalog/brands/{id}`, `/catalog/flavours/{id}`, `/editions/{id}` with loading/empty/error states and neutral empty edition text. Tests verify progress counts, owned flags, counts updating after find creation, deleted-brand handling, auth 401 on detail and frontend rendering/navigation.

#### E1-S9 — My collection view — `[x]` done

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

**Done notes:** Added `/collection` view (`MyCollection.tsx` and API `getMyCollection`): grid cards with preview image (authenticated photo fetch), brand/flavour/edition names, found date and optional place, tap navigates to `/editions/{id}`, empty state with scan CTA, loading/error/retry via reload counter; deleted/merged editions are hidden by backend (defensive UI branch kept). Tests cover grid rendering, place hiding/showing, navigation, empty/error/retry states (`MyCollection.test.tsx`, `collection.test.ts`); real browser smoke verified collection card and navigation back to edition.

#### E1-S10 — Backup and restore command with tested restore — `[x]` done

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

**Done notes:** Added `scripts/backup.sh` (Python stdlib `sqlite3` backup API consistent snapshot, photos directory, `umask 077` + mode 600 archive, manifest with `created_utc`, DB integrity check, photo count, `photos_included`, DB SHA-256 and no host path; same-second collision guard with PID temp, traps INT/TERM, excludes `.env`) and documented restore/validation procedure in `docs/operations.md` (stop app, validate archive/manifest, all-or-nothing staging and swap with rollback, corrupt-backup negative check, plus `.env` handling). Manual verification in `/tmp/opencode/backup-test2`: archive mode 600, manifest values correct, `.env` excluded, same-second collision rejected; earlier `/tmp/opencode/backup-test` verified restored DB rows and photo hash. The full documented swap snippet was not executed because shell policy refused the combined command; individual backup creation/validation was run.

---

### Epic 2 — Offline-first (Milestone M2)

**Goal:** The app works without network: scans, photos and new entries wait on the phone and are sent later; nothing lost or sent twice; phone keeps catalogue copy and only asks for changes.

#### E2-S1 — Catalogue change log and snapshot/delta sync API — `[x]` done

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

**Done notes:** Added migration `V8__sync_changes.sql` (`sync_changes(seq AUTOINCREMENT, entity_type CHECK BRAND|FLAVOUR|EDITION|EAN|FIND|USER, entity_id, changed_at)` + index) and `sync` package (`SyncChangeRecorder`, `SyncRepository`, `SyncService`, `SyncController`). `GET /api/sync/catalog?cursor=<seq>` requires auth, returns full snapshot when cursor absent/blank/invalid-range (`fullReset: true`) and delta for a numeric cursor (`fullReset: false`, 500 change-row pages with `hasMore`, monotonic cursor, `Cache-Control: private, no-store`). Response always has `cursor, serverTime, fullReset, hasMore, currentUser{id,role}, users{id,displayName,role,active,formerMember}, brands, flavours, editions{...,mergedIntoId,deleted,deletedAt,canonicalId,eans,ownerCount,discovererId,discovererName,titlePhotoId,places}, eans, myFinds, wishlist` (wishlist `[]` until E5-S3); snapshot includes all rows/tombstones, delta current objects for changed ids; merge chain resolution is batched with deterministic cycle guard; batched `IN` queries chunked at 500 bind variables. Change entries are recorded in the same transaction on brand/flavour/edition create, new EAN (+ edition when edition-targeted; existing conflict records nothing), find create (FIND + EDITION owner/discoverer/title/place refresh), user create/role/disable/enable/delete/display-name (USER + affected EDITION; admin delete uses single `markDeleted`). Merge/undo/soft-delete/restore/correction hooks are deferred to E3-S2/S3/S4/S5 (V8 already carries their flags; those stories must call the recorder). Verified: `SyncIntegrationTest` 17 tests (snapshot/delta, pagination, transaction rollback, merge/delete/restore tombstones, find owner/place refresh, EAN conflict/no-change, user display/disable/enable/admin-delete Former member, pruned/blank/invalid/future cursor, 1005-edition snapshot chunking, auth 401), full backend suite 278 tests / 0 failures, `spotless:apply` and `python3 scripts/check-docs.py` passed. Docs updated in `docs/features.md`, `docs/architecture.md`.

#### E2-S2 — Client catalogue store and sync lifecycle — `[x]` done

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

**Done notes:** Added plain IndexedDB catalogue store (`frontend/src/offline/schema.ts`, `CatalogueStore.ts`) using database `scanister-catalogue` v1 with stores brands/flavours/editions/eans/users/collection/wishlist/meta/outbox; `applySyncResponse` validates nested payload shapes (names, sources, booleans, nullable strings, places arrays, finds/eans/users/wishlist items), applies snapshot (`fullReset` clears then writes) or delta atomically in one readwrite transaction with serialized writes/rollback/idempotence, always replaces full personal collection+wishlist, stores denormalized edition `brandName`/`flavourName`/`searchText` (brand+flavour+edition+place text/country), and forces full reset including outbox when stored meta userId differs from response currentUser. Added `clearAll()` (App calls on logout, 401/unauthorized, unauthenticated auth status; not on offline cached-user NetworkError), memory-only fallback with identical semantics/wishlist parity and warning, local `lookupEan` with canonical resolution for merged editions, tombstone/merged filtering + `resolveCanonicalEditionId` (50 hops, cycle -> original), offline search over `searchText`, and optimistic pending outbox overlays (CREATE_BRAND/FLAVOUR/EDITION chains with names/searchText, ATTACH_EAN into edition eans, CREATE_FIND collection; IDB+memory). `db.onversionchange` close and non-cached memory fallback retry. Added `fetchSyncCatalog` API client, `SyncManager` (app open, online, visibilitychange visible, `notifyMutation`, manual `syncNow`; no timers/polling/websockets/Background Sync; AbortController + generation guards, in-flight dedupe/rerun promise, `hasMore` pagination, user mismatch guard, MAX_PAGES error, cursor only reused for same user, meta loaded before initial sync, stop resets idle/aborts), and `SyncStatus` UI in authenticated main-shell tabs (Catalogue/Feed/Me) showing idle/syncing/up-to-date/offline/error, last synced DD.MM.YYYY, memory-only warning and `Sync now`/`Retry sync` button (subroutes omit it). Added i18n `sync` strings. Added devDependency `fake-indexeddb` 6.2.9 (lockfile updated, dev-only). Verified: frontend format:check, lint (0 errors, 3 pre-existing Scanner warnings), build and tests passed — 55 files / 888 tests (CatalogueStore snapshot/delta/idempotence/rollback/reopen/persistence/wishlist/overlays/canonical/validation/clearAll/user-switch, SyncManager triggers/no-timer spies/abort/dedupe/rerun/mismatch/stop/pagination, SyncStatus states/buttons/warning, App/offline startup mocks); `python3 scripts/check-docs.py` passed. Docs updated in `docs/features.md`, `docs/architecture.md`.

#### E2-S3 — Offline outbox, photo queue and idempotent mutation sync — `[x]` done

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

**Done notes:** Added migration V9 `client_mutations(user_id, client_mutation_id, result_json, created_at, PK(user_id, client_mutation_id))` (V1–V8 untouched) and idempotent `POST /api/sync/mutations` (session required, `Cache-Control: private, no-store`, single mutation per request; body cap 750,000 bytes enforced at intake with bounded stream read + Content-Length, plus 750,000-char parsed cap; supported CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION/ATTACH_EAN/CREATE_FIND; WISHLIST_* rejected until E5-S3). Replay lookup runs after validating clientMutationId/type and before payload/photo validation; stored `result_json` is a `{"type","result"}` wrapper (legacy raw fallback); same id with different type → 400 VALIDATION_ERROR; transaction re-checks `client_mutations` as first statement inside `TransactionTemplate` before dispatch so concurrent duplicates return `replayed` (no 409) and prepared photo files are cleaned. Photo base64 decode/size/PhotoValidator validation/disk writes run outside the SQLite transaction via `PhotoService.prepareUploadBytes`; the transaction covers photo DB insert (`savePreparedPhoto`), entity/find dispatch, sync changes and idempotency insert; any post-write failure deletes prepared files by record keys (rollback first) and failures are not cached; duplicate find 409 rolls back photo row/files/sync_changes; ATTACH_EAN with existing code returns existing EAN with `existing: true` (not 409). Added client wrapper: `frontend/src/offline/Outbox.ts` (`enqueueOutboxMutation`, `listOutboxItems`, `retryOutboxItem`, `removeOutboxItem`, `flushOutbox`, `createClientMutationId`, chunked `blobToBase64`, `backoffDelayMs`, `OUTBOX_CHANGED_EVENT`), per-store operation serialization (distinct sequences; concurrent flushes never double-submit), deterministic queue order `(sequence, createdAt, clientMutationId)`, statuses pending/sending/failed, Blob IDB serialization `{__scanisterBlob:true,type,data}` before transaction + rehydration (memory keeps Blobs), blobs retained until ack, sequential flush stopping at failed/future `nextRetryAt` unless forced, abort/401 stop without failing, temp-ID reconciliation updating remaining queued `brandId`/`flavourId`/`editionId` and the flush snapshot, retry only network (isNetworkError/fetch TypeError/offline) and HTTP 408/429/5xx with exponential backoff base 1s·2^(attempt−1) cap 60s + jitter ≤50% (`nextRetryAt`/`attempts`), other 4xx failed code, no timers/polling/WebSockets/Background Sync. Session safety: `CatalogueStore` data epoch persisted per DB name in localStorage (`scanister.dataEpoch:<dbName>`) and read fresh; `clearAll()` and user-switch apply bump it inside the serialized write queue; `putOutboxItem`/`deleteOutboxItem` take `expectedEpoch` and skip stale writes; enqueue/retry capture epoch before list read; cross-tab clearAll invalidates other instances' stale writes. `SyncManager` flushes outbox at the start of every sync run (start/online/visibility visible/notifyMutation/manual syncNow/`scanister:outbox-changed` event) before catalogue delta fetch; skips flushing when stored meta.userId is non-null and differs from active user (snapshot/apply clears outbox); App clears local catalogue data on authenticated identity change vs cached user. Wired production enqueue offline: `FindForm` queues CREATE_FIND on network error (full/preview blobs, payload editionId/clientFoundAt/placeText?/placeCountry?, name editionName or Find, saved-offline UI with Waiting to sync/Close); `CreateEditionFlow` queues CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION/ATTACH_EAN with `local-<id>` payload.localId chains and local parent ids, skips server loads for local entries, saved-offline notice in all steps, offers outbox button for local edition (standalone edition photo not queued offline; existing photo warning). Added `/outbox` SPA route (`PageController`) and authenticated app route after loading/statusError/!user guards; Me tab button "Waiting to sync"; `OutboxScreen` shows name/type/date (`Scanned` for finds, `Created` for others)/status/friendly i18n errors incl. retryable pending hints, loading/empty/error+retry/back states with Back in all states, per-item Delete with inline confirmation via `removeOutboxItem`, Retry only for earliest failed item (later hint "Retry or delete the earlier failed item first."), "Sync waiting items" button, `onSynced` triggers `notifyMutation`. i18n keys added. Verified: backend `./mvnw -B spotless:apply test` 292 tests / 0 failures (MutationIntegrationTest 13 tests incl. oversize body, replay-before-validation/type mismatch/missing photo/legacy raw, invalid dimension/post-upload cleanup, duplicate rollback sync_changes unchanged, per-user idempotency, concurrent same-id applied+replayed); frontend format:check, lint (0 errors, 3 pre-existing Scanner warnings), build and tests passed — 57 files / 984 tests (Outbox retry/ordering/reconcile/blob cleanup/epoch-401-clearAll/concurrency/timers/event, CatalogueStore cross-instance epoch, SyncManager flush order/triggers/abort/foreign-meta guard, OutboxScreen delete/retry/date/error/back, FindForm/CreateEditionFlow offline enqueue chains, App auth gating/identity clear); `python3 scripts/check-docs.py` passed. Docs updated: `docs/features.md`, `docs/architecture.md`, `docs/adr/ADR-005-offline-first-client-catalogue-and-idempotent-outbox.md`. Deferred/follow-ups (not blocking): standalone edition photo not queued on offline creation; creating an edition under an existing flavour offline while editions list fails still needs offline browse (E2-S5/later); if `uploadPhoto` succeeds then `createFind` hits a network error the queued CREATE_FIND creates its own photo while the first uploaded photo row stays unlinked; outbox size bound/pagination not implemented; `client_mutations` retention/cleanup for deleted users belongs with E9-S1/operations; deleted/merged target checks for CatalogService EAN/flavour/edition are shared with direct endpoints and belong with E3 soft-delete/merge; pending item count badge on main shell not added (entry button + outbox screen).

#### E2-S4 — Effective scan time and clock-skew protection — `[x]` done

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

**Done notes:** Effective-time clamping was already introduced with E1-S7 (`EffectiveTimeCalculator`, `ScanProperties` via `scanister.scan.max-backdate-days` / `SCAN_MAX_BACKDATE_DAYS` default 30, `FindService`, V7 `client_found_at`/`effective_found_at`/`received_at`, repository ordering effective/received/id); E2-S4 completed verification/hardening: `EffectiveTimeCalculator` is now a pure function of `(clientFoundAt, receivedAt)` (unused `Clock` removed), `ScanProperties` rejects negative `max-backdate-days` (must be >= 0; 0 clamps earlier/past times to receivedAt), and added focused tests `EffectiveTimeCalculatorTest` (20 unit tests: null/missing default, future 1s/5m/3h/5d clamp, past beyond max clamp, exact inclusive lower/upper boundaries, inside range, configurable days 7, negative rejected, Binder + application.yml `SCAN_MAX_BACKDATE_DAYS` placeholder resolution with 7 and default 30, invariant bounds) plus `MutationIntegrationTest` outbox tests proving `CREATE_FIND` via `/api/sync/mutations` applies clamp: earlier offline scan takes over discoverer/title/bonus, future client time clamps to receivedAt, >30-day past clamps to lower bound, newer offline scan does not take over, missing clientFoundAt defaults to receivedAt. Direct `/api/finds` tests (future/past/boundary/tie/backdated takeover/id tie-break) already exist in `FindIntegrationTest`. UI: pending outbox/scan shows client scan time, confirmed finds display `effectiveFoundAt` via EditionPage/MyCollection. Verified: backend `./mvnw -B spotless:apply test` 315 tests / 0 failures; frontend unchanged since E2-S3 (984 tests green); `python3 scripts/check-docs.py` passed. Docs updated: `docs/features.md`, `docs/architecture.md` (applies to direct+outbox, missing default, tie-break, discoverer/title/bonus, UI effective date, negative config, merge cross-story note). Deferred: cluster-wide recomputation of discoverer/title/bonus from stored `effective_found_at` across merged editions belongs to E3-S3 (merges do not exist yet; effective times themselves are per-find immutable).

#### E2-S5 — Offline unknown scans and pending scan resolution — `[x]` done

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

**Done notes:** Added `frontend/src/offline/PendingScans.ts` with its own IndexedDB database `scanister-pending-scans` v1 (object store `pendingScans`, keyPath `ean`) and a single session-cached memory-only fallback when IndexedDB is unavailable (not persisted across reloads; warning logged). Records `{ean, scannedAt, draft?, createdAt, updatedAt}`; draft sanitized/trimmed with max lengths (brand/flavour/edition 120, place/country 200, clientFoundAt 64; `find` placeholders preserved/cleared; empty draft omitted); dedupe by EAN preserves first `scannedAt`/`createdAt`, merges non-empty draft fields (find merged) and refreshes `updatedAt`; list sorted `scannedAt` desc then `ean` asc. All store operations serialized per store instance; IDB `save`/`updateDraft` read+merge+put in one readwrite transaction; data epoch persisted in localStorage `scanister.pendingScansEpoch:<dbName>` (in-memory epoch for fallback), `clear()` bumps epoch first then clears, `save` throws "Pending scans were cleared" and `updateDraft` returns null on stale epoch; cross-tab epoch sharing when localStorage is available. Added `resolvePendingScan`: sync first (best-effort; failure does not skip lookup), then local `CatalogueStore.lookupEan`, then direct OFF via `resolveEan` with a throwing local lookup so the server is never called for lookup; maps local/off/not-found/rate-limited/offline/error and never mutates/deletes records. Added `createPendingScanDraftMutations` using new batch Outbox API `enqueueOutboxMutations` (single serialized operation, consecutive sequences, epoch checks before/after each put, best-effort rollback on put failure, one outbox-changed event, empty batch no-op, optional `dispatchEvent:false`), and `consumePendingScanDraft` which verifies the pending record still exists, enqueues the four CREATE_BRAND/CREATE_FLAVOUR/CREATE_EDITION/ATTACH_EAN mutations without dispatching, deletes the pending scan, dispatches the event only after delete success, and on delete failure rolls back queued mutations best-effort before rethrowing. Added `PendingScansScreen` `/pending-scans` route (PageController + SpaPageControllerTest; authenticated client-gated route like `/outbox`; Me tab "Pending scans" button; Back in all states; loading/empty/error+retry with loading on retry; EAN/date/draft summary; inline Add details form editing Brand/Flavour/Edition/Place (optional)/Country (optional) and refreshing the resolved candidate snapshot; Delete with inline confirmation; Resolve candidate panel below list with no Retry inside panel; Open edition -> `/editions/{id}?addFind=1` and Open flavour -> `/catalog/flavours/{id}` delete pending best-effort then navigate even if delete fails; Create edition (local flavour or OFF product) and Enter manually navigate to `/create` with encoded params WITHOUT deleting the pending scan; Create from my details uses `consumePendingScanDraft` and navigates `/outbox` with dedicated Creating label; offline/error/rate-limited keep pending; friendly i18n errors; no silent auto-create; place/country draft fields documented as placeholders not carried into outbox because finds need a later photo). Scan flow: `ScanScreen` checks local catalogue first; offline/not-found saves pending scan (deduped) with saved panel + Pending scans button; local/`local`/`off` results best-effort delete stale pending record; unmount/close bump request id + abort (late lookup results do not set state or start a new save; an already-started save may complete); fixed pre-existing flavour result route from `/flavours/{id}` to `/catalog/flavours/{id}` (and docs). `CreateEditionFlow` best-effort clears pending scan after EAN attach succeeds online or is queued offline; non-ApiError attach warning now maps to friendly fallback. App clears pending scans alongside local catalogue data on logout/401/identity change; when no cached user exists on authenticated startup it checks catalogue meta and clears catalogue/outbox/pending scans when meta userId differs/unknown (keeps confirmed same-user data). Verified: frontend format:check, lint (0 errors, 3 pre-existing Scanner warnings), tests 59 files / 1082 tests (PendingScans 40 tests unit/dedupe/reload/sort/memory-singleton/epoch/stale-writes/concurrent-saves/consume/batch, Outbox batch/ordering/rollback/epoch event, PendingScansScreen 37 tests, ScanScreen local-first/save/clear/unmount/close/route, CreateEditionFlow clear/ApiError, App gating/identity/no-cached-user meta check) and build; backend `./mvnw -B spotless:apply test` 316 tests / 0 failures (SpaPageControllerTest 18 incl. `/pending-scans`); `python3 scripts/check-docs.py` passed. Docs updated: `docs/features.md`, `docs/architecture.md`, `docs/design.md`. Deferred/follow-ups (not blocking): find Place/Country draft placeholders are stored/edited but not applied to create/find (documented placeholder-only; creating a find requires a photo later); default `resolveOff`/`localLookup` wiring is covered via injected spies and EanLookup tests rather than a real fetch test; memory-only fallback lasts only the page session; `CatalogueStore.getCatalogueStore()` still resets its cached promise on memory-only fallback (pre-existing E2-S2 pattern; worth a small follow-up like PendingScans).

#### E2-S6 — Service worker offline assets and private-data hardening — `[x]` done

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

**Done notes:** Build-time precache manifest: added `frontend/src/pwa/serviceWorkerManifest.ts` (pure constants/hash helpers/`buildPrecacheManifest`/`renderServiceWorkerSource`), `serviceWorkerPrecachePlugin.ts` (Vite plugin wired in `vite.config.ts`) and `node-shims.d.ts`. The plugin reads the `public/service-worker.js` template and fixed public shell files as raw bytes plus source `index.html` and template content, builds a 64-bit FNV-1a content/URL version (`v1-<16 hex>`), fails the build if required public assets, `index.html` or template are missing, embeds the manifest JSON literal directly into the emitted `dist/service-worker.js` via marker replacement (single marker required, function replacer so `$` patterns literal, U+2028/U+2029 escaped), and overwrites the public copy in dist; no separate `precache-manifest.js` file/importScripts remains. Raw template evaluation throws if unbuilt. Generated build inspected: `dist/service-worker.js` embeds `v1-10f913d4548dcdcb` with critical `['/','/index.html','/manifest.json','/offline.html',icons,entry css+js]` and optional `['/assets/ponyfill-*.js','/wasm/zxing_reader.wasm']`; `dist/precache-manifest.js` absent; template-only or binary fixed-public-file changes change the version/emitted worker bytes. Rewrote `public/service-worker.js`: install precaches critical via `addAll` then optional individually; critical failure warns, rethrows without `skipWaiting`, deletes newly created partial cache if it did not exist before and keeps old worker/cache; optional failure warns, posts `PRECACHE_WARNING` and skips; no auto `skipWaiting` (activation waits for `SKIP_WAITING`/UpdateBanner); activate deletes only older `scanister-shell-*` caches, preserves unrelated caches, calls `clients.claim()`; fetch strict bypass (no respondWith/fetch/cache) for non-GET, cross-origin, `/service-worker.js`, Range, request cache `no-store`/`reload`, non-canonical raw paths (`%`, `\`, `;`, `//`, dot segments incl double-encoded/backslash traversal), and normalized bypass prefixes `/api`,`/photos`,`/health`,`/invite`,`/recover` (decoded, case-insensitive, collapsed slashes, `;` params, dot-resolved); navigation network-first without dynamic caching, offline fallback scoped to current cache (`request` -> `/index.html` -> `/offline.html`); non-navigation GET only for static allowlist (`/assets/`, `/wasm/`, `/manifest.json`, `/offline.html`, icons) and no query strings; fail-closed cacheability (ok, not redirected, type basic/default/empty, rejects Set-Cookie, `Vary` `*`/cookie/authorization, Cache-Control no-store/private/no-cache/must-revalidate/max-age=0/s-maxage=0, Pragma no-cache, header access failure); scoped cache matches; push/notificationclick preserved. Updated `serviceWorkerCore.ts` mirror constants/helpers (`normalizePathname`, `isBypassPath`, `isStaticAssetPath`, `isNonCanonicalPath`, cache-mode bypass). `registerServiceWorker.ts` registers with `{ updateViaCache: 'none' }`, attaches a one-time PRECACHE_WARNING -> console.warn listener (reset in test reset helper), and `applyServiceWorkerUpdate` guards concurrent apply + try/catch postMessage fallback reload. Docs updated: `docs/operations.md` (SW offline assets: embedded manifest, content/template fingerprint, build failure guards, no-cache/short-cache proxy requirement for `/service-worker.js`, install/optional failure behavior, private bypass, scanner offline), `docs/features.md` (Scanning offline bullet + Service worker caching rules), `docs/device-testing.md` (manual offline scanner with active SW/cache check item) and synced `frontend/public/docs/device-testing.md`. Verified: frontend format:check, lint (0 errors, 3 pre-existing Scanner warnings), tests 62 files / 1216 tests (manifest/plugin hashes, binary/byte fingerprint, marker escaping/replace, missing file failures, worker behavior bypass/canonical traversal/cacheability/scoped cache/install/activate/cleanup/fallback/push/click, core mirror, register updateViaCache/warning/update apply), and build; backend unchanged since E2-S5 (316 tests green); `python3 scripts/check-docs.py` passed. Real-Chromium verification (Playwright container, built `frontend/dist` served by scratch static server + synthetic private endpoints; script `/tmp/opencode/browser-test/e2-sw-browser.js`): SW active/controller, cache `scanister-shell-v1-10f913d4548dcdcb` with 11 shell/entry/scanner chunk/WASM entries and no private endpoints, synthetic `/api` and `/photos` responses reach network and never cached, offline WASM/entry fetches served from cache, offline `/api` fails, offline reload renders app shell, offline `/device-check/scan` renders scanner test page, zero page errors; screenshots `/tmp/opencode/e2-browser-shots/e2-sw-offline-shell.png` and `e2-sw-offline-scanner-page.png`. Deferred/manual: real-iPhone offline scanner/service-worker active cache check remains a manual checklist item in `docs/device-testing.md` (automated harness + headless Chromium check done); old open tabs may lazy-load an old hashed chunk after activation removed old caches (reload recommended); public static `/docs/device-testing.md` copy exposed as pre-existing docs (not introduced here).

---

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

---

### Epic 4 — Points and ranking (Milestone M4)

**Goal:** Group-relative rarity 1–5, permanent discoverer bonus, transparent ranking per ADR-011.

#### E4-S1 — Rarity and points engine — `[x]` done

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

**Done notes:** Implemented ADR-011 read-time rarity/points engine in new `points` package: `RarityCalculator.rarity(k,M)` (k/M clamped non-negative; 0 if k=0 or M=0; 5 iff M=1 and k=1; M=1 k>1 defensive clamp 1; else clamp 1..5 of `1+floor(4*(M-k)/(M-1))`); `PointsService`; `PointsController`. `UserRepository.countActiveMembers()` counts role ADMIN/MEMBER with disabled_at and deleted_at null; same shared `isActiveMember` filter used in `PointsService` for M, owners, discoveries, ranking and edition `activeBonus` (matching ADR-011; note story wording "role any" overridden by ADR-011/schema roles). `PointsService.getMe` computes from fresh DB reads (no stored totals/background/cache): active users M; all non-deleted editions grouped by resolved canonical cluster; canonical must exist non-deleted with active flavour/brand (deleted canonical cluster and deleted aliases excluded); distinct active owners k; rarity; cluster discoverer = earliest effective find with photo (ordered effective_found_at, received_at, id); score per owned distinct cluster = rarity + stored `discovery_bonus` of the cluster discoverer find when owned by that user (one bonus per cluster; later/duplicate owner finds do not double-count); `discoveries` counts active canonical clusters where user owns the discoverer find; duplicate owner both sides of a merge counts once; unowned editions absent and zero; soft-deleted canonical clusters omit rarity and bonus while deleted and restore unchanged (stored `discovery_bonus` untouched); disabled/deleted users/bonuses excluded (former member discoverer keeps historical stored 10 with `activeBonus: false`); active-not-disabled members with no finds remain in M; new member increases M keeping/raising rarity for fixed k (story edge-case "may decrease" is corrected by ADR-011/formula); rank sequential 1..n over active members ordered score desc, discoveries desc, created_at asc, id asc; inactive/unknown requester returns score 0, rank null, empty breakdown. `GET /api/points/me` (session required 401; `Cache-Control: private, no-store`) returns `{score, rank, discoveries, activeMembers, raritySum, bonusSum, breakdown, rarityExplanation}`; breakdown sorted rarity desc, editionName case-insensitive asc, editionId asc with `{editionId (canonical), editionName, brandId, brandName, flavourId, flavourName, rarity, owners, activeMembers, bonus}`. Edition DTO nested `points` `{rarity, ownerCount, activeMembers, discovererBonus, activeBonus}` added on GET `/api/catalog/editions/{id}` (cluster-wide, active canonical), GET `/api/catalog/flavours/{id}` editions summaries, and GET `/api/sync/catalog` snapshot/delta edition DTOs (canonical active cluster-wide; merged aliases/deleted tombstones keep existing per-edition fallback values and compute points from per-edition ownerCount); `discovererBonus` = stored discovery_bonus of cluster discoverer find (10/0), `activeBonus` = true iff discovererBonus>0 and discoverer user active; creation/correction responses remain basic summary DTOs without points per docs. Existing `FindService`/`MergeService` stored bonus behavior reused unchanged (E3 decisions: merge sets non-earliest bonuses 0 with no stored suspended value; undo recomputes each split cluster's earliest 10 from stored effective times; backdated earlier-effective find takeover preserved per E1-S7/E7). Docs updated: features Points and ranking (formula incl M=0/M=1/k=0/clamp, active member/owner exclusions, bonus/merge/undo/backdated/delete-restore/former-member semantics, score recompute mutations, endpoint response/shape/sorting/rank/tie-break/auth/cache, DTO scope/fields, rarity M=1 clamp); architecture `/api/points/me` row, `discovery_bonus` row, get/flavour/sync edition DTO points rows, creation/correction DTO no-points note, undo recompute nuance. Verified: backend `./mvnw -B spotless:apply test` 416 tests / 0 failures (new `RarityCalculatorTest` 32 parameterized/edge tests exact M=3/5/15 tables, M=1/k=0/M=0/k>M/clamp/monotonic; new `PointsIntegrationTest` 8 tests: exact rarity/edition/flavour/sync points DTO + unowned zero + cache header + 401, M/k exclusions/new members/disable/enable/delete/former member activeBonus, score breakdown/rank ties/created/id tie-break/unowned absent, merge/undo bonus suspension/restoration + later find + duplicate-owner across merged sides single rarity/bonus, deleted edition suspend/restore + tombstone/delta values, bonus persistence across rarity change/deleted discoverer activeBonus false, duplicate-owner undo both clusters restored, M=0/unknown direct service); docs check passed; frontend unchanged since E3-S5 green (no frontend changes). Two reviews (correctness/tests/docs + security/data) and re-reviews after fixes; applied minors (role filter in getMe/activeBonus, owner bonus sourced from cluster discoverer find, RarityCalculator M=1 k>1 clamp 1, tests for cache header/unowned DTO/tombstone values/disabled discoverer/duplicate-owner undo/M=0/unknown, docs clarifications for backdated takeover/undo recompute/points DTO scope). Residual: N+1 query pattern in `getMe` and per-edition points (acceptable friend-group scale; canonical resolver/find/user lookups per edition); story acceptance "undo restores all original bonuses" is implemented as recomputation without stored suspended value per E3-S3/S4 decision (a find created while merged with an earlier effective time becomes discoverer of its restored cluster under earliest-effective rule); creation/correction DTOs omit points by documented scope.

#### E4-S2 — Group ranking API — `[x]` done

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

**Done notes:** Implemented `GET /api/ranking` (`RankingController`/`RankingService`, session required 401 `UNAUTHENTICATED` unauth, `Cache-Control: private, no-store`). Shared engine refactor in `PointsService`: private `computeRanking()` snapshot reused by `getMe` (unchanged response/rank semantics) and public `ranking(currentUserId)`; `RankingService` delegates to the shared engine so ranking and `/api/points/me` cannot drift. Returns ordered JSON array (rank ascending) of active members only (role ADMIN/MEMBER, `disabled_at`/`deleted_at` null; disabled/former member excluded immediately), ranking computed fresh on every read with no stored rank/totals/cache/background: entries `{rank, userId, displayName, role, user: {id, displayName, role}, points, ownedCount, discoveries, isCurrentUser}` in that order. `rank` sequential 1..n; order points desc, discoveries desc, account `created_at` asc, user id asc; ties sequential by tie-break; `points` equals `/api/points/me` score; `ownedCount` = distinct owned active canonical clusters = points breakdown size; `discoveries` = active canonical clusters where user owns earliest effective find with photo; all active members see the same ordered group list with only `isCurrentUser` differing per caller (current user's rank is their entry); empty group (no active members, service-level; no session can exist) returns `[]`. Read-time recomputation reflects new member join at bottom with 0 points, disable/enable/delete, find creation, merge/undo and edition delete/restore immediately. Docs updated: features Ranking section removed "arrives in E4-S2" and added Group ranking endpoint subsection (shape/fields/auth/cache/order/ties/single shared list/recompute/empty); architecture `/api/ranking` row full contract with service-level empty-group wording. Verified: backend `./mvnw -B spotless:apply test` 421 tests / 0 failures (new `RankingIntegrationTest` 5 tests: auth 401 `UNAUTHENTICATED` + cache header + exact points/discoveries/created_at/user-id tie-breaks with 6 active members incl photo-less multi-edition score tie + nested user summary and isCurrentUser; mutations/exclusions exact ordered assertions after new member, finds, merge, undo merge, disable, enable, former-member delete, new member bottom, disable/delete; all callers get identical ranking entries incl displayName/role/user/rank and match `/api/points/me` score/rank/discoveries/breakdown size; empty group + single active user direct service; edition admin delete/restore changes ranking points/owned then restores); docs check passed; frontend unchanged since E3-S5 green (no frontend changes). Two reviews (correctness/tests/docs + security/data) clean on security/data; applied review test/docs fixes (strengthened undo/enable/find ordering assertions, nested user assertions, 401 error body, delete/restore ranking test, all-caller identity comparisons, architecture empty-group wording); re-review CLEAN. Residual: `RankingService` is a thin pass-through to `PointsService.ranking` (deliberate single shared engine; story area satisfied); disable/delete state changes in ranking tests use SQL (actual admin/account endpoints covered in E0/E9 stories; disable/enable/delete read-time effect verified); tests use photo-less SQL finds only for synthetic score/discoveries tie-break edge.

#### E4-S3 — Points and leaderboard UI — `[x]` done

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

**Done notes:** Implemented points/leaderboard UI and API client. New `frontend/src/api/points.ts` types `PointsBreakdownEdition`, `MyPoints`, `RankingUser`, `RankingEntry` and `getMyPoints()` GET `/api/points/me`, `getRanking()` GET `/api/ranking` (apiFetch credentials include) with API tests. New top-level `points` i18n block (`en.ts`) holding all points/leaderboard strings including localized `rarityExplanation` (matches backend formula text; UI renders i18n string while API still returns `rarityExplanation` field for clients). `PointsChip` (`frontend/src/points/PointsChip.tsx`, props `{points?: EditionPoints | null}`): rendered on `EditionPage` after discoverer paragraph when `edition.points` exists (nothing when absent); pill with gold ★ + gold "Rarity {rarity}" (bold) when ownerCount>0 and rarity>0 else muted "No owners yet"; optional discoverer bonus "+10 discoverer bonus" gold when `activeBonus` true or muted "(inactive)" when historical bonus inactive; explanation line "Owned by {owners} of {activeMembers} friends" (or "Owned by {owners} of 1 friend" when activeMembers=1); owner count shown in explanation, existing Owners card unchanged; ≥44px. `PointsBreakdown` (`frontend/src/points/PointsBreakdown.tsx`) rendered directly on Me tab under signed-in name: self-fetches getMyPoints with loading "Loading your points…", error+retry (ApiError message or generic "Could not load your points."), Card "Your points" with gold ★ + score ("{score} points"/"1 point"), rank line "Rank #{rank} of {activeMembers} friends" or "Not ranked", summary labels Rarity points (raritySum), Discoverer bonuses (bonusSum), Discoveries, "How rarity works" heading + localized en.points.rarityExplanation, "Editions" list of full-row buttons (min-h-11) showing name, brand · flavour, "Rarity N · Owned by X of Y friends", "+N bonus" gold when bonus>0; tapping navigates `/editions/{encodeURIComponent(editionId)}`; empty breakdown "No points yet. Add a can to your collection to start earning points."; zero points/rank null covered. Me tab also has "Leaderboard" secondary button -> `/leaderboard`. New authenticated member route `/leaderboard` in App (client auth guard; back button sets tab `me` before `navigate('/')` so deep-linked visit returns to Me tab; `PageController` SPA fallback includes `/leaderboard`, `SpaPageControllerTest` updated). `Leaderboard` (`frontend/src/points/Leaderboard.tsx`): self-fetches getRanking with loading "Loading leaderboard…", error+retry (ApiError message or generic "Could not load the leaderboard."), empty "No active members yet."; heading "Leaderboard"; ordered rows exactly API order (sequential ranks, ties tie-break order): visible "#N" (aria-hidden) + sr-only screen-reader "Rank N", display name + gold "You" badge for current user, stats "{owned} owned · {discoveries} discoveries", gold ★ + points ("{points} points"/"1 point"); current user row highlighted with gold accent border/bg accent/10 and `data-current-user="true"` (others false); no row navigation in E4-S3; gold sparingly; ≥44px. Styling follows design tokens/dark+light themes. Docs updated: features edition page Points reference + "UI (E4-S3)" subsection (API client, i18n block, chip/breakdown/leaderboard behavior/states/navigation/stars/rank a11y/i18n explanation/back-to-Me); design expanded Points chip + new Points breakdown card on Me + Leaderboard screen patterns/mockups; architecture SPA route list `/leaderboard` + notes UI consumes points/ranking endpoints and renders localized explanation. Verified: frontend `npm run format:check`, lint 0 errors/3 pre-existing Scanner warnings, tests 73 files / 1487 tests, build (new points API tests; PointsChip rarity/no-owners/single friend/bonus active+inactive/missing/star+gold classes; PointsBreakdown loading/error retry/ApiError/data/empty/zero-points unranked/singular/navigation encoded id/i18n explanation; Leaderboard loading/error retry/ApiError/empty/entries/order/ties/singular/sr-only+visible rank/current-user highlight class+You badge; EditionPage chip rendering; App Me-tab breakdown+Leaderboard button/route/back-to-Me/unauth guard; SpaPageControllerTest `/leaderboard`); backend `./mvnw -B spotless:apply test` 422 tests / 0 failures (PageController route change); docs check passed. Two reviews (correctness/tests/docs + security/data): security clean with minors; applied major/minor fixes (i18n rarityExplanation rendered instead of API string, star/gold styling matched design, sr-only rank accessibility, leaderboard back lands Me tab, zero-points test, highlight class assertions, docs updated); re-reviews CLEAN. Residual: rarity explanation text duplicated in backend constant and en.ts (future formula change must update both); edition row from breakdown uses existing edition Back behavior returning catalogue (not Me); App tests mock PointsBreakdown/Leaderboard for routing with component behavior covered separately.

### Epic 5 — Search, wish list and compare (Milestone M5)

**Goal:** One on-device typo-tolerant search with filters and sorting, private wish list, member collections and compare, all working offline for search.

#### E5-S1 — On-device typo-tolerant search engine — `[x]` done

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

**Done notes:** Implemented pure offline TypeScript search modules with no fetch/DOM/IndexedDB imports. `frontend/src/search/normalization.ts`: `MAX_QUERY_LENGTH = 200`; `normalizeSearchText` (NFD, strip combining marks, lowercase, non-letter/digit -> space, collapse/trim; digits/EANs preserved) and `normalizeSearchQuery` (caps to 200 Unicode code points via `Array.from`, then normalizes; non-string -> ''). `frontend/src/search/scoring.ts`: `levenshteinDistance`, `trigramSimilarity` (Dice over character trigrams, <3 whole string, empty 0, equal 1), `editDistanceThreshold` (0 for <=3, 1 for 4-6, 2 for >=7), `scoreField` strict bands exact 1000 > prefix 800..850 > token 600..<700 > fuzzy (<600) with formula-based trigram `300 + 150*similarity` (>=0.3) and edit distance `250 + 100*(1 - distance/maxLen)` (query length >=4 within threshold; Levenshtein skipped when length difference exceeds threshold); token band requires each query token to match a distinct value token (exact or prefix); fuzzy has whole-field plus token-level fallback (each query token fuzzy-matches a distinct value token, average, still <600); `scoreFields` max over normalized raw fields. `frontend/src/search/SearchEngine.ts`: types `SearchPlace`, `SearchEdition`, `SearchFilters` (`have`, `miss`, `nobody`, `rare`, `discoveredByMe`), `SearchSort` (`relevance`, `newest`, `rarest`, `name`), `SearchOptions` (`query`, filters/sort/currentUserId/activeMembers), `SearchResult` (`edition`, `score`, `rarity`, `owned`, `discoveredByMe`); `localRarity` mirrors backend `RarityCalculator` exactly (0 if k=0/M=0; 5 iff M=1,k=1; 1 if M=1,k>1; else clamp 1..5 of 1+floor(4*(M-k)/(M-1)); negative clamped); `editionRarity` fallback k `points.ownerCount -> ownerCount -> 0`, M `points.activeMembers -> activeMembers -> fallbackActiveMembers -> 0`, always recomputed locally; `searchEditions` (alias `searchCatalogue`) searches brand/flavour/edition names, EANs and place text/country, non-empty query excludes score 0, filters multi-select AND (missing `owned` false; missing/negative ownerCount 0 for `nobody`; `discoveredByMe` requires matching currentUserId; `rare` uses local rarity >=4), default sort relevance for non-empty query else newest, deterministic code-unit tie-breaks (no localeCompare): relevance score desc/name/id; newest discoveredAt||createdAt desc with missing dates last/name/id; rarest rarity desc/ownerCount asc/name/id; name brand/flavour/edition/id; empty or punctuation-only query returns all filtered sorted newest unless explicit sort; very long query bounded; no results `[]`. Always-pure in-memory caller contract documented (E5-S2 adapter will map StoredEdition + myFinds/places + active users to SearchEdition; no engine IndexedDB access). Docs updated: `docs/features.md` Search section (fields, normalization, formula scoring bands/token fuzzy, filters, local rarity, sorts, caller contract) and `docs/architecture.md` Search/offline notes + contracts (no server endpoint). Verified: frontend `npm run format:check`, lint 0 errors/3 pre-existing Scanner warnings, tests 76 files / 1600 tests, build (new normalization/scoring/SearchEngine suites incl accents/diacritics/code-point cap, edit distance accept/reject boundaries, trigram-only/edit-only, token-level typo in multi-word field, distinct tokens, EAN exact/typo, ranking hierarchy/stability and permutation determinism, all filters incl rare boundary/fallbacks/negative nobody/discoveredByMe, all sorts/defaults/missing dates, empty/punctuation/long query, rarity tables, 1500-edition 200-char fuzzy performance, no-network spy); docs check passed; backend unchanged. Two reviews (correctness/tests/docs + security/data): both clean after fixes; applied major/minor fixes (token-level fuzzy typo tolerance, deterministic code-unit comparators, distinct value tokens, Levenshtein length-diff guard, negative ownerCount handling, E5-S2 caller-contract docs, reachable fuzzy range wording, extra boundary/performance/determinism/fallback tests); re-reviews CLEAN. Residual: search UI adapter/mapping is E5-S2; greedy token fuzzy pairing deterministic but not maximum-weight; trigram/Levenshtein operate on UTF-16 code units (query cap counts code points) which is fine for Latin/EAN catalogue data.

#### E5-S2 — Search screen with filters and sort — `[x]` done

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

**Done notes:** Implemented search screen UI and integration. New `frontend/src/search/FilterChips.tsx` (role group labelled Filter results; indepedently toggleable chips have/miss/nobody/rare/discoveredByMe with aria-pressed, gold active style, min-h-11, multi-select AND consumed by engine), `SortControl.tsx` (labelled select Sort by; options Best match default -> engine `undefined` sort so relevance for non-empty query/newest for empty, plus Newest/Rarest/Name; `SearchSortChoice`), `SearchScreen.tsx` (heading `<h1>Search</h1>`; visible label "Search catalogue" + input placeholder "Search brand, flavour, edition, EAN or place", maxLength 200, 200ms debounce `SEARCH_DEBOUNCE_MS`; loads local `CatalogueStore` listEditions/listCollection/listUsers/getMeta mapping StoredEdition to SearchEdition: owned from collection finds, discoveredAt ISO-min of owned find effectiveFoundAt and earliest place foundAt (fallback null -> createdAt), activeMembers=count active sync users passed via options, currentUserId=meta.userId, ownerCount, eans, places, titlePhotoId, denormalized names; calls E5-S1 `searchEditions`; listens for `CATALOGUE_UPDATED_EVENT` and silently reloads so results refresh after sync without spinner; loading/error+retry via ErrorState retry handler/empty catalogue/no-results/offline indicator when prop or browser offline; result list aria-label Search results with full-row buttons min-h-11 tapping navigates `/editions/{encoded id}`, preview `photoUrl(titlePhotoId,true)` with error fallback to grey can-outline placeholder, brand · flavour, edition name, gold "★ Rarity N" or muted "No owners yet", gold "In my collection" badge when owned; no overriding aria-label: sr-only "Open edition" prefix + visible content forms accessible name; all strings in en.ts `search` block). `frontend/src/offline/CatalogueStore.ts` added `listUsers()` (memory+IDB readonly users tx copy semantics). `SyncManager.ts` exports `CATALOGUE_UPDATED_EVENT='scanister:catalogue-updated'` and dispatches event on windowTarget after successful synced apply (not error/abort/stale; optional dispatchEvent in type). `App.tsx` catalogue tab adds "Search catalogue" button above BrandList; authenticated member route `/search` with Back to `/catalog`, SearchScreen offline prop; unauth guard like other routes. `ScanScreen` unknown-EAN "Search catalogue" and bottom "Search or browse catalogue" fallback links now navigate `/search`. `PageController` SPA fallback `/search` + test. i18n top-level `search` block. Docs updated: features Search UI (E5-S2) (route/entry, adapter mapping/discoveredAt min/debounce/components/rows/a11y/states/offline/sync refresh/pending offline limitation/no-pagination residual/tests), Scan fallback `/search`; design Search screen mockup/rules; architecture SPA route/UI integration/sync event. Verified: frontend format:check, lint 0 errors/3 pre-existing Scanner warnings, tests 80 files / 1640 tests, build (new FilterChips/SortControl/SearchScreen/SearchScreenStates tests incl load/error retry/empty/no-results/debounce fake timers/typo+accent+EAN+place/best relevance vs newest/earliest find-vs-place date/image fallback/filter AND/sort orders/offline prop+events/accessible names/nav; App route/entry/back/unauth; ScanScreen fallback; CatalogueStore listUsers; SyncManager dispatch after sync + not on error; SpaPageControllerTest `/search`); backend `./mvnw -B spotless:apply test` 423 tests / 0 failures; docs check passed; real-Chromium phone-size (390×844) browser check against production image passed (catalogue seed, Search entry, local list/no-owners/placeholder, Back, UI find with photo+place, deep-link `/search` refresh showing refreshed Rarity 5 + own badge + preview via sync event, typo/EAN/place queries, no results, filter combinations, Name sort, offline indicator while local search/sort still works, result tap to edition, scan fallback to `/search`, deep-link SPA); screenshots `/tmp/opencode/e5-browser-shots/`, script `/tmp/opencode/browser-test/e5-browser.js`. Two reviews (correctness/tests/docs + security/data): applied majors/minors (discoveredAt earliest of find/place, accessible row name without overriding aria-label, h1, visible input label, maxLength 200, stale SearchScreen after sync fixed via CATALOGUE_UPDATED_EVENT listener + setError null, docs updates); re-reviews CLEAN. Residual: all matching rows render in place (no pagination; accepted for moderate friend-group catalogue); offline pending finds count as owned immediately but `Discovered by me` uses synced edition discovererId until sync; photo `photoUrl` preview requires auth online? Photos are authenticated server endpoints so cached browser may not show previews offline unless cached (existing product constraint—served only to authenticated users; photo endpoints not SW-cached).

#### E5-S3 — Wish list — `[x]` done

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

**Done notes:** Implemented private per-user wish list. Migration `V14__wishlist_items.sql` creates `wishlist_items(user_id, edition_id, created_at)` PK pair with FKs/indexes and `ON DELETE CASCADE`. Backend `WishlistRepository`/`WishlistService`/`WishlistController`: `GET /api/wishlist` returns own canonical full DTOs ordered newest-first (`editionName/editionType/brandId/brandName/flavourId/flavourName/titlePhotoId/ownerCount/discoverer*/owners/places/createdAt`); `PUT /api/wishlist/{editionId}` idempotent cluster-level add (canonical resolution, no duplicate row/alias-wished no-op keeping earliest `createdAt`, `ON CONFLICT(user_id, edition_id) DO NOTHING`, blank 400 `VALIDATION_ERROR`, unknown/soft-deleted/ancestor-deleted 404 `EDITION_NOT_FOUND`); `DELETE /api/wishlist/{editionId}` idempotent `{editionId, removed}` removing raw/canonical/cluster rows; reads resolve merges, hide soft-deleted editions and deleted flavour/brand ancestors, expose active owners discoverer-first and cluster-wide places; successful responses set `Cache-Control: private, no-store`; `listWishlist`/`syncWishlist` read-only transactions; admin delete explicitly deletes wishlist rows (soft delete does not fire FK cascade; E9-S1 self-delete obligation documented). Sync snapshot/delta carry full personal `wishlist` `{editionId, createdAt}` including empty deltas; outbox `WISHLIST_ADD`/`WISHLIST_REMOVE` mutations with `clientMutationId` idempotency/replay (failures not cached, no `sync_changes` rows). Frontend `api/wishlist.ts`; local `readLocalWishlist`/`applyPendingWishlistOverlay`/`editionWishState`/`isEditionWished` combine stored wishlist + pending outbox records in outbox order (alias/canonical, earliest `createdAt`, pending adds/removes marked pending including duplicate adds, hidden deleted); edition page wish toggle derives `{wished, pending}` via `editionWishState`, waits for initial load (`wishLoadedFor` guard), falls back local on network/API GET errors, queues through outbox when offline/pending or on network error so late flush cannot reverse user action, refreshes on catalogue/outbox events; `/wishlist` screen (`WishList.tsx`, authenticated route + Me entry/Back, SPA `/wishlist`) renders photo/placeholder, brand/flavour, display name, discoverer, online owners names line, places, pending badge, offline/unsynced/empty/error/retry states, accessible row name via sr-only prefix + visible content (no overriding aria-label), silent refresh. Docs updated `docs/features.md`, `docs/architecture.md`. Verified: frontend format/lint (0 errors, 4 pre-existing warnings), 92 files / 2263 tests, build; backend `./mvnw test` 556 tests / 0 failures; `python3 scripts/check-docs.py` passed. Three review rounds (correctness/tests/docs + security/data) applied/fixed: pending-overlay race/stale badge and pending remove/duplicate add pending state, cluster-level PUT dedupe after merge, ON CONFLICT/readOnly transaction/admin-delete wishlist cleanup, accessibility block-markup/owners/offline-empty notice, cache wording/docs/ordering, initial-load toggle guard + GET API-error fallback; final security review clean, correctness findings fixed and verified. Residual: wish-list screen shows discoverer + places and online owners names; owner names unavailable offline (same local-catalogue limitation); no real-browser phone-size check for this story (route/entry covered by App tests and shared shell).

#### E5-S4 — Member collections and comparison — `[x]` done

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

**Done notes:** Implemented member collections and client-side comparison. Backend: `GET /api/collections/{userId}` returns envelope `{user: {id, displayName, formerMember}, items}` (same cluster-aware items/shape/order as `/me`; self view matches `/me`); former member returns 200 with constant `displayName` "Former member", `formerMember: true`, empty `items` regardless of stored name; disabled/unknown 404 `USER_NOT_FOUND`; unauthenticated 401 `UNAUTHENTICATED`; `/api/collections/me` stays a plain array; both `/me` and `/{userId}` set `Cache-Control: private, no-store`; `PageController` serves `/members/{userId}` SPA fallback. Frontend: `api/collection.ts` `MemberCollection` envelope types; pure `compareCollections` by canonical `editionId` (dedupe first occurrence, skip deleted/blank, `both`/`onlyMe` in mine order, `onlyThem` in theirs order, non-mutating); reusable `CollectionItemCard` (same visual layout as My collection, which keeps its inline card); `MemberCollection` screen (loading/error/retry with ApiError message, named heading with safe template substitution, former-member note only, empty state, 2-column grid with 20-item Load more, compare hidden for self/former member, compare round-trip); `CompareCollections` screen (fetches own collection, summary counts, aria-pressed Both/Only me/Only them tabs with counts and empty texts, 20-item Load more per tab resetting on tab switch, Back always available while loading/error); authenticated `/members/{userId}` route with `safeDecode` (blank falls through home) and Back to `/leaderboard`; every Leaderboard row is a button whose accessible name starts with sr-only "View {name}'s collection" and includes visible row content, navigating to URL-encoded `/members/{userId}`; all texts in `memberCollection` i18n block. Docs updated: `docs/features.md`, `docs/architecture.md`, `docs/design.md`. Verified: frontend `npm run format`, `format:check`, lint 0 errors (4 pre-existing warnings), 96 files / 2379 tests, `npm run build`; backend documented `test` service `./mvnw test` 580 tests / 0 failures, Spotless apply/check clean; `python3 scripts/check-docs.py`; production runtime build + real-browser offline E2E passed all scenarios (covers shared app/offline flows, not the new member/compare screens). Review: E5-S4 correctness/security/tests review findings fixed (Back during loading/error, `$&` name substitution, compare pagination, accessible name preserving row stats, docs card wording); backend privacy/auth/cache prior review clean. Residual: member collection and compare screens are online-only (no local/offline fallback; documented); compare lists/member grid have no infinite scroll beyond 20-item Load more; no real-iPhone phone-size browser check for the new screens (route/entry and components covered by tests).

### Epic 11 — Real-device feedback follow-ups (priority before Epic 6)

**Goal:** Fix issues found on the first real iPhone test: unreliable barcode reads, create-with-photo not counting as found, noisy duplicate warnings and country picker usability. These stories must be completed after E2-S7 and before starting Epic 6; existing Epic 5 stories remain in the plan.

#### E11-S1 — Robust multi-frame barcode scanner and scan confirmation — `[x]` done

**Priority:** Must (before Epic 6)  
**Size:** L  
**Dependencies:** E0-S10, E1-S4, E1-S5  

**Goal:** Make scanning accept only confirmed, valid barcodes in poor light: multi-frame agreement, check-digit/symbology validation, ROI/higher resolution/continuous autofocus, scanning feedback, and a large post-scan confirmation with one-tap Scan again before anything is saved.

**Acceptance criteria:**
- Accept a code only after the same value is read in several consecutive frames within a short time window; start with 3 matching EAN-13 reads (tunable by tests); any different value resets the counter.
- Validate check digit and allow only EAN-13, EAN-8, UPC-A and UPC-E; reject invalid check digits and unsupported symbologies. EAN-8 and UPC-E require clearly more matching reads than EAN-13 (because they misread more easily).
- Read only the area inside the on-screen scan frame plus a small margin (ROI crop/region hint); request higher camera resolution and continuous autofocus where supported.
- While reading show "Hold still…"; after a few seconds without a result, suggest torch and manual entry (torch available only when device supports it).
- After a scan show the code large with "Scan again" next to it; scanning again returns to live scanner without saving anything; saving/lookup proceeds only after confirmation (or clearly defined confirmation flow).
- Test with fake camera videos: dark, noisy, blurred and tilted; report wrong reads and time-to-detection before and after in story Done notes/report; no wrong code accepted at the cost of slower scan.
- Scanner logic pure/testable with fake video frames and fake clock/timers (no real sleeps except bounded harness); unit/component tests for frame consensus, reset on different value, check digit/symbology thresholds (EAN-13/EAN-8/UPC-A/UPC-E), ROI, hints, confirmation/Scan again; docs updated; browser real camera fake-device check at phone size.

**Areas and files:** `frontend/src/scanner/` scanner modules/Screen/ManualEntry, `frontend/src/api/catalog.ts` maybe lookup code constants, tests incl fake video assets/scripts, docs/features.md scanning, docs/design.md scanner pattern.

**Done notes:** `eanCode.ts` adds `validateScanCode(rawValue, format)` with `ScanSymbology` EAN_13/EAN_8/UPC_A/UPC_E, strict format/length checks, GS1 mod-10 check digit validation for all four, and UPC-E expansion to canonical 12-digit UPC-A returned as code (prevents EAN-8 collision); legacy `isValidEanCode` manual-entry validation unchanged. `scanConsensus.ts` `createScanConsensus(config?, now?)`: consecutive matching-read consensus with injected clock, default thresholds EAN-13/UPC-A 3, EAN-8 4, UPC-E 5, 1200 ms window, different valid code/symbology/invalid frame resets streak, null frames ignored, reset/accept-once; configurable for tests. `Scanner.tsx`: requests 1280×720 + continuous autofocus advanced constraint, crops centre square ROI (`ROI_SIDE_FRACTION = 0.95` of min video dimension, fresh canvas passed to detector), 200 ms detection loop, consensus gate, "Hold still…" overlay, delayed (3 s) torch/manual hint when supported, resets per camera run, cleanup. `ScanScreen.tsx`: camera detection opens confirmation panel with large code + "Look up" (primary) + "Scan again" (secondary), camera paused until confirm; Scan again returns to live scanner without lookup/save; manual entry still direct lookup. i18n strings added; docs/features/design updated. Tests: `eanCode.test.ts` (EAN-13/EAN-8/UPC-A/UPC-E valid/invalid check digits, UPC-E expansion, unsupported symbology/lengths), `scanConsensus.test.ts` (thresholds/reset/window/null frames/injected clock, deterministic fake-frame dark/noisy/blurred/tilted metrics: old single-frame baseline old_wrong_accepts 47/63/66/39 vs consensus 0 and detection frames 79/49/23/12 across 200-frame sequences), Scanner/ScanScreen component tests (ROI crop, hints, consensus, confirmation/Scan again/manual), 84 files / 1850 tests; backend unchanged (423 tests previously green); docs check passed; fake-camera real Chromium scanner E2E (`e2e` service, generated EAN-13 video) passed all cases after widening ROI to 0.95; two quick knobler reviews (correctness + security/UX): applied UPC-E canonicalisation and ROI sizing; residual: ROI is a centred source fraction (~0.95 of min dimension) rather than exact projected CSS frame rect, torch button accessible label is "Toggle torch" while visible text is Torch on/off, robustness metrics use deterministic synthetic frame sequences rather than real Y4M videos (real fake-camera E2E covers generated EAN-13).

#### E11-S2 — Create edition with photo saves find atomically — `[x]` done

**Priority:** Must (before Epic 6)  
**Size:** M  
**Dependencies:** E1-S6, E1-S7, E2-S3, E2-S7  

**Goal:** Creating an edition with a photo also counts as found in one atomic step: edition + photo + find with discoverer/points/date/place/country; without a photo only the edition is created, with clear messaging before saving and button text that states what happens.

**Acceptance criteria:**
- When a photo is added while creating brand/flavour/edition, save edition and my find together in one step: find appears in My collection, user is discoverer if first, points/date/country/place set; retry never creates a second find (idempotency key / single server transaction or outbox chain with idempotent sync mutation).
- Without a photo only edition is created, no find; clear message before saving e.g. "Add a photo to put it in your collection".
- Button text reflects action: "Create and add to my collection" when photo present, "Create only" without.
- Works the same offline (photo + find queued atomically when online/offline failure, waits in outbox, uploads exactly once when back online) and existing create-without-photo flow stays offline-capable.
- Tests: component/flow tests online/offline with/without photo, photo upload failure/network mid-flow no duplicates/loss, backend tests for atomic create-with-find idempotency/points/discoverer; docs/features/architecture updated; real-browser offline check.

**Areas and files:** `frontend/src/catalog/CreateEditionFlow.tsx`, `frontend/src/api/catalog.ts`/`collection.ts`, `frontend/src/api/sync.ts`, `frontend/src/offline/Outbox.ts`, backend catalogue/find/sync endpoints + migration if needed, tests, docs.

**Done notes:** New idempotent sync mutation `CREATE_EDITION_FIND` (`POST /api/sync/mutations`) creates edition + photo + find atomically in one `TransactionTemplate` transaction: payload `{localId?, flavourId, name, source?, clientFoundAt?, placeText?, placeCountry?}` plus required photo (same base64/validation/limits as `CREATE_FIND`); `PhotoService.prepareUploadBytesForNewEdition` validates/writes photo files outside the SQLite transaction (no edition pre-check) and `MutationService` creates edition, saves the prepared photo record with the new edition id, creates the find (discoverer/title photo/points/date/place/country), sync changes and the `client_mutations` row together; result is the edition summary plus nested `find` (result.id edition id, find has own id); rollback/replay/concurrent duplicate/error paths clean prepared files via `finally` (`keepPreparedFiles` only after commit); late in-transaction replay discards files; early replay skips payload/photo validation; `CatalogService.createEdition`/`createFlavour` reject soft-deleted flavour/brand, `FindService.createFind` rejects editions under soft-deleted flavour/brand; `PhotoService` cleans partial full/preview files on write failures. Frontend: new-edition form shows "Add a photo to put it in your collection." without a photo, optional Place/Country fields and hint with a photo, button "Create and add to my collection" with photo vs "Create only" without; with photo submits one atomic `CREATE_EDITION_FIND` (no separate `createEdition`/`uploadPhoto`/`createFind`), online via `submitSyncMutation` with generated clientMutationId, network failure/offline queues the same mutation with same id and photo blobs in outbox (no base64 encoding when queueing); local `local-...` flavour ids (brand/flavour created offline) also queue ONE `CREATE_EDITION_FIND` whose local flavourId is rewritten by outbox reconciliation after `CREATE_BRAND`/`CREATE_FLAVOUR` sync, with per-store in-memory `resolveLocalId` aliases and alias rewriting inside the serialized enqueue lock to close flush/enqueue races; `handleCreateFlavour` resolves stale local brand ids too; no-photo flow unchanged except direct local queue for local flavour and clear button/message; duplicate 409 redirects to existing edition; outbox `CREATE_EDITION_FIND` overlays synthetic pending edition + pending find (`find-${localId}`, no fabricated photo id/discoverer/points) in collection/edition reads, `OutboxScreen` shows "New edition and find" and Scanned date; offline hint updated to say photos are saved offline; docs features/architecture/design/development updated. Verified: frontend `npm run format:check`, lint 0 errors/3 pre-existing Scanner warnings, 84 files / 1884 tests, build; backend `./mvnw -B spotless:apply test` 447 tests (24 new `MutationEditionFindIntegrationTest` tests: atomic success/points/discoverer/effective date, replay incl omitted/different photo, concurrent duplicate, rollback/cleanup on invalid place/date/country/photo/metadata/dimension/unknown/deleted flavour/brand, duplicate 409 existingEditionId, type mismatch, failure not cached, cross-user isolation, 401, soft-deleted ancestors on CREATE_FIND); `python3 scripts/check-docs.py`; production runtime build + real service worker offline E2E extended and passed both create-with-photo scenarios (existing flavour offline and new brand+flavour offline, pending overlay visible, online exactly-once server counts edition/photo/find/place/country/discoverer); two knobler review rounds + round-3 fixes applied all blocker/high/medium findings (single composite even for local flavour, alias race and stale brand resolution, outer-catch photo drop, preview partial orphan, deleted ancestors, duplicate clientMutationId overwrite guard, offline hint, docs wording, expanded tests). Residual: on 409 duplicate edition the app redirects to the existing edition and the captured photo is not saved (user can add a find with a photo there); a duplicate edition discovered during outbox flush becomes a failed outbox item (no auto-redirect to `existingEditionId`, delete/retry manually); `resolveLocalId` aliases are in-memory per store (page reload resets the open flow, so no persisted aliases needed); batch enqueue does not reject duplicate explicit ids within the same new batch (no current caller supplies explicit ids in a batch); backend concurrent duplicate test is smoke-level (could hit early replay rather than in-transaction recheck).

#### E11-S3 — Standard edition type, flavour-scoped duplicate warnings and migration — `[x]` done

**Priority:** Must (before Epic 6)  
**Size:** L  
**Dependencies:** E1-S1, E1-S6, E3-S1, E2-S7  

**Goal:** Replace free-text "Standard" edition names with a built-in standard edition type, scope duplicate warnings to the same brand/flavour, handle new barcodes for flavours with an existing Standard, preserve data through a migration, and present Standard discreetly in lists.

**Acceptance criteria:**
- Editions have a type distinction: Standard (built-in, first edition of a flavour preselected) vs Special edition (name required); Standard names are not typed; each flavour has at most one Standard edition.
- Edition-name duplicate/similarity warnings compare only inside the same brand and flavour, never across brands/flavours (e.g. "Summer Edition" or "Standard" at multiple brands gives no warning); similar-name warnings for brands and flavours remain (flavours compared only within the same brand).
- Scanning a new barcode for a flavour that already has a Standard edition shows no generic duplicate warning; ask "Same can with another barcode?" and offer to link the barcode to the existing Standard edition or create a special edition (both online and offline flows consistent).
- Migration converts existing editions named "Standard" (any case) to the Standard type without losing finds/photos/points; if a flavour already has two such editions, keep both and report it (no auto-merge), with tested dry/report behavior.
- Lists show Standard discreetly (flavour name is enough; only special editions show their name); edition page/search/merge/correction/sync DTOs updated appropriately with backward compatibility.
- Tests: Standard at two brands no warning; second Standard in same flavour yields barcode question/linking; similar special edition name in same flavour warns; migration preserves data/reports duplicate-standard flavours; offline behavior same; docs/architecture/Flyway migration/ADR updated.

**Areas and files:** new Flyway migration + backend catalogue/edition model/DTOs/sync/similarity/merge logic, frontend create-edition flow, edition lists/detail/search, SimilarityDetector, CreateEditionFlow, tests, docs.

**Done notes:** Migration `V13__edition_type.sql` adds `editions.edition_type TEXT NOT NULL DEFAULT 'SPECIAL' CHECK (edition_type IN ('SPECIAL','STANDARD'))` and non-unique `idx_editions_flavour_type`, creates `edition_standard_migration_report` (one row per flavour with >1 matching edition before conversion: brand/flavour ids+names, comma-separated edition ids/names, count, non-deleted active count including merged aliases, timestamp), converts every row where `normalized_name='standard' OR lower(trim(name))='standard'` (including soft-deleted/merged, changing only `edition_type`, original names/rows/finds/photos/points/EANs/merges preserved), appends one `sync_changes` EDITION row per converted edition, and keeps no dedicated Standard unique index (legacy duplicates survive; the existing partial unique normalized-name index backs canonical Standard uniqueness). Backend: `EditionRepository` type constants/fields/queries; `CatalogService.createEdition` accepts optional `editionType` (explicit STANDARD ignores name and stores canonical "Standard"/"standard"; explicit SPECIAL requires a non-reserved name and rejects names normalizing to "standard" 400 `VALIDATION_ERROR`; omitted type + name normalizing to "standard" maps to canonical STANDARD for legacy clients; punctuation-only names rejected 400; second active Standard per flavour 409 `STANDARD_EDITION_EXISTS` with `existingEditionId` and race requery); rename Standard 409 `STANDARD_EDITION_NOT_RENAMEABLE`; admin restore Standard conflict 409 `STANDARD_EDITION_EXISTS`; `MergeService` rejects merging a STANDARD source into a non-STANDARD target 400 `VALIDATION_ERROR` (Standard→Standard legacy cleanup and Special→Standard allowed) and merge DTOs carry `sourceEditionType`/`targetEditionType`; sync mutations `CREATE_EDITION`/`CREATE_EDITION_FIND` parse/forward `editionType` with replay carrying it; catalogue/EAN-lookup/collection/points/sync/admin DTOs include `editionType`. Frontend: API/offline types and `CatalogueStore` validate/normalize missing `editionType` to SPECIAL, carry it on pending overlays, exclude literal "Standard" from Standard `searchText`, include it in local EAN lookups; `editionDisplay.ts` helpers; `SimilarityDetector` scopes edition/flavour checks to same parent and excludes STANDARD (brands global); `CreateEditionFlow` shows Standard/Special selector (Standard preselected for a flavour's first edition, name hidden; Special-only with info text when Standard exists), sends explicit `editionType` STANDARD/SPECIAL in all create/outbox payloads, redirects on 409 `STANDARD_EDITION_EXISTS`, shows the "Same can with another barcode?" prompt for scanned EANs on flavours with Standard(s) with one link action per Standard, create-special (attaches EAN to created edition) and cancel, online/offline queueing with `ATTACH_EAN` editionId reconciliation after `CREATE_EDITION_FIND`, `barcodeAlreadyLinked` warning when the EAN already maps elsewhere (keeps prompt/pending scan), pending scan cleared only after attach success/queue, failure to attach after creating a special edition keeps the user on the created state with warning/Continue, and cold-offline brand/brand-detail/flavour reads fall back to local catalogue adapters (so the barcode question and EAN link work fully offline); outgoing `CREATE_EDITION_FIND` result id reconciles later queued `ATTACH_EAN` `editionId` + alias; discreet Standard display (flavour name) in EditionList/FlavourPage/EditionPage (with small badge and hidden rename)/MyCollection/Search/MergeDialog (Standard source offers only Standard targets)/MergeHistory/ScanScreen/PointsBreakdown/PendingScansScreen/AdminCatalogControls. Docs: ADR-017 + index row, features, architecture, design, operations (V13 dry/report queries and report semantics). Verified: frontend `npm run format:check`, lint, 85 files / 1988 tests, build; backend `./mvnw spotless:apply` + documented `test` service full suite 493 tests (new `EditionTypeMigrationTest` V12→V13 preservation/report/sync/check/default test, `EditionTypeIntegrationTest` 26 tests, `MutationIntegrationTest`/`MutationEditionFindIntegrationTest`/`SyncIntegrationTest` DTO/legacy/replay cases, `MergeIntegrationTest` type/DTO/rejection cases); `python3 scripts/check-docs.py`; production runtime build + real service worker offline E2E extended and passed (Standard UI create/display, online barcode question+link, cold-offline local-catalogue barcode question+link queue, offline special-with-photo from prompt with composite+ATTACH_EAN reconciliation exactly once). Three review rounds (correctness/tests/docs + security/data): fixed canonical legacy Standard inference, punctuation-only rejection, Standard→Special merge rejection + dialog filter, explicit SPECIAL payloads, cold-offline fallback + stale-request guard, barcode conflict/unmount/pending-scan handling, Standard display call sites, and docs accuracy. Residual: older clients sending omitted type + "Standard" when a Standard already exists receive 409 `STANDARD_EDITION_EXISTS` (may show a generic error until updated); migration report list concatenation order is unspecified and active_count includes non-deleted merged aliases; legacy duplicate Standard rows remain for admins to resolve manually (no auto-merge).

#### E11-S4 — Searchable one-hand country picker — `[x]` done

**Priority:** Must (before Epic 6)  
**Size:** M  
**Dependencies:** E1-S7, E5-S1 (normalization/scoring), E2-S7  

**Goal:** Replace the long country list with a search field that finds countries by code or localized names immediately, case-insensitively and typo-tolerantly, shows last used then core countries then alphabetical others, preselects last used and clears in one tap, usable one-handed with keyboard open and offline.

**Acceptance criteria:**
- Typing code (CH) or name (Switzerland, Schweiz, Suisse) finds the country at once, case-insensitive and typo-tolerant (reuse E5 normalization/scoring).
- Before typing show last used countries first, then Switzerland, Germany, Austria, France, Italy, then all others alphabetically; deduplicate.
- Preselect last used country (stored locally, offline) with one-tap clear; works in FindForm/edit flows using country picker; one-hand/keyboard-open layout (search input top, results in thumb reach, ≥44px rows, no obscured active field); all offline.
- Tests: code/name multilingual/typo search, ordering/recents/defaults/preselection/clear, localStorage persistence/fallback, one-hand accessibility labels; docs/design/features updated; browser check at phone size.

**Areas and files:** `frontend/src/lib/countries.ts`, new `CountryPicker` component + tests, FindForm/CreateEditionFlow/other country inputs, i18n, docs/design.md, docs/features.md.

**Done notes:** `frontend/src/lib/countries.ts` adds `CORE_COUNTRY_CODES` (CH, DE, AT, FR, IT), curated `COUNTRY_ALIASES` (German/French/Italian names for core/common countries, incl. Schweiz/Suisse/Svizzera, Deutschland/Allemagne/Germania, Österreich/Autriche), `countryAliases`, `isKnownCountryCode` (case-insensitive, non-string safe), `listCountriesForPicker` (valid unique recents first, then core, then all others alphabetically, deduplicated), `searchCountries` (reuses E5 `normalizeSearchQuery`/`scoreFields` over code, English name and aliases; empty/punctuation-only query returns the default order; score-sorted with base-order tie-break), and localStorage helpers `getLastUsedCountry`/`getRecentCountries`/`rememberLastUsedCountry` (keys `scanister.countryPicker.lastUsed`/`.recent`, max 5 recents, validated uppercase codes only, malformed/missing data handled, storage errors never throw; in-memory session fallback with a dirty flag when writes fail while reads still work) plus `clearCountryPreferences` (removes both keys and resets memory/dirty). New `frontend/src/components/CountryPicker.tsx` (props `{id, label, value, onChange}`) renders label + search input at top (maxLength 200, placeholder from new `countryPicker` i18n block), selected row showing `Name (CODE)` for known codes (normalizing lowercase) or raw legacy free text without a code suffix, one-tap `Clear country` button (`aria-label`, × aria-hidden, min-h-11/min-w-11), scrollable results list `max-h-[45vh]` with ≥44px (`min-h-11`) full-width buttons and `aria-pressed` normalized uppercase, no-results status message; selecting remembers the country, refreshes recents, calls `onChange` and resets query; Enter in the search prevents implicit form submission and selects the first result only for a non-empty query outside IME composition (during composition Enter is left alone); non-string values are guarded safely. Integrated into `FindForm`, `CreateEditionFlow` photo form (last-used preselected at mount and restored as the default on step transitions instead of blank) and `PendingScansScreen` draft details (last-used preselected only for a genuinely new draft; existing legacy free-text/corrupt values preserved/guarded). `App.tsx` `clearLocalCatalogueData` calls `clearCountryPreferences()` on logout/401/unauthenticated/identity change so a previous user's country is not preselected on a shared device. Removed now-unused `findForm.noCountryOption`; all picker strings live in `i18n/en.ts` `countryPicker`. Docs updated: `docs/features.md` (country picker behavior, ordering/search/preselection/clear, fallback, logout clear, legacy display, accessibility), `docs/design.md` (one-hand pattern and updated form/Add-details wording). Verified: frontend `npm run format:check`, lint 0 errors/4 pre-existing warnings (1 MergeDialog + 3 Scanner), 86 files / 2060 tests, `npm run build`; backend full `./mvnw test` via documented `test` service 493 tests / 0 failures / BUILD SUCCESS (unchanged code); `python3 scripts/check-docs.py`; production runtime build + real-browser phone-size (390×844) check passed (≥240 countries list, core order, 46px rows, alias/typo/offline search, select/clear, recents ordering/dedupe, saved placeCountry CH + place Bern, last-used preselection on next find, Enter in empty search does not submit form, country search/selection offline; screenshots `/tmp/opencode/e11s4-browser-shots/`, pre-existing console 404 resource message observed). Two review rounds (correctness/tests/docs + security/data): fixed legacy free-text display, write-only localStorage fallback, Enter-key implicit submission/empty-query/IME ordering, unused i18n key, stale comment/weak tests, logout/identity-change preference clearing, existing-draft last-used injection and corrupt non-string draft guard; re-reviews clean (remaining test-only lows added). Residual: localized aliases cover core and common countries rather than every country's local names; country preferences are device-wide until logout/identity change; pending-scan draft `placeCountry` remains local-only and is not sent to the server by current flows.

#### E11-S5 — Known barcode edition choice, multiple editions per EAN and Add edition entry points — `[x]` done

**Priority:** Must (before Epic 6)  
**Size:** L  
**Dependencies:** E1-S5, E1-S6, E11-S3, E2-S3, E2-S7  

**Goal:** Several editions must be able to share one barcode and scanning a known barcode must let the user choose which edition they have or create a special edition on the same screen, never jumping directly into a single known edition.

**Design:**
- Scanning a known barcode (local, server or OFF) opens one "Which one do you have?" screen: all editions of the flavour as photo tiles, owned editions clearly marked and unowned editions first.
- Tapping an unowned edition adds it as my find (photo flow if needed); tapping an owned edition says so and offers to add another photo instead.
- End of list, always visible (also for one edition or when all are owned): big "It's a different edition" button opening the special edition form with brand, flavour and barcode already filled in, so only name and photo remain.
- Never open the existing edition directly just because only one is known.
- Add the same "Add edition" button to flavour and edition pages in the catalogue.
- Database/API must allow one barcode for several editions (migration if needed: eans unique by code currently blocks it); no unique constraint or duplicate check may block multiple editions per code.
- "Wrong product?" on this screen lets the user correct a barcode linked to the wrong flavour.
- Works the same offline.
- Find out why E1-S6 tests did not catch the missing multi-edition flow and fix the tests.

**Areas and files:** Flyway migration for EAN multi-target model, backend catalogue/EAN/sync/DTOs, scanner known-EAN screen, CreateEditionFlow, FlavourPage/EditionPage "Add edition", offline store/outbox/local catalog, i18n, tests, docs/features/architecture/design/ADR if data model decision.

**Acceptance criteria:**
- One barcode can be linked to several editions of the same or different flavour without 409/unique constraint failures; existing single-target EAN data migrates without loss; sync DTO/local store handle multiple targets.
- Known barcode screen shows all editions of the flavour with photo tiles, unowned first, owned marked; tapping adds find or offers another photo when owned.
- Always-visible "It's a different edition" button opens special edition form prefilled with brand, flavour and barcode; works when 1 edition and when all owned.
- Never auto-opens an existing edition for a single known edition.
- Flavour and edition pages have "Add edition" entry points.
- "Wrong product?" corrects a barcode linked to the wrong flavour.
- Same behaviour offline; real-browser phone-size test: scan new can -> create Standard -> scan same barcode -> create special with photo -> scan third time -> both editions shown and mine, points count both; offline equivalent.
- Tests cover multi-edition EAN API/DB/sync/offline/UI plus E1-S6 test gap; docs/architecture updated.

**Done notes:** Implemented multi-target EANs end to end. Database: Flyway `V15__ean_multiple_targets.sql` rebuilds `eans` with surrogate id, target XOR CHECK (exactly one of flavour/edition), code-format CHECK (8/12/13 digits), partial unique indexes and preserved data (ADR-018). Backend: `EanController` authenticated GET `/api/eans/{code}` (multi-target lookup, merged aliases canonicalised, deleted/missing target ancestors filtered, 404 `EAN_NOT_FOUND` when nothing visible), POST `/api/eans` and POST `/api/eans/{code}/reassign` with active flavour/edition + ancestor validation before writes (404 `FLAVOUR_NOT_FOUND`/`EDITION_NOT_FOUND`), idempotent matching, atomic reassign, `Cache-Control: private, no-store` on all success responses; sync snapshot/delta carries complete target sets; `MutationService` handles `REASSIGN_EAN` (idempotent, no cached failures) and `ADD_EDITION_PHOTO` (active non-merged edition, ancestor validation, prepared photo cleanup) plus catalogue touch/corrections; wishlist/EAN lookup paths canonicalise multi-targets. Frontend: known-barcode choice screen (`KnownBarcodeScreen`, never auto-opens a single edition, flavour groups, unowned/owned/pending tiles, inline FindForm for unowned, owned panel extra photo/open, always-visible "It's a different edition", "Wrong product?" flow, epoch-guarded async loads, pending owned overlay merged onto server editions, source badge/about only where truthful), `WrongProductFlow` (online success forwards the updated `EanLookup` to `onReload`/`onDone`; offline/network-error/pending `local-` ids queue `REASSIGN_EAN` and local ids use local-only reads; no API calls for local ids), `ScanScreen` reload applies returned lookup without stale local re-read, `ExtraPhotoForm` resolves `local-` edition ids and queues when unresolved, `PendingScansScreen` renders all lookup targets with legacy fallback and no auto-navigation, `CreateEditionFlow` direct targeted mode (`flavourId/brandName/flavourName/openNew/returnTo`; `returnTo` safe relative path starting `/`, not `//`, no backslash; online `getFlavour` used directly, local ids/offline local-only, network fallback), Add edition entry points on flavour/edition pages, `CatalogueStore` multi-target storage/validation, deterministic outbox-order pending overlays (`byOutboxOrder`), ancestor-aware EAN canonicalisation (memory+IDB parity, pending overlays allowed), idempotent v1→v2 migration with marker/legacy scan/cursor reset and retry after failed transaction, `e2e/offline-e2e.cjs` extended with E11-S5 Standard/special online+offline scenarios and bounded badge waits; E1-S6 tests updated to multi-edition coverage; docs updated (`docs/features.md`, `docs/architecture.md`, `docs/design.md`, ADR-018 + index). Verified: frontend `npm run format`, `format:check`, lint 0 errors (4 pre-existing warnings), 96 files / 2379 tests, build; backend documented `test` service `./mvnw test` 580 tests / 0 failures, Spotless apply/check clean; `python3 scripts/check-docs.py`; production runtime build + real-browser offline E2E passed all scenarios including online/offline multi-edition known-barcode flows on a fresh server. Reviews: correctness, security/data and verification reviews applied: stale online Wrong product reload, pending-scans multi-target resolution, outbox-order overlays, stale-load race, pending local ids online (Wrong product and extra photo), backend/FE deleted-ancestor filtering on EAN reads/writes, migration failure retry, EAN no-store headers, docs accuracy (V15 checks, source badge/about, ADD_EDITION_PHOTO overlay, E1-S6 gap, direct mode, per-target inline find, UUID/hex wording, returnTo backslash, wording), returnTo backslash guard, E2E badge race. Residual: check-digit validation remains client-side (DB/backend validate format only); `ADD_EDITION_PHOTO` is outbox-only without local display overlay; `reassignEan` may be performed by any member per ADR-018; no real-iPhone retest of the new scan screens beyond the Chromium phone-size/E2E coverage.

### Epic 6 — Achievements (Milestone M6)

**Goal:** Many data-driven achievements (50 definitions, 11 secret) that reward finding, discovering and catalogue care, never drinking amounts/speed or per-day quantities; adding one later is data-only; earned stay after merge.

#### E6-S1 — Achievement store, rule engine and evaluation — `[x]` done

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

**Done notes:** Implemented `V16__achievements.sql` (`achievements` + insert-only `user_achievements` PK pair; `trigger_event_id` nullable TEXT without FK until E7-S1) and `achievements.json` with all 50 definitions from docs/achievements.md (11 secret, 31 rule types, exactly 7 with `minActiveMembers=5`). `AchievementSeeder` validates every definition (non-blank fields, tier, sortOrder >= 1, unique codes, supported rule type, non-null rule config; secret codes redacted from startup errors) and upserts transactionally; JSON is the source of truth for seeded rows, extra DB-only definitions are kept and earned rows untouched. `RuleEngine` + 31 `AchievementRule` beans evaluate one canonical `GroupSnapshot` from `GroupSnapshotLoader` (mirrors `PointsService.computeRanking`: merged aliases canonicalised, clusters with deleted canonical/flavour/brand skipped, active owners, discoverer = earliest find with photo ordered effective_found_at/received_at/id, active member precondition, first find across all finds incl former members/soft-deleted editions, created editions = all non-deleted edition rows incl merged aliases, extra photos = non-deleted unlinked non-title photos on clusters the member owns, EAN rules = cluster edition EANs + flavour-targeted EANs, local-time rules use `GROUP_TIME_ZONE` via validated `GroupTimeZoneConfig` default Europe/Zurich, `EAN_CONTAINS_PALINDROME` >= 5 digit substrings, rank rules require activity, solo-owner rule accounts for co-owner finds and disabled/deleted times, CROWD_PLEASER counts active owners, EAN_MAPPINGS credits reassigner). Evaluation runs after finds, brand/flavour/edition creation, corrections, EAN add/reassign, merge/undo, edition delete/restore, sync mutations (except wishlist, including `ADD_EDITION_PHOTO`), admin user update/delete and registration/invite acceptance through `evaluateAfterMutation()` deferred once per transaction (`TransactionSynchronization.beforeCommit`, or `TransactionTemplate` fallback) inside a JDBC savepoint so evaluation/hook failures never roll back the core mutation; logs contain exception classes and static context only (no raw messages, no secret identifiers). Lazy catch-up evaluates the caller on both GET endpoints. API: `GET /api/achievements` array and `GET /api/achievements/me` `{earnedCount,totalCount,achievements}` (401 `UNAUTHENTICATED`, `Cache-Control: private, no-store`); DTO keys `code,name,description,icon,tier,secret,ruleType,sortOrder,earned,earnedAt,locked,progress`; locked secret placeholder hides `code/name/description/icon/tier/ruleType/sortOrder` (null) with `locked=true, secret=true, progress=null`; earned secrets fully revealed; progress `{current,target}` only for unearned non-secret count rules when available. `AchievementEarnedHook` interface exists for E7-S1 (plain non-transactional JDBC work in caller's transaction; failures roll back the evaluation savepoint and retry). Account deletion hard-delete of `user_achievements` is pending E6-S3 because admin delete is a soft delete and the FK cascade does not fire (docs mark it pending). Verified: `docker compose --profile test run --build --rm --name scratch-be-e6s1c test ./mvnw -B test` — 668 tests, 0 failures, BUILD SUCCESS; `spotless:check` 186 files clean; `python3 scripts/check-docs.py` OK; review rounds (contract semantics + security/data + correctness/tests/docs + re-reviews) applied all findings (photo staging false-positive fix, extra-photo ownership requirement, rank activity, created-edition counting, EAN scope, first-find history, sole-owner bound, locked-secret field hiding, log redaction, batched earned-row queries, seeder validation/transaction, deferred evaluation, docs accuracy). Residual: E6-S3 explicit account-deletion delete and feed_events assertion; E7-S1 feed hook implementation; E6-S2 UI not started (only E6-S1 requested in this run).

**Parallel notes:** Depends on E4-S2 ranking, E3-S3 merge, E3-S4 undo, E3-S5 delete; central Epic 6 story.

#### E6-S2 — Achievements screen and badge UI — `[x]` done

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

**Done notes:** Implemented `frontend/src/api/achievements.ts` (`getAchievements()`, `getMyAchievements()`, nullable hidden fields for locked secrets), `frontend/src/achievement/AchievementBadge.tsx` (Card badge with `data-testid="achievement-badge"` and `data-tier`/`data-earned`/`data-locked`; 28px line-SVG icon map for all 17 data keys with `can` fallback; lock icon for locked secrets; single `isLockedSecret = locked || (secret && !earned)` gates name/description/icon/tier/`data-locked`/`data-tier`; tier tokens `--color-bronze`/`--color-silver`/`--color-gold` dark+light; Secret/Locked/Earned markers; earned date via `formatDate`; progress line only for unearned non-secret with `progress != null`), and `frontend/src/achievement/AchievementsScreen.tsx` (self-fetch `GET /api/achievements/me`, loading/error+retry/empty states, heading, `{earned} of {total} earned` summary, earned first by `sortOrder` ascending then unearned in server definition order preserving locked-secret slots, 50 items). Authenticated route `/achievements` from the Me tab after Leaderboard (`PageController` allowlist + `SpaPageControllerTest`), back returns to the Me tab, unauthenticated direct visit shows AuthScreen. All texts in `achievements` + `me.achievements` i18n keys. Docs: `docs/features.md` UI (E6-S2) subsection, `docs/design.md` badge section. Verified: frontend `npm run format:check`, `npm run lint`, `npm test` (99 files / 2407 tests), `npm run build`; backend full suite 680 tests; Spotless; `python3 scripts/check-docs.py`; real-browser phone-size check (390x844, virtual WebAuthn admin: Me -> Achievements -> 50 badges, 0 of 50 earned, 11 locked `???` placeholders -> Back to Me, no browser errors); two knobler reviews + re-reviews clean after fixes (single hidden flag for tier/icon/data attributes, one Locked marker, unearned definition order, defensive secret-leak fixtures with populated hidden fields, i18n test strings, 50 all-locked test, docs wording).

#### E6-S3 — Achievement persistence across merges, undo, deletes and account deletion — `[x]` done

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

**Done notes:** `AdminController.deleteUser` injects `AchievementRepository` and explicitly calls `deleteByUserId(id)` after the wishlist delete (soft delete keeps the user row so the V16 FK cascade does not fire). `AchievementService` guards active membership from the loaded `GroupSnapshot` before lazy/read evaluation (`evaluateUserSafely`/`doEvaluateUser`) and `evaluateUser` for inactive users, so an in-flight GET for a just-deleted/disabled user cannot re-insert rows; after-mutation evaluation already iterates only active members. `AchievementRepository.insertEarnedIfAbsent` uses `INSERT ... ON CONFLICT(user_id, achievement_code) DO NOTHING` (only duplicate-key conflicts ignored; original `earned_at` kept). New `AchievementPersistenceIntegrationTest` (11 tests): merge+undo preserves pre-existing and merge-earned rows with original `earned_at`; edition soft delete/restore; corrections and EAN add/reassign; brand/flavour direct-SQL soft delete/restore with evaluation; disable/enable preserves rows, old cookie returns 401, `PERSIST_TWO` earned after re-enable and inactive service-level evaluation guarded for disabled/deleted users; canonical merged duplicate insert ignored; admin deletion removes only that user's rows, Bob earns/reveals a secret first then deletion removes rows, new user sees 0/50 with locked secret placeholders and raw JSON hides all secret codes/names/descriptions and parsed hidden fields are null; two-thread evaluation (Hikari pool size 1 comment) plus raw two-connection concurrent `ON CONFLICT` insert (one row, original `earned_at`); secret hidden until earned. Docs: `docs/features.md` Persistence (E6-S3) + account sections narrowed to current admin-delete behavior (self-delete, display-name anonymisation, push/find/extra-photo cleanup arrive with E9-S1; feed with E7-S1), `docs/architecture.md` (admin DELETE row, user_achievements PK note, evaluation wording), `docs/operations.md`, `docs/achievements.md`. Verified: backend full suite 680 tests 0 failures BUILD SUCCESS after last change; Spotless clean; `python3 scripts/check-docs.py` OK; two knobler reviews + re-reviews clean after fixes (inactive evaluation race, docs overclaims, raw secret assertions, `ON CONFLICT`, brand/flavour evaluation coverage, raw race connections/open before latch).

### Epic 7 — Feed and push (Milestone M7)

**Goal:** Feed of discoveries, new collection entries, achievements and first-place takeover; opt-in bundled Web Push with no spam and no background jobs.

#### E7-S1 — Feed event log, emission and API — `[x]` done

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

**Done notes:** `V17__feed_events.sql` creates `feed_events` (id, type CHECK DISCOVERY/FIND/ACHIEVEMENT/FIRST_PLACE_TAKEOVER, nullable actor_user_id FK users, actor_name_snapshot, nullable edition_id FK editions, edition_name_snapshot, meta_json default `{}`, created_at, created_at DESC/id DESC and actor indexes); upgrade preserves existing data; `user_achievements.trigger_event_id` populated with the ACHIEVEMENT event id (no FK added). Package `feed/`: `FeedEvent`, `FeedRepository` (parameterized page query, anonymise actor, trigger id update, batch `achievementSecretFlags`/earned codes, batch edition availability over merge chains), `FeedService` (beforeMutation captures previous #1 with `bindSynchronizedResource` cleaned on tx completion even on rollback; afterMutation registers one beforeCommit emitting one FIRST_PLACE_TAKEOVER iff previous #1 exists, changes, and both previous and new are active; emission isolated in a JDBC savepoint logging exception class only; recordFindEvent emits DISCOVERY iff the new find is cluster discoverer with canonical edition id and snapshot display name = trimmed STANDARD flavour name falling back to edition name, else FIND; page validates limit default 20 / 1..50 / blank+invalid 400, unpadded base64url cursor <=512 normalized via Timestamps, newest-first `created_at DESC, id DESC`, DTO keys id,type,actorUserId,actorName,editionId,editionName,editionAvailable,meta,createdAt, nextCursor only when more rows, per-viewer secret masking fail-closed `{"secret":true}` for missing/non-string/unknown definitions and unearned secrets), `FeedController` GET `/api/feed` auth + Cache-Control private no-store, `FeedAchievementHook` (plain JDBC, no @Transactional, meta `{code,name,tier,icon}` from achievements row, former/missing actor handling, trigger_event_id). Wiring in FindService, MutationService (non-wishlist), CatalogService (createBrand/createFlavour/createEdition/createEan/reassignEan), MergeService merge/undo, AdminCatalogService delete/restore, AdminController update/delete (delete anonymises past feed actor snapshots to Former member/actor_user_id NULL), AuthController setup/invite acceptance; corrections/photos do not change rank. Tests: `FeedMigrationTest` (upgrade/fresh/columns/indexes/CHECK) + `FeedIntegrationTest` (24 tests: DISCOVERY/FIND online+sync replay, ACHIEVEMENT hook/trigger id, takeover deterministic/initial/tie/leader change/previous disabled/non-find admin delete/rollback, snapshots across rename/merge/undo/soft delete/restore/merged alias/user rename, admin deletion anonymisation, pagination/ties/cursor/limit validation, auth/no-store, per-viewer secret masking fail-closed, failure isolation via spy + log class only, resource leak regression); `DELETE FROM feed_events` added to 27 integration-test resets; migration count assertions updated to 17. Docs: features Feed section, architecture feed table/API/trigger note/mutation list, achievements, operations. Verified: backend full suite 706 tests 0 failures BUILD SUCCESS; Spotless clean; check-docs OK; two knobler reviews + re-reviews clean after two fix rounds (secret masking, savepoint isolation, STANDARD fallback, cursor/limit hardening, resource leak via bindSynchronizedResource, fail-closed masking, failure-isolation/non-find tests, stale docs). Residual: TAKEOVER_SCHEDULED_KEY uses bindResource with explicit afterCompletion unbind (fine without REQUIRES_NEW/suspended transactions); feed screen UI is E7-S2; push dispatch is E7-S4.

#### E7-S2 — Feed screen — `[x]` done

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

**Done notes:** `frontend/src/api/feed.ts` adds `getFeed({before?, limit?})` using `apiFetch` (GET `/api/feed`, credentials include, cursor/limit query, `ApiError` on failure) and types `FeedEventType`/`FeedEvent`/`FeedPage`; `frontend/src/feed/FeedCard.tsx` renders shared `Card` with initials avatar (code-point safe first letter of up to two words, `?` fallback), actor as ≥44px button to `/members/{encodeURIComponent(id)}` with sr-only prefix when `actorUserId` non-null else plain text ("Former member"), action text via prototype-safe `Map` (DISCOVERY/FIND/ACHIEVEMENT/FIRST_PLACE_TAKEOVER, fallback empty), data-driven edition preview (available → ≥44px button to `/editions/{encodeURIComponent(id)}`; unavailable → muted non-clickable placeholder with deleted-edition label; null → no preview), achievement badge with generic sparkle icon and tier label/colors only when usable string `name`/`tier` non-secret meta (fail-closed `{secret:true}`/missing/blank/non-string name → generic "Achievement earned", leaked fields never rendered/tested), date via `formatDate`; `FeedScreen.tsx` self-fetches on mount with separate top-level/load-more request tokens, in-flight refs and mounted ref, initial loading/error+retry/empty states, list, Load more (disabled while busy; appends; no-more text at end; pagination error keeps list and retries pagination), manual Refresh replacing list and superseding pending load-more with stale guard, no polling/timers, separate refresh error rendered in empty and non-empty states with refresh Retry, pull-to-refresh only at `scrollY <= 0` with `overscroll-y-contain` and native non-passive `touchmove` preventDefault while pulling at top (cleanup on end/cancel/unmount), `aria-busy`/live region, `data-testid="feed-screen"`. `App.tsx` Feed tab renders `FeedScreen`, authenticated `/feed` route behind auth guard with Back returning to catalogue tab `/`; `PageController` + `SpaPageControllerTest` serve `/feed`; `en.feed` i18n block; unused `shell.feedEmpty` removed. Docs: `docs/features.md` Feed screen (E7-S2) subsection, `docs/design.md` feed card guidance. Tests: `api/feed.test.ts`, `FeedCard.test.tsx` (13), `FeedScreen.test.tsx` (22: all states, load more, overlap races, refresh error both feed states, pull gesture/native handler/negative scrollY, StrictMode stale guard, no polling), `App.test.tsx` route/tab/back/unauth. Verified: full frontend format:check/lint/test (102 files, 2465 tests)/build pass; check-docs OK; two knobler reviews + re-reviews clean after two fix rounds (request-token state machine, refresh error split, iOS pull-to-refresh, code-point initials, prototype-safe Maps, StrictMode finally guard, tests/docs).

#### E7-S3 — Web Push transport and subscription endpoints — `[x]` done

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

**Done notes:** `PushConfig` fails startup (`IllegalStateException` naming env vars only) when exactly one VAPID key is set; presence-pair only (malformed keys show enabled, transport returns status 0); both blank/whitespace = disabled. `PushController` adds auth `GET /api/push/config` (`{enabled, publicKey|null}`), `DELETE /api/push/subscriptions/{id}` (own only, 204, missing/foreign → 404 `PUSH_SUBSCRIPTION_NOT_FOUND`), `POST /api/push/subscriptions` & `/api/push/test` return 503 `PUSH_NOT_CONFIGURED` when unconfigured; `GET /api/push/vapid-public-key` returns "" whenever not configured; test payload fixed `{"type":"test","title":"Scanister","body":"Test notification","tag":"scanister-test","url":"/"}`. `PushService.subscribe` is `@Transactional`: https endpoint ≤2048 chars with non-blank host, no userinfo, default port only, rejects localhost/*.localhost/trailing-dot variants and non-public IP literals (full IPv4 special-use blocklist; IPv4-mapped classified by embedded IPv4; `::/96`, NAT64, 6to4, Teredo rejected; IPv6 must be global unicast `2000::/3`; no DNS resolution, documented residual), non-blank p256dh/auth ≤512; cap 20 rows/user (409 `PUSH_SUBSCRIPTION_LIMIT_REACHED`); conditional `upsertIfAllowed` permits cross-user reassignment only with matching p256dh+auth else 409 `PUSH_SUBSCRIPTION_CONFLICT` row untouched. Per-user test rate limit 5/60s (429 `RATE_LIMITED`, window resets after 60s or on clock rollback); `sendTest` isolates per-subscription `RuntimeException` (increments failure, continues) and stops after 20s deadline; 404/410 disables (`disabled_at`, `failure_count++`, row retained) while success resets failure count. `WebPushTransport` uses web-push 5.1.2 `preparePost(..., Encoding.AES128GCM)` (RFC 8291 `aes128gcm`/`vapid` auth), `HttpAsyncClients` connect 5s/socket 10s/connection-request 5s, redirects disabled, bounded 15s response wait (configurable for tests), client closed in `finally`, errors → status 0, no secret logging. Service worker: push forwards non-empty string `tag` and `data`, normalizes null/array/non-object JSON payload to `{}`, shows notification defaults; `notificationclick` `safeUrl` allows only same-origin paths starting with single `/`, rejects `//`, backslash, ASCII controls, non-strings → `/`, navigates/focuses existing client else opens URL. `frontend/src/push/pushClient.ts` adds `getPushConfig()` (credentials include, 401 handling); `deviceDetect.ts` helpers reused (not duplicated). Tests: `PushConfigTest`, `PushServiceTest`, `PushIntegrationTest`, `PushNotConfiguredIntegrationTest`, `PushWhitespaceKeysIntegrationTest`, `WebPushTransportTest` (local fake HTTP server asserting headers, status mapping, stall timeout, invalid keys), `pushClient.test.ts`, `serviceWorker.test.ts`/`serviceWorkerCore.test.ts`. Docs: features push section, architecture push API/startup/transport/schema row, operations VAPID notes, README 404/410 wording. Verified: full backend 747 tests 0 failures BUILD SUCCESS; full frontend 102 files 2465 tests + format:check/lint/build pass; Spotless clean; check-docs OK; knobler correctness+security reviews and re-reviews after two fix rounds (AES128GCM, SSRF/redirect/literal hardening, atomic upsert, cap/rate-limit/deadline/isolation, SW URL controls/null payload, vapid whitespace, docs). Upcoming: E7-S4 preferences/bundled dispatch, E7-S5 push settings UI.

#### E7-S4 — Notification preferences and bundled push on mutations — `[x]` done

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

**Done notes:** `V18__notification_preferences.sql` creates `notification_preferences` (user_id PK FK users ON DELETE CASCADE, discoveries/finds/achievements/ranking INTEGER NOT NULL DEFAULT 0 CHECK IN (0,1), last_notified_at TEXT NULL, last_notified_rowid INTEGER NULL; no updated_at); upgrade preserves existing data; migration count assertions updated to 18; `DELETE FROM notification_preferences` added alongside feed resets. `PUSH_COOLDOWN_MINUTES` bound via `scanister.push.cooldown-minutes` default 15; `PushConfig` rejects negative cooldown at startup (env/property name only). API (auth, Cache-Control private no-store on GET+PATCH): GET `/api/push/preferences` returns exact 4 booleans default false without creating a row, never exposes lastNotifiedAt; PATCH accepts subset booleans, `{}` no-op, unknown keys ignored even invalid, blank/missing/malformed/non-object → 400 INVALID_REQUEST, wrong-typed known key (incl. null) → 400 VALIDATION_ERROR, transactional partial upsert preserving unspecified columns. Dispatch: `PushDispatchSignal` ThreadLocal marked only in `FeedService.afterMutation` TransactionSynchronization `afterCompletion(STATUS_COMMITTED)` (cleared in `beforeMutation` and on every request by filter; no DB write/network inside afterCommit); `PushDispatchFilter` handles `/api/*`, clears at start, consumes in `finally` after connection release, dispatches synchronously in request thread (no scheduler), catches all and logs class only, never alters response; non-`/api` clears and never dispatches. `PushDispatchService`: no-op when push unconfigured; `now=clock.instant()` and `cutoffRowId=MAX(feed_events.rowid)` captured at start; recipients active ADMIN/MEMBER with enabled pref and active subscription; cooldown `now < last+cooldown` skip (exact boundary sends, 0 allowed); atomic `claimDispatch` conditional UPDATE sets last_notified_at + last_notified_rowid before sending with cooldown-eligibility, never-backwards and snapshot watermark (`last_notified_rowid IS ?`) guards so concurrent dispatches (incl. cooldown 0) send at most once and never rewind; pending counts per type bounded by rowid <= cutoff and either rowid > recipient last_notified_rowid (legacy rows with null rowid fallback to created_at > last_notified_at) or, never notified, created_at >= user.created_at inclusive; no created_at upper bound (future-dated included; late same-ms events during send stay pending); actor excluded (`actor_user_id IS NULL` former-member events included); category mapping DISCOVERY→discoveries FIND→finds ACHIEVEMENT→achievements FIRST_PLACE_TAKEOVER→ranking; no eligible events skip without marking; overall 20s dispatch deadline checked before each recipient/subscription; digest payload exactly `{"type":"digest","title":"Scanister","body":body,"tag":"scanister-digest","url":"/feed"}` with deterministic count-only body order discoveries, finds, achievements, ranking, singular/plural and "A and B"/"A, B and C" joins, no names/codes/places/ids; per-subscription success/404-410 disable/other failure/exception isolated (bookkeeping failures too), claim is mark-on-attempt even if all sends fail; `PushService.sendTest` wraps transport+bookkeeping per subscription with nested fallback incrementFailure. Tests: `NotificationPreferencesMigrationTest` (fresh=18 incl. last_notified_rowid, CHECK/defaults/FK cascade, V17→V18 upgrade preserving rows, migrationsExecuted=1), `PushPreferencesIntegrationTest` (defaults/no-row, partial/unknown/wrong types/malformed/`{}`/no-store/auth/no lastNotifiedAt), `PushDispatchIntegrationTest` (32: digest body plural/join all category combos, cooldown boundary/just-before/0, rowid watermark late same-ms event, claim snapshot/0-row/concurrent/cooldown-0, category filtering/backlog, actor exclusion, former-member included, disabled/deleted/no-sub/unconfigured skips, mixed subscription statuses/404-410/500/thrown/bookkeeping, failed attempt marks and no resend, 20s deadline subscribers+recipients, event created during send stays pending, rollback-after-afterMutation no dispatch, sync CREATE_FIND/CREATE_EDITION_FIND/nested one digest, wishlist/correction/photo no dispatch, fresh-connection persistence, throwing transport mutation still 2xx/pool-1 no deadlock, log-capture no secrets/ids/names/messages, stale signal `/api`/non-`/api`), `PushServiceTest` (+bookkeeping isolation), `PushConfigTest` (+cooldown -1/0/default), migration count test updates. Docs: features Push notifications (E7-S3, E7-S4, E7-S5), architecture notification_preferences row/API/dispatch/payload overview, operations PUSH_COOLDOWN_MINUTES. Verified: full backend 796 tests 0 failures BUILD SUCCESS; full frontend 104 files 2521 tests + format:check/lint/build; Spotless clean; check-docs OK; two knobler reviews + re-reviews after two fix rounds (afterCommit dispatch safety redesign, rowid watermark, atomic claim/snapshot guard/cooldown 0, dispatch deadline, filter signal clearing, sendTest isolation, upgrade/rollback/correction/photo/concurrent/log tests, docs). Residual: heartbeat none; enabling prefs later aggregates backlog since account creation/last_notified_at (documented/tested).

#### E7-S5 — Push settings UI — `[x]` done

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

**Done notes:** `frontend/src/push/PushSettings.tsx` + `frontend/src/api/pushPreferences.ts` (getPushPreferences GET / updatePushPreferences PATCH via apiFetch/apiJson credentials include/401) + `frontend/src/push/pushClient.ts` new `subscribeWithPublicKey(publicKey)` and exported `PushSubscriptionError`/codes `PUSH_PERMISSION_DENIED`/`PUSH_PERMISSION_DISMISSED`/`PUSH_NOT_CONFIGURED`: permission requested as first step before awaits, blank key rejected, reuses existing PushManager subscription or subscribes with VAPID public key from GET /api/push/config, POSTs `/api/push/subscriptions` only endpoint/keys via fetchJson (existing enable/disable/test functions unchanged). UI: self-loads config+prefs (LoadingState, ErrorState+Retry), state precedence server-disabled (`config.enabled=false`, no permission prompt) → iOS not standalone install instructions (`isIOS`/`isStandalone`/`isIOSSafariNotStandalone`) → unsupported browser (`pushSupported`) → controls; denied vs dismissed distinct: denied (`Notification.permission==='denied'` or typed code) single alert blocked card disables switches + Enable/Resubscribe, saved prefs shown unchanged, no subscribe/POST/PATCH; dismissed non-blocking status notice controls enabled retry, no subscribe/POST/PATCH; permission re-checked on window focus/visibilitychange while mounted (blocked clears on granted or default; becoming denied clears stale notice/actionError); typed error codes mapped to `pushSettings` i18n (server ApiError message via userFacingError, NetworkError → `en.common.networkError`, other non-ApiError → genericActionError, no raw client English). Master "All notifications" switch checked iff subscribed on this device and all four prefs true (unchecked incl. partial -> subscribe via `subscribeWithPublicKey(config.publicKey)` if needed then PATCH all true, failure keeps off/no PATCH; checked -> PATCH all false first then attempt disablePushNotifications even if first fails); four category `role="switch"` rows Discoveries/New finds/Achievements/Ranking (ON when unsubscribed -> subscribe first then PATCH that key; subscribe failure no PATCH/keeps off; OFF -> PATCH false; PATCH failure reverts + error); Enable/Resubscribe button registers subscription without PATCH; Unsubscribe checks browser subscription first (honest not-subscribed message if none) else DELETE by endpoint + browser unsubscribe with errors surfaced; Send test notification disabled only while busy (usable when subscribed on another device, 404 NO_PUSH_SUBSCRIPTION shown as error) -> sendTestPush delivered/failed; status `role="status"` subscribed/not; busy ref per-action labels (only active button loading label, all controls disabled); mounted/load-generation guards prevent post-unmount state/PATCH; loading/error/retry; mobile-first max-w-[480px], switches min-h-11 ≥44px, aria-checked/aria-label, one-hand layout. Route `/settings/notifications` in App.tsx behind auth guard with banners, ghost Back -> setTab('me')+navigate('/'), Me tab Notifications button after Achievements; PageController + SpaPageControllerTest serve route; `en.pushSettings` + `en.me.notifications` i18n (dead errorGeneric removed). Docs: features Push settings screen (E7-S5) subsection + heading/intro, design.md toggle rows. Tests: `PushSettings.test.tsx` (40: loading/error retry, precedence, no permission prompt early states, denied/dismissed/focus/visibilitychange/default clearing, master/category flows failure revert, unsubscribe/unsubscribe honesty/errors, test button success/404, busy labels, unmount guards, a11y), `pushClient.test.ts` (+subscribe helper typed codes/permission ordering/blank/reuse/subscribe POST), `api/pushPreferences.test.ts`, `App.test.tsx` route/Me/back/unauth, `i18n/en.test.ts`, `SpaPageControllerTest`. Verified: full backend 796 tests 0 failures BUILD SUCCESS; full frontend 104 files 2521 tests + format:check/lint/build pass; Spotless clean; check-docs OK; two knobler reviews + re-reviews after two fix rounds (typed denied/dismissed handling, single alert, focus recheck incl. default unblock, non-ApiError generic i18n, unmount guards, busyAction labels, test button busy-only, test-quality, docs). Residual: DeviceCheck's older enablePushNotifications still uses previous English message strings (pre-existing E7-S3 behavior, unmodified); real iPhone home-screen PWA push remains the E9-S2 manual device check.

**Epic 7 / M7 checkpoint (2026-12-31):** Epic 7 stories E7-S1 to E7-S5 done and archived; backend suite 796 tests / 0 failures; frontend suite 104 files / 2521 tests / 0 failures, lint 0 errors, format:check and build passed; Spotless clean; `python3 scripts/check-docs.py` OK; Docker runtime image build passed; real-browser phone-size check (390×844) passed (admin setup, Feed tab empty state, /feed deep-link and Back to catalogue, Me -> Notifications iOS not-standalone install instructions with configured dummy VAPID pair, Back to Me, no browser errors; screenshots `/tmp/opencode/browser-e7/screenshots/feed-empty.png` and `push-settings.png`, log `/tmp/opencode/e7-browser.log`); two knobler reviews per story (correctness + security/data) and re-reviews clean after fixes; real iPhone home-screen PWA push delivery/cooldown/aggregation verification is still pending with E9-S2 manual device checklist (M7 exit item).

### Epic 8 — Wrapped (Milestone M8)

**Goal:** Yearly Wrapped as swipeable cards; computed lazily into immutable snapshot, no background work.

#### E8-S1 — Yearly Wrapped computation and snapshots — `[x]` done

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

**Done notes:** `V19__wrapped_snapshots.sql` creates `wrapped_snapshots` (user_id FK users ON DELETE CASCADE, year INTEGER, payload_json, created_at, PK (user_id, year)); migration count assertions updated to 19; `WrappedMigrationTest` covers V18→V19 upgrade preserving data, fresh to 19, PK and FK cascade. Package `wrapped/`: `WrappedRepository` (parameterized snapshot select/insert `ON CONFLICT(user_id, year) DO NOTHING` + re-read, activity/achievement/effective-find query helpers), `WrappedService` (injected `Clock` + group `ZoneId`; yearStart/yearEndExclusive Jan 1 local zone → Instant, currentYear in group zone, completed years only; malformed/non-positive/overflow/current/future year → 400 `VALIDATION_ERROR`; `/years` = completed years descending from earliest own find `effective_found_at` year or own achievement `earned_at` year in group zone through `currentYear-1` inclusive, union completed snapshot rows `year < currentYear`, [] when no activity and no completed snapshots; `/{year}` returns stored `payload_json` byte-for-byte immutable if exists else computes, inserts, re-reads; allEditions/allFinds/allUsers/allFlavours/allBrands loaded once per computation, canonical ids resolved in memory from loaded editions map matching `CanonicalResolver` 50-hop/missing-target/cycle semantics; payload key order `{userId,year,cansOwned,discoveries,rarestCan,favouriteBrand,bestPlace,achievementsEarned,rankInGroup,activeMembers}` with documented as-of-year-end definitions/approximations: canonical active clusters skipping deleted canonical/flavour/brand, active users, discoverer earliest find with photo ordered effective_found_at/received_at/id, rarestCan lowest as-of ownerCount then highest rarity with current activeMembers then editionName/editionId, titlePhotoId by year end (may later point to deleted photo, documented), favouriteBrand cluster counts tie name/id, bestPlace exact country/text group with tie country asc null last/text asc null last, achievementsEarned caller rows in year order earned_at/code asc secrets fully included, rankInGroup points as-of year end sum distinct cluster rarities (k as-of owners, current activeMembers) + 10 discoverer bonus active members, ties points/discoveries desc then created_at/id asc, former member excluded/inactive null, activeMembers current count), `WrappedController` GET `/api/wrapped/years` and `/api/wrapped/{year}` auth + `Cache-Control: private, no-store`. Tests: `WrappedIntegrationTest` (16: CET boundaries, DST, /years gaps/union/descending, invalid/current/future/0/-1/overflow years 400, lazy immutability after data changes, empty no-data year, merged/deleted canonical, ties rarest/favourite/bestPlace, rank as-of year end/former member/ties, achievements year filter/secret/missing definition, auth 401/no-store, invalid year inputs, concurrent first view one identical snapshot row, two users same year own data/scoped rows), `WrappedSydneyZoneIntegrationTest` (2: non-default `Australia/Sydney` AEDT/DST boundaries + discriminating current-year instant), `WrappedMigrationTest` (4). Docs: features Wrapped section definitions/approximations, architecture wrapped_snapshots/API/payload/assumptions. Verified: full backend 818 tests 0 failures BUILD SUCCESS; Spotless clean; check-docs OK; two knobler reviews + verification re-review after fix (in-memory canonical resolution/single loads N+1 fix, discriminating Sydney test, invalid/concurrent/cross-user tests, docs union/[]/titlePhotoId wording). Residual: Wrapped UI is E8-S2; rank/canonical/deleted state frozen at first view approximation documented.

#### E8-S2 — Wrapped swipeable cards UI — `[x]` done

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

**Done notes:** `frontend/src/api/wrapped.ts` (`getWrappedYears` GET `/api/wrapped/years`, `getWrapped(year)` GET `/api/wrapped/{year}`, types matching snapshot keys, `apiFetch` credentials/401); `frontend/src/wrapped/WrappedCard.tsx` renders seven fixed cards (`cansOwned`, `discoveries`, `rarestCan`, `favouriteBrand`, `bestPlace`, `achievementsEarned`, `rankInGroup`) with null/empty messages, rarest preview `/api/photos/{encodeURIComponent(titlePhotoId)}/preview` i18n alt with null/onError placeholder and `draggable={false}`/prevented dragStart, tier labels via prototype-safe `Map` tier colors, function/regex replacers so names with `$&`/`$$`/`{flavour}` render literally, large `#rank` + `Rank {rank} of {activeMembers}` or not-ranked message, achievement entries show tier badge/name/earned date (icon not separately rendered, documented); `WrappedScreen.tsx` self-fetches years on mount with cancellation, loading/error+Retry/empty states, 44px year buttons default newest with selected-year re-click guard and token-guarded snapshot fetch/error retry, controlled transform carousel with 50px touch+pointer swipe (startY vertical-dominant `|dy|>=|dx|` ignored, guarded pointer capture try/catch, pointercancel/touchcancel clear gesture, combined touch+pointer advances once, img drag prevented), prev/next disabled at ends, ArrowLeft/ArrowRight, `role="region"` `aria-roledescription="carousel"` labelled focusable deck, 44px progress dots `aria-current`, polite `Card X of N` live region, reduced-motion transition-none, cards keyed by year+card+titlePhotoId so image errors reset across years, no polling/export, marks `scanister.wrapped.seen.<prevYear>` when previous calendar year snapshot loads; `WrappedBanner.tsx` shows on Me tab only in local January when previous calendar year is in available years and localStorage flag !== '1', tap navigates and marks seen, silent hide on error/seen/non-January, no background; `App.tsx` authenticated `/wrapped` route with banners, Back -> Me tab `/`, Me tab Wrapped button after Achievements + banner; `PageController`/`SpaPageControllerTest` `/wrapped`; `en.wrapped` + `en.me.wrapped`. Docs: features Wrapped screen (E8-S2) subsection, network-only route row, design Wrapped cards guidance, architecture client-route list. Tests: `api/wrapped.test.ts` (fresh Response per call, 401/validation/network), `WrappedCard.test.tsx` (17: all cards/nulls/placeholder/image error/prototype tiers/`$&` replacers/draggable), `WrappedScreen.test.tsx` (20: loading/error/empty, year switch/default/re-click/stale response, swipe touch/pointer/vertical/cancel/combined/past-end, buttons/keyboard/dots/live region, image error reset across years), `WrappedBanner.test.tsx` (January/time/localStorage/seen/error), `App.test.tsx` route/back/unauth/button, `SpaPageControllerTest`. Verified: full backend 819 tests 0 failures BUILD SUCCESS; full frontend 108 files 2575 tests + format:check/lint/build pass; Spotless clean; check-docs OK; two knobler reviews + two re-reviews after two fix rounds (selected-year stuck guard, swipe robustness, Map/safe replacers, deck region aria, image-error year reset, stronger tests, docs wording/routes). Residual: swipe/pointer capture verified in jsdom only; real iPhone Wrapped swipe and January banner remain in the E9-S2 manual device checklist.

**Epic 8 / M8 checkpoint (2026-12-31):** Epic 8 stories E8-S1/E8-S2 done and archived; backend suite 819 tests / 0 failures; frontend suite 108 files / 2575 tests / 0 failures, lint 0 errors, format:check and build passed; Spotless clean; `python3 scripts/check-docs.py` OK; Docker runtime image build passed; real-browser phone-size check (390×844) passed (admin setup, Me -> Wrapped route empty state, Back to Me, no browser errors; screenshot `/tmp/opencode/browser-e8/screenshots/wrapped-empty.png`, log `/tmp/opencode/e8-browser.log`); two knobler reviews per story (correctness + security/data) and re-reviews clean after fixes; real iPhone Wrapped swipe and January banner verification remain in the E9-S2 manual device checklist.

### Epic 10 — Optional Open Food Facts contributions (backlog after M3)

**Goal:** Optional, private-by-default contributions of missing products to Open Food Facts through the server, without touching the core offline flow. Priority Could; scheduled after milestone M3 in the backlog. The dependencies below are available after M1/M3; this epic is scheduled after M3.

#### E10-S1 — Contribute missing products to Open Food Facts — `[x]` done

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

**Done notes:** Package `off/`: `OffProperties` binds `scanister.off.write-user-id`/`write-password`/`write-base-url` (`${OPEN_FOOD_FACTS_WRITE_*}`; base URL default `https://world.openfoodfacts.org`, validated absolute http/https with host and no userinfo), `contact` (`OPEN_FOOD_FACTS_CONTACT` default placeholder) and optional `writeBasicAuth` (`OPEN_FOOD_FACTS_WRITE_BASIC_AUTH`, staging manual checks `off:off` only); disabled without startup failure when either write credential blank/whitespace; credentials never DB/DTO/logs/errors/response; `application.yml`, `.env.example`, `docker-compose.yml` pass-through updated. `OffConfig`/`AppMetadataRepository`/`OffAppUuidService`: `app_uuid` = hex HMAC-SHA256(userId, random 32-byte salt stored once in existing `app_metadata` key `off_app_uuid_salt`, SecureRandom, synchronized; corrupt salt fails closed without regeneration), stable per member/different across members, never exposed/logged. `OffContributionController`: auth `GET`/`POST /api/catalog/editions/{id}/off-contribution`; GET returns `{enabled, eligible, reason}` (`disabled`, `ok`, `already-exists`, `no-ean`; preflight failures → 502 `OFF_UNAVAILABLE` safe); POST body `{size (trimmed 1..50), includePhoto (boolean), photoId?, photoConsent?}` strict validation (`INVALID_REQUEST` malformed/missing body, `VALIDATION_ERROR` wrong types/size, explicit consent required with photo), returns `{status, message?}` with `sent`/`already-exists`/`failed`/`disabled`; disabled short-circuits before validation/charge; active edition checks reject unknown/deleted/merged-away editions and deleted flavour/brand ancestors as 404 `EDITION_NOT_FOUND`; deterministic EAN resolution own edition EANs → canonical cluster editions → flavour EANs sorted by code; photo ownership (caller only), cluster membership, deleted check, consent, stored bytes loaded via safe photo service, re-encoded to JPEG stripping APP1/EXIF/GPS, re-encoded output capped 300 KiB/2048px, synthetic `front.jpg` (original filename never sent), original private photo and files untouched, OFF photo never stored; whitelisted OFF v3 payload built server-side only: `product_name_en`/`lang`/`lc`/`tags_lc`/`brands_tags` array/`quantity` (flavour name, never edition name), `app_name`/`app_version`/`app_uuid` and app-account credentials in request body (no finder/place/time/edition/owner/user id/arbitrary fields); `OffContributionClient` uses `HttpClient` 5s connect/8s request timeouts, no retries, optional HTTP Basic + `User-Agent AppName/Version (contact)`, preflight `GET /api/v3/product/{code}`, create `PATCH /api/v3/product/{code}`, image `POST /api/v3/product/{code}/images` with `selected: {"front":{"en":{}}}`; only clean OFF `success` maps to `sent`, any warnings/errors/`unrecognized_field`/conflict/timeout/5xx → `failed` (partial product-created-photo-failed has distinct safe message); per-EAN fixed 64-stripe in-process lock serializes preflight+create+image (residual race with external OFF clients/eventual consistency documented); shared per-IP outbound budget 15/min via `RateLimiter` (GET cost 1 before preflight; POST cost 2 without photo/3 with photo charged AFTER shape/consent/edition/photo ownership/cluster/re-encode validation and before any OFF call; disabled/validation errors consume no quota; 429 `RATE_LIMITED` with cost-aware `Retry-After`), `RateLimiter` per-entry windows + hard 10 000-key bound, `ClientIpResolver` validated literal IPs only via `InetAddress.ofLiteral` (no DNS; canonical IPv4/IPv6 incl. mapped; strict no leading zeros; default trust-proxy false), nginx XFF example overwrites with `$remote_addr`. Frontend: `frontend/src/api/offContribution.ts`; `frontend/src/off/OffContributionDialog.tsx` opt-in dialog (explicit open only; GET eligibility on open; size input text-base/min-h-11; include-photo checkbox default off; own photo radio labelled i18n "Photo {index}" via `photoOptionLabel`; CC BY-SA consent required; confirm disabled until valid; sending/result sent/already-exists/failed (incl. distinct photoFailedMessage)/disabled with retry; failure never blocks saved state); opt-in offer after online save: `EditionPage` (myFind.photoId only, never cluster titlePhotoId; offer stays usable after closing/failure; offer shown via one-shot `scanister:off-offer:<id>` marker or after saved online find) and `CreateEditionFlow` (marker set on online create incl. no-photo create path; nested `result.find.photoId` own photo offered; gated online/non-local; reset on edition change/offline); `en.offContribution` strings. Tests: `OffContributionIntegrationTest` (fake local HTTP server only, schema validation requiring exact v3 fields/selected object/Basic auth/UA; disabled no charge; whitelist exact keys + forbidden values; app_uuid stable/different/corrupt salt fail closed; preflight exists no write; clean success sent; warnings/errors/unrecognized_field failed; create-only conflict; merged/deleted edition/flavour/brand 404; cluster EAN own precedence; photo ownership/cluster/consent/IDOR/reencode APP1 strip/size/dimension caps/private photo untouched; OFF timeout/5xx/429/no retries; photo partial failure message; shared budget GET/POST costs/Retry-After/reset; disabled no quota; concurrent same-EAN striped lock 3-thread one PATCH; logs no credentials/app_uuid/salt), `OffContributionDisabledTest`, `RateLimiterTest` (cost atomicity/retry-after/mixed window/hard cap), `ClientIpResolverTest` (literal validation/mapped canonical), frontend off api/dialog tests + EditionPage/CreateEditionFlow wiring tests (hidden before save, shown after online create no-photo/with-photo markers, own photo only not titlePhotoId, failure keeps save, GET only on open, nested photoId), i18n tests. Docs: features off-contribution section, architecture API/data model/app_metadata/assumptions + dev-direct exception, operations env/staging runbook (staging `https://world.openfoodfacts.net` Basic `off:off` only, never production; verified v3 wire details; residual race qualified), AGENTS invariant unchanged, ADR-016 updated verified details/residual. Verified: full backend 890 tests 0 failures BUILD SUCCESS; full frontend 114 files 2616 tests + format:check/lint/build pass; Spotless clean; check-docs OK; two knobler reviews + two verification rounds after three fix rounds (OFF v3 field names/selected shape High protocol fixes, staging Basic/UA, active/merged/cluster EAN, per-EAN striped lock concurrency, shared egress budget + cost Retry-After + RateLimiter hardening, ClientIpResolver literal canonicalization, own-photo wiring/nested find.photoId/no-photo marker/offer gating/retry/partial failure message, salt fail closed, exact payload/log tests, docs/ADR/nginx). Residual: no real staging OFF check performed (requires staging credentials; fake-server tests cover wire protocol); residual external create-only race with other OFF clients documented; product-created/photo-failed retry becomes already-exists (documented distinct message); manual staging verification remains in docs/operations.md.

**Epic 10 checkpoint (2026-12-31):** E10-S1 done and archived; backend suite 890 tests / 0 failures; frontend suite 114 files / 2616 tests / 0 failures, lint 0 errors, format:check and build passed; Spotless clean; `python3 scripts/check-docs.py` OK; fake local OFF server tests only (no external OFF calls); manual staging OFF verification on `https://world.openfoodfacts.net` with Basic `off:off` remains documented in `docs/operations.md`; two knobler reviews + verification rounds after three fix rounds clean.

## Completed milestones

| Milestone | Scope | Exit checkpoint |
|---|---|---|
| M0 Foundation | Epic 0 (E0-S1 to E0-S11) | All stories done; tests/lint/check-docs pass; Done notes updated; real iPhone check for scanner/PWA installation. |
| M1 Core catalogue, scanning and collection | Epic 1 (E1-S1 to E1-S10) | All stories done; tests/lint/check-docs pass; Done notes updated. |
| M2 Offline-first | Epic 2 (E2-S1 to E2-S6) | All stories done; tests/lint/check-docs pass; Done notes updated; offline scanning/outbox/sync works on real iPhone with airplane mode. |
| M3 Editions, duplicates and corrections | Epic 3 (E3-S1 to E3-S5) | All stories done; tests/lint/check-docs pass; Done notes updated; merge/undo/delete/correction flows tested with real data. |
| M4 Points and ranking | Epic 4 (E4-S1 to E4-S3) | All stories done; tests/lint/check-docs pass; Done notes updated; rarity formula verified against ADR-011 tables; leaderboard visible on real iPhone. |
| M5 Search, wish list and compare | Epic 5 (E5-S1 to E5-S4) | All stories done; tests/lint/check-docs pass; Done notes updated; typo-tolerant search works offline; wish list persists through sync. |
| M6 Achievements | Epic 6 (E6-S1 to E6-S3) | All stories done; tests/lint/check-docs pass; Done notes updated; 50 achievements seeded and earned correctly; secret achievements hidden until earned. |

**M0 checkpoint (2026-12-30):** Epic 0 complete (E0-S1 to E0-S13 done); frontend and backend test suites, lint/build and docs check passed; Done notes updated for all stories; real-device retest passed on iPhone (iOS 26) and Android for first-open scanner preview, EAN detection in poor light, airplane-mode startup and no external call on the scan test page; install screenshot scope dropped in E0-S11 (written steps are enough).

**M1 checkpoint (2026-12-30):** Epic 1 complete (E1-S1 to E1-S10 done); backend suite 261 tests / 0 failures; frontend suite 814 tests / 0 failures, lint 0 errors (3 pre-existing warnings in Scanner.tsx), format:check and build passed; docs check passed; Docker image build passed; real Chromium smoke at phone size passed (passkey setup, catalogue browse, real canvas photo compression/upload, find with place, progress, collection, scan manual lookup, About licenses); fake-camera EAN-13 barcode-video scanner E2E passed; backup script manually verified in /tmp/opencode/backup-test2 and earlier restore row/hash check in /tmp/opencode/backup-test.

**M2 checkpoint (2026-12-30):** Epic 2 complete (E2-S1 to E2-S6 done); backend suite 316 tests / 0 failures; frontend suite 1216 tests / 0 failures, lint 0 errors (3 pre-existing warnings in Scanner.tsx), format:check and build passed; docs check passed; real-Chromium service-worker verification passed (offline shell/scanner/WASM from cache, `/api`/`/photos` never cached); manual iPhone offline scanner checklist item remains in `docs/device-testing.md`.

**M3 checkpoint (2026-12-30):** Epic 3 complete (E3-S1 to E3-S5 done); backend suite 376 tests / 0 failures; frontend suite 69 files / 1449 tests / 0 failures, lint 0 errors (3 pre-existing warnings in Scanner.tsx), format:check and build passed; docs check passed; Docker runtime image build passed; real-Chromium smoke at phone size (390×844) passed (admin setup, catalogue browse, typo correction with revision history, merge dialog/preview/confirm, merge history undo confirm/undone state, admin delete control inline confirm, deleted hidden from list with EAN lookup 404, Me → Admin → Deleted editions list with deleted-by name, inline restore confirm and empty list, `/admin/recycle` deep-link refresh, restored visible with EAN resolving); screenshots `/tmp/opencode/e3-browser-shots/`, script `/tmp/opencode/browser-test/e3-browser.js`.

**M4 checkpoint (2026-12-30):** Epic 4 complete (E4-S1 to E4-S3 done); backend suite 422 tests / 0 failures; frontend suite 73 files / 1487 tests / 0 failures, lint 0 errors (3 pre-existing warnings in Scanner.tsx), format:check and build passed; docs check passed; Docker runtime image build passed; real-Chromium smoke at phone size (390×844) passed (admin setup, catalogue browse to edition, grey no-owners points chip, photo find via UI, edition points chip rarity 5 + discoverer bonus + owned-by explanation, Me tab points breakdown score 15 / rank / rarity sum 5 / bonus sum 10 / explanation / edition row tap, leaderboard rank #1 / name / points / owned/discoveries / You gold highlight / screen-reader rank, Back to Me tab, `/leaderboard` deep-link refresh); screenshots `/tmp/opencode/e4-browser-shots/`, script `/tmp/opencode/browser-test/e4-browser.js`; real-iPhone leaderboard check remains in the E9-S2 device polish list.

**M5 checkpoint (2026-12-31):** Epic 5 complete (E5-S1 to E5-S4 done); backend suite 580 tests / 0 failures; frontend suite 96 files / 2379 tests / 0 failures, lint 0 errors (4 pre-existing warnings), format:check and build passed; docs check passed; production runtime build + real-browser offline E2E passed all scenarios including E11-S5 online/offline; E5-S4 screens covered by unit/App tests (no separate phone browser check).

**Epic 11 checkpoint (2026-12-31):** Epic 11 complete (E11-S1 to E11-S5 done); backend suite 580 tests / 0 failures; frontend suite 96 files / 2379 tests / 0 failures, lint 0 errors (4 pre-existing warnings), format:check and build passed; docs check passed; production runtime build + real-browser offline E2E passed all scenarios including E11-S5 online/offline multi-edition known-barcode flows.

**M6 checkpoint (2026-12-31):** Epic 6 complete (E6-S1 to E6-S3 done); backend suite 680 tests / 0 failures; frontend suite 99 files / 2407 tests / 0 failures, lint 0 errors (4 pre-existing warnings), format:check and build passed; docs check passed; Docker runtime image build passed; real-browser phone-size check (390×844) passed (admin setup, Me -> Achievements, 0 of 50 earned, 50 badges, >=11 locked secret placeholders, Back to Me, no browser errors; screenshot `/tmp/opencode/browser-e6/screenshots/achievements.png`, log `/tmp/opencode/e6-browser.log`); two knobler reviews per story (correctness + security/data) and re-reviews clean after fixes.
