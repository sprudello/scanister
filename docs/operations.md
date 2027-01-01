# Operating Scanister

This runbook covers deploying Scanister on a clean host, backing up and restoring an instance, and upgrading an existing deployment. Run the commands from the repository root with Docker Compose v2 (`docker compose`) available. Examples use the default host port `24751` and default data path `./data`; shell variables are not automatically loaded from `.env`, so substitute your `HOST_PORT` / `SCANISTER_DATA_DIR` values (or export them in the current shell) if you changed them in `.env`.

## Contents

- [Storage and volumes](#storage-and-volumes)
- [Environment variables](#environment-variables)
- [Reverse proxy and HTTPS](#reverse-proxy-and-https)
- [Installable iPhone app](#installable-iphone-app)
- [Memory limit and target](#memory-limit-and-target)
- [Admin runbook](#admin-runbook)
- [Open Food Facts attribution](#open-food-facts-attribution)
- [Backup](#backup)
- [Restore](#restore)
- [Upgrade](#upgrade)
  - [Standard edition migration (V13)](#standard-edition-migration-v13)
  - [Multiple EAN targets migration (V15)](#multiple-ean-targets-migration-v15)

## Storage and volumes

| Storage | Type / mount | Contents | Backup method |
|---|---|---|---|
| `${SCANISTER_DATA_DIR:-./data}` | Host bind mount: `/data` in `app` (read/write) | SQLite database (`scanister.db`) with all metadata: users, sessions, passkeys, invites, recovery tokens, brands, flavours, editions, EANs, content revisions, edition merges, photos metadata, finds, wishlist items, push subscriptions, notification preferences, achievements, user achievements, feed events, client mutations, sync changes, wrapped snapshots; photos directory (`photos/`) with full-size and preview images | Archive the host directory (see [Backup](#backup)) |
| Compose source binds | Host bind mounts in the `dev` service used only by the `test` profile (Spotless/Maven), not the default `app` service | Repository source (`./src`, `./pom.xml`, `./.mvn`) | Not data; recreate from git |

The host data folder is bind-mounted at `/data`; the app process runs as non-root `scanister` (the entrypoint adjusts `/data` ownership on startup). Only `app` is published to the host; there are no other services.

**Photo storage (E12-S4, ADR-019):** every uploaded photo is sanitised server-side before it is written to `photos/` — only metadata-free JPEG bytes are stored (EXIF/XMP/IPTC/ICC/COM removed, EXIF orientation applied once, ICC converted to sRGB best-effort). Photos stored before E12-S4 may still contain an embedded ICC profile (allowed by the old validator) and are not changed by the upgrade; clean-up of already-stored photos is planned as separate backlog story E12-S5. No database migration is needed for E12-S4.

SQLite runs in WAL (write-ahead logging) mode with synchronous=NORMAL and busy_timeout=5000 ms. Run a single app instance only; do not run multiple containers against the same database file.

Do not back up the live Docker volume directory while the app is running by copying files directly. Use `scripts/backup.sh` instead: it takes a consistent SQLite snapshot via the Python stdlib backup API while the app may keep running (see [Backup](#backup)). If you copy files manually, stop the app container first so SQLite checkpoints its WAL files and produces a consistent snapshot. Backing up `.env` is optional but recommended: it contains secrets, so store that copy securely (`chmod 600`) and never commit or paste it into shared logs.

## Environment variables

Every variable is documented in [`.env.example`](../.env.example). Copy it to `.env` and adjust as needed; never commit `.env`. Memory limits are set in `docker-compose.yml`, not environment variables. `docker-compose.yml` passes every runtime variable from `.env.example` to the `app` container via `.env` interpolation; blank values keep the documented derivation defaults. At startup the app logs its configuration state (configured/not-configured booleans only, never secret values) and warns about missing required settings such as `PUBLIC_ORIGIN`, `WEBAUTHN_RP_ID`, and VAPID keys (Web Push disabled when both VAPID keys are blank; a partial VAPID pair fails startup before this log, see below).

| Variable | Default | Purpose |
|---|---|---|
| `HOST_PORT` | `24751` | Host port exposed for the web app. Change this if 24751 is already in use. |
| `SCANISTER_VERSION` | `0.0.0-dev` | App/backend/web version reported by the API and shown in the UI. Local dev default; release deploys export the version from the tag to override it. |
| `PUBLIC_ORIGIN` | *(blank)* | Public base URL (scheme, host, and port) used for invite/recovery links and shared content. Blank derives those link base URLs from the request origin; non-localhost WebAuthn additionally requires `PUBLIC_ORIGIN` or `WEBAUTHN_ALLOWED_ORIGINS` together with `WEBAUTHN_RP_ID` (localhost development can derive the request origin). |
| `WEBAUTHN_RP_ID` | *(blank)* | Passkey relying party ID. Blank derives from `PUBLIC_ORIGIN` or, on localhost only, the request origin. For a reverse proxy or custom domain, set e.g. `cans.example.com`. |
| `WEBAUTHN_ALLOWED_ORIGINS` | *(blank)* | Comma-separated allowed passkey origins, e.g. `https://cans.example.com`. Blank defaults to `PUBLIC_ORIGIN` or the request origin. |
| `AUTH_SESSION_TTL_HOURS` | `720` | How long a login session stays valid (hours). |
| `AUTH_INVITE_TTL_HOURS` | `168` | How long a user invite link stays valid (hours, default 7 days). |
| `AUTH_RECOVERY_TTL_MINUTES` | `60` | How long an admin-generated account recovery link stays valid (minutes). |
| `AUTH_RATE_LIMIT_MAX_FAILURES` | `10` | Failed login attempts allowed per client within the window before further attempts return 429. Counters are in-memory per app instance, so this supports the single-instance self-hosted deployment. |
| `AUTH_RATE_LIMIT_WINDOW_SECONDS` | `300` | Rate-limit window in seconds; counters refill after this window. |
| `AUTH_COOKIE_SECURE` | `false` | Force session cookies to include `Secure` even when the app sees plain HTTP from a TLS-terminating proxy; never enable for plain-HTTP access. When `PUBLIC_ORIGIN` is an `https://...` URL, cookies are marked `Secure` automatically even if this is `false`. |
| `AUTH_COOKIE_TRUST_FORWARDED_HEADERS` | `false` | Trust the first `X-Forwarded-Proto` value from a reverse proxy to mark session cookies `Secure`; enable only behind a trusted reverse proxy. |
| `AUTH_TRUST_PROXY_HEADERS` | `false` | Resolve the rate-limit client IP from `X-Forwarded-For`/`X-Real-IP` instead of the socket address; enable only behind a trusted reverse proxy that overwrites client-supplied forwarding headers. |
| `DATA_DIR` | `/data` | Container path for SQLite database and photos. Compose mounts a volume/host directory here. |
| `SCANISTER_DATA_DIR` | `./data` | Host folder bind-mounted at `/data` in the container (SQLite database and photos; keep in `.gitignore`). |
| `DB_FILE` | `/data/scanister.db` | Path to the SQLite database file inside the container. |
| `PHOTO_MAX_BYTES` | `307200` | Maximum size of an uploaded photo in bytes (300 KiB default). |
| `PHOTO_PREVIEW_MAX_BYTES` | `30720` | Maximum size of a generated preview thumbnail in bytes (30 KiB default). |
| `PHOTO_MAX_DIMENSION` | `2048` | Maximum dimension (width or height) for photos; larger images are resized on the phone. |
| `SCAN_MAX_BACKDATE_DAYS` | `30` | How many days into the past a user may backdate a find when correcting their clock. |
| `OPEN_FOOD_FACTS_BASE_URL` | `https://world.openfoodfacts.org` | Open Food Facts API base URL. The phone sends normal lookup requests directly to this endpoint; baked into frontend build config. Server-side opt-in OFF contributions (ADR-016) use `OPEN_FOOD_FACTS_WRITE_BASE_URL` instead; app name/version are shared. |
| `OPEN_FOOD_FACTS_APP_NAME` | `Scanister` | App name sent to Open Food Facts for attribution (via app_name query param). Shared by phone lookups and server contributions. |
| `OPEN_FOOD_FACTS_APP_VERSION` | `1.0` | App version sent to Open Food Facts for attribution (via app_version query param). Shared by phone lookups and server contributions. |
| `OPEN_FOOD_FACTS_WRITE_USER_ID` | *(blank)* | OFF account user id for optional member-initiated contributions through the server (ADR-016). Leave blank to disable contributions (default off). Credentials never logged or stored in the DB; never commit `.env`. |
| `OPEN_FOOD_FACTS_WRITE_PASSWORD` | *(blank)* | OFF account password for server contributions. Blank with `OPEN_FOOD_FACTS_WRITE_USER_ID` disables contributions (default off). Never logged or stored in the DB. |
| `OPEN_FOOD_FACTS_WRITE_BASE_URL` | `https://world.openfoodfacts.org` | Base URL used by the server for contribution preflight and writes. Manual verification must use staging `https://world.openfoodfacts.net` only, never production. |
| `OPEN_FOOD_FACTS_CONTACT` | *(placeholder)* | Contact shown in the `User-Agent` (`AppName/AppVersion (contact)`) for OFF requests. |
| `OPEN_FOOD_FACTS_WRITE_BASIC_AUTH` | *(blank)* | HTTP Basic credentials (`user:password`) for the staging server only (`off:off` on `https://world.openfoodfacts.net`). Leave blank for production. |
| `VAPID_PUBLIC_KEY` | *(blank)* | VAPID public key for Web Push notifications. Generate with `npx web-push generate-vapid-keys`. Both VAPID keys blank disables push; both set enables it; exactly one set fails startup (see below). Set real values in `.env`; never commit `.env`. |
| `VAPID_PRIVATE_KEY` | *(blank)* | VAPID private key for Web Push notifications. Generate with `npx web-push generate-vapid-keys`. Both VAPID keys blank disables push; both set enables it; exactly one set fails startup (see below). Set real values in `.env`; never commit `.env`. |
| `VAPID_SUBJECT` | `mailto:you@example.com` | Contact email for VAPID push service registration. |
| `PUSH_COOLDOWN_MINUTES` | `15` | Minimum minutes between bundled push digests per user (`scanister.push.cooldown-minutes`). `0` disables the cooldown; a negative value fails startup. |
| `GROUP_TIME_ZONE` | `Europe/Zurich` | IANA time zone used for Wrapped year boundaries and for achievement local-time rules (E6-S1; timestamps stay UTC; DST-aware via ZoneId). Validated as an IANA zone at startup. |
| `SWAGGER_UI_ENABLED` | `false` | Enable interactive Swagger UI and OpenAPI docs (`/swagger-ui.html`, `/v3/api-docs`); set `true` to enable both. |

**Web Push startup and transport (E7-S3).** `PushConfig` validates the VAPID keys as a pair at startup: both blank (or unset, whitespace-only counts as blank) disables push without failing startup, both set enables it, and exactly one set fails startup fast with an `IllegalStateException` naming only `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` — never key values. Only presence as a pair is validated, not key material validity; malformed keys show as enabled and the transport fails as status `0`. `StartupConfigLogger` logs only the configured/disabled state (and environment variable names), never key values. Delivery uses `nl.martijndwars` web-push 5.1.2 with BouncyCastle via `preparePost` with `Encoding.AES128GCM` (RFC 8291 `aes128gcm`, VAPID `Authorization` scheme) and an async HTTP client with connect 5s, socket 10s and connection-request 5s timeouts, redirects disabled, and a bounded 15s response wait; the client is always closed, blank keys or any delivery error yield status `0`, and no secrets are logged. Subscription endpoints must be `https` on the default port with no userinfo and no `localhost`/non-public IP literals (trailing-dot hosts are normalized; IPv4-mapped IPv6 (`::ffff:a.b.c.d`) is classified by the embedded IPv4; IPv4-compatible (`::/96`) and NAT64/6to4/Teredo embedding prefixes are rejected; DNS names are not resolved, so names resolving to private addresses are not blocked by validation). Subscribing runs in one transaction with a conditional upsert guard (same user or identical keys only). At most 20 subscriptions per user; cross-user endpoint reassignment requires identical keys. Test sends are rate-limited to 5 per user per 60s (429) with a 20s overall deadline and per-subscription exception isolation. A 404/410 from a push service disables that subscription (sets `disabled_at`, increments `failure_count`) rather than deleting the row. Bundled dispatch (E7-S4) sends one digest per user after mutations wired through `FeedService.beforeMutation`/`afterMutation` (catalog, merges, admin, auth setup/invite, finds/sync) commit, at most once per `PUSH_COOLDOWN_MINUTES` (default 15; `0` disables the cooldown, negative fails startup with an `IllegalStateException` naming only the variable/property). Each recipient is claimed with one atomic conditional update storing a `feed_events` rowid watermark (`last_notified_rowid`) alongside `last_notified_at`, so concurrent dispatches do not duplicate sends and events committed during sending are not dropped; dispatch stops sending remaining recipients/subscriptions once a 20-second overall deadline is exceeded. Per-category preferences are stored in `notification_preferences` and managed via `GET`/`PATCH /api/push/preferences`.

## Reverse proxy and HTTPS

Scanister requires HTTPS in production for WebAuthn passkeys, camera access, and push notifications. Set up a reverse proxy (Nginx, Caddy, Traefik, etc.) that terminates TLS and forwards requests to the app on port `24751`.

**Required configuration:**

- **PUBLIC_ORIGIN:** set to your public base URL (e.g. `https://cans.example.com`) so invite/recovery links and shared content work correctly. When blank, link base URLs are derived from the request origin, but non-localhost WebAuthn requires `PUBLIC_ORIGIN` or `WEBAUTHN_ALLOWED_ORIGINS` together with `WEBAUTHN_RP_ID`.
- **WEBAUTHN_RP_ID:** set to your domain without scheme (e.g. `cans.example.com`). Blank derives from `PUBLIC_ORIGIN`; the request-origin fallback applies on localhost development only.
- **WEBAUTHN_ALLOWED_ORIGINS:** set to your full origin(s) (e.g. `https://cans.example.com`). Comma-separated for multiple origins; blank defaults to `PUBLIC_ORIGIN` or the request origin.

**⚠️ CRITICAL: RP ID/domain must be final before friends register.** Changing the passkey RP ID or allowed origins later invalidates all existing passkeys; members must re-register via recovery links. Set these values correctly before inviting your first friend.
- **AUTH_COOKIE_SECURE:** set to `true` if the proxy does not forward the original scheme, or enable `AUTH_COOKIE_TRUST_FORWARDED_HEADERS=true` to trust `X-Forwarded-Proto`.
- **Only app port 24751 exposed:** do not expose the SQLite database or any internal services. The reverse proxy should be the only entry point.
- **Proxy headers:** the proxy must pass `Host` and `X-Forwarded-Proto` headers so Scanister can derive the correct origin for passkeys and cookies. Rate limiting resolves the client IP from `X-Forwarded-For`/`X-Real-IP` only when `AUTH_TRUST_PROXY_HEADERS=true`; the proxy must overwrite any client-supplied values of these headers, otherwise clients could spoof their rate-limit identity.

**Example Nginx configuration:**

```nginx
server {
    listen 443 ssl http2;
    server_name cans.example.com;
    
    ssl_certificate /path/to/cert.pem;
    ssl_certificate_key /path/to/key.pem;
    
    location / {
        proxy_pass http://localhost:24751;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
    }
}
```

## Installable iPhone app

Scanister is an installable PWA for iOS home screen (Safari 16.4+). On HTTPS deployments:

1. Open the invite link in Safari.
2. Follow install instructions (Share → Add to Home Screen).
3. Open the installed Scanister app from your home screen.
4. Accept the invite with the code you copied.

**Warning:** Safari and the home-screen app have separate storage, so install first before scanning or accepting invites. Push notifications work only in the installed app. See [`docs/device-testing.md`](device-testing.md) for detailed testing instructions.

The in-app install guide is accessible from **Settings → App → Install guide** after sign-in. It shows written step-by-step instructions (no install screenshots); see [`docs/device-testing.md`](device-testing.md) for detailed testing instructions.

### Service worker offline assets

The frontend build outputs `dist/service-worker.js` with the precache manifest embedded directly in the script. The Vite plugin generates this file by embedding a JSON manifest (version, critical and optional asset lists) into the main worker script; a content fingerprint — hashes of the raw bytes of the fixed public files (`manifest.json`, `/offline.html`, icons, `/wasm/zxing_reader.wasm`) and the source `index.html` — plus the precache URLs in the manifest and the service worker template content are folded into the embedded `version` rather than stored as a separate manifest field. There is no separate `/precache-manifest.js` file. The build fails if any required precache public file, `index.html`, or the service worker template is missing.

Deployment notes for reverse proxies and static serving:

- **Serve `/service-worker.js`:** must be served with no-cache or short cache headers (and must not be stripped or rewritten by the proxy). The app itself does not set a per-file `Cache-Control` for `/service-worker.js`; the reverse proxy or static server in front of it must serve it no-cache/short cache. The example Nginx config above (`location /` → `proxy_pass`) already forwards it to the app.
- **Versioned caches:** the precache version is a hash (`v1-<hash>`) derived from all precache URLs AND content hashes of fixed-URL public assets (`manifest.json`, `/offline.html`, icons, `/wasm/zxing_reader.wasm`), the source `index.html`, and the service worker template; in practice any change to precached asset bytes (including fixed-URL public files), Vite hashed bundles, or the template changes the generated service-worker.js bytes/version. Cache name is `scanister-shell-<version>`. On activation the worker deletes only older `scanister-shell-*` caches (unrelated origin caches are preserved), so old shells clean themselves up automatically.
- **Install failures:** if a critical asset fails to precache, installation fails and the old cache/active worker is kept — clients keep serving the previous version. Optional assets (scanner chunk, zxing WASM) that fail (e.g. storage quota) are skipped with a console warning in the service worker and a `PRECACHE_WARNING` message posted to window clients; the registration listener logs a console warning on the window side. Installation still completes.
- **Private data:** the service worker never intercepts or caches `/api`, `/photos`, `/health`, `/invite`, `/recover`, non-GET, cross-origin or Range requests — API/photo serving is unchanged by this feature.
- **Scanner offline:** after install/update, scanning works offline when the optional scanner chunk and local zxing WASM were precached successfully (check for a quota warning in the browser console if the scanner fails offline).

## Memory limit and target

Scanister is designed to run on a low-resource host with minimal memory usage:

- **Container memory limit:** 256 MiB (set in `docker-compose.yml`)
- **Target idle RSS:** ≤150 MiB (measured in E0-S1)
- Measured idle RSS in E0-S12 with the runtime image: 136.5 MiB via `docker stats scanister-app-1 --no-stream` (target ≤150 MiB).
- The default app image is the JRE-only `runtime` image (395.0 MiB measured, down from the 2222.0 MiB dev-stage image; ~82% smaller), runs as non-root uid 1000 (`scanister`), and includes a healthcheck.

Check current memory usage:

```bash
docker stats scanister-app-1 --no-stream
```

JVM flags in the Dockerfile cap heap size to stay within the container limit. The app uses SQLite with single-writer PRAGMAs and no background jobs, so idle memory stays low. If you see out-of-memory errors, check that the container limit is set correctly and that no other processes on the host are competing for memory.

## Admin runbook

### First-run setup

On first run, open <http://localhost:24751> (or your public URL). The setup screen prompts you to create the admin account with a passkey. After setup, the app uses the login screen for subsequent visits.

**⚠️ Setup exposure window:** until the first admin account exists, anyone who can reach the app can attempt first-run setup. Complete first-run setup before exposing the instance publicly (for example, finish it on localhost through an SSH tunnel or on a private network, then put the reverse proxy/DNS in front).

The configured `PUBLIC_ORIGIN` is used for invite/recovery links and as the passkey origin/RP ID; when `PUBLIC_ORIGIN` is an `https://...` URL, session cookies are marked `Secure` automatically even if `AUTH_COOKIE_SECURE=false`.

### Create/revoke/rotate invite

Any signed-in member creates an invite through **Settings → Account → Invite someone**; admins can also create, list and revoke invites through **Settings → Administration → Admin → Manage users**. Each invite is a single-use hashed token valid for `AUTH_INVITE_TTL_HOURS` (default 7 days). Invitees open the public `/invite/{token}` link and set up their own passkey. Revocation is admin-only and invalidates the token immediately.

### Recovery link for lost phone

If a member loses their phone and cannot authenticate with their passkey, an admin can generate a single-use recovery link through **Settings → Admin → Manage users → [user] → Generate recovery link**. The link is valid for `AUTH_RECOVERY_TTL_MINUTES` (default 60 minutes) and revokes all old passkeys when used. Recovery tokens are redacted in logs as `/recover/{token}`.

**Admin CLI recovery:** if the only admin loses their phone, run:

```bash
docker compose exec app java -jar /app/app.jar --create-recovery-link <admin-display-name>
```

This creates a single-use hashed recovery token for the specified admin and prints the link once to stdout (never logged). Same TTL, redaction, and single-use behavior as admin UI recovery links.

### Disable/enable/delete member

Admins can disable, enable, or delete members through **Settings → Admin → Manage users**:

- **Disable:** user cannot log in; existing sessions are invalidated; their data (discoveries, collection, achievements) is retained.
- **Enable:** re-enables a disabled account.
- **Delete:** delegates to the shared `AccountDeletionService` (E9-S1): discoverer finds are kept as "Former member" with their title photo, other finds and extra photos are deleted, and sessions, passkeys, push subscriptions, wishlist, `user_achievements`, `notification_preferences` and `wrapped_snapshots` are deleted explicitly (the user row is soft-deleted, so `ON DELETE CASCADE` does not fire); other users' achievement rows stay. Admin deletion anonymises past feed actor snapshots to `"Former member"` with `actor_user_id` `NULL` (E7-S1, `feed_events` V17); `GET /api/collections/{userId}` returns `formerMember: true` with `items: []` for deleted users.

**Last-admin guard:** the last active admin cannot be disabled or deleted. Promote another member to admin first if needed.

### Merge undo

Merges are reversible. Any signed-in member may merge two editions; the earliest effective find stays discoverer/title, all collectors/photos/EANs/finds are kept, and the merge is recorded in visible merge history. **Discoverer bonus rule:** after a merge only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus; other finders' bonuses in that cluster are set to 0 while merged (no suspended value is stored). Undo restores the source edition as canonical so its existing finds/photos/EANs resolve to it again (rows never moved), and recomputes each restored cluster's bonus from its stored effective times. Any member may undo via **Edition page → Merge history → Undo merge** or via `POST /api/catalog/merges/{mergeId}/undo`, but only the latest active merge in a chain can be undone (reverse-order undo: for A→B then B→C, undo B→C first). Side merges into the same canonical edition (e.g. A→C and B→C) do not block each other; earlier child merges into the source stay active and rejoin the restored cluster. Undo splits the editions again: discoverer/title, owner counts and EAN resolution are restored per split edition, bonuses are recomputed per split cluster from stored effective times, all data is kept, and re-merging creates a new history row while the undone row stays in history.

### Soft-delete restore

Only admins may soft-delete editions, and only editions — brands and flavours have no admin delete endpoints. Deleted editions are marked with `deleted_at`/`deleted_by` but never hard-deleted by edition delete/restore; all history (finds, photos, revisions), bonuses, discoverer/title photo and EAN mappings are retained. Exception: admin wipe (E9-S3) irreversibly deletes the catalogue/history/audit tables (see [Wipe all data](#wipe-all-data-except-user-data)). Every admin delete/restore also appends one row to the durable server-side audit table `catalog_admin_audit` (action, edition, acting admin, timestamp — retained across restores and repeated delete/restore cycles, except that admin wipe E9-S3 deletes all its rows); the table is not exposed via any endpoint. **Delete:** on the edition page admins see a secondary danger "Delete edition" button with inline confirmation (`POST /api/admin/editions/{id}/delete`). Restrictions: a merged alias cannot be deleted (409 `EDITION_MERGED`); a canonical edition with active merged children is rejected until those merges are undone (409 `EDITION_HAS_MERGES`); deleting an already-deleted edition returns 409 `EDITION_ALREADY_DELETED`. Deleted editions disappear from catalogues, collections and EAN lookup (`GET /api/eans/{code}` returns 404 `EAN_NOT_FOUND` for a deleted target) and sync to phones as tombstones. **Restore:** Admin → "Deleted editions" button → `/admin/recycle` (works on refresh/deep links; admin-guarded client-side route) lists deleted editions newest first (with deleting admin's name); each row has a Restore button with inline confirmation (`POST /api/admin/editions/{id}/restore`). Restrictions: restoring an edition whose normalized name now collides with another active edition in the same flavour is rejected 409 `DUPLICATE_EDITION` (the deleted edition stays deleted); merged aliases cannot be restored (409 `EDITION_MERGED`). Restore makes the edition visible/resolvable again with all data unchanged. Edition delete never hard-deletes history (admin wipe E9-S3 is the exception; see [Wipe all data](#wipe-all-data-except-user-data)).

### Wipe all data (except user data)

Admins can wipe all catalogue, content and activity data from **Settings → Administration → Admin → Danger zone** ("Wipe all data…", E9-S3). The UI requires opening the confirmation panel, typing `WIPE ALL DATA` exactly, and confirming; the server independently enforces the admin role and the exact phrase (`POST /api/admin/wipe`). The wipe is irreversible — there is no undo.

**Wiped:** `feed_events`, `wrapped_snapshots`, `user_achievements`, `wishlist_items`, `catalog_admin_audit`, `edition_merges`, `content_revisions`, `edition_standard_migration_report`, `eans`, `finds`, `photos`, `editions`, `flavours`, `brands`, `client_mutations` and all old `sync_changes` rows. Photo full and preview files are deleted after the transaction commits (best-effort via `PhotoService.discardUploadedFiles` quiet deletion; a file-deletion failure does not fail the wipe).

**Kept:** `users`, `user_sessions`, `passkeys`, `webauthn_challenges`, `user_invites`, `recovery_tokens`, `push_subscriptions`, `notification_preferences`, `app_metadata` and the `achievements` definitions. The `notification_preferences` category flags are kept, but their dispatch bookkeeping `last_notified_at`/`last_notified_rowid` is reset to NULL (the `feed_events` rowids restart at 1 after deletion, so a kept watermark would hide new events). Sessions are kept, so existing sign-ins are not invalidated by the wipe itself.

**Client resync:** the wipe leaves a single sync fence row, so clients with a pre-wipe sync cursor and no pending offline mutations receive a `fullReset: true` snapshot (empty catalogue, users kept) on their next sync. The wiping admin's client clears its local cached catalogue, pending scans and outbox state on success. Other clients' unsynced outbox data stays on their own devices until they sync — the server wipe does not touch other clients' local stores. A client with queued offline mutations flushes its outbox before fetching the catalogue on its next sync, so those queued mutations can apply after the wipe and create new brands, flavours, editions, finds and photos; the wipe only clears server state at wipe time and cannot cancel other devices' pending offline actions.

**Before wiping:** take a backup first (see [Backup](#backup)) if the wiped data might be needed again, since the wipe itself cannot be undone.

### Backup/restore

See [Backup](#backup) and [Restore](#restore) sections below.

### Account deletion consequences

Members can delete their own account from **Settings → Delete account** (`DELETE /api/account`, E9-S1), typing their display name to confirm. The last active admin cannot self-delete (409 `LAST_ADMIN`). Admin delete uses the same shared service.

When a member deletes their own account:

- Discoveries are kept as "Former member" with title photo/attribution preserved (earliest find with a photo per canonical cluster).
- Collection (all other finds) is removed; title photos are recomputed for touched clusters.
- Rarity/points are recomputed for all members (read-time computation).
- Sessions, passkeys, push subscriptions, wishlist, extra photos, `user_achievements`, `notification_preferences`, `wrapped_snapshots`, `client_mutations`, `recovery_tokens` and `webauthn_challenges` are deleted; the user row is anonymised to "Former member". Extra-photo files are removed only after the deletion transaction commits. Kept discoverer finds lose their place text/country but keep attribution, discovery time and title photo. Invites created by a deleted user remain usable. Accounts deleted by an admin before E9-S1 (V20) are anonymised to "Former member" by the migration, but their legacy finds/photos/preferences/Wrapped rows are not retroactively cleaned.
- The feed shows Former member for deleted users' discoveries (E7-S1, `feed_events` V17); `GET /api/collections/{userId}` returns `formerMember: true` with `items: []` for deleted users.
- The deleted user's `user_achievements` rows are deleted via `AchievementRepository.deleteByUserId`; other users' rows stay. Past feed actor snapshots are anonymised to `"Former member"` with `actor_user_id` `NULL`.

### Enable Open Food Facts contributions (optional)

Optional opt-in contributions of missing products to Open Food Facts go through the server with one shared app account (ADR-016). Disabled by default:

1. Create an Open Food Facts app account and set `OPEN_FOOD_FACTS_WRITE_USER_ID` and `OPEN_FOOD_FACTS_WRITE_PASSWORD` in `.env`. Leave either blank to keep contributions disabled (default off).
2. Optionally set `OPEN_FOOD_FACTS_WRITE_BASE_URL` (default `https://world.openfoodfacts.org`).
3. Restart the stack (`docker compose up -d app`). The offer button appears after a save; opening the dialog reports disabled when credentials are absent. Missing credentials never break startup.

**Staging runbook (manual checks only):** set `OPEN_FOOD_FACTS_WRITE_BASE_URL=https://world.openfoodfacts.net`, `OPEN_FOOD_FACTS_WRITE_BASIC_AUTH=off:off` (staging requires HTTP Basic auth), and use a dedicated staging app account — never production. Verified OFF API v3 details (E10-S1): preflight `GET /api/v3/product/{code}` (200 = exists, 404 = absent; `User-Agent: app_name/app_version (contact)` and, when configured, an HTTP Basic header — no OFF app-account auth fields in the request); create `PATCH /api/v3/product/{code}` with JSON `user_id`, `password`, `app_name`, `app_version`, `app_uuid` and a `product` object (`lang: "en"`, `product_name_en`, `brands_tags` array, `quantity`, plus top-level `lc`/`tags_lc`); front photo `POST /api/v3/product/{code}/images` with `image_data_base64` and `selected: {"front":{"en":{}}}`. Write responses use a `status` envelope (`success` / `success_with_warnings` / `success_with_errors` / `failure`); only a clean `success` counts as sent. Check a not-yet-known EAN end-to-end, confirm the product appears on staging, and confirm a second attempt reports "already exists" without overwriting. Automated tests never call OFF: they use a fake local HTTP server only.

**⚠️ Staging warning:** verify contributions manually against staging `https://world.openfoodfacts.net` only — **never production**. Contributions are create-only (preflight + per-EAN lock; a race with other OFF clients or a stale preflight cannot be fully excluded) and do not overwrite existing OFF products in the normal path; contributed data (and any consented front photo) becomes public on Open Food Facts under CC BY-SA. Credentials are env-only: never logged, never stored in the database.

## Open Food Facts attribution

Scanister uses [Open Food Facts](https://world.openfoodfacts.org/) product data (ODbL license) and photos (CC BY-SA license). The app sends `app_name` and `app_version` query params to identify the application for attribution. Source attribution is shown per entry in the app with a badge indicating whether the data came from Scanister's own catalogue (`OURS`) or Open Food Facts (`OPEN_FOOD_FACTS`).

Open Food Facts photos are never stored on the server; they are hotlinked with attribution or a placeholder is shown. The 15 requests/min/IP rate limit is respected by caching responses locally on the phone and avoiding retry storms.

Optional member-initiated contributions (E10-S1) go through the server per ADR-016: whitelisted fields only (EAN, brand, product name, size, optional one front photo), one shared app account with env-only credentials, disabled without credentials, create-only (preflight + per-EAN lock; residual external race possible), and any consented photo becomes public on Open Food Facts under CC BY-SA. Manual verification uses staging `https://world.openfoodfacts.net` only, never production. See [Enable Open Food Facts contributions](#enable-open-food-facts-contributions-optional).

Consider registering your app with Open Food Facts to get a higher rate limit: [https://wiki.openfoodfacts.org/Application](https://wiki.openfoodfacts.org/Application). Set `OPEN_FOOD_FACTS_APP_NAME` and `OPEN_FOOD_FACTS_APP_VERSION` in `.env` for proper attribution.

## Backup

Use `scripts/backup.sh` to create a timestamped archive of the SQLite database and photos directory:

```bash
scripts/backup.sh [output-dir]
```

- **Output dir:** defaults to `$PWD/backups`; pass a different path as the first argument.
- **Data dir:** reads from `${SCANISTER_DATA_DIR:-./data}` (the host folder mounted at `/data` in the container).
- **Archive format:** `scanister-backup-YYYYMMDD-HHMMSS.tar.gz` (UTC timestamp) containing:
  - `scanister.db` — consistent SQLite snapshot (not the live WAL files), always named `scanister.db` inside the archive
  - `photos/` — full-size and preview images (if the directory exists; omitted with a warning if missing)
  - `MANIFEST.txt` — `created_utc`, `db_integrity_check`, `photo_file_count`, `photos_included` (true/false), and `db_sha256` of the db snapshot. The manifest deliberately contains no host paths.

**Consistent online backup:** the script uses Python 3 stdlib `sqlite3.backup()` to create a consistent snapshot while the app may keep running. The live WAL files are untouched; the snapshot is verified with `PRAGMA integrity_check` before archiving. If `python3` is missing, the script prints a clear error suggesting you stop the app and copy the DB file manually or install python3.

**Archive validation:** the script validates the created archive with `tar -tzf` to confirm it contains `scanister.db`, `MANIFEST.txt`, and (when present) `photos/`. On success, it prints the archive path and size. The archive is written to a temporary name then atomically moved to its final name so no partial archive is ever visible.

**Same-second collision:** if an archive for the same UTC second already exists, the script refuses to overwrite it and exits with a clear error; rerun after a second.

**Disk full / write errors:** clear error messages are printed to stderr and the script exits non-zero. Temporary files are cleaned up on failure (trap).

**Live writes during backup:** the backup works while the app is running, but concurrent photo uploads can make `tar` fail with "file changed as we read it"; if that happens, rerun the backup when the app is idle. `photo_file_count` in the manifest counts all regular files under `photos/` at snapshot time (not only `.jpg`).

**Custom `DB_FILE`:** if your `.env` sets `DB_FILE` to a custom basename (e.g. `/data/cans.db`), export the same basename before running the script: `export DB_FILE=cans.db`. The script resolves the basename inside `SCANISTER_DATA_DIR`; the snapshot inside the archive is always named `scanister.db` (the restore commands assume that name).

**Portability:** requires a Linux host with `python3` (stdlib `sqlite3`), GNU tar or bsdtar supporting multiple `-C`, and GNU coreutils `sha256sum`. A missing `python3` is a clear coding error, as documented above.

**Privacy — protect your backups:** the archive contains private photos and user data (sessions, passkey records, invites, finds). The script sets `umask 077` so the output directory and archive are created private (archive mode 600, owner-only) and chmods the archive explicitly after publishing. Store backups somewhere other than the host's Docker volume, never commit or share them, and protect the `.env` copy because it contains your secrets.

**What is NOT included:** `.env` is never archived (only db + photos + manifest). Copy `.env` separately and securely with a self-contained snippet that derives the timestamp from the newest archive:

```bash
BACKUP_DIR="./backups"
ARCHIVE="$(ls -t "$BACKUP_DIR"/scanister-backup-*.tar.gz | head -1)"
STAMP="$(basename "$ARCHIVE" .tar.gz | sed 's/^scanister-backup-//')"
cp -p .env "$BACKUP_DIR/scanister-env-$STAMP.env"; chmod 600 "$BACKUP_DIR/scanister-env-$STAMP.env"
```

Never commit or paste the `.env` copy into shared logs.

**Manual copy (alternative):** if you prefer to stop the app first, run `docker compose stop app`, then archive the data directory manually (`tar -czf backup.tar.gz -C "$DATA_DIR" .`), then restart with `docker compose start app`. This is valid but requires downtime; the script takes a consistent snapshot without stopping the app.

## Restore

Restoring overwrites the target SQLite database and replaces `DATA_DIR` with the archive contents. Take a backup of the target first if it contains anything you need, and use a fresh checkout/host when recovering from a disaster. **Restore is all-or-nothing:** every step below runs under `set -euo pipefail` with checked exit statuses (no `|| true`, no swallowed errors). The archive is extracted into a fresh scratch dir, validated against the manifest, staged into a new data dir on the same filesystem, and only then swapped in — a corrupted or invalid archive aborts before `DATA_DIR` is touched.

1. **Prepare the target:**

   ```bash
   STAMP="replace-with-your-backup-timestamp"
   BACKUP_DIR="./backups"
   ARCHIVE="$BACKUP_DIR/scanister-backup-$STAMP.tar.gz"
   DATA_DIR="${SCANISTER_DATA_DIR:-./data}"  # host folder mounted at /data in container

   # Recreate or restore configuration first; adjust SCANISTER_DATA_DIR/HOST_PORT for this host
   # if needed, and never commit .env. The archive does NOT contain .env: restore it from
   # your secure copy (chmod 600).
   cp "$BACKUP_DIR/scanister-env-$STAMP.env" .env
   chmod 600 .env

   # Stop anything that could write while restoring.
   docker compose stop app 2>/dev/null || true
   ```

2. **Extract into a fresh scratch dir and validate (all checks fail the whole procedure on mismatch):**

   ```bash
   set -euo pipefail

   # Fresh unpredictable scratch dir; --no-same-owner avoids ownership surprises.
   EXTRACT="$(mktemp -d)"
   tar -xzf "$ARCHIVE" -C "$EXTRACT" --no-same-owner   # exits non-zero on corrupt/truncated archive

   # Read the manifest and compare db_sha256 automatically; fail on mismatch.
   MANIFEST="$EXTRACT/MANIFEST.txt"
   EXPECTED_SHA="$(grep '^db_sha256=' "$MANIFEST" | cut -d= -f2)"
   ACTUAL_SHA="$(sha256sum "$EXTRACT/scanister.db" | awk '{print $1}')"
   [ "$EXPECTED_SHA" = "$ACTUAL_SHA" ] || { echo "restore: db_sha256 mismatch — aborting"; exit 1; }

   # Verify the snapshot passed integrity_check when it was archived.
   grep -q '^db_integrity_check=ok$' "$MANIFEST" || { echo "restore: db_integrity_check not ok — aborting"; exit 1; }

   # Photo count check against the manifest (all regular files, not only *.jpg).
   if grep -q '^photos_included=true$' "$MANIFEST"; then
       EXPECTED_COUNT="$(grep '^photo_file_count=' "$MANIFEST" | cut -d= -f2)"
       ACTUAL_COUNT="$(find "$EXTRACT/photos" -type f | wc -l | tr -d ' ')"
       [ "$EXPECTED_COUNT" = "$ACTUAL_COUNT" ] || { echo "restore: photo count mismatch ($ACTUAL_COUNT != $EXPECTED_COUNT) — aborting"; exit 1; }
   fi
   ```

   **Corrupted archive handling:** if `tar -xzf` fails, the sha256 does not match `db_sha256`, `db_integrity_check` is not `ok`, or the extracted photo count differs from `photo_file_count`, the procedure aborts above: nothing has been copied into the data dir. Use another backup; never restore a database that fails validation.

   **Negative check (optional but recommended):** on a copy of the archive, truncate it and confirm the procedure aborts before touching `DATA_DIR`:

   ```bash
   cp "$ARCHIVE" /tmp/opencode/corrupt-test.tar.gz
   truncate -s -100 /tmp/opencode/corrupt-test.tar.gz   # or: head -c 1000 "$ARCHIVE" > copy.tar.gz
   EXTRACT="$(mktemp -d)"
   tar -xzf /tmp/opencode/corrupt-test.tar.gz -C "$EXTRACT" --no-same-owner && echo "UNEXPECTED: extraction succeeded" || echo "expected abort: corrupt archive rejected"
   ```

3. **Stage the new data dir and swap (all-or-nothing):** stage into a fresh dir on the same parent filesystem as `DATA_DIR` so the final move is atomic, then swap with two checked moves. No stale `-wal`/`-shm` files can survive because the whole directory is replaced:

   ```bash
   set -euo pipefail

   # Stage on the same filesystem as DATA_DIR (atomic mv requirement).
   STAGE="$(mktemp -d "$(dirname "$DATA_DIR")/.restore-stage-XXXXXX")"
   cp -a "$EXTRACT/scanister.db" "$STAGE/scanister.db"
   if grep -q '^photos_included=true$' "$MANIFEST"; then
       cp -a "$EXTRACT/photos" "$STAGE/photos"
   fi

   # Ownership: the container runs as non-root uid/gid 1000 (the entrypoint adjusts
   # /data ownership on startup); fix ownership if your host UID differs.

   # Swap: move the old data dir aside (fail if a .pre-restore dir already exists),
   # then move the staged dir into place. Both moves are checked; no || true.
   PRE_RESTORE="${DATA_DIR}.pre-restore-$STAMP"
   [ ! -e "$PRE_RESTORE" ] || { echo "restore: $PRE_RESTORE already exists — aborting"; exit 1; }
   mv "$DATA_DIR" "$PRE_RESTORE"
   mv "$STAGE" "$DATA_DIR"
   ```

   When `photos_included=false`, the staged dir contains only `scanister.db` — no photos from the previous data are carried over, because everything is copied fresh into `STAGE`.

   **Rollback:** if the app fails after restore, stop it (`docker compose stop app`), move the broken `DATA_DIR` aside, move `$PRE_RESTORE` back in its place, and restart with `docker compose up -d`. Remove the `.pre-restore-$STAMP` folder once you have verified the restored data is good.

4. **Start and verify:**

   ```bash
   docker compose up -d app
   curl -fsS http://localhost:24751/health
   # => {"status":"ok","database":{"status":"ok"}}
   ```

   Confirm the restored metadata and files by logging in with an existing passkey from the backup. Verify a known DB row and photo hash — compare `sha256sum` of a known photo file before and after the restore, and check that a known database row is present:

   ```bash
   sha256sum "$DATA_DIR/photos/<known-photo>.jpg"
   python3 -c 'import sqlite3; print(sqlite3.connect("'"$DATA_DIR"'/scanister.db").execute("SELECT COUNT(*) FROM editions;").fetchone()[0])'
   find "$DATA_DIR/photos" -type f | wc -l   # compare against photo_file_count in MANIFEST.txt
   ```

   **Test restore verification (story E1-S10):** the procedure above restores into a fresh scratch dir, validates against `MANIFEST.txt` (sha256, integrity check, photo count), and swaps the data dir with checked moves; record the known-row and photo-hash comparison in the story's Done notes. The lead verified backup/restore manually in `/tmp/opencode/backup-test` (known DB row matched after restore, photo sha256 matched, `.env` excluded from the archive); run the validation steps above yourself as part of your restore drill. If the restored database has no accounts yet (for example a backup taken before first-run setup), opening the web UI will prompt for admin setup instead of login.

   Open the web UI, scan a can, check photos, and inspect `docker compose logs -f app` for errors. If the backup came from an older app version, Flyway applies any newer migrations when the app starts; if a restore fails, fix the cause and re-run the restore steps from a clean database/volume rather than editing migration tables by hand.

## Upgrade

Upgrades are forward-only; Flyway applies new SQL migrations automatically when the new app image starts. Migrations are additive, so existing accounts and passkeys survive an upgrade unchanged. Always take a pre-upgrade backup so you can roll back by restoring it. Run a single instance only; do not run multiple app containers against the same database.

1. **Back up first:** run the [Backup](#backup) steps and verify the archive listing.

2. **Fetch the new version:** update the checkout or check out the release tag:

   ```bash
   git pull --ff-only
   # or: git checkout <release-tag>
   ```

3. **Update configuration:** compare `.env.example` with your `.env` and add any new variables while preserving your existing secrets and host settings. `.env` is local only and must stay ignored by git.

4. **Rebuild and start:**

   ```bash
   docker compose up -d --build
   docker compose ps
   ```

   The app runs pending Flyway migrations, and restarts with the rebuilt frontend and backend.

5. **Verify:**

   ```bash
   curl -fsS http://localhost:24751/health
   docker compose logs --tail=100 app
   ```

   Check `/health` returns `{"status":"ok","database":{"status":"ok"}}`, the UI loads, and a can scans successfully. If migrations fail, check the logs for SQL errors; Flyway will not retry failed migrations automatically, so fix the cause and re-run the upgrade from a clean backup if needed.

### Standard edition migration (V13)

Upgrades that include ADR-017 apply migration V13 automatically: every edition named "Standard" (any case/whitespace) becomes the built-in STANDARD edition type, all data is kept, and no duplicates are merged. Before upgrading, admins can preview which flavours have more than one such edition with a dry query against `editions`:

```sql
SELECT flavour_id, group_concat(id), group_concat(name), COUNT(*)
FROM editions
WHERE normalized_name='standard' OR lower(trim(name))='standard'
GROUP BY flavour_id HAVING COUNT(*)>1;
```

After the upgrade, `SELECT * FROM edition_standard_migration_report;` lists every flavour with more than one matching edition. The report's `edition_ids` and `edition_names` are comma-separated lists with unspecified order; `active_count` counts non-deleted matching rows including merged aliases (`merged_into_id` not excluded). Nothing is auto-merged — all rows are kept (original names preserved) — and the report rows are preserved for manual follow-up.

### Multiple EAN targets migration (V15)

Upgrades that include E11-S5 apply migration V15 automatically: the `eans` table is rebuilt with an internal surrogate primary key so one EAN code can have several targets (for example a flavour target plus an edition-specific target for a special edition sharing the code). Every existing row is copied losslessly, no data is dropped or merged, and no other table references `eans`, so backups taken before the upgrade restore fine and Flyway applies V15 on next start. After upgrading, a code with more than one row appears in `GET /api/eans/{code}` as multiple entries in `targets`; phones re-sync automatically (the local catalogue store migrates to version 2 and forces a full snapshot).
