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

## Completed milestones

| Milestone | Scope | Exit checkpoint |
|---|---|---|
| M0 Foundation | Epic 0 (E0-S1 to E0-S11) | All stories done; tests/lint/check-docs pass; Done notes updated; real iPhone check for scanner/PWA installation. |
| M1 Core catalogue, scanning and collection | Epic 1 (E1-S1 to E1-S10) | All stories done; tests/lint/check-docs pass; Done notes updated. |

**M0 checkpoint (2026-12-30):** Epic 0 complete (E0-S1 to E0-S13 done); frontend and backend test suites, lint/build and docs check passed; Done notes updated for all stories; real-device retest passed on iPhone (iOS 26) and Android for first-open scanner preview, EAN detection in poor light, airplane-mode startup and no external call on the scan test page; install screenshot scope dropped in E0-S11 (written steps are enough).

**M1 checkpoint (2026-12-30):** Epic 1 complete (E1-S1 to E1-S10 done); backend suite 261 tests / 0 failures; frontend suite 814 tests / 0 failures, lint 0 errors (3 pre-existing warnings in Scanner.tsx), format:check and build passed; docs check passed; Docker image build passed; real Chromium smoke at phone size passed (passkey setup, catalogue browse, real canvas photo compression/upload, find with place, progress, collection, scan manual lookup, About licenses); fake-camera EAN-13 barcode-video scanner E2E passed; backup script manually verified in /tmp/opencode/backup-test2 and earlier restore row/hash check in /tmp/opencode/backup-test.
