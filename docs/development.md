# Development — directory structure, conventions, and environment

Core rules, product invariants, security rules, commands, and the Definition of Done live in [`AGENTS.md`](../AGENTS.md). This file covers how the codebase is organised and how to work in it.

---

## Directory structure

```
.
├── .env.example              # Every environment variable, documented; committed
├── .env                      # Local config; ignored, never committed
├── .gitignore / .gitattributes / .dockerignore
├── .github/workflows/
│   └── ci.yml                # GitHub Actions CI (build, tests, format checks)
├── docker-compose.yml        # Single container; only the app is exposed to the host
├── Dockerfile                # Multi-stage app image (frontend build + Maven build + dev (test profile) + runtime (default app))
├── mvnw / mvnw.cmd / .mvn/   # Maven wrapper and config
├── scripts/
│   ├── check-docs.py         # Validate doc links/anchors and the ADR index
│   └── backup.sh             # Backup script (future story)
├── pom.xml                   # Maven build
├── README.md                 # Human-facing overview and quickstart
├── AGENTS.md                 # Core rules, invariants, security, commands, DoD, reading rules
├── IMPLEMENTATION.md         # Active plan, backlog, and progress (single source of truth)
├── docs/
│   ├── adr.md                # ADR index (one row per ADR: number, title, topic, status, link)
│   ├── adr/                  # One ADR-NNN-<slug>.md per ADR (moved unchanged)
│   ├── achievements.md       # 50 achievement definitions with rules and tiers
│   ├── architecture.md       # Architecture, tech stack, data model, API reference, non-functional requirements, assumptions
│   ├── design.md             # Design system: colors, typography, components, mobile-first rules
│   ├── device-testing.md     # iPhone testing checklist for early stories
│   ├── features.md           # Detailed per-feature behavior reference
│   ├── implementation-archive.md  # Archived epics and milestones
│   ├── operations.md         # Deployment, backup, restore, upgrade, and admin runbook
│   ├── workflow.md           # Story lifecycle, report format, Do/Don't, guardrails
│   └── development.md        # This guide (structure, what belongs where, style, testing, working efficiently, CI)
├── src/
│   ├── main/
│   │   ├── java/ch/sprudello/scanister/
│   │   │   ├── ScanisterApplication.java
│   │   │   ├── achievements/  # Achievement definitions and evaluation
│   │   │   ├── auth/          # Passkeys, invites, recovery + security/
│   │   │   ├── catalog/       # Brands/flavours/editions/EANs/merges/revisions
│   │   │   ├── collection/    # Finds, wishlist
│   │   │   ├── common/        # Shared API/error types and paging
│   │   │   ├── config/        # Application configuration
│   │   │   ├── feed/          # Feed events and pagination
│   │   │   ├── frontend/      # SPA route fallback
│   │   │   ├── health/        # /health endpoint
│   │   │   ├── observability/ # Request/correlation logging
│   │   │   ├── photos/        # Photo upload, validation, storage
│   │   │   ├── points/        # Rarity calculation and ranking
│   │   │   ├── push/          # Web Push subscriptions and notifications
│   │   │   ├── sync/          # Catalogue delta sync and mutation outbox
│   │   │   └── wrapped/       # Yearly Wrapped snapshots
│   │   └── resources/         # application config, Flyway migrations, static assets
│   └── test/
│       └── java/ch/sprudello/scanister/   # Mirrored backend tests + shared test helpers
└── frontend/                 # React + Vite + TypeScript + Tailwind app
    ├── Dockerfile            # Node tooling image for Compose frontend service
    ├── package.json / package-lock.json
    ├── vite.config.ts / eslint.config.js / .prettierrc.json
    ├── public/               # Manifest, icons, offline page, service worker, wasm/
    └── src/
        ├── App.tsx / main.tsx / index.css
        ├── achievements/     # Achievement display and progress
        ├── api/              # API client/types (client.ts)
        ├── app/              # Wiring: AuthenticatedApp, AppView routes, AppDialogs, hooks
        ├── auth/             # WebAuthn/passkey helpers + colocated test
        ├── catalog/          # Brand/flavour/edition browsing
        ├── collection/       # My collection and member comparison
        ├── components/       # Domain groups: layout, ui, scanner, cards, dialogs
        ├── feed/             # Feed timeline
        ├── i18n/             # All UI strings (English now, German later)
        ├── lib/              # Shared helpers/types
        ├── offline/          # IndexedDB catalogue copy and outbox
        ├── points/           # Points display and ranking
        ├── push/             # Push subscription management
        ├── scanner/          # ZXing WASM camera scanner
        ├── search/           # On-device typo-tolerant search
        ├── sync/             # Delta sync and mutation queue
        ├── wishlist/         # Wish list management
        └── wrapped/          # Yearly Wrapped view
```

What belongs where:

- **Backend code:** `src/main/java/ch/sprudello/scanister/` — keep packages grouped by feature/domain, not by technical layer alone. Split cohesive feature packages into responsibility subpackages as they grow (for example `auth/passkeys`, `auth/invites`, `auth/security`) rather than leaving flat packages of 20–30 classes.
- **Migrations:** `src/main/resources/db/migration/` — Flyway naming `V<version>__<description>.sql`.
- **Backend tests:** `src/test/java/ch/sprudello/scanister/` — mirror the main package.
- **Frontend:** `frontend/` — components grouped under `src/components/` by feature/domain (`layout`, `ui`, `scanner`, `cards`, `dialogs`), with API calls in `src/api/`, shared helpers/types in `src/lib/`, feature state/helpers in `src/auth/`, `src/catalog/`, `src/collection/`, `src/offline/`, `src/scanner/`, `src/search/`, `src/sync/`, `src/wishlist/`, `src/points/`, `src/achievements/`, `src/feed/`, `src/push/`, `src/wrapped/`. App-level wiring lives in `src/app/`; keep `App.tsx` a thin root. Unit tests are colocated with their modules (`lib/format.test.ts`, `offline/offlineStore.test.ts`, etc.); focused integration suites and their shared harness live under `src/test/` (`setup.ts`, `fixtures.ts`, `mockApi.ts`, `render.tsx`, and feature `*.test.tsx` files). Built assets are copied into the Spring Boot jar at image build time and are not committed.
- **Docs:** root `README.md`, `AGENTS.md`, `IMPLEMENTATION.md`; `docs/adr.md` (index) and `docs/adr/ADR-NNN-<slug>.md` (individual ADRs, recorded by adding the next numbered file and an index row), `docs/architecture.md`, `docs/features.md`, `docs/design.md`, `docs/device-testing.md`, `docs/implementation-archive.md`, `docs/operations.md`, `docs/workflow.md`, `docs/development.md`.
- **Config:** `.env.example` documents every variable; `.env` is local only.

---

## Code style & conventions

### General

- Keep changes small and scoped to the current story.
- Prefer boring, well-supported libraries; add a dependency only when it earns its place.
- Configuration comes from environment variables, with safe defaults in Compose and every variable documented in `.env.example`.
- Use UTC for timestamps in the database and ISO-8601 in APIs.
- Never log secrets, tokens, passwords, or full file paths that could leak host details.

### Java / Spring Boot

- Base package: `ch.sprudello.scanister`.
- Use constructor injection; no field injection.
- Use DTOs for API requests/responses; do not expose JPA entities directly (we use JDBC, not JPA).
- Validate request input and return proper HTTP status codes.
- Read JSON request bodies with `JsonBody.read(request)` (100,000-byte cap) and sync mutation bodies with `JsonBody.readBounded(request, JsonBody.MAX_MUTATION_BODY_BYTES)` + `JsonBody.parse(..., JsonBody.MAX_MUTATION_BODY_LENGTH)`; controllers must not take `@RequestBody String` and must not copy a private `parseBody`/bounded-read helper.
- Use a consistent JSON error shape: `{"error":{"code":"...","message":"..."}}`.
- Use SLF4J for logging; log errors with stack traces server-side and return safe messages.
- Console logs are ECS JSON (`logging.structured.format.console=ecs`); request logs include method, path, status, duration, and `correlation_id` (from `X-Correlation-ID`/MDC), and public invite/recovery token paths must stay redacted as `/invite/{token}` and `/recover/{token}`.
- Format with Spotless (Google Java Format).
- Naming: `PascalCase` classes, `camelCase` methods/fields, `UPPER_SNAKE_CASE` constants, `snake_case` database tables/columns.
- SQLite JDBC only; no JPA/Hibernate.
- No blocking external calls from the server; Open Food Facts is called directly from the phone only, except for the opt-in contribution writes through the server described in ADR-016.
- No background jobs; all work happens synchronously during request handling or on the phone.

### Frontend

- TypeScript strict mode; functional React components.
- Keep API calls in a small client module; do not scatter `fetch` calls across components.
- Use ESLint + Prettier (configured in `frontend/`).
- Use Tailwind CSS utility classes; keep styles component-scoped and consistent with design tokens from [`docs/design.md`](design.md).
- Show clear loading, empty, and error states.
- All texts from `src/i18n/en.ts`; no hardcoded strings in components.
- Mobile-first touch targets ≥44px; safe areas respected; one-hand primary actions (bottom of screen).

### Testing

- Every story adds or updates tests covering its acceptance criteria.
- Backend tests run through Docker Compose.
- Prefer fast unit tests plus focused integration tests for persistence, sync, and offline behavior.
- Never report a test as passing unless it was actually run.
- Tests must never use `Thread.sleep` to wait for async work or for time to pass. Wait for the actual condition with a bounded timeout (Awaitility or the existing `awaitTrue` helper), and use an injectable `Clock` or a fake timer for time-dependent code. Keep a fixed sleep only where it is genuinely required (for example a mock server simulating slow I/O or a bounded condition-wait polling interval), with a short comment explaining why.
- Do not raise timeouts to hide races, and do not weaken assertions.
- Backend tests use temp SQLite file per test context; no shared database state between tests.
- Mock Open Food Facts and Web Push fetch calls in tests; OFF contribution writes use a fake HTTP server (WireMock/MockWebServer); never hit external services during automated testing. Manual OFF checks use staging `https://world.openfoodfacts.net` only, never production.
- Frontend offline tests use `fake-indexeddb` for IndexedDB mocking.

### Offline real-browser E2E (E2-S7)

Story E2-S7 requires a real-browser test against the production build with the real service worker (no mocks). The test covers: sign in, create edition/find, go offline, close/reopen app, catalogue/collection visible, scan known/unknown cans with photos, back online, items on server exactly once. It also covers creating an edition with a photo offline (edition+photo+find queued and synced exactly once, E11-S2), and creating a NEW brand + flavour + edition with a photo offline (a single composite CREATE_EDITION_FIND is queued while offline, then reconciled to server IDs and synced atomically exactly once).

**Requirements:**
- Production runtime build (not dev/test)
- Real service worker active and controlling the page
- Phone viewport (390x844 mobile)
- Fresh empty data directory (no existing database)
- Server running on port 24752

**Setup:**

1. Build the runtime image:
```bash
docker build -f Dockerfile --target runtime -t scanister-offline-e2e:local .
```

2. Start a scratch app container with an empty data dir:
```bash
docker run -d --rm --name scratch-app-offline-e2e \
  --memory 256m \
  -p 24752:8080 \
  -v /tmp/scanister-offline-e2e-data:/data:z \
  -e PUBLIC_ORIGIN=http://localhost:24752 \
  -e WEBAUTHN_RP_ID=localhost \
  -e WEBAUTHN_ALLOWED_ORIGINS=http://localhost:24752 \
  -e AUTH_COOKIE_SECURE=false \
  scanister-offline-e2e:local
```

3. Wait for the app to be healthy (check `curl http://localhost:24752/health`).

4. Run the offline E2E test:
```bash
docker compose --profile tools run --rm --name scratch-offline-e2e e2e-offline
```

5. Stop the app container when done:
```bash
docker kill scratch-app-offline-e2e
```

**Notes:**
- CI doesn't run this automatically (optional tools profile).
- Requires Linux host network (`network_mode: host`).
- The script checks `/api/auth/status` before signing in and fails with a clear error if the server is not in setup mode (empty data dir), so reusing a non-empty server does not produce a confusing locator timeout.
- The test uses a virtual WebAuthn authenticator via CDP and generates synthetic JPEG photos via canvas.
- Screenshots are saved to `e2e/screenshots/` for debugging.

---

## Working efficiently in this environment

These notes capture lessons from early stories so later stories avoid repeated Docker round-trips. They do not replace the documented commands or CI parity checks.

- **Check the host first.** Before the first Docker command, run `getenforce` and `id -u`/`id -g`. Compose bind mounts use `:z` so the documented commands work on SELinux-enforcing hosts; Docker ignores the label on non-SELinux hosts.
- **Match container and host UID/GID.** The app container runs as `SCANISTER_UID`/`SCANISTER_GID` (default `1000`). Keep them equal to the host user so bind-mounted source and the data volume are writable.
- **Skip unnecessary services.** Use `docker compose --profile test run --rm --no-deps dev ./mvnw ...` for Spotless and other Maven goals; the `dev` service (test profile) does not need the database service. The default `app` service is the minimal JRE-only runtime image and has no Maven or sources.
- **Combine Maven goals.** Prefer one container invocation such as `docker compose --profile test run --rm --no-deps dev ./mvnw -B spotless:apply test` or `... ./mvnw -B spotless:check test` over separate `docker compose run` calls.
- **Build once, then start.** Use `docker compose build app` once and `docker compose up -d` for end-to-end checks; avoid `up --build` unless the image actually changed.
- **Restart the running app for manual verification.** `docker compose run` test/format commands use ephemeral containers and do not update or restart the running `app` service. After backend/frontend changes, run `docker compose build app && docker compose up -d app` before checking behavior through the live UI/API.
- **Reuse the database.** Keep the data volume mounted during a work session and reuse it for repeated test runs.
- **SQLite temp DB per test.** Each backend test context gets its own temp SQLite file to avoid shared state; clean up after manual end-to-end checks if you want a fresh local database.
- **Iterate cheaply, verify with the documented command.** For fast iteration, run Maven in the `dev` service under the `test` profile (bind-mounted source); still run the documented `docker compose --profile test run --build --rm test ./mvnw test` for final verification and CI parity.
- **Line endings.** `.gitattributes` enforces LF for all text files on every OS (CRLF only for `*.cmd`/`*.bat`), so checkouts match Prettier/Spotless output. Write files with LF and without a BOM.
- **Non-Linux hosts.** Linux is the primary development platform; the documented commands are unchanged. On Windows, run them from a WSL2 shell in the repository (for example `wsl -e sh -lc 'cd /mnt/c/<path>/scanister && docker compose run --rm frontend npm test'`). For multi-step or heavily quoted commands, put them in a temporary `.sh` file and run it with `wsl -e sh <file>` instead of nesting quotes.
- **Phantom modifications.** Running tools in containers can rewrite files with identical content, so `git status` lists them as modified with an empty `git diff`. Run `git add -u` (or `git update-index --refresh`) to clear them; nothing is staged.

---

## CI

GitHub Actions runs on every push and pull request using the same Docker Compose commands documented in [`AGENTS.md`](../AGENTS.md). A backend job builds the app image and the `dev` tooling image (test profile), runs the Spotless check through the `dev` service, and runs the backend test suite, while a parallel frontend job builds the frontend tooling image and runs frontend formatting, lint, and tests. The frontend build is verified once by the app image build. Docker build layers are cached between runs, and older runs on the same branch are cancelled when a new commit is pushed. The workflow is `.github/workflows/ci.yml` and requires no secrets. A `docs-check` job runs `python3 scripts/check-docs.py` to validate documentation links, anchors, and the ADR index.
