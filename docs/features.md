# Scanister — Feature reference

Detailed behavior of each feature. Update the relevant section whenever a story changes a feature's behavior. Full story text and Done notes for finished epics are in [`implementation-archive.md`](implementation-archive.md).

## Contents

- [Product model](#product-model)
- [Scanning](#scanning)
- [Editions and finds](#editions-and-finds)
- [Duplicates, corrections, merges, delete](#duplicates-corrections-merges-delete)
- [Offline and sync](#offline-and-sync)
- [Catalogue, search, wish list, compare](#catalogue-search-wish-list-compare)
- [Points and ranking](#points-and-ranking)
- [Achievements](#achievements)
- [Feed, push, Wrapped](#feed-push-wrapped)
- [Accounts and privacy](#accounts-and-privacy)
- [Backup and restore](#backup-and-restore)
- [Attribution](#attribution)

## Product model

Scanister is a web app for a group of friends who collect drink cans, like spotting licence plates: you have found a can or you have not. No trading. Everybody on the server is one group and sees everybody else; no friend requests.

**Hierarchy:** brand → flavour → edition. Special editions often share the EAN of the normal can, so an EAN usually finds only the flavour; some editions have their own EAN. A flavour can have several EANs (size, country).

**Roles:** ADMIN and MEMBER. Admins manage users, invites, recovery links, and can soft-delete/restore editions. Members can create/correct/merge/undo merges and manage their own collection.

## Scanning

### Camera scanner

- ZXing WASM served locally from the app origin (lazy loaded, precached for offline).
- Torch control shown if supported by the device; hidden otherwise.
- Full-screen camera view with minimal chrome; close button top corner.
- Works offline after first load (WASM and scanner assets cached by service worker).
- **Temporary test page:** until E1-S4, the scanner is a clearly marked `TEST PAGE: Scanner test` accessible from the central Scan tab or Device check → Live scanner test card (`/device-check/scan`). The full scanner screen with product lookup arrives in E1-S4.
- **Live preview on first open:** the `<video>` element is always rendered from the first render (loading/error overlays on top), so the camera picture appears immediately on first open — no black preview requiring a background switch. A single stable start function handles first open, return from background, and "Try again"; stale camera promises/timers are cancelled via run-id generation.
- **Debug panel (test page only):** `/device-check/scan` shows small debug values: Video size, readyState, Paused, Track state, Open streams, Frames decoded, Last error, and Mode (Installed app / Browser tab).
- **Frame timeout:** if no video frame arrives within 3 seconds after the camera starts, the scanner stops the camera and shows a clear message with a `Try again` button; play() rejections are recorded as the debug "Last error".
- **Camera-only notice:** the test page always shows the exact notice "The camera is only used to read the barcode. Nothing is recorded." No MediaRecorder, captureStream, or getDisplayMedia APIs exist anywhere in the app or scanner libraries.
- **Single video-only stream:** camera streams are requested with `audio: false` (video only), one stream at a time; open streams count is 1 while live and 0 after stopping. The torch button reflects the real torch state (reverts on failure). Backgrounding or leaving the page stops all tracks; returning from background restarts the camera automatically.

### Manual EAN entry

Users can type an EAN manually if the camera cannot read it or if they know the code.

### Search fallback

If scanning fails, users can search the catalogue by brand, flavour, or edition name.

### Lookup order

1. **Local EAN data first:** check the phone's IndexedDB catalogue copy for a matching EAN.
2. **Open Food Facts v3 direct from phone:** if not found locally, the phone sends a request directly to Open Food Facts (never through the app server). Identification via `app_name`, `app_version`, and `app_uuid` query params. Respect 15 requests/min/IP rate limit; cache responses locally; no retry storm. Exception: optional member-initiated contributions are proxied through the server per [Optional contributions](#optional-contributions-to-open-food-facts) (ADR-016).
3. **Show source + attribution:** display whether the data came from Scanister's own catalogue (`OURS`) or Open Food Facts (`OPEN_FOOD_FACTS`). Show ODbL/CC BY-SA attribution. Never store OFF photos on the server; hotlink remote images with attribution or show placeholder.

### Unknown EAN

If an EAN is not found in local data or Open Food Facts:

- User enters brand and flavour manually.
- Scanned EAN is saved as a new EAN mapping for that flavour.
- Works when Open Food Facts is down (offline-first design).

### Optional contributions to Open Food Facts

Planned optional feature (Epic 10, backlog after M3; ADR-016). Contributions are private by default and never touch the core offline flow:

- **Opt-in per product:** after a saved edition/find for an EAN not found in OFF, the app offers "Add to Open Food Facts". Always opt-in, never automatic, no default on, never offered before the save completes. Hidden/disabled by default when server credentials are absent; missing credentials never cause a startup failure.
- **Server proxy with one shared app account:** writes go through the Scanister server using one OFF app account. Credentials only in `.env` (`OPEN_FOOD_FACTS_WRITE_USER_ID`, `OPEN_FOOD_FACTS_WRITE_PASSWORD`, optional `OPEN_FOOD_FACTS_WRITE_BASE_URL`, default `https://world.openfoodfacts.org`); `OPEN_FOOD_FACTS_APP_NAME`/`OPEN_FOOD_FACTS_APP_VERSION` are shared. Credentials never in DB/DTO/logs. When either credential is blank the feature is disabled: the API returns a clear disabled status and the UI hides/disables the action.
- **Whitelisted fields only:** EAN, brand, product name (flavour/product name; never edition names), size (member-entered/confirmed quantity text), optionally one front photo. Never sent: finder, place, time, edition names, collection/ownership, or arbitrary client fields. The server constructs the OFF payload itself.
- **Per-member identification:** `app_name`, `app_version`, and a salted random `app_uuid` per member (HMAC-SHA256 over user id with a random 32-byte install salt in `app_metadata`, or a stored random per-member UUID). Stable per member, different per member, never exposed/logged/used for other members.
- **Photo rules:** optional at most one front photo; only the member who took it can send it (server checks ownership); explicit consent text that the photo becomes public on Open Food Facts under CC BY-SA is shown and must be confirmed (server requires an explicit consent flag); metadata stripped again / re-encoded + EXIF/GPS/location rejected before sending; original filename never sent; the Scanister private photo stays private; OFF photos are never stored on Scanister.
- **Never overwrite:** server preflight check against the configured write base URL; if the product exists (even partial) the contribution is refused with "already exists in Open Food Facts". Create-only path, no field updates/overwrites; an OFF "already exists"/conflict response counts as exists. Normal scan lookups remain phone-direct; server OFF read is allowed only for this opt-in preflight (ADR-016).
- **Failures never block saving:** OFF failure/timeout/rate limit never blocks saving in Scanister and never triggers automatic retries; the error is shown and retry later is allowed; bounded timeout; contribution independent of find/edition save.
- **Testing:** automated tests use a fake OFF HTTP server only (WireMock/MockWebServer); manual checks use staging `https://world.openfoodfacts.net` only, never production.

## Editions and finds

### Showing existing editions

When a user scans an EAN that maps to a flavour, show existing editions of that flavour with photos first. The user can:

- **Tap "Yours":** add their own find for an existing edition.
- **Add new:** create a new edition with photo and name.

### Known editions without owner

Known editions may exist in the catalogue without any owner (grey placeholder card with can outline). This happens when an edition is created but nobody has found it yet, or when a previous owner deleted their account.

### Discoverer

- **Discoverer = earliest effective find with photo.** The first person to find an edition and upload a photo becomes the discoverer.
- Their first photo is the title photo for the edition.
- Others can add their own photos but do not become discoverers.

### Place

- Optional free text (e.g. "Berlin, Germany") + ISO country code.
- No GPS; location is never tracked automatically.

### Edition page

The edition page shows:

- Title photo (discoverer's first photo) or placeholder if none.
- Discoverer name and profile link.
- All owners (members who have this edition in their collection).
- Places where it was found (optional free text + country).
- Points (rarity + discoverer bonus if applicable).
- Whether "I have it" (current user's status).
- Visible to non-owners (any signed-in member can view any edition page).

### Multiple EANs per flavour

A flavour can have several EANs (different sizes, countries, or packaging variants). Each EAN maps to the same flavour.

### Edition-specific EANs

Some editions have their own EAN distinct from the normal can's EAN. Scanning that EAN finds the edition directly instead of just the flavour.

### Source per entry

Each catalogue entry stores its source: `OURS` (created in Scanister) or `OPEN_FOOD_FACTS` (imported from Open Food Facts). The source badge is shown in the UI.

## Duplicates, corrections, merges, delete

### Existing editions first

When adding a new edition, show existing editions of the same flavour first to avoid duplicates.

### Similar-name warning

While typing an edition name, show a non-blocking warning if similar names exist (e.g. "Call of Duty Edition" vs "Call of Duty Black Ops 4 Edition"). The user can proceed if the editions are genuinely different.

### Merges

Merges keep all collectors, photos, EANs, and finds:

- **Earliest effective find stays discoverer/title.**
- **Discoverer bonus reallocation:** after a merge only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus; other finders' bonuses in that cluster are suspended while merged. Undo restores all original bonuses.
- Reversible undo (restores original editions and reassigns data).
- Visible merge history on the edition page.
- Merge rules: no cycles; reverse-order undo; EAN resolution (all EANs from both editions are kept); duplicate owners kept as one owner in rarity calculation but data retained.

### Typo corrections

Typo corrections create a new content revision with visible revision history. The old name is preserved in the revision log.

### Permissions

- **Any signed-in member** may create, correct, merge, and undo merges.
- **Only admin** may soft-delete and restore editions.
- Delete never hard-deletes history; all finds, photos, revisions, and EANs are retained with `deleted_at` timestamp.

## Offline and sync

### Phone catalogue copy

The phone keeps a full catalogue copy in IndexedDB (brands, flavours, editions, EANs). Search works offline against this local copy.

### Delta sync cursor

Sync uses a delta cursor: the phone stores the last synced timestamp and requests only changes since that time (`GET /api/sync/catalog?cursor=<cursor>`). This keeps sync payloads small.

### Offline outbox

Offline actions (scans, photos, new entries) are queued in an outbox with client UUID idempotency keys. When the phone comes back online, the outbox is flushed exactly once (nothing lost or sent twice).

### Effective time clamp

To handle wrong clocks on phones, effective scan time is clamped:

```
effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS, received_at)
```

- Future clock → `received_at` (server time when the mutation arrived).
- Older than max backdate → `received_at - SCAN_MAX_BACKDATE_DAYS`.
- Ties broken by `received_at` then id.

### Pending items always visible

Pending items (offline actions not yet synced) are clearly shown in the UI with a "Waiting to sync" badge or indicator. Users can see what is queued and delete pending items if needed.

### Sync triggers

Sync happens on:

- App open
- Coming back online
- App becoming visible (foreground)
- After mutation (optimistic update, then sync)
- Manual sync button

**No background sync or polling.** The app never polls the server in the background; all sync is triggered by user actions or lifecycle events.

### Offline startup and cached user

After one successful sign-in, the app caches the last known user in localStorage (`scanister.lastUser`). This allows the app to start offline without logging out or crashing:

- **Offline startup:** if the startup status request fails due to network, the app starts offline with the cached user and shows an offline hint ("Offline — showing the last signed-in user. Server features need a connection."). No logout, no crash, no raw browser error (e.g. "Load failed" or "Failed to fetch").
- **Server still requires valid session cookie:** even with cached user shown offline, server requests return 401 when session cookie is invalid or missing; the app clears the cached user on a real 401/unauthorized event and redirects to login.
- **Cache cleared on logout and 401:** the cached user is cleared from localStorage on sign out and on a real 401/unauthorized response.
- **Scan test page accessible offline:** the `/device-check/scan` test page is accessible via service worker shell when offline.

### iPhone home screen separate storage warning

Safari and the home-screen app have separate storage (IndexedDB, service worker cache, cookies). Users must install the app first before scanning or accepting invites, otherwise data will not persist. The invite-to-install flow:

1. Install the app from Safari (Share → Add to Home Screen).
2. Open the installed app.
3. Copy the invite code from the email/message.
4. Accept the invite in the installed app.

Install instructions are shown during onboarding; real screenshots will be shown once captured (placeholder images are hidden in the app for now). See [`docs/device-testing.md`](device-testing.md) for detailed testing steps.

**In-app browser guidance:** when an invite link is opened in a messenger in-app browser (WhatsApp, Instagram, Facebook, etc.), the app shows prominent guidance to open it in Safari first: "Open this link in Safari first" with instructions (tap menu/Share → Open in Safari, then add to Home Screen). Placeholder install screenshots are hidden from the in-app InstallGuide until real iPhone captures exist; the placeholder files remain under `docs/images/install/` but are not shown in the app.

## Catalogue, search, wish list, compare

### Browse catalogue

Browse brand → flavour → edition with progress indicator "34 of 52" (my owned editions out of known editions). Brand pages aggregate unique editions across all their flavours.

### Edition page

See [Editions and finds → Edition page](#edition-page) for details.

### Search

One search field for brand, flavour, edition, EAN, place. Typo-tolerant, on-device/offline (runs against the local IndexedDB catalogue copy).

**Filters:**

- I have it
- I miss it
- Nobody has it yet
- Rare (rarity ≥4)
- Discovered by me

**Sort:**

- Newest
- Rarest
- Name

### Wish list

Mark editions as wish-listed. See who found them and where (places). Wish list is private to the user.

### Compare collections

View another member's collection and compare with mine:

- **Both:** editions we both have.
- **Only me:** editions I have that they don't.
- **Only them:** editions they have that I don't.

Summary counts and lists for each category.

## Points and ranking

### Rarity formula

Rarity is calculated per edition based on how many active members own it:

```
M = number of active members (not disabled, not deleted)
k = number of active owners of this edition
R = 1 + floor(4 * (M - k) / (M - 1))   if M > 1
R = 0                                   if no owner (k = 0)
```

**Examples:**

- M=3, k=1: R = 1 + floor(4 * 2 / 2) = 5 (very rare)
- M=5, k=3: R = 1 + floor(4 * 2 / 4) = 3 (common)
- M=15, k=10: R = 1 + floor(4 * 5 / 14) = 2 (very common)

### Discoverer bonus

Fixed **10-point discoverer bonus** awarded to the first person who found an edition and uploaded a photo. This bonus is permanent except on merge: only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus; other finders' bonuses in that cluster are suspended (set inactive) while merged. Undo restores all original bonuses. If the account is deleted, the bonus stays in discovery history but no longer counts in the active ranking (ADR-014).

### Score calculation

```
score = sum(current rarity of owned canonical editions) + permanent bonuses (discoverer bonuses)
```

- Entering an edition without owning it (wish list, known edition) gives no points.
- Score is recomputed on mutations (new find, merge, undo, account deletion).
- Disabled/deleted users are excluded from M and k calculations.
- New members can raise rarity (by owning rare editions), never lower it for existing owners.

### Ranking

Ranking excludes inactive/disabled/deleted users. Tie-break order:

1. Points descending
2. Discoveries descending (number of editions discovered)
3. Account created earliest
4. User id ascending

## Achievements

50 data-driven achievement definitions in [`docs/achievements.md`](achievements.md). 11 are secret (hidden until earned). Tiers: bronze, silver, gold.

**Rules:**

- Rules are data, not code; achievements are evaluated synchronously on mutations and on read.
- Earned rows never revoked on merge/undo (once earned, always earned).
- **Minimum active members precondition:** PODIUM, LEADER_OF_THE_PACK, TRENDSETTER, RARE_FIND, RARITY_HUNTER, CROWN_JEWEL, DUST_COLLECTOR can only be earned while the group has at least 5 active members (rule config `minActiveMembers=5`); once earned they stay if the group later drops below 5.
- **MIRROR_CODE rule:** EAN contains a palindrome of at least 5 consecutive digits (rule type `EAN_CONTAINS_PALINDROME`).
- No drinking amount/speed or per-day quantities (no "drink 10 cans in a day" achievements).
- Account deletion cascades earned rows (deleted), but feed keeps a snapshot of the achievement name/tier at the time it was earned.

## Feed, push, Wrapped

### Feed

Feed events: new discoveries, new collection entries, achievements, first-place takeover. Endpoint pagination (`GET /api/feed?before=<cursor>&limit=20`). **No websocket or polling.**

### Push notifications

- **Opt-in off by default** per category (discoveries, finds, achievements, ranking).
- **iOS home-screen only:** push works only in the installed PWA, not in Safari.
- **Permission after tap:** request notification permission when user taps "Enable notifications" in Settings, not on first launch.
- **Bundled with 15-min cooldown:** if multiple events happen within `PUSH_COOLDOWN_MINUTES` (default 15), they are aggregated and sent as one notification on the next mutation.
- **Generic payload:** push payload contains only event type and id; the app fetches full details when opened.
- **404/410 pruning:** if a push subscription returns 404 or 410 (expired/unsubscribed), it is pruned from the database.

### Wrapped

Completed year swipeable cards: cans owned, discoveries, rarest can, favourite brand, best place, achievements earned, rank in group. Computed lazily into immutable `wrapped_snapshots` on first request after year ends; no background job.

**Timezone note:** Wrapped uses a configurable group time zone (`GROUP_TIME_ZONE`, default `Europe/Zurich`) for year boundaries (Jan 1 00:00:00 to Dec 31 23:59:59 in that zone, DST-aware via `ZoneId`). All timestamps are stored and transported as UTC instants; year boundaries are computed in the group time zone. No per-request timezone parameter is accepted.

## Accounts and privacy

### Invite-only accounts

- Admin creates invite through **Me → Admin**.
- Invite is a single-use hashed token valid for `AUTH_INVITE_TTL_HOURS` (default 7 days).
- Invitee opens public `/invite/{token}` link and sets up their own passkey in two steps: `POST /invite/{token}/accept` with `{displayName}` returns WebAuthn creation options, completed via `/api/auth/passkeys/complete`, which consumes the invite atomically and creates the MEMBER account.
- Invites can be revoked before use; revocation invalidates the token immediately.

### First-run admin

On first run, open the app URL. The setup screen prompts you to create the admin account with a passkey: `POST /api/auth/setup` returns WebAuthn creation options and the passkey is completed via `/api/auth/passkeys/complete`, which creates the first ADMIN and a session. After setup, the app uses the login screen for subsequent visits.

### Passkeys only

- **No passwords or TOTP.** All authentication uses WebAuthn passkeys (Face ID, Touch ID, security keys).
- Registration, login, and management through `/api/auth/passkeys/options` and `/api/auth/passkeys/complete`.
- Admin recovery link: single-use, short TTL (`AUTH_RECOVERY_TTL_MINUTES`, default 60 minutes). Accepting the recovery link registers a new passkey and revokes all old passkeys and sessions when used. Recovery tokens are redacted in logs as `/recover/{token}`.
- **Admin CLI recovery:** if the only admin loses their phone, run `docker compose exec app java -jar /app/app.jar --create-recovery-link <admin-display-name>` to create a single-use recovery link (prints once to stdout, never logged).
- **RP ID/domain must be final before friends register.** Changing the passkey RP ID later invalidates all existing passkeys; members must re-register via recovery links.
- The last passkey of an account cannot be deleted (server returns 409 LAST_PASSKEY); deleting any other passkey requires confirmation in the UI.
- All dates shown in the UI use DD.MM.YYYY (e.g. 29.12.2026).

### Sessions

Sessions use HttpOnly `SameSite=Lax` cookies (`Secure` for HTTPS; configurable behind trusted proxies). Session TTL is `AUTH_SESSION_TTL_HOURS` (default 720 hours = 30 days).

### Roles

- **ADMIN:** manage users, invites, recovery links, soft-delete/restore editions.
- **MEMBER:** create/correct/merge/undo merges, manage own collection.

### Member self-delete policy

When a member deletes their own account:

- **Discoveries kept as "Former member":** title photo and attribution preserved; feed shows Former member.
- **Collection removed:** finds without discovery bonus are deleted.
- **Rarity/points recomputed:** all members' scores are recalculated.
- **Sessions, passkeys, push subscriptions, wishlist, extra photos deleted.**
- **Feed keeps snapshot:** achievements rows are deleted, but feed events retain a snapshot of the achievement name/tier at the time it was earned.

### Admin disable/enable/delete

- **Disable:** user cannot log in; existing sessions invalidated; data retained.
- **Enable:** re-enables a disabled account.
- **Delete:** permanently removes account, sessions, passkeys, push subscriptions, wishlist, extra photos. Discoveries kept as "Former member" with title photo/attribution preserved; rarity/points recomputed; feed shows Former member; achievements rows deleted.

**Last-admin guard:** the last active admin cannot be disabled or deleted. Promote another member to admin first if needed.

### No GPS

Location is never tracked automatically. Place is optional free text + ISO country code entered manually by the user.

### Public endpoints

Only `/health`, `/invite/{token}` and `/recover/{token}` are public. All other `/api/**` routes require a session cookie or passkey authentication.

## Backup and restore

See [`docs/operations.md`](operations.md#backup) and [`docs/operations.md`](operations.md#restore) for backup and restore procedures. Backups include the SQLite database and photos directory. Stop the app container before copying to ensure a consistent snapshot.

## Attribution

Scanister uses [Open Food Facts](https://world.openfoodfacts.org/) product data (ODbL license) and photos (CC BY-SA license). Source attribution is shown in the app **About/attribution** page and per-entry source badge (`OURS` or `OPEN_FOOD_FACTS`). Open Food Facts photos are never stored on the server; they are hotlinked with attribution or a placeholder is shown. Optional opt-in contributions to Open Food Facts (planned, Epic 10) publish contributed product data — and any consented front photo — publicly on Open Food Facts under CC BY-SA; see [Optional contributions to Open Food Facts](#optional-contributions-to-open-food-facts).

Scanister itself is MIT licensed; see [`LICENSE`](../LICENSE).
