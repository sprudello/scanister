# AGENTS.md — Instructions for AI agents

Start with [`IMPLEMENTATION.md`](IMPLEMENTATION.md); use **Where to find what** table.

---

## Core rules (these override everything else)

1. **No code without a story.** Every piece of work you implement (features, infrastructure, Docker setup, refactors, bugfixes, config, tests) must be covered by a story in IMPLEMENTATION.md. If no story covers it, write the story first.
2. **One story at a time.** You implement exactly one story, then STOP. Never start a second story in the same turn, even if it's small or related.
3. **"next step" is the only trigger.** You may begin the next story only when the user's message is `next step` (case-insensitive).
   - Any other message: answer questions, fix problems inside the CURRENT/last story, or update the backlog. Do NOT start a new story.
   - If the user asks for a new feature or change in chat: write it as a new story (or edit an existing one), place it in the backlog with a priority, confirm where it landed, and wait for `next step`.
4. **Stay inside the story's scope.** If during a story you discover other necessary work, do not do it. Write it as a new story, mention it in your report, and continue with only the current story. If it blocks the current story, stop, explain the blocker, and propose the new story to do first.
5. **Choosing the next story:** the first story not yet done, in milestone order, whose dependencies are done. Never skip ahead without the user's OK.
6. **Be honest about verification.** Never report a test or check as passing unless you actually ran it. If something couldn't be verified, say so.

---

## Reading rules

- Never read `docs/implementation-archive.md`, all ADRs (`docs/adr/` or `docs/adr.md`), or `docs/features.md` in full. Search for the story ID, ADR number, or keyword, then read only that section or ADR file.
- Search first, then read the whole relevant section in one call (up to about 300 lines). Never read a file in many small consecutive chunks.
- The lead agent reads the plan (`IMPLEMENTATION.md` and [`docs/workflow.md`](docs/workflow.md)). It gives subagents the exact files, the relevant rules, and the acceptance criteria, so that they do not re-read the planning docs.
- Do not re-read files that have not changed.
- During work run only the affected tests and show only failures and the summary. Run the full documented suite once at the end.
- Reading less applies to planning docs and history only. Before changing code, agents still read all affected code, its callers and its tests.
- If a subagent is missing information, it looks it up or asks the lead agent. It never guesses.

---

## Product invariants (never break these)

Detailed per-feature behavior, with the story that introduced it, is in [`docs/features.md`](docs/features.md). Read the relevant section before changing a feature.

- **Host load:** scanning, photo resizing, search, and Open Food Facts lookups run on the phone; the server stores only small data and photos (and sanitises every uploaded photo server-side, ADR-019). No background jobs, polling loops, or websockets. Single container with SQLite and photos; memory limit/target enforced in Compose (256 MiB limit, target idle RSS ≤150 MiB).
- **Open Food Facts:** called directly from the phone for normal lookups; server must never call OFF for lookups. Optional member-initiated contributions go through the server per ADR-016 (whitelisted fields only, app account credentials env only, disabled without credentials, never overwrite, photo consent/owner, staging only for manual checks); 15 requests/min/IP rate limit respected; source stored and shown per entry; OFF photos never stored (hotlink remote images with attribution or show placeholder).
- **Photos:** compressed on phone before upload (still phone-side resizing/compression), sanitised server-side on every upload (`PhotoSanitizer`, ADR-019: byte-sniffed JPEG/PNG/WebP, size/dimension checks, EXIF orientation applied, ICC→sRGB, re-encoded to metadata-free JPEG — no location metadata is ever stored; HEIC/unsupported types rejected with `PHOTO_INVALID_TYPE`, conversion happens in the browser), private to logged-in users and never trusted by filename. Maximum 300 KiB per photo, 2048px max dimension; previews generated at 30 KiB max.
- **Offline-first:** catalogue delta sync and outbox with client UUID idempotency (nothing lost or sent twice); effective scan time clamped against wrong clock (`effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS, received_at)`); pending items always visible in the UI.
- **Editions:** known editions can exist without owner (grey placeholder card); discoverer = earliest effective find with photo; their first photo is title; merges reversible and keep all data; earned achievements never disappear; discoverer bonuses never disappear except on merge only the earliest effective find keeps the bonus and undo restores all bonuses.
- **Permissions:** any member may correct/merge/undo; admin-only delete; last admin protected; invite-only accounts; passkeys only (no passwords/TOTP); recovery links single-use and redacted in logs; passkey RP ID/domain must be final before friends register (changing it invalidates passkeys); admin recovery link can be created in admin UI or via server CLI, printed once, never logged.
- **Privacy:** no GPS; place only optional free text + country; public endpoints limited to `/health`, `/invite/{token}` and `/recover/{token}`; member self-delete keeps discoveries as "Former member" with title photo/attribution preserved, but removes collection/sessions/passkeys/push/wishlist/extra photos; feed shows Former member.
- **PWA:** service worker never intercepts `/api`, `/photos`, `/health`, `/invite`, or `/recover`; it may cache wasm/scanner assets and shell; never API/photo responses.
- **UI:** mobile-first, deep navy (#141C30 canvas) / cards (#1F2A47) / gold accent (#F5A623), all texts in i18n module (`frontend/src/i18n/en.ts`), English only for now, dark and light themes, one-hand use (primary actions bottom, thumb reach, camera scanner full screen, big tap targets ≥44px).
- **Floating:** LICENSE is MIT, keep it; never commit `.env`; no AI mention in commits; never push.

---

## Testing rules

- Tests must never use `Thread.sleep` to wait for async work or for time to pass. Wait for the actual condition with a bounded timeout (Awaitility or the existing `awaitTrue` helper), and use an injectable `Clock` or a fake timer for time-dependent code.
- Use a fixed sleep only where it is genuinely required (for example a mock server simulating slow I/O or a bounded condition-wait polling interval), and add a short comment explaining why.
- Do not raise timeouts to hide races, and do not weaken assertions.
- Backend tests use temp SQLite file per test context; no shared database state between tests.
- Mock Open Food Facts and Web Push fetch calls in tests; OFF contribution writes use a fake HTTP server; never hit external services during automated testing; manual OFF checks use staging only.
- A story that claims offline support is only done after a real-browser test against the production build with the real service worker (no mocks) covering the offline flow: sign in, create edition/find, go offline, close/reopen app, catalogue/collection visible, scan known/unknown cans with photos, go online, items on server exactly once.

---

## Security rules

Also in [`docs/development.md`](docs/development.md) and [`docs/workflow.md`](docs/workflow.md).

- Never log secrets, tokens, passwords, or full file paths that could leak host details.
- Console logs are ECS JSON (`logging.structured.format.console=ecs`); request logs include method, path, status, duration, and `correlation_id` (from `X-Correlation-ID`/MDC), and public invite/recovery token paths must stay redacted as `/invite/{token}` and `/recover/{token}`.
- Don't commit secrets or `.env`.
- Don't expose databases or internal services to the host; only the app container is exposed on port 24751.
- Don't log invite tokens, recovery tokens, login/WebAuthn challenges, or passkey assertions. Server recovery CLI prints link once to stdout and never logs it.
- Validate all uploads (type, size, dimensions, no location metadata); never trust filenames from clients.
- Cap request bodies with the shared `JsonBody` bounded read (100,000 bytes for JSON endpoints, 750,000 bytes for sync mutations); `RequestBodyLimitFilter` early-caps the public JSON POST endpoints, with the Tomcat swallow/form limits as connector bounds; never take `@RequestBody String` or call `JsonBody.parse` on an unbounded body.
- SQLite single-writer PRAGMAs enforced; no public photo endpoints (photos served only to authenticated users).
- Rate limit auth attempts (AUTH_RATE_LIMIT_MAX_FAILURES per AUTH_RATE_LIMIT_WINDOW_SECONDS window).
- CSRF protection via SameSite cookies; reverse proxy must pass Host/X-Forwarded-Proto headers.
- Only app container exposed; reverse proxy terminates HTTPS and forwards to port 24751.

---

## Definition of Done

- [ ] All acceptance criteria demonstrably met
- [ ] Every user-facing feature added or changed is reachable by tapping through the app from the home screen (or via a shared public link such as an invite/recovery link); verify the entry point exists instead of relying on typing a URL
- [ ] Tests/build/lint pass, including new tests for changed logic; offline-support stories also require the real-browser production-build test (see Testing rules)
- [ ] No regression in existing behavior
- [ ] `IMPLEMENTATION.md` status, Done notes, and status overview table updated; completed epics/milestones archived unchanged to `docs/implementation-archive.md` with a link left in `IMPLEMENTATION.md`
- [ ] `README.md`, `AGENTS.md`, `docs/features.md`, and `docs/architecture.md` updated if behavior, commands, or structure changed; the ADR file under `docs/adr/` and the `docs/adr.md` index row added when decisions change
- [ ] `python3 scripts/check-docs.py` passes when documentation changes; CI runs it on every push and pull request
- [ ] `.env` copied from `.env.example` if configuration changed (local only; never staged)
- [ ] Changes staged with `git add` — **not committed**

---

## Commands

All backend and frontend build, run, test, lint, and format commands go through Docker Compose.

| Purpose | Command |
|---|---|
| Start the stack | `docker compose up --build` |
| Stop the stack | `docker compose down` |
| Check health | `curl http://localhost:24751/health` |
| Follow structured app logs | `docker compose logs -f app` |
| Build the app image | `docker compose build app` |
| Run backend tests | `docker compose --profile test run --build --rm test ./mvnw test` |
| Check Java formatting | `docker compose --profile test run --rm --no-deps dev ./mvnw spotless:check` |
| Apply Java formatting | `docker compose --profile test run --rm --no-deps dev ./mvnw spotless:apply` |
| Build frontend tooling image | `docker compose build frontend` |
| Run frontend tests | `docker compose run --rm frontend npm test` |
| Lint frontend | `docker compose run --rm frontend npm run lint` |
| Build frontend | `docker compose run --rm frontend npm run build` |
| Check frontend formatting | `docker compose run --rm frontend npm run format:check` |
| Apply frontend formatting | `docker compose run --rm frontend npm run format` |
| Create an admin recovery link (when only admin loses phone) | `docker compose exec app java -jar /app/app.jar --create-recovery-link <admin-display-name>` |
| Run scanner E2E test (real Chromium + fake camera) | `docker compose --profile tools run --rm --name scratch-scanner-e2e e2e` |
| Run offline real-browser E2E (production build + real service worker) | `docker compose --profile tools run --rm --name scratch-offline-e2e e2e-offline` |
| Run photo-upload E2E (Chromium + WebKit, sanitising/orientation/HEIC message) | `docker compose --profile tools run --rm --name scratch-photo-e2e e2e-photo` |
| Validate documentation links, anchors, and ADR index | `python3 scripts/check-docs.py` |

The docs check is required whenever documentation changes; CI runs it on every push and pull request via the `docs-check` job in `.github/workflows/ci.yml`. The `e2e` service is also in the `tools` profile (optional, not part of CI): it needs a running app server reachable on port 24752 (e.g. a clean scratch container), uses `network_mode: host` (Linux), and writes screenshots to `e2e/screenshots/`. The `e2e-offline` service is also in the `tools` profile; it needs a fresh runtime-build server with an empty data dir on port 24752, uses `network_mode: host` (Linux), and writes screenshots to `e2e/screenshots/`. The `e2e-photo` service is also in the `tools` profile; it needs a fresh runtime-build server with an empty data dir on port 24752, uses `network_mode: host` (Linux), and writes screenshots to `e2e/screenshots/photo-*`.

Never change the external port away from `24751`; it is configurable only through `HOST_PORT` in `.env`. The backend test command rebuilds the test image and starts SQLite automatically via the `test` profile. The default `app` service builds the JRE-only `runtime` Dockerfile stage (just the jar, non-root, with a healthcheck); Maven and Spotless commands use the `dev` service (`dev` stage with sources and a Maven cache, bind-mounted `src`, `pom.xml`, and `.mvn`), which is only available in the `test` profile; the `test` service also runs under the `test` profile. The `app` service does not bind-mount `mvnw`; it uses the executable wrapper from the image so the commands also work on Windows/Docker Desktop. The `frontend` service is in the `tools` profile, so `docker compose up` does not start it; `docker compose run` can still run it directly. `docker compose build app` builds the frontend and embeds its static assets in the Spring Boot jar. Compose bind mounts use the `:z` SELinux relabeling option so the documented commands work on SELinux-enforcing hosts; Docker ignores the label on non-SELinux hosts.

**Note:** These commands become available as stories land. Currently only docs exist; the Docker setup, tests, and CI will be added in implementation stories.

---

## Where to find what

| Need / changing | Read first |
|---|---|
| Plan, status, active story, next story | `IMPLEMENTATION.md`; workflow: `docs/workflow.md` |
| Product overview, goals, feature set, tech stack | `docs/architecture.md`, `README.md` |
| Any feature behavior | Search in `docs/features.md` |
| Changing scanning/catalog/editions/finds/photos? | `docs/features.md` → Scanning / Editions and finds / Photos, ADRs tagged `catalog`, `scanner`, `photos` |
| Changing offline/sync/outbox/effective time? | `docs/features.md` → Offline and sync, ADRs tagged `offline`, `sync` |
| Changing points/ranking/achievements/wrapped? | `docs/features.md` → Points and ranking / Achievements / Wrapped, ADRs tagged `points`, `achievements` |
| Changing auth/passkeys/invites/recovery/admin users? | `docs/features.md` → Accounts and privacy, ADRs tagged `auth`, `security` |
| Changing architecture, data model, database schema/Flyway migration, API endpoints, non-functional requirements, assumptions? | `docs/architecture.md` and ADR |
| Deployment, env vars, backup/restore, upgrades? | `docs/operations.md` |
| Code style, directory structure, what belongs where, tests, working efficiently, CI? | `docs/development.md` |
| Story lifecycle, report format, Do/Don't, guardrails, commits? | `docs/workflow.md` |
| Past story details/Done notes or old decisions? | Search in `docs/implementation-archive.md` |
| Decisions/history? | Search in `docs/adr.md`, read that ADR file |
| Design system, colors, typography, mobile-first rules? | `docs/design.md` |
| iPhone device testing checklist? | `docs/device-testing.md` |
| Human overview/quickstart? | `README.md` |
