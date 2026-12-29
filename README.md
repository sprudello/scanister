# Scanister

Scanister is a web app for a group of friends who collect drink cans, like spotting licence plates:
you have found a can or you have not. No trading. Scan the EAN on a can, pick the edition, and it's
in your collection. Brand → flavour → edition hierarchy; special editions often share the EAN of the
normal can, so an EAN usually finds only the flavour; some editions have their own EAN. A flavour can
have several EANs (size, country). Everybody on the server is one group and sees everybody else; no
friend requests. Most users have iPhones and install the web app on the home screen.

> **Status:** Completed epics and milestones are recorded in
> [`docs/implementation-archive.md`](docs/implementation-archive.md); current status, active
> stories, and links live in [`IMPLEMENTATION.md`](IMPLEMENTATION.md), detailed behavior in
> [`docs/features.md`](docs/features.md).

## Contents

- [Features](#features)
- [Install on iPhone](#install-on-iphone)
- [Tech stack](#tech-stack)
- [Prerequisites](#prerequisites)
- [Quickstart](#quickstart)
- [Development commands](#development-commands)
- [Backup](#backup)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [How development works](#how-development-works)
- [Documentation](#documentation)

## Features

- **Catalogue:** brand → flavour → edition hierarchy. Special editions often share the EAN of the
  normal can, so an EAN usually finds only the flavour; some editions have their own EAN. A flavour
  can have several EANs (size, country). Known editions may exist without owner (grey placeholder).
- **Scanning:** camera scanner (ZXing WASM served locally), manual EAN entry, search fallback.
  Lookup order: local EAN data first then Open Food Facts v3 direct from phone. Unknown EAN: user
  enters brand/flavour, scanned EAN saved. Second EAN of existing flavour supported. Planned optional
  feature (backlog): opt-in contribution of missing products to Open Food Facts through the server —
  see [`docs/features.md`](docs/features.md#optional-contributions-to-open-food-facts).
- **Editions and finds:** show existing editions of flavour with photos first; tap yours or add new
  with photo/name. Discoverer = earliest effective find with photo, their first photo is title.
  Others add own photos. Place optional free text + ISO country, no GPS. Edition page shows photo,
  discoverer, owners, places, points, whether I have it, visible to non-owners.
- **Duplicates, corrections, merges:** existing editions first; similar-name warning while typing
  (non-blocking). Merges keep all collectors/photos/EANs/finds, earliest effective find stays
  discoverer/title, reversible undo, visible merge history. Typo corrections with visible revision
  history. Permissions: any signed-in member may create/correct/merge/undo, only admin may soft-delete
  and restore; delete never hard-deletes history. On merge only the earliest effective find in the
  canonical cluster keeps the +10 discovery bonus; other finders' bonuses are suspended while merged;
  undo restores all original bonuses.
- **Offline and sync:** phone keeps catalogue copy (IndexedDB), delta sync cursor, search on phone
  offline. Offline outbox for scans/photos/new entries with client UUID idempotency exactly-once.
  Effective time clamp against wrong clock. iPhone home screen separate storage warning and
  invite-to-install flow (install first, copy invite code, accept in installed app).
- **Catalogue browse:** brand → flavour → edition with progress "34 of 52" (my owned editions out of
  known editions; brand aggregates unique editions across its flavours). One search field for brand,
  flavour, edition, EAN, place, typo-tolerant, on-device/offline. Filters I have it, I miss it, nobody
  has it yet, rare (rarity ≥4), discovered by me. Sort newest, rarest, name. Wish list mark editions
  and see who found them where. View another member's collection and compare with mine.
- **Points and ranking:** rarity 1–5 + fixed 10-point discoverer bonus. Score = sum current rarity of
  owned canonical editions + discoverer bonuses (ADR-011 merge exception). Ranking tie-break points desc, discoveries desc,
  account created earliest, user id.
- **Achievements:** 50 data-driven definitions in [`docs/achievements.md`](docs/achievements.md), 11
  secret hidden until earned, bronze/silver/gold, rules data not code, evaluated synchronously on
  mutations and on read, earned rows never revoked on merge/undo.
- **Feed and push:** feed events new discoveries, new collection entries, achievements, first-place
  takeover; endpoint pagination, no websocket/polling. Push opt-in off by default per category
  (discoveries, finds, achievements, ranking), iOS home-screen only, permission after tap, bundled with
  15-min cooldown aggregating on next mutation, generic payload, 404/410 pruning.
- **Wrapped:** completed year swipeable cards: cans owned, discoveries, rarest can, favourite brand,
  best place, achievements earned, rank in group; computed lazily into immutable `wrapped_snapshots` on
  first request after year ends, no background job. Year boundaries use configurable group time zone (`GROUP_TIME_ZONE`, default `Europe/Zurich`).
- **Accounts and privacy:** invite-only, admin invite single-use hashed token 7d default; first-run
  admin; passkeys only (no passwords/TOTP), registration/login/management, admin recovery link
  single-use short TTL revokes old passkeys; sessions cookie; roles ADMIN/MEMBER; member self-delete
  policy (discoveries kept as Former member, title photo/attribution preserved, collection removed,
  rarity/points recomputed, sessions/passkeys/push/wishlist/extra photos deleted, feed shows Former
  member, achievements rows deleted); admin disable/enable/delete, last-admin guard. Public only
  `/health`, `/invite/{token}` and `/recover/{token}`.

## Install on iPhone

Scanister is an installable PWA for iOS home screen (Safari 16.4+). On HTTPS deployments:

1. Open the invite link in Safari.
2. Follow install instructions (Share → Add to Home Screen).
3. Open the installed Scanister app from your home screen.
4. Accept the invite with the code you copied.

**Warning:** Safari and the home-screen app have separate storage, so install first before scanning or
accepting invites. Push notifications work only in the installed app. See
[`docs/device-testing.md`](docs/device-testing.md) for detailed testing instructions.

The in-app install guide (accessible from **Me → Install guide** after sign-in) shows step-by-step
instructions with screenshots:

- [Safari Add to Home Screen](docs/images/install/safari-add-to-home.png)
- [Copy invite code](docs/images/install/invite-code-copy.png)
- [Passkey registration](docs/images/install/passkey-registration.png)
- [Push notification permission](docs/images/install/push-permission.png)

**Note:** These screenshots are placeholders until real iPhone testing is completed. See
[`docs/device-testing.md`](docs/device-testing.md#capturing-install-screenshots-for-docsimagesinstall)
for the checklist to capture real screenshots on a physical device.

## Tech stack

- Java 25 + Maven + Spring Boot 4.2.1
- SQLite + JDBC + Flyway
- React 19 + Vite + TypeScript + Tailwind 4
- Vitest + ESLint + Prettier
- Docker Compose single container port `24751` (`HOST_PORT` override)
- WebAuthn passkeys (no passwords/TOTP)
- Open Food Facts v3 API (called directly from phone, never through app server)
- ZXing WASM for barcode scanning (served locally, lazy loaded)
- Web Push (iOS home-screen only, opt-in per category)

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/)
- [Docker Compose](https://docs.docker.com/compose/install/) (the `docker compose` plugin)
- Phone HTTPS via reverse proxy for production deployment (localhost works during development)

## Quickstart

```bash
cp .env.example .env
# Edit .env and set VAPID keys (npx web-push generate-vapid-keys) and real secrets.
docker compose up --build
```

Open <http://localhost:24751>. On first run, create the admin account in the setup screen; later
visits use the login screen. **Before inviting friends:** set your final domain in `PUBLIC_ORIGIN` and `WEBAUTHN_RP_ID` (changing the RP ID later invalidates all existing passkeys). Invite friends through **Settings → Admin → Manage users**. If the only admin loses their phone, create a recovery link via server CLI: `docker compose exec app java -jar /app/app.jar --create-recovery-link <admin-display-name>` (prints once to stdout, never logged). For clean-host
deployment, backups, restores, and upgrades, follow the [operations runbook](docs/operations.md).

`docker compose up` runs the small JRE-only runtime image (~395 MiB); Spotless/Maven use the test-profile `dev` service only when needed.

## Development commands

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
| Validate documentation links, anchors, and ADR index | `python3 scripts/check-docs.py` |

**Note:** These commands become available as stories land. Currently only docs exist; the Docker
setup, tests, and CI will be added in implementation stories. Compose bind mounts use the `:z` SELinux
relabeling option so the documented commands work on SELinux-enforcing hosts; Docker ignores the label
on non-SELinux hosts. The `frontend` service is in the `tools` profile, so `docker compose up` does not
start it; `docker compose run` can still run it directly.

## Backup

See [`docs/operations.md`](docs/operations.md#backup) for backup and restore procedures. Backups include
the SQLite database and photos directory. Stop the app container before copying to ensure a consistent
snapshot.

## Configuration

Every variable is documented in `.env.example`. Copy it to `.env` and adjust as needed; never commit
`.env`. Memory limits are set in `docker-compose.yml`, not environment variables. See
[`docs/operations.md`](docs/operations.md) for deployment details, reverse proxy configuration, memory
targets, and admin runbook.

## Project structure

```text
.
├── .env.example              # Documented environment variables
├── .dockerignore / .gitignore / .gitattributes
├── .github/workflows/
│   └── ci.yml                # GitHub Actions CI (build, tests, format checks)
├── docker-compose.yml        # Single container; only the app is exposed to the host
├── Dockerfile                # Multi-stage app image (frontend build + Maven build + dev (test profile) + runtime (default app))
├── mvnw / mvnw.cmd / .mvn/   # Maven wrapper and config
├── scripts/
│   └── check-docs.py         # Validates documentation links, anchors, and ADR index
├── pom.xml                   # Maven build
├── README.md                 # Overview and quickstart
├── AGENTS.md                 # AI-agent core rules, invariants, commands, reading triggers
├── IMPLEMENTATION.md         # Plan status, active stories, and links to the other docs
├── docs/
│   ├── adr.md                # ADR index (one row per ADR)
│   ├── adr/                  # One ADR-NNN-<slug>.md file per architecture decision
│   ├── achievements.md       # 50 achievement definitions with rules and tiers
│   ├── architecture.md       # Architecture, data model, API reference, assumptions
│   ├── design.md             # Design system: colors, typography, components, mobile-first rules
│   ├── development.md        # Structure, code style, tests, working efficiently, CI
│   ├── device-testing.md     # iPhone testing checklist for early stories
│   ├── features.md           # Detailed per-feature behavior reference
│   ├── implementation-archive.md  # Archived epics and milestones
│   ├── operations.md         # Deployment, backup, restore, upgrade, admin runbook
│   └── workflow.md           # Story lifecycle, report format, Do/Don't, guardrails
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
        ├── api/              # API client/types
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

## How development works

Scanister is built **one story at a time** using a story-driven workflow:

- Every piece of work is a story in [`IMPLEMENTATION.md`](IMPLEMENTATION.md).
- The agent implements exactly one story, verifies it, reports, and stops.
- Say **`next step`** to advance to the next story.
- Any other message is for questions, fixes within the current story, or backlog changes.

See [`AGENTS.md`](AGENTS.md) for the core rules and reading triggers,
[`docs/workflow.md`](docs/workflow.md) for the story lifecycle and guardrails, and
[`docs/development.md`](docs/development.md) for structure, style, tests, and CI.

## Documentation

- [`IMPLEMENTATION.md`](IMPLEMENTATION.md) — plan status, active stories, and links to the other docs.
- [`AGENTS.md`](AGENTS.md) — how AI agents work on this repository: core rules, product invariants, commands, and reading rules.
- [`docs/architecture.md`](docs/architecture.md) — architecture, data model, API reference, non-functional requirements, and assumptions.
- [`docs/features.md`](docs/features.md) — detailed feature behavior reference.
- [`docs/workflow.md`](docs/workflow.md) — story lifecycle, report format, Do/Don't, and guardrails.
- [`docs/development.md`](docs/development.md) — directory structure, code style, testing, working efficiently, and CI.
- [`docs/design.md`](docs/design.md) — design system: colors, typography, components, mobile-first rules.
- [`docs/device-testing.md`](docs/device-testing.md) — iPhone testing checklist for early stories.
- [`docs/operations.md`](docs/operations.md) — clean-host deployment, backup, restore, and upgrade steps.
- [`docs/adr.md`](docs/adr.md) — index of architecture decision records; each ADR is a file under `docs/adr/`.
- [`docs/implementation-archive.md`](docs/implementation-archive.md) — completed epics and milestones.

## Attribution

Scanister uses [Open Food Facts](https://world.openfoodfacts.org/) product data (ODbL license) and
photos (CC BY-SA license). Source attribution is shown per entry in the app. See
[`docs/features.md`](docs/features.md#attribution) for details. A planned optional feature would let
members opt-in to contribute missing products to Open Food Facts, where contributed data becomes
public under CC BY-SA. Scanister itself is MIT licensed; see [`LICENSE`](LICENSE).
