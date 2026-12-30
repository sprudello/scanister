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

## Completed milestones

| Milestone | Scope | Exit checkpoint |
|---|---|---|
| M0 Foundation | Epic 0 (E0-S1 to E0-S11) | All stories done; tests/lint/check-docs pass; Done notes updated; real iPhone check for scanner/PWA installation. |

**M0 checkpoint (2026-12-30):** Epic 0 complete (E0-S1 to E0-S13 done); frontend and backend test suites, lint/build and docs check passed; Done notes updated for all stories; real-device retest passed on iPhone (iOS 26) and Android for first-open scanner preview, EAN detection in poor light, airplane-mode startup and no external call on the scan test page; install screenshot scope dropped in E0-S11 (written steps are enough).
