# Scanister — Feature reference

Detailed behavior of each feature. Update the relevant section whenever a story changes a feature's behavior. Full story text and Done notes for finished epics are in [`implementation-archive.md`](implementation-archive.md).

## Contents

- [Product model](#product-model)
- [Scanning](#scanning)
- [Editions and finds](#editions-and-finds)
- [Photos](#photos)
- [Duplicates, corrections, merges, delete](#duplicates-corrections-merges-delete)
  - [Soft delete and restore](#soft-delete-and-restore)
- [Offline and sync](#offline-and-sync)
  - [Pending scans (E2-S5)](#pending-scans-e2-s5)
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

**Roles:** ADMIN and MEMBER. Admins manage users, invites, recovery links, and can soft-delete/restore editions (editions only — brands and flavours have no admin delete endpoints). Members can create/correct/merge/undo merges and manage their own collection.

## Scanning

### Camera scanner

- ZXing WASM served locally from the app origin (lazy loaded, precached for offline).
- Torch control shown if supported by the device; hidden otherwise.
- Full-screen camera view with minimal chrome; close button top corner.
- Works offline after first load: the service worker precaches the app shell (including `/offline.html` and icons), the scanner chunk and the local zxing WASM, so scanning works offline once installed/updated. Private data is never cached — `/api`, `/photos`, `/health`, `/invite` and `/recover` responses are strictly bypassed by the service worker (see [Offline startup and cached user](#offline-startup-and-cached-user)).
- **Full scanner screen:** the centre Scan button opens `/scan`, a full-screen camera route using the E0-S10 scanner module. Torch control appears only when supported by the device. Camera-only notice "The camera is only used to read the barcode. Nothing is recorded." is shown in the bottom panel while the camera/manual controls are visible (the camera is stopped whenever a result/error panel is shown or the Manual entry tab is selected). Camera stops automatically on background/leave (visibilitychange) and when navigating away; restarting happens on return or "Scan another".
- **Multi-frame consensus:** camera detections are not accepted from a single frame. `frontend/src/scanner/scanConsensus.ts` (`createScanConsensus`) requires matching reads within a 1.2 s window before accepting: 3 matching frames for EAN-13/UPC-A, 4 for EAN-8, and 5 for UPC-E. A different value resets the streak; empty/null frames are ignored (they neither reset nor advance). Only an accepted code reaches `onDetected`. The detection loop runs at ~200 ms intervals.
- **Symbology and check-digit validation:** only EAN-13, EAN-8, UPC-A and UPC-E symbologies are accepted; the consensus validates the check digit and rejects invalid codes before any lookup or save happens. A parsed UPC-E is expanded to its canonical 12-digit UPC-A (GS1 zero-suppression rules) before lookup, so Open Food Facts and catalogue lookups use the GTIN canonical value and cannot collide with an EAN-8 sharing the same digits.
- **ROI centre crop:** each detection frame is cropped to a square region of interest (side ≈ 0.95 × min(videoWidth, videoHeight), centred, with only a small margin) using an offscreen canvas before being passed to the barcode detector. This focuses decoding on the area inside the on-screen scan frame plus a small margin, improving reliability for barcodes held in the centre of the view.
- **Higher resolution and continuous autofocus:** camera streams are requested with `width: { ideal: 1280 }`, `height: { ideal: 720 }` and `advanced: [{ focusMode: 'continuous' }]` (where supported) to improve barcode readability on distant or small codes.
- **"Hold still…" overlay:** while the camera is scanning, a text overlay "Hold still…" appears below the scan frame to prompt the user to keep the barcode steady. After 3000 ms without an accepted result, a delayed hint suggests trying the torch (when available) or entering the code manually: "Not reading? Try the torch or enter the code manually." (torch variant) or "Not reading? Enter the code manually." (no-torch variant). The hint timer is cleared when a code is accepted or the camera stops.
- **Post-scan confirmation:** after a barcode is accepted by the consensus, the scanner pauses and shows a confirmation panel with the detected code in large text (text-3xl font-bold tracking-wider break-all) and two buttons: primary "Look up" (performs the lookup for the confirmed code) and secondary "Scan again" (discards the code and restarts the live camera without saving or looking up). Nothing is looked up or saved until the user taps "Look up". The mode tabs are hidden while the confirmation panel is shown.
- **Manual EAN entry:** tab/button switch between camera and manual entry. Manual entry validates digits only with length 8, 12, or 13 (EAN-8, UPC-A, EAN-13); inline error messages for non-digits or wrong length. Submit triggers EAN lookup directly (no confirmation step).
- **Result panel:** on successful lookup, shows source badge (OURS/OPEN_FOOD_FACTS) and target info (brand/flavour/edition names from nested `edition` or `flavour`). Actions: if edition target → "Open edition" navigates to `/editions/{id}`; if flavour target → "Choose edition" navigates to `/catalog/flavours/{id}`; "Scan another" resets and restarts camera.
- **Unknown EAN fallback:** on 404 EAN_NOT_FOUND, shows unknown-EAN message with buttons "Enter manually" (navigates to `/create?ean={code}`) and "Search catalogue" → `/search` (the E5-S2 search screen). Other errors show clear error message with Retry button. When the resolve outcome is `offline` or `not-found`, the EAN is additionally saved as a pending scan (see [Pending scans](#pending-scans-e2-s5)); a local hit or a `local`/`off` resolve result best-effort deletes any stale pending record for that EAN, and unmount/close invalidates in-flight lookups so no pending save happens after leaving.
- **Camera management:** when result panel is shown, camera stops (Scanner active=false) to save battery; restarts on "Scan another". The camera is stopped as soon as a lookup starts. Duplicate camera detections are ignored while a lookup is in flight; a new user-initiated lookup supersedes and aborts the previous one; stale results from superseded lookups are ignored. The Close button stays reachable above the loading overlay (the overlay renders below the header).
- **Search fallback link:** bottom of scan screen shows "Search or browse catalogue" link navigating to `/search` (the E5-S2 search screen).
- **One-hand UI:** primary actions at bottom (thumb reach), big tap targets ≥44px using Button component, safe-area padding bottom. Camera full-screen with overlays; mobile-first design.
- **Diagnostic test page:** the `/device-check/scan` test page remains available for diagnostics, reachable from Device check → Live scanner test card. It is clearly marked as `TEST PAGE: Scanner test` and shows debug values (video size, readyState, paused, track state, open streams, frames decoded, last error, mode).
- **SPA routing:** the scanner route `/scan` is served by the SPA PageController; all routes are client-side rendered.
- **Live preview on first open:** the `<video>` element is always rendered from the first render (loading/error overlays on top), so the camera picture appears immediately on first open — no black preview requiring a background switch. A single stable start function handles first open, return from background, and "Try again"; stale camera promises/timers are cancelled via run-id generation.
- **Debug panel (test page only):** `/device-check/scan` shows small debug values: Video size, readyState, Paused, Track state, Open streams, Frames decoded, Last error, and Mode (Installed app / Browser tab).
- **Frame timeout:** if no video frame arrives within 3 seconds after the camera starts, the scanner stops the camera and shows a clear message with a `Try again` button; play() rejections are recorded as the debug "Last error".
- **Camera-only notice:** the test page always shows the exact notice "The camera is only used to read the barcode. Nothing is recorded." No MediaRecorder, captureStream, or getDisplayMedia APIs exist anywhere in the app or scanner libraries.
- **Single video-only stream:** camera streams are requested with `audio: false` (video only), one stream at a time; open streams count is 1 while live and 0 after stopping. The torch button reflects the real torch state (reverts on failure). Backgrounding or leaving the page stops all tracks; returning from background restarts the camera automatically.
- **Fake-frame robustness in tests:** scanner tests use fake frames (mocked detector results) to verify consensus acceptance, ROI crop dimensions, hint timing, and confirmation flow without requiring a real camera. Tests assert that `detector.detect` receives an HTMLCanvasElement with the expected crop dimensions (~0.95 × min(video dims)), that the hint appears after 3000 ms only when no code was accepted, and that the confirmation panel shows the large code with "Look up" and "Scan again" buttons before any lookup or save happens.

### Manual EAN entry

Users can type an EAN manually if the camera cannot read it or if they know the code.

### Search fallback

If scanning fails, users can search the catalogue by brand, flavour, or edition name.

### Lookup order

Implemented in E1-S5 by `frontend/src/scanner/EanLookup.ts` (`resolveEan`), the local OFF cache (`frontend/src/offline/eanCache.ts`) and the client-side rate limiter (`frontend/src/lib/rateLimiter.ts`). The server never calls Open Food Facts for lookups.

1. **Local EAN lookup first:** `GET /api/eans/{code}` checks the app server's catalogue. On success the result panel shows the source badge (`OURS` or `OPEN_FOOD_FACTS`) and the mapped flavour/edition with actions "Open edition" (`/editions/{id}`) or "Choose edition" (`/catalog/flavours/{id}`).
2. **Local OFF cache:** on 404 `EAN_NOT_FOUND` (unknown locally), the phone checks its cached Open Food Facts responses in localStorage under key `scanister.eanCache.v1`. Entries expire after a 7-day TTL; expired entries are pruned. Cached entries are re-validated on read (shape, EAN format, image URL sanitized) and malformed ones are dropped; the cache is capped at 200 entries with soonest-expiring evicted first. A cache hit is served immediately with a "From cache" flag shown in the result panel.
3. **Open Food Facts v3 direct from phone:** if no fresh cache entry exists, the phone calls Open Food Facts directly (never through the app server): `{OPEN_FOOD_FACTS_BASE_URL}/api/v3/product/{ean}.json` with query params `app_name=Scanister`, `app_version`, `app_uuid` (a random per-install UUID persisted in localStorage under `scanister.appUuid`), and `fields=product_name,brands,quantity,image_front_url,image_front_small_url,code`. The base URL defaults to `https://world.openfoodfacts.org` and can be overridden at frontend build time via `VITE_OPEN_FOOD_FACTS_BASE_URL`; when the app image is built, docker compose maps `OPEN_FOOD_FACTS_BASE_URL` → `VITE_OPEN_FOOD_FACTS_BASE_URL` and `OPEN_FOOD_FACTS_APP_VERSION` → `VITE_APP_VERSION` (Dockerfile defaults: `https://world.openfoodfacts.org` and `1.0`), so the override is effective in the container image. The fetch has a 10 s timeout (`OFF_FETCH_TIMEOUT_MS`) and is aborted on an external signal, cancel or a new lookup; timeout/abort maps to the error state with retry. Invalid EAN codes are rejected before any local lookup, cache access or OFF request. No retries are made on failure (OFF usage policy).
4. **Client-side rate limit:** a sliding-window limiter allows at most 15 OFF requests per minute (`DEFAULT_OFF_RATE_LIMIT` in `lib/rateLimiter.ts`). The limiter persists accepted timestamps and any cooldown in localStorage under `scanister.offRateLimit.v1`, so a page reload or another tab on the same origin shares the same budget. When the budget is exhausted the request is dropped before it is sent and a rate-limit message with the remaining wait time is shown instead, with "Try again" and manual-entry fallback buttons. A 429 response sets a cooldown in the limiter from its `Retry-After` header (delta-seconds or HTTP-date; falls back to 60 s when missing or invalid); while the cooldown is active further lookups short-circuit as rate-limited without calling OFF until it expires.
5. **Show source + attribution:** display whether the data came from Scanister's own catalogue (`OURS`) or Open Food Facts (`OPEN_FOOD_FACTS`). Show ODbL/CC BY-SA attribution. Never store OFF photos on the server; hotlink remote images with attribution or show placeholder. Exception: optional member-initiated contributions are proxied through the server per [Optional contributions](#optional-contributions-to-open-food-facts) (ADR-016).

### Unknown EAN

If an EAN is not found in local data or Open Food Facts, the scan screen shows an "Unknown barcode" panel with two actions:

- **"Enter manually"** navigates to `/create?ean={code}` so the user can create brand/flavour entries by hand; the scanned EAN is then saved as a new EAN mapping for that flavour (source `OURS`). A second EAN of an existing flavour is allowed.
- **"Search catalogue"** navigates to `/search` (the E5-S2 search screen) as a fallback.

Error handling per failure mode:

- **OFF 404** (or a response without usable name/brand): treated as unknown EAN — the manual-entry/search-catalogue fallback above.
- **OFF 429:** rate-limited message with the wait time (from `Retry-After` — delta-seconds or HTTP-date — otherwise a 60 s fallback), plus "Try again" and manual entry. The cooldown is enforced by the persisted limiter: further lookups are refused without calling OFF until it expires.
- **OFF 5xx / malformed response:** error message with "Try again" and manual entry.
- **Offline or network error:** if a cached OFF product exists it is served (with the "From cache" flag); otherwise an offline message is shown with manual-entry fallback. The same applies when the app server itself is unreachable during the local lookup.

Works when Open Food Facts is down: the local catalogue, the local cache and manual entry keep the app fully usable (offline-first design).

### Open Food Facts result panel

When OFF (or its local cache) has the product, the scan screen shows an OFF product panel:

- **Source badge** "Open Food Facts" (the `OPEN_FOOD_FACTS` source).
- **Product info:** name, brands and quantity from the OFF response.
- **Remote image:** hotlinked directly from Open Food Facts with `referrerPolicy="no-referrer"`; the image is never downloaded, uploaded or stored on the Scanister server. OFF image URLs are only accepted when they are https and hosted on an Open Food Facts host (`openfoodfacts.org` or a subdomain); invalid URLs are dropped and no image is shown.
- **Attribution line:** "Data and photo from Open Food Facts (ODbL / CC BY-SA)" with a link to the `/about` page.
- **"From cache" flag** when the product was served from the local OFF cache instead of a fresh request.
- **Primary action "Add to catalogue":** navigates to `/create` with `ean`, `name`, `brands` and `source=OPEN_FOOD_FACTS` prefilled so the user confirms or edits before creating entries; "Scan another" resets and restarts the camera.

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

Creating an edition from a scan, manual entry, or an Open Food Facts result enters the `/create` wizard (E1-S6). The wizard runs step by step: **brand → flavour → edition**.

- **Brand and flavour steps:** existing brands and flavours are listed as tappable rows and can be chosen directly; new ones can be created inline. Names are validated (trimmed, non-empty, ≤120 characters) and stored with the normalized form used for duplicate detection, exactly like other catalogue entries. Brand/flavour rows show their edition totals as "{count} editions" (i18n `editionsCount`). Choosing a different brand or flavour ignores stale in-flight responses from the previous selection.
- **EAN attach:** when the flow was started from a scan, the scanned EAN is attached to the chosen or newly created flavour with the selected source (`OURS` or `OPEN_FOOD_FACTS`). Attaching is remembered per flavour and happens once; if it fails (e.g. invalid code), a non-blocking warning is shown, the user can still continue, and the attach is retried for that flavour later (a successful attach is not retried).
- **Existing editions first:** when a flavour is selected, all its known editions are shown before offering the new-edition form: editions with a title photo come first (photo preview of the title photo), then alphabetical by name; editions without a photo get the grey placeholder card. Each card shows the edition name, owner count ("Owned by {count}") and the source badge (`OURS` or `Open Food Facts`).
- **"Yours"** opens the edition page with the add-find form pre-opened (`/editions/{id}?addFind=1`) so the user can add their find there; its accessible name includes the edition name. The button is hidden on editions the current user already owns (per-edition `owned` flag); they open the edition page via the card, which shows "I have it".
- **"Add new edition"** opens a name + optional photo step (photo compressed on the phone); the photo is saved atomically with the edition and find as documented below.
- **Create with photo saves the find atomically (E11-S2):** when a photo is added in the new-edition form, submitting saves edition + photo + find together in one step — online it is one `CREATE_EDITION_FIND` sync mutation (`POST /api/sync/mutations`, single server transaction), offline or after a network failure it is queued in the outbox with the same `clientMutationId` reused on retry so nothing is created twice. Immediately after queuing, the new find appears in My collection as a pending placeholder (edition name, found date, optional place/country; `photoId` null, `isDiscoverer` false, no points yet); discoverer, title photo/points and the actual photo appear only after server sync. A retry never duplicates edition or find. When the brand/flavour were also created offline (local ids), the outbox still queues ONE `CREATE_EDITION_FIND` — its `flavourId` reference is rewritten to the real server flavour id during flush reconciliation once the parent `CREATE_BRAND`/`CREATE_FLAVOUR` mutations sync, so the server creates edition + photo + find atomically in one transaction. Without a photo only the edition stub is created — no find — and the form shows the clear message "Add a photo to put it in your collection."; the submit button reads "Create and add to my collection" with a photo and "Create only" without. The optional Place (free text) and Country fields are shown only when a photo is present, since they belong to the find.
- **Exact duplicates:** a client-side check against the local catalogue already blocks creation when the normalized name exists at the same scope (brand: any brand; flavour: same brand; edition: same selected flavour) — see Similar-name warning. As a server fallback, if the normalized name already exists under the same flavour, `POST /api/catalog/editions` returns 409 `DUPLICATE_EDITION` with details `{existingEditionId}`; the app redirects to the existing edition instead of creating a duplicate. Similar (non-exact) names are allowed.
- **After creation:** with a photo the app navigates to `/editions/{id}` after the atomic create-with-find succeeds; without a photo it opens the new edition page as before. Offline/queued creates show the saved-offline notice ("Saved offline. It will sync when you are back online.") with a button to `/outbox` instead of navigating to a local edition URL, and the pending overlay shows the synthetic edition plus its pending find in My collection and on the edition page. If the server returns 409 `DUPLICATE_EDITION` for the create-with-photo mutation (exact duplicate under the same flavour), the app redirects to the existing edition; the captured photo is not saved (the user can add a find with a photo on the existing edition). A failed duplicate outbox item shows a failed outbox entry that can be deleted (no auto-redirect); this is existing redirect behavior, not data loss on server.
- **Back navigation:** from the new-edition form on an existing flavour, back closes the form and returns to the known editions list (resetting name/photo); from the new-edition form after creating a new flavour, back returns to the flavour step. Creating a new flavour clears any previously loaded editions before entering the edition step.

### Known editions without owner

Known editions may exist in the catalogue without any owner. They are shown as a grey placeholder card with a can outline and the muted text "Not discovered yet" until the first find; this happens when an edition is created but nobody has found it yet, or when a previous owner deleted their account. The same placeholder card is also used for editions that have owners but no title photo.

### Discoverer

- **Discoverer = earliest effective find with photo.** A find requires a photo; the first person to find an edition and upload a photo becomes the discoverer.
- Tie-break: `effective_found_at`, then `received_at`, then `id`.
- Their first photo is the title photo for the edition (`photos.is_title`).
- Others can add their own photo/find and see the whole page (no ownership required).

### Place

- Optional free text up to 100 characters, trimmed.
- ISO 3166-1 alpha-2 country code from the fixed list (stored uppercase; lowercase input normalized).
- No GPS; location is never tracked automatically.

### Edition page

The edition page shows:

- Title photo (discoverer's first photo) or grey placeholder with can outline "Not discovered yet".
- Brand, flavour, and edition name.
- Source badge (`OURS` or `Open Food Facts`).
- Discoverer name and profile link.
- Owner count and owners list with discoverer marker.
- Places visited with finder name. Only active members' places are listed: disabled or deleted members' places are hidden. Discoverer attribution for a deleted member shows "Former member" (title photo and attribution kept).
- "I have it" section showing found date (DD.MM.YYYY), place, and discoverer bonus marker.
- "Add to my collection" button for non-owners.
- Points (rarity + discoverer bonus if applicable), rendered as the points chip (`PointsChip`) after the discoverer paragraph — see [Points and ranking → UI](#ui-e4-s3).
- Visible to non-owners (any signed-in member can view any edition page).
- "Merge edition" secondary button for active editions (hidden when the edition is merged away), opening the merge dialog — see [Merges](#merges) and the [Merge dialog](design.md#merge-dialog-e3-s3) pattern.

### Adding a find

Creating a find uploads a compressed photo first (`POST /api/photos`), then `POST /api/finds {editionId, photoId, clientFoundAt?, placeText?, placeCountry?}`. The edition must be an active canonical edition: a soft-deleted or merged-away (alias) target returns 404 `EDITION_NOT_FOUND`. Additionally, if the edition's parent flavour or brand is missing or soft-deleted, find creation also returns 404 `EDITION_NOT_FOUND` (ancestor validation). One active find per user/edition — checked cluster-wide since E3-S3: an existing find on any non-deleted edition of the same merge cluster returns 409 `FIND_ALREADY_EXISTS`. The photo must be owned by the caller (403 `PHOTO_NOT_OWNED`), belong to the same edition (400 `PHOTO_EDITION_MISMATCH`), and not already used (409 `PHOTO_ALREADY_USED`). If `client_found_at` is absent, it defaults to `received_at` and is clamped per effective time formula. The discoverer gets `discovery_bonus` 10 (recorded on find); others get 0. Title photo is set only for the discoverer. Creating a find on a canonical edition recomputes discoverer/title/bonuses across its whole merge cluster, so an earlier effective find can take over from a merged alias. Former member keeps discovery attribution.

### My collection

Implemented in E1-S9 (`frontend/src/collection/MyCollection.tsx`). The "My collection" button on the Me tab opens the `/collection` route, which loads the user's collection via `GET /api/collections/me` (`getMyCollection`) and renders it as a two-column grid of tappable cards.

- **Item fields:** each collection item has `findId`, `editionId`, `editionName`, `brandId`, `brandName`, `flavourId`, `flavourName`, `photoId`, `titlePhotoId`, `effectiveFoundAt`, `placeText`, `placeCountry`, `isDiscoverer`, and `deleted`.
- **Card content:** preview image (see below), brand · flavour line, edition name, found date formatted DD.MM.YYYY from `effectiveFoundAt`, a place line only when `placeText` or `placeCountry` is present (country shown via the fixed country name list), and a discoverer badge when `isDiscoverer`.
- **Preview image:** `titlePhotoId` is preferred over the user's own `photoId`; both are loaded through the private authenticated photo endpoint. When there is no photo or the image fails to load, a grey placeholder with the can outline is shown instead.
- **Navigation:** tapping a card opens the edition page `/editions/{id}`.
- **Deleted editions:** `GET /api/collections/me` and `/api/collections/{userId}` return one item per canonical edition: finds on merged aliases are grouped under the canonical edition, keeping the user's earliest effective find in the cluster (ordered by `effective_found_at`, `received_at`, id); item `editionId`/`editionName` are the canonical edition and `titlePhotoId`/`isDiscoverer` are cluster-wide. When the canonical edition is soft-deleted the whole cluster is hidden; former member still returns `[]`, disabled/unknown user 404; order is newest effective first. The frontend still renders any item with `deleted: true` defensively as a non-tappable card labelled "Edition removed" (the flag is currently always false). Restoring the edition (E3-S5, see [Soft delete and restore](#soft-delete-and-restore)) makes the cluster visible again with all entries unchanged.
- **Empty state:** "Scan your first can to start your collection" with a Scan button navigating to `/scan`.
- **States:** loading state while fetching; error state whose retry reloads the collection with loading/error handling.
- **Large collections:** the first 20 items are rendered; when the collection is larger, a "Load more" button at the bottom reveals the next 20.

**Routes:** `/collection` is a client-side route served the SPA index by `PageController` and auth-gated (like other app routes).

### Multiple EANs per flavour

A flavour can have several EANs (different sizes, countries, or packaging variants). Each EAN maps to the same flavour.

### Edition-specific EANs

Some editions have their own EAN distinct from the normal can's EAN. Scanning that EAN finds the edition directly instead of just the flavour.

### Source per entry

Each catalogue entry stores its source: `OURS` (created in Scanister) or `OPEN_FOOD_FACTS` (imported from Open Food Facts). The source badge is shown in the UI.

## Photos

### Capture and compression on the phone

The phone compresses every photo before upload (E1-S3): canvas re-encode to JPEG, longest edge 1024 px for the full photo (hard cap 300 KiB) and a separate preview (longest edge 200 px, ≤30 KiB). Canvas re-encoding strips EXIF/GPS metadata. The server never resizes; it only validates and stores what the phone sends.

### Phone-side capture and compression

Implemented in E1-S3 by `compressImage.ts` (`compressPhoto`), the `usePhotoCapture` hook, and the `CapturePhoto` component used by the find flow:

- **Input:** a file input with `accept="image/*"` and `capture="environment"` opens the camera or the photo library; choosing the same file again still fires change because the input value is reset after each selection.
- **Decode:** the selected file is decoded with `createImageBitmap`; decode failures map to a friendly error message.
- **Full photo:** the image is resized on a canvas so the longest edge is 1024 px, maintaining aspect ratio; small images are never upscaled. JPEG encoding uses an adaptive quality loop starting at 0.85 and targeting ~100 KB; if that target cannot be reached, a hard rescue loop keeps decreasing quality down to 0.1 so the result always stays ≤300 KB (the server limit). If even quality 0.1 exceeds 300 KB, compression fails with an error state instead of uploading.
- **Preview:** a second canvas resize produces a preview with longest edge 200 px and ≤30 KB, encoded with the same decreasing-quality approach.
- **Metadata:** because both images are re-encoded through a canvas, EXIF/GPS metadata is stripped client-side before upload; the server still validates independently.
- **Object URLs:** the preview object URL is revoked on reset (Retake), when a new photo is selected, and on unmount; confirming hands the compressed blobs to the parent flow, which owns upload.
- **States:** a loading state is shown while compressing; invalid files, images smaller than 64 px on either axis, decode failures, and compression/preview failures each show an inline error with retry (the file input stays available so another photo can be chosen).
- **Result view:** the preview image (with alt text) plus its dimensions are shown with primary Confirm and secondary Retake buttons at the bottom for thumb reach.

### Server-side validation

Every upload is validated from its raw bytes; client filenames and Content-Type headers are never trusted:

- **Type:** JPEG magic bytes `FF D8 FF` required; anything else (PNG, GIF, HEIC, …) is rejected with `PHOTO_INVALID_TYPE`.
- **Size:** full photo ≤300 KiB (`scanister.photos.max-bytes`, default 307200), preview ≤30 KiB (`scanister.photos.preview-max-bytes`, default 30720); oversized uploads are rejected with `PHOTO_TOO_LARGE` before any parsing. Empty files return `VALIDATION_ERROR`.
- **Metadata:** JPEG segment walk rejects any APP1, APP3..APP15 or COM segment (EXIF/XMP/GPS/location metadata) with `PHOTO_METADATA_REJECTED`; APP0 (JFIF) is allowed and APP2 (`0xE2`) is allowed ONLY when its payload starts with the 12-byte `ICC_PROFILE\0` signature (the standard color profile segment emitted by browser canvas JPEG encoders, e.g. Chromium); any other APP2 is rejected as metadata. This was verified with a real Chromium canvas JPEG upload. Malformed segment structure is rejected with `PHOTO_INVALID_IMAGE`.
- **Integrity:** both images must decode via ImageIO; undecodable data is rejected with `PHOTO_INVALID_IMAGE`.
- **Dimensions:** full photo 64–2048 px on both axes (`scanister.photos.min-dimension`/`max-dimension`); preview 1–2048 px. Out-of-range dimensions are rejected with `PHOTO_DIMENSION_INVALID`.

Uploads require an existing, active edition (not soft-deleted, not merged away); otherwise `EDITION_NOT_FOUND`. Missing form fields return `VALIDATION_ERROR`.

### Storage

- Files are stored under `DATA_DIR/photos` (default `/data/photos`) with random UUID filenames (`<uuid>.jpg`, `preview_<uuid>.jpg`); the client filename is discarded.
- Both full and preview bytes are written before the database row; if the row insert fails, the written files are deleted so no orphans remain.
- Photos back up automatically with the data dir.

### Authenticated delivery

- `GET /api/photos/{id}` and `GET /api/photos/{id}/preview` require a session; unauthenticated requests get 401. There are no public photo endpoints and no static file serving.
- Responses carry `Cache-Control: private, max-age=300` and `X-Content-Type-Options: nosniff`.
- Missing, soft-deleted, or unreadable photos return `PHOTO_NOT_FOUND`. Stored keys are validated for path safety (no `/`, `\`, or `..`; resolved path must stay inside the photos dir), so directory traversal is impossible.

### Open Food Facts photos

OFF photos are never stored on the server; they are hotlinked with attribution or a placeholder is shown (ADR-006, ADR-016).

## Duplicates, corrections, merges, delete

### Existing editions first

When adding a new edition, all known editions of the same flavour are shown first to avoid duplicates: editions with photos come first (title photo preview), then alphabetical by name. The user can tap an edition card to open its page, tap "Yours" to add their find for it, or tap "Add new edition" to create a new one. Creation is never blocked except for an exact normalized duplicate within the same flavour — caught client-side against the local catalogue (Similar-name warning) with the server 409 `DUPLICATE_EDITION` (`existingEditionId`, redirect to the existing edition) as fallback; similar names are allowed.

### Similar-name warning

Implemented in E3-S1 by `SimilarityDetector.ts` and the `SimilarNamesWarning` component shown while typing brand, flavour and edition names in `/create`.

- **Client-side only:** matching runs against the local `CatalogueStore` (including locally queued pending overlays) with no network calls, so it works offline. Input is debounced 200 ms; a prior timer is cancelled on each keystroke and stale async results are discarded. Clearing the input or leaving the step clears the warning. Edition thumbnails load from the existing authenticated photo endpoint `/api/photos/{id}/preview` (the only network use in this feature) and fall back to the grey "Not discovered yet" placeholder when there is no photo or the image fails to load (e.g. offline).
- **Algorithm:** names are normalized with `normalizeName` (case/diacritics/whitespace/punctuation-insensitive), then three metrics are combined: unique-token overlap (intersection / smaller token-set size), character-trigram Dice coefficient (2·intersection/(|A|+|B|); strings shorter than 3 characters use the string itself), and normalized Levenshtein similarity (1 − distance/max length). Combined score `0.4·tokenOverlap + 0.35·trigram + 0.25·levenshtein`; a match is reported at threshold 0.5, with a strong "Very similar" warning when the trigram score exceeds 0.9. At most 8 matches are shown. Sorting: exact normalized matches first, then by score descending; editions tie-break photo-present-first then normalized name, brands/flavours tie-break by normalized name. The show limit (8) is applied after sorting, so the photo-present-first tie-break only affects which equal-scoring matches survive at the cutoff — it does not guarantee that a photo match appears in the top 8 when higher-scoring non-photo matches fill the list. Flavour matching is scoped to the selected brand; edition matching searches all local editions and shows `brand · flavour` context.
- **UI:** a non-blocking gold-accent card (`role="status"`, `aria-live="polite"`) with a step-specific heading ("Similar existing brands/flavours/editions") and a generic explanation that the names may or may not be the same entry, then one row per match: name, subtitle (editions: `brand · flavour`), edition preview (`/api/photos/{id}/preview`) or the grey "Not discovered yet" placeholder when there is no photo or the image fails to load, and a badge — "Already exists" for exact normalized matches, "Very similar" for strong non-exact ones. The card has no buttons or links. All strings come from the `createEdition` and `similarity` i18n keys.
- **Non-blocking:** near matches never disable creation or block online/offline queueing; the user can proceed if the names are genuinely different (e.g. "Call of Duty Edition" vs "Call of Duty Black Ops 4 Edition"). An exact normalized duplicate blocks creation only at its own scope: brand name (all brands), flavour name (same brand), edition name (same selected flavour) — detected matches disable the submit button, and on submit the handler awaits a full-scope local exact-normalized check (`hasExactLocalDuplicate`) against the local catalogue, independent of the debounced display list and its 8-item limit. This blocks offline before queueing as well as online; locally pending/queued entries are included, and the blocked message notes that the name may already exist or be waiting to sync (check the outbox for pending). If the local check itself fails, creation is blocked with a retry message ("Could not check similar names. Please try again.") and logged as a warning — never a silent fail-open. An exact edition name under a different flavour does not block.
- **Server fallback:** existing server duplicate handling remains as a fallback for names that were not caught locally: `DUPLICATE_BRAND` auto-selects the existing brand, `DUPLICATE_FLAVOUR` shows an error, `DUPLICATE_EDITION` redirects to the existing edition.

### Merges

Implemented in E3-S3 for merging and undo/merge history in E3-S4. Any signed-in member may merge; merges keep all collectors, photos, EANs, and finds and are reversible.

- **Endpoint:** `POST /api/catalog/editions/{id}/merge` with body `{targetEditionId}` (authenticated, any member). Server-only validation/order: blank or missing target → 400 `VALIDATION_ERROR`; source or target missing or soft-deleted → 404 `EDITION_NOT_FOUND`; self-merge → 400 `VALIDATION_ERROR`; cross-flavour merge → 400 `VALIDATION_ERROR` (same-flavour only; no cycles are possible because the target must be a canonical edition); already-merged conflicts (below) are checked last. Invalid requests leave no merge row and no alias change.
- **Conflicts:** if the source already has an active merge, requesting its current direct target or its resolved final canonical edition is a 200 no-op returning the existing merge record (no new row, no recompute/sync changes); any other target → 409 `EDITION_MERGED` with details `{canonicalEditionId}` (final canonical). If the target is already merged away → 409 `EDITION_MERGED` with `{canonicalEditionId}`.
- **Success:** sets the source's `merged_into_id` to the target, updates the source's `updated_at`, inserts an `edition_merges` row (`merged_by`, `merged_at`; `undone_by`/`undone_at` null), recomputes the cluster and records sync changes — all in one transaction.
- **Merge record keys:** `{id, sourceEditionId, sourceEditionName, targetEditionId, targetEditionName, canonicalEditionId, mergedBy, mergedByName, mergedAt, undoneAt, undoable}`; `canonicalEditionId` is the current final canonical target, `mergedByName` shows the editor's display name or "Former member" if deleted, `undoneAt` stays null until undo, and `undoable` is true only when the undo rule below holds (false once undone or when not the latest active merge in a chain). The API client exposes `mergeEditions(sourceEditionId, targetEditionId)` (returns the merge record), `getMerges()` (full history) and `undoMerge(mergeId)` (POST `/api/catalog/merges/{id}/undo`, returns the updated merge record); the `EditionDetail` type carries optional `eans`, `photoCount` and `discovererEffectiveFoundAt` used by the merge preview.
- **Merge history:** `GET /api/catalog/merges` (authenticated) returns the full merge history (active and undone), newest first (`merged_at DESC`, id tie-break), with the same record keys including `undoable`. The merge-history list UI on the edition page is implemented in E3-S4 (see the Merge history card bullet below).
- **Cluster:** a canonical edition plus all non-deleted editions whose `merged_into_id` chain resolves to it (chain resolution follows at most 50 hops, with deterministic cycle/missing fallback). On merge the cluster is recomputed in one transaction: discoverer/title = earliest effective find with a photo across all cluster editions (ordered by `effective_found_at`, `received_at`, id); title-photo flags are cleared across all cluster photos and set on the discoverer's photo; discovery bonuses are set to 10 for the discoverer find and 0 for every other find in the cluster (no suspended value is stored; undo recomputes each restored cluster's discoverer/bonus from stored effective times). Sync change entries: a `FIND` row for each cluster find and an `EDITION` row for each cluster edition (source and target included).
- **Reads resolve canonical clusters:** edition detail on a merged alias resolves to the canonical edition (`id`/`name` describe the canonical target, `mergedIntoId` null; `ownerCount` = distinct active users across the cluster; owners list distinct active owners with cluster-wide discoverer flag; title/discoverer fields cluster-wide; places = active members' places across the cluster, newest effective first; `eans` = sorted EAN codes attached to any cluster edition; `photoCount` = active photos across the cluster; `discovererEffectiveFoundAt` = ISO timestamp of the cluster discoverer's effective find, null if none — used by the merge preview; `myFind` = caller's earliest find across the cluster with canonical `editionId`; deleted source/canonical still 404 `EDITION_NOT_FOUND`). EAN lookup/create resolve merged edition targets to the canonical edition (see [EANs](#eans)); finds require an active canonical edition and duplicate ownership is cluster-wide; collections group finds on merged aliases under the canonical edition (see [My collection](#my-collection)); brand/flavour owned counts are cluster-aware (see [Browse catalogue](#browse-catalogue)).
- **Discoverer bonus reallocation:** after a merge only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus; other finds' bonuses are set to 0 while merged (no stored suspended value). On undo each restored cluster recomputes its discoverer/+10 bonus from stored effective times (no stored suspended value), restoring the pre-merge cluster bonuses. If a find was created while the merge was active with an earlier effective time in a restored cluster, that find becomes the split cluster's discoverer under the earliest-effective rule.
- **Undo:** `POST /api/catalog/merges/{mergeId}/undo` (authenticated, any member, no body) reverses a merge in one transaction: sets the merge record's `undone_by` (caller) and `undone_at` (clock now), clears the source's `merged_into_id` to null and updates its `updated_at`, and recomputes BOTH resulting split clusters — the source cluster (including any earlier child merges into it, e.g. X→S stay active and rejoin S's restored cluster) and the target cluster excluding the source (including side branches, e.g. A→C and B→C do not block each other). Per split cluster: discoverer/title = earliest effective find with a photo (ordered `effective_found_at`, `received_at`, id), title-photo flags cleared and set per cluster, discovery bonuses set to 10 for the cluster's discoverer and 0 for other finds — since no suspended value is stored, each restored cluster recomputes its discoverer/bonus from stored effective times (ordered `effective_found_at`, `received_at`, id), which restores the pre-merge cluster bonuses; if a find was created while the merge was active with an earlier effective time in a restored cluster, that find becomes the split cluster's discoverer under the earliest-effective rule. Sync change entries: a `FIND` row per find and an `EDITION` row per edition in both split clusters, same transaction. All finds, photos and EAN rows remain unchanged; EAN lookup resolves the split editions again (source alias cleared); collections/myFinds split back into separate canonical items/entries per user; brand/flavour owned counts count the separate canonical editions again. The merge history row remains with `undoneAt` set and `undoable` false; re-merging creates a new merge row while the undone row stays in history. Errors: unknown id → 404 `MERGE_NOT_FOUND`; already undone → 409 `MERGE_ALREADY_UNDONE`; not undoable/not latest → 409 `MERGE_NOT_LATEST` (error details include the current `canonicalEditionId` when relevant). All errors leave DB, aliases and sync untouched.
- **Undoable rule:** a merge is undoable only when its record is active (`undoneAt` null), source and target editions exist and are not soft-deleted, the source's `merged_into_id` still equals the record's direct target, and the target's `merged_into_id` is null (the target is still canonical — no later merge further up the chain). Only the latest active merge in a chain can be undone: reverse-order undo (for A→B then B→C, undo B→C before A→B).
- **UI:** on the edition page, active editions show a secondary "Merge edition" button (hidden when the edition is merged away) that opens the `MergeDialog` modal: it lists same-flavour candidate editions via `getFlavour` (current edition excluded; loading/error+retry/empty states), and selecting one loads a `getEdition` detail preview showing collectors moving (`ownerCount`), photos moving (`photoCount`), EAN codes (`eans`) or none, and the discoverer change (none/becomes/stays/changes) computed from source/target discoverer names and `discovererEffectiveFoundAt`. The preview compares discoverer effective timestamps only; on exact effective-time ties the server recomputes using `received_at`/id, so the preview is best-effort in that rare case. Confirm is disabled until the preview loaded; confirming shows a merging state and calls `mergeEditions(source, target)`; on success the page navigates to the returned `canonicalEditionId` (fallback: target id). Server errors show in an alert and the dialog stays open; Cancel closes; close button and Escape also close unless merging (both disabled while merging). The API client also exposes `getMerges()` and `undoMerge(mergeId)` for the merge history. All strings live under the `merge` i18n block.
- **Merge history card (E3-S4):** a `MergeHistory` card on the edition page (after RevisionHistory) loads `getMerges()` with keyed loading/error+retry/empty states (loading text, error, empty "No merges recorded for this edition yet."), filters rows relevant to the edition (`sourceEditionId`, `targetEditionId` or `canonicalEditionId` matches), and keeps server newest-first order. Each row shows `sourceEditionName → targetEditionName`, "Merged by {name} on DD.MM.YYYY", and status Active or "Undone on DD.MM.YYYY". Active rows with `undoable === true` show an "Undo merge" button revealing inline confirmation ("Undo this merge? The editions will be split again and all data is kept." with "Confirm undo" and "Cancel"); active non-undoable rows show the hint "Only the latest active merge in a chain can be undone." Confirm shows "Undoing…" and disables undo/cancel buttons while in flight; success reloads history and parent edition detail/revision history; failure shows the server ApiError message or generic "Could not undo the merge. Please try again." in an alert and keeps confirmation open. The card uses the canonical `edition.id`, a refreshKey from page reload, and `onUndone` triggers a parent retry. All strings live under the existing `merge` i18n block (`history*` keys).

### Typo corrections

Implemented in E3-S2 for brand, flavour and edition names. Any signed-in member may correct a name; every correction creates an append-only content revision with visible revision history, and the old name is preserved in the revision log.

- **Endpoints:** `PATCH /api/catalog/brands/{id}`, `PATCH /api/catalog/flavours/{id}` and `PATCH /api/catalog/editions/{id}`, each with body `{name}`; any authenticated member (no admin-only restriction). The input is trimmed before validation.
- **Validation:** the name must be non-empty after trimming, at most 120 Unicode code points, and contain at least one letter or digit — same rules as creation; otherwise 400 `VALIDATION_ERROR`. Name validation runs before any entity existence/deleted/merged check, so a request with an invalid name against a missing, deleted or merged entity returns 400 `VALIDATION_ERROR` first (not the 404/409). On success the endpoint returns the updated entity DTO (brand/flavour fields, or the edition summary `id`/`flavourId`/`name`/`normalizedName`/`source`/`createdBy`/`createdAt`/`updatedAt`).
- **No-op:** if the trimmed new name equals the current name exactly, the endpoint returns 200 with the current DTO and records no revision, no sync change, and leaves `updated_at` unchanged. A case/diacritics/punctuation-only change (normalized name unchanged but display name differs) is a real correction: it updates the name, recomputes `normalized_name`, and appends a revision; the duplicate check excludes the entity itself.
- **Duplicates:** renaming onto another row with the same normalized name in the same scope returns 409 — `DUPLICATE_BRAND` (brand), `DUPLICATE_FLAVOUR` (flavour, same brand), `DUPLICATE_EDITION` (edition, same flavour; error details include `existingEditionId`). The same edition name under a different flavour is allowed. Duplicate failures roll back the whole transaction: no revision row and no sync change are written. Merged aliases also reserve their normalized name: the unique index on editions `(flavour_id, normalized_name) WHERE deleted_at IS NULL` includes rows with `merged_into_id` set, not only unmerged editions, so renaming the canonical edition onto a merged alias's normalized name returns 409 `DUPLICATE_EDITION` with `existingEditionId` pointing at the merged alias. After undo (E3-S4) the restored source is again an ordinary active edition, so its name remains taken — this preserves reversible merge/undo naming.
- **Deleted entities:** PATCH and GET revisions on a soft-deleted brand/flavour/edition return 404 `BRAND_NOT_FOUND` / `FLAVOUR_NOT_FOUND` / `EDITION_NOT_FOUND`. Corrections and revision reads are also 404 when an ancestor is soft-deleted: an active flavour under a soft-deleted brand returns 404 `BRAND_NOT_FOUND`, and an active edition under a soft-deleted flavour returns 404 `FLAVOUR_NOT_FOUND` (an entity deleted itself still returns its own `BRAND_NOT_FOUND` / `FLAVOUR_NOT_FOUND` / `EDITION_NOT_FOUND`).
- **Merged edition alias:** PATCH on an edition with `merged_into_id` set returns 409 `EDITION_MERGED` with a message and error detail `canonicalEditionId` (the final canonical id, resolved by following the merge chain up to 50 hops with a cycle guard); edits happen on the canonical edition only. GET revisions on a merged alias resolves it to its canonical edition (no longer 409) and returns cluster history across all non-deleted editions in the cluster, newest first; each revision keeps its own `entityId` (canonical or alias). Revisions recorded before a merge stay stored append-only and are included in that cluster history.
- **Sync/local update:** every non-no-op correction runs in one transaction that updates `name`, `normalized_name` and `updated_at`, appends a revision row (field `name`, old → new, `changed_by`, `changed_at`) and records sync change entries: a brand rename records `BRAND` plus an `EDITION` change for every affected edition under the brand; a flavour rename records `FLAVOUR` plus an `EDITION` change for every affected edition under the flavour; an edition rename records `EDITION`. Affected editions are active only (not soft-deleted, not merged away), so deleted/merged hidden editions are skipped and clients update search/denormalized names for visible editions. This lets offline clients rebuild the denormalized edition `brandName`/`flavourName`/`searchText` from delta pages.
- **Revision history:** `GET /api/catalog/brands/{id}/revisions`, `GET /api/catalog/flavours/{id}/revisions` and `GET /api/catalog/editions/{id}/revisions` (authenticated) return a newest-first array of `{id, entityType, entityId, fieldName, oldValue, newValue, changedBy, changedByName, changedAt}`; `changedAt` is UTC ISO-8601 and `changedByName` shows the editor's display name or "Former member" if the editor account was deleted. Empty array when there are no revisions; the 404/409 rules above apply. Revision rows are append-only and retained even after soft delete. For editions, history is cluster-aware (E3-S3): a merged alias resolves to its canonical edition and the response contains revisions across all non-deleted editions in the cluster, newest first, each keeping its own `entityId` (canonical or alias).
- **UI:** an inline "Edit name" form (`NameEditor`) on the edition page, flavour page and brand detail page (route `/catalog/brands/{id}`) opens a prefilled input labelled "New name" with Save/Cancel; it validates empty input and at most 120 Unicode code points client-side (no HTML `maxLength` UTF-16 mismatch), shows a saving state, and displays the server error message (e.g. duplicate or merged conflict) or a generic fallback — including the server's merged-alias message when the entity is a merged alias; on success it reloads the entity and its history. A "Revision history" card (`RevisionHistory`) on all three pages lists revisions newest first with editor display name, date (DD.MM.YYYY), field "Name", and old name → new name, with loading, error+retry and empty states; it shows the loading state again whenever the entity or a refresh changes. On the edition page, when a merged alias resolves to canonical detail, `RevisionHistory` uses the canonical `edition.id` for history loads and `NameEditor` for name edits (E3-S3). All strings live under the `corrections` i18n block; the pages stay reachable by tapping from the home catalogue/collection/scan routes.

### Soft delete and restore

Implemented in E3-S5. Admin-only, edition-scoped soft delete/restore: brands and flavours have no admin delete endpoints. All three endpoints require an admin session (`AuthContext.requireAdmin`: unauthenticated → 401 `UNAUTHENTICATED`, non-admin member → 403 `ADMIN_REQUIRED`).

- **Delete:** `POST /api/admin/editions/{id}/delete` sets the edition's `deleted_at` and `deleted_by` (caller), updates `updated_at`, records an `EDITION` sync change and inserts the `EDITION_DELETE` audit row (actor = the calling admin) in the same transaction. Success returns 200 `{id, name, flavourId, deleted: true, deletedAt: ISO now, deletedBy: adminId}`. Errors: unknown id → 404 `EDITION_NOT_FOUND`; already deleted → 409 `EDITION_ALREADY_DELETED`; merged alias (`merged_into_id` set) → 409 `EDITION_MERGED` with details `{canonicalEditionId}`; canonical edition with active merged children (some non-deleted row has `merged_into_id` = id) → 409 `EDITION_HAS_MERGES` ("Cannot delete an edition with active merged editions; undo merges first"). All errors leave state and sync unchanged.
- **Restore:** `POST /api/admin/editions/{id}/restore` clears `deleted_at`/`deleted_by`, updates `updated_at`, records an `EDITION` sync change and inserts the `EDITION_RESTORE` audit row (actor = the calling admin) in the same transaction. Success returns 200 `{id, name, flavourId, deleted: false, deletedAt: null, deletedBy: null}` (response shape unchanged). Errors: unknown id → 404 `EDITION_NOT_FOUND`; not deleted → 409 `EDITION_NOT_DELETED`; merged alias (`merged_into_id` set) → 409 `EDITION_MERGED` with `{canonicalEditionId}`; normalized name collision with another active edition in the same flavour → 409 `DUPLICATE_EDITION` with details `{existingEditionId}` (the deleted edition stays deleted; enforced by the partial unique index / SQLite constraint).
- **Deleted list:** `GET /api/admin/editions/deleted` (admin only) returns a newest-first array (`deleted_at DESC`, id tie-break) of `{id, name, flavourId, flavourName, brandId, brandName, deleted: true, deletedAt ISO, deletedBy, deletedByName}`; `deletedByName` is the deleting admin's display name or "Former member" if that account was deleted (null when `deleted_by` is null). The list derives from the current tombstone fields `deleted_at`/`deleted_by`.
- **Audit trail:** each admin delete and restore inserts one append-only row into `catalog_admin_audit` (`action` `EDITION_DELETE` or `EDITION_RESTORE`, `edition_id`, `actor_id` = the acting admin's id, `created_at`) in the same transaction as the mutation. Rows are retained across restores and repeated delete/restore cycles (one row per action), so the full history of who deleted/restored an edition and when survives even though `deleted_at`/`deleted_by` only carry the current tombstone. The audit table is server-side only; no endpoint exposes it, restore receives the admin actor for the audit row, and response shapes are unchanged.
- **Hidden from public/member reads:** edition detail `GET /api/catalog/editions/{id}` returns 404 `EDITION_NOT_FOUND` for a deleted edition; flavour detail editions lists, brand/flavour counts and collections (`GET /api/collections/me`, `/api/collections/{userId}`) omit deleted rows — deleting a canonical edition hides its whole cluster; EAN lookup `GET /api/eans/{code}` returns 404 `EAN_NOT_FOUND` when the stored target (resolved canonical edition or flavour) is soft-deleted.
- **Sync:** full snapshots still include all editions, including deleted ones as tombstone DTOs (`deleted: true`, `deletedAt`); a delta after delete/restore carries an `EDITION` change for the edition (delete tombstone; restore with `deleted: false`, `deletedAt: null`). The phone's local store excludes deleted records from reads.
- **Data preserved:** soft delete never changes find/photo/EAN rows, bonuses, title photo or discoverer; restore makes the edition visible and resolvable again with owner counts, discoverer, title photo, EANs and collection entries unchanged. Delete/restore do not recompute cluster bonuses/titles (reads hide a deleted cluster dynamically). Deleting a canonical edition with active merged children is rejected (undo merges first); deleting a merged alias is rejected; restoring onto an existing active name in the same flavour is rejected. Scope is editions only.
- **API client:** `deleteEditionAdmin(id)`, `restoreEditionAdmin(id)` and `getDeletedEditionsAdmin()` with types `AdminEditionActionResult` and `DeletedEdition`.
- **UI (admins only):** on the edition page a secondary danger "Delete edition" button (`DeleteEditionControl`; visible only when the user role is ADMIN — the backend still enforces) opens an inline confirmation ("Delete this edition? It will be hidden from catalogues and collections and can be restored by an admin." with Confirm delete/Cancel); confirming shows "Deleting…", calls delete on the canonical `edition.id` and navigates to `/catalog` on success; errors show the server message or a generic fallback in an alert and keep the confirmation open for retry. The Admin users page has a "Deleted editions" button navigating to `/admin/recycle` (served on refresh/deep links by the SPA fallback; admin-guarded client-side), where `DeletedEditionsAdminSection` lists deleted editions newest first (name, `brandName · flavourName`, "Deleted DD.MM.YYYY", "by {deletedByName}" when non-null) with keyed loading/error+retry/empty states and a per-row "Restore" button with inline confirmation ("Restore this edition? It will be visible in catalogues and collections again." with Confirm restore/Cancel); success reloads the list, errors keep the confirmation open. All strings live under the existing `catalogAdmin` i18n block and `admin.deletedEditionsButton`.

### Permissions

- **Any signed-in member** may create, correct (typo corrections on brand/flavour/edition names), merge (E3-S3), and undo merges (E3-S4; latest active merge in a chain only).
- **Only admin** may soft-delete and restore editions (E3-S5; edition-only scope — brands/flavours have no admin delete endpoints). See [Soft delete and restore](#soft-delete-and-restore).
- Delete never hard-deletes history; all finds, photos, revisions, and EANs are retained with `deleted_at` timestamp.

## Offline and sync

### Phone catalogue copy

The phone keeps a full catalogue copy in IndexedDB (database `scanister-catalogue`, version 1, plain IndexedDB wrapper without Dexie) with these object stores: `brands` (key `id`), `flavours` (`id`), `editions` (`id`), `eans` (`code`), `users` (`id`), `collection` (key `editionId`, the user's finds), `wishlist` (`editionId`), `meta` (key, the single sync-state record) and `outbox` (key `clientMutationId`). A `meta` record stores the sync cursor, `serverTime`, `lastSyncedAt` (set to the response's `serverTime`), `userId` and `schemaVersion`.

**Atomic apply.** Every sync response is deeply validated before anything is written: required nested field types are checked (names, booleans, nullable strings, places arrays, source unions, users/finds/eans/wishlist shapes; wishlist items must be objects with a string `editionId`, and an invalid item rejects the whole response). An invalid response rejects and leaves data and cursor unchanged. A full snapshot (`fullReset: true`) clears the catalogue and personal stores and then writes everything; a delta upserts the changed entities. In both cases `collection` (myFinds) and `wishlist` are always replaced with the server's full personal state (the wishlist store is cleared and rewritten each sync, in IndexedDB via an inline keyPath put without explicit key and in the memory path alike), all within one single readwrite transaction. Store writes (`applySyncResponse`, `clearAll`) are serialized through an internal write queue. If the stored `meta.userId` differs from the response's `currentUser.id` (user switch), a full reset is forced including clearing the outbox; a same-user `fullReset` preserves the outbox. Any error or abort leaves the previous data and cursor untouched, and applying the same response twice is idempotent.

**Data epoch / session safety.** When localStorage is readable/writable (IndexedDB mode), the store keeps a data epoch persisted per database name in localStorage (`scanister.dataEpoch:<dbName>`), read fresh on each `getDataEpoch`/`expectedEpoch` check, so clearAll/user-switch clear in another tab bumps the shared epoch and invalidates stale writes/queued ops from other tabs; if localStorage is unavailable (memory-only fallback), each store instance uses its own in-memory epoch and cross-tab protection is absent. The epoch is incremented by `clearAll()` and by user-switch apply resets (which clear the outbox). Outbox writes (`putOutboxItem`/`deleteOutboxItem`) are serialized through the same write queue with an expected-epoch guard: writes issued from a stale session — e.g. a slow flush still running after logout, a 401 or a user switch — are ignored and cannot re-add the previous user's records or photos. The epoch prevents a write that captured the epoch before a clear (in-flight/queued before clear) from resurrecting records; it does not stop writes initiated after a clear from stale UI. The user switch clears the outbox inside `applySyncResponse` itself. `enqueueOutboxMutation`/`retryOutboxItem` capture epoch BEFORE the list read so interleaved clearAll still blocks stale writes. SyncManager skips flushing the outbox when stored meta.userId is non-null and differs from active user: it fetches/applies the catalogue snapshot first (whose user-switch handling clears outbox); App also clears local catalogue data when authenticated identity differs from previously cached user.

**Denormalized editions for offline search.** Editions are stored with their `brandName`, `flavourName` and a normalized `searchText` blob (brand + flavour + edition names plus all `placeText`/`placeCountry` values), so search works fully offline against the local copy. A local EAN lookup reads the stored `eans` and returns the target flavour/edition summaries; if the resolved edition is merged, the lookup resolves to its canonical edition (falling back to the original when the canonical record is missing); an unknown code returns null.

**Tombstones and merges.** Deleted rows and merged editions are stored with their `deleted`/`deletedAt`/`mergedIntoId`/`canonicalId` fields; list methods exclude deleted and merged records. `resolveCanonicalEditionId` follows the merge chain (at most 50 hops; a cycle resolves to the original id).

**Pending outbox overlay.** Outbox items with status pending/sending/failed overlay reads as synthetic records marked `pending: true` for `CREATE_BRAND`, `CREATE_FLAVOUR`, `CREATE_EDITION`, `ATTACH_EAN`, `CREATE_FIND` and `CREATE_EDITION_FIND` (payload carries localId/name etc.; `CREATE_FIND` overlays the collection). A pending `CREATE_EDITION_FIND` overlays BOTH a synthetic pending edition (edition id from `payload.localId`; parent brand/flavour names resolved through pending/stored records) AND a pending collection find with a distinct synthetic find id (`find-${localId}`), pending placeholder with `photoId` null, `isDiscoverer` false, `discoveryBonus` 0, and no fabricated title photo or find id. Pending `ATTACH_EAN` codes are overlaid onto the target edition's `eans`; pending `CREATE_BRAND`/`CREATE_FLAVOUR` parents are resolved through their chains so a pending `CREATE_EDITION` gets correct names and `searchText`. The overlay is computed per read in both the IndexedDB and memory paths, never written into the stored stores, and disappears when the outbox item is deleted. E2-S3 writes the outbox records.

**Local read adapters (E2-S7).** `frontend/src/offline/localCatalog.ts` adds read adapters — `readLocalBrands`, `readLocalBrand`, `readLocalFlavour`, `readLocalEdition`, `readLocalCollection` and `isLocalCatalogueSynced` — that map the local `CatalogueStore` (including pending outbox overlays) to the same DTO shapes the API returns, so screens render one shape regardless of source. Screens use the API when online and skip the API entirely when `navigator.onLine === false`. While online, screens merge local pending overlays (`pending: true` local-only brands/flavours/editions/collection items and a pending myFind on an edition) into the fresh API responses so pending items stay visible before sync; non-pending local rows missing from the API response are not merged. Online API failures fall back to local data only for network errors (or when a pending offline-created edition returns 404 in EditionPage); HTTP/API errors show the normal error state. Local data is never fabricated: owner names are marked unavailable offline; edition points come from the synced optional `edition.points` field when present or are derived locally from rarity/owner count/active members/my find; missing local data shows a calm "not saved on this phone yet" retry notice when the catalogue was never synced, or the normal error state when it was.

**Memory-only fallback.** When IndexedDB is unavailable or opening fails, the store falls back to an in-memory implementation with full wishlist parity (`memWishlist` plus `listWishlist`, including item validation) and the same API and semantics (`memoryOnly` true, a `console.warn` warning); the sync status UI shows a storage warning. `db.onversionchange` closes the stale connection, `getCatalogueStore()` retries IndexedDB after a memory-only fallback instead of caching it forever, and read methods return shallow copies so in-memory data cannot be mutated from outside.

### Delta sync cursor

Sync uses a monotonic sequence cursor backed by a server-side change log (table `sync_changes`, migration V8): every catalogue mutation appends one row per changed entity (`seq`, `entity_type` in `BRAND`/`FLAVOUR`/`EDITION`/`EAN`/`FIND`/`USER`, `entity_id`, `changed_at`) in the same transaction as the mutation itself, so the log never misses or reorders a change. The phone stores the last synced `seq` and requests only what changed after it (`GET /api/sync/catalog?cursor=<cursor>`); this keeps sync payloads small. Change entries are recorded for new brands/flavours/editions, new EANs (and the edition change when an EAN targets an edition; an existing EAN conflict records nothing), new finds (a `FIND` row plus an `EDITION` row because owner count, discoverer, title photo, places and photo pointers refresh), user create/role/disable/enable/delete/display-name changes (`USER`, plus an `EDITION` row for each edition the user has a find on when disabling/enabling/deleting or renaming), name corrections (E3-S2: a brand rename records `BRAND` + `EDITION` changes for every affected edition under the brand, a flavour rename records `FLAVOUR` + `EDITION` changes for every affected edition under the flavour, an edition rename records `EDITION`; affected editions are active only — not soft-deleted, not merged away; no-op renames record nothing), and merges (E3-S3: a merge records a `FIND` row for each find in the cluster and an `EDITION` row for each edition in the cluster, source and target included, in the same transaction), and undo (E3-S4: an undo records a `FIND` row per find and an `EDITION` row per edition in both split clusters — the restored source cluster including any child merges into it, and the target cluster excluding the source including side branches — in the same transaction), and admin soft-delete/restore of editions (E3-S5: each records one `EDITION` change for the deleted/restored edition in the same transaction as the mutation; the delete tombstone carries `deleted: true`/`deletedAt`, the restore `deleted: false`/`deletedAt: null`). There is no change-log pruning yet.

The endpoint requires a session (401 without one). With no cursor (absent or blank) the server returns a full snapshot: `fullReset: true`, `hasMore: false`, `cursor` set to the current maximum seq, and every list containing all current rows — including soft-deleted/tombstoned brands/flavours/editions and merged editions. The full snapshot is intended for the small friend-group catalogue and returns the whole catalogue; delta pages are bounded to 500 change rows, while `myFinds`/`wishlist` are always full personal state. A numeric cursor returns a delta (`fullReset: false`): the catalogue lists (`users`, `brands`, `flavours`, `editions`, `eans`) contain only the current full objects for ids that changed after the cursor (including tombstones and merged aliases), while `myFinds` and `wishlist` are always present as the authenticated user's full personal state (`wishlist` is `[]` until wish-list storage lands in E5-S3). FIND change rows advance the cursor and refresh `myFinds`/the affected edition; there is no separate global finds list. A delta page carries at most 500 change rows: when more follow, `hasMore: true` and `cursor` points at the end of the page, and the next request with that cursor continues. Invalid, non-numeric or negative cursors return 400 `VALIDATION_ERROR`; a cursor greater than the maximum seq or older than the oldest retained change forces a full snapshot (no pruning/retention is implemented yet). The endpoint response sets `Cache-Control: private, no-store`.

Both snapshot and delta responses share one shape: `{cursor, serverTime, fullReset, hasMore, currentUser: {id, role}, users, brands, flavours, editions, eans, myFinds, wishlist}`, where `serverTime` is the ISO UTC server time. Achievements (E6) are fetched separately and are not part of the catalogue sync payload. DTO keys: user `{id, displayName, role, active, formerMember}` (`role` is included so role changes are visible offline; displayName "Former member" when deleted; `active` = not disabled and not deleted; `formerMember` = deleted); brand/flavour `{id, name, normalizedName, source, createdBy, createdAt, updatedAt, deleted, deletedAt}` (flavour adds `brandId`); edition `{id, flavourId, name, normalizedName, source, createdBy, createdAt, updatedAt, mergedIntoId, deleted, deletedAt, canonicalId, eans, ownerCount, discovererId, discovererName, titlePhotoId, places}` where `canonicalId` follows the `mergedIntoId` chain, `eans` are codes targeting the edition, `ownerCount` counts active owners, and `places` items are `{userId, displayName, placeText, placeCountry, foundAt}`; EAN `{code, flavourId, editionId, source, createdBy, createdAt}`; `myFinds` items `{id, editionId, photoId, clientFoundAt, effectiveFoundAt, receivedAt, placeText, placeCountry, discoveryBonus, isDiscoverer, createdAt}`. There is no server-side search endpoint; search runs against the phone's local copy.

**Merged clusters in sync (E3-S3).** Full snapshot and delta both include merged aliases and the canonical edition when it changed. A canonical active edition DTO carries cluster-wide values: `ownerCount` (distinct active owners across the cluster), `discovererId`/`discovererName`, `titlePhotoId`, a union of `places` across the cluster, and a sorted union of `eans` attached to any cluster edition. Merged alias and deleted edition DTOs keep their own fields plus `mergedIntoId`/`canonicalId`. `myFinds` maps finds on merged aliases to the canonical `editionId`, dedupes to the user's earliest find per cluster (ordered by `effectiveFoundAt` asc, `receivedAt` asc, id), preserves the newest-effective-first response order, takes `discoveryBonus` from the DB and computes `isDiscoverer` cluster-wide.

### Offline outbox

Offline actions (scans, photos, new catalogue entries) are queued in a client-side outbox with client UUID idempotency keys. When the phone comes back online, the outbox is flushed exactly once (nothing lost or sent twice). The queue lives in IndexedDB (`outbox` store, key `clientMutationId`, implemented in `frontend/src/offline/Outbox.ts`).

**Enqueue.** Mutations are queued when an API call fails with a network error (not an `ApiError`): the find form queues `CREATE_FIND` with the full/preview photo blobs and payload `{editionId, clientFoundAt, placeText?, placeCountry?}` and shows "Saved offline. It will sync when you are back online." with buttons "Waiting to sync" (navigates to `/outbox`) and "Close"; the create-edition flow queues `CREATE_BRAND`/`CREATE_FLAVOUR`/`CREATE_EDITION`/`ATTACH_EAN` with temporary `local-...` ids stored in `payload.localId` and chained local `brandId`/`flavourId`/`editionId` references (reconciled to server ids when they arrive), skips server loads for new local ids, and shows the saved-offline notice. Creating an edition with a photo (E11-S2) queues the composite `CREATE_EDITION_FIND` with the photo blobs — offline or after a network failure of the direct online submit — even when the flavour itself is still a local id: the single queued item keeps its `flavourId` reference to the local temp id and outbox reconciliation rewrites it to the real server flavour id on flush once the parent `CREATE_BRAND`/`CREATE_FLAVOUR` mutations sync, so the server creates edition + photo + find atomically in one transaction. Offline edition creation without a photo keeps the plain `CREATE_EDITION` queueing and offers the outbox button instead of navigating to a local edition URL. `enqueueOutboxMutation`/`enqueueOutboxMutations` accept an optional caller-supplied `clientMutationId` (used only when it is a non-empty trimmed string, stored as supplied; otherwise a fresh UUID is generated) so the create-with-photo flow can retry its direct online submit with the same id in the outbox and keep one stable server idempotency key. If a caller-supplied id already exists in the outbox, enqueue rejects (`Outbox item already exists`) instead of overwriting the existing record/photo blobs; batch enqueue checks all inputs before writing any item (no partial writes) and rejects duplicate ids within the same batch as well. `enqueueOutboxMutation` (and retry/delete) serializes operations per store so concurrent enqueues get distinct sequences, and always dispatches the window event `scanister:outbox-changed` (`OUTBOX_CHANGED_EVENT`) — even while offline — so mounted screens refresh; SyncManager skips network flush/sync while `navigator.onLine === false` and runs on the `online` event or the next trigger, so offline starts do not bump retry attempts/backoff. Successful online catalogue/find mutations call `notifyCatalogueMutation()`, which dispatches the same outbox-changed event to keep the local copy current; pending scans store operations dispatch `PENDING_SCANS_CHANGED_EVENT` (`scanister:pending-scans-changed`) after save/update/delete/clear, even offline. The saved-offline notice is also shown when the user reaches the edition step while still online and then loses network before submitting — it is not limited to flows that started fully offline.

**Record shape.** Each queued item stores: `clientMutationId` (UUID), `type` (`CREATE_BRAND`, `CREATE_FLAVOUR`, `CREATE_EDITION`, `ATTACH_EAN`, `CREATE_FIND`, `CREATE_EDITION_FIND`), `payload`, `status` (`pending`/`sending`/`failed`), optional `error`, display `name`, `scanTime`, `createdAt`, `sequence` (monotonic queue order, computed as max existing sequence + 1), `attempts`, `nextRetryAt`, and — for `CREATE_FIND` and `CREATE_EDITION_FIND` — the photo blobs `fullBlob`/`previewBlob`. Blobs are stored in IndexedDB as structured-clone-safe `{__scanisterBlob: true, type, data}` ArrayBuffer records (serialized before the readwrite transaction) and rehydrated to real `Blob` objects on read; the memory-only fallback keeps real `Blob` objects. Photo blobs are kept across retries and failures and are removed only when the item is acknowledged/deleted from the outbox.

**Flush.** Flushing is sequential in deterministic order `(sequence, createdAt, clientMutationId)` and processes `pending`/`sending` items; an empty batch is a no-op. Failed items are never auto-retried. A failed item, an item whose `nextRetryAt` is in the future (unless forced), or an abort stops the run and leaves later items queued, preserving order. Concurrent flushes on the same store are serialized so no item is submitted twice. Before submitting, the item is marked `sending`; a `CREATE_FIND` or `CREATE_EDITION_FIND` without both blobs is marked `failed` with `VALIDATION_ERROR` without being submitted; blobs are converted to base64 in chunks. On success (`applied` or `replayed`) the item is deleted from the outbox (removing its photo blobs). For `CREATE_BRAND`/`CREATE_FLAVOUR`/`CREATE_EDITION`, the server's `result.id` is reconciled against the temporary `payload.localId` (fallback: `clientMutationId`) by rewriting matching `brandId`/`flavourId`/`editionId` fields in the remaining queued records before they are submitted, so pending children reference the real server ids; this also applies to a queued `CREATE_EDITION_FIND` — its `flavourId`/`brandId`/`editionId` references to local temp ids are rewritten when the parent `CREATE_BRAND`/`CREATE_FLAVOUR`/`CREATE_EDITION` mutations sync, while its own result id needs no reconciliation because edition and find are created atomically in one mutation (no other queued record references it). Outbox exposes `resolveLocalId` (an in-memory per-store map from local temp id to server id) so an open create flow can submit against a reconciled server flavour id after its parent synced. Per-item submit failures are handled inside the flush run (a summary is reported) and do not prevent the catalogue sync that follows; store errors map to a sync error; stopping aborts via AbortController. `flushOutbox` stops without writing when the data epoch changes or on 401/`UNAUTHENTICATED` — the item stays pending and is never marked failed.

**Retry policy.** Only network failures (NetworkError/fetch TypeError/offline) and HTTP 408, 429 or 5xx responses are retried, with bounded exponential backoff plus jitter: base delay `1000 ms * 2^(attempt-1)` capped at 60 s, plus jitter of up to 50% of the delay; the computed time is stored as `nextRetryAt` together with `attempts`, and the error is recorded as `NETWORK_ERROR` or the API error code. All other 4xx/validation errors mark the item `failed` with the API error code and wait for manual retry (`retryOutboxItem` resets status to pending and clears error, attempts and nextRetryAt). An abort leaves the item pending. No timers, polling, WebSockets or Background Sync are used — retries happen on the next flush trigger (see Sync triggers).

**Server endpoint.** Mutations are submitted one per request via `POST /api/sync/mutations` (requires session; 401 unauthenticated; response sets `Cache-Control: private, no-store`). Body JSON `{clientMutationId, type, payload, photo?: {fullBase64, previewBase64}}`; the body cap is **750,000 bytes** enforced at request intake (bounded stream read + Content-Length check → 400 `INVALID_REQUEST` "Request body too large") and **750,000 characters** enforced by `JsonBody.parse` on the decoded UTF-8 string afterwards (larger than standard 100,000 for photos). `clientMutationId` must be a non-blank string of at most 200 chars; supported types are `CREATE_BRAND`, `CREATE_FLAVOUR`, `CREATE_EDITION`, `ATTACH_EAN`, `CREATE_FIND`, `CREATE_EDITION_FIND` (`WISHLIST_ADD`/`WISHLIST_REMOVE` are rejected with 400 `VALIDATION_ERROR` until E5-S3); an absent/null payload is treated as an empty object, a non-object payload is rejected with 400. Payloads: CREATE_BRAND `{name, source?}`; CREATE_FLAVOUR `{brandId, name, source?}`; CREATE_EDITION `{flavourId, name, source?}`; ATTACH_EAN `{code, flavourId?, editionId?, source?}`; CREATE_FIND `{editionId, clientFoundAt?, placeText?, placeCountry?}` plus a required `photo` `{fullBase64, previewBase64}` (non-empty base64 strings, max 500,000 chars each encoded; decoded bytes are validated with the same photo limits/JPEG/metadata/dimension checks as `/api/photos`); CREATE_EDITION_FIND `{localId?, flavourId, name, source?, clientFoundAt?, placeText?, placeCountry?}` plus the same required `photo` — it creates edition + photo + find atomically in one server transaction (edition validation uses the payload's own fields; no pre-existing edition id is needed; `source` defaults to `OURS` when absent), and its response `result.id` is the new edition id while the nested `result.find` is the find DTO with its own find `id`; `payload.localId` is client-only optional (used for the pending overlay) and is not read or validated by the server. Corrupt base64 → 400 `VALIDATION_ERROR`; photo errors keep the existing codes (`PHOTO_INVALID_TYPE`, `PHOTO_TOO_LARGE`, `PHOTO_INVALID_IMAGE`, `PHOTO_METADATA_REJECTED`, `PHOTO_DIMENSION_INVALID`); a missing/blank find `editionId` → 400 `VALIDATION_ERROR`, a non-existent edition id → 404 `EDITION_NOT_FOUND`; a duplicate find → 409 `FIND_ALREADY_EXISTS`; catalogue duplicates keep their existing 409 codes (`DUPLICATE_BRAND`, `DUPLICATE_FLAVOUR`, `DUPLICATE_EDITION`), except ATTACH_EAN with an already-known code, which returns the existing EAN object with `existing: true` without recording changes (not a 409). For CREATE_EDITION_FIND a duplicate edition name under the flavour is rejected with 409 `DUPLICATE_EDITION` (details `{existingEditionId}`) and the whole transaction — including the prepared photo files — is rolled back and cleaned up.

**Idempotent replay and rollback.** The server deduplicates per user via the `client_mutations` table (migration V9; primary key `(user_id, client_mutation_id)`). The first successful application stores a wrapper `{"type": "<TYPE>", "result": {...}}` in the same transaction and returns 200 `{status: "applied", clientMutationId, type, result}` where `result` is the created catalogue/find DTO (for a find it includes `id`, `photoId`, etc.) or the EAN object with `code`. A later request with the same `(user_id, clientMutationId)` returns the stored result with `status: "replayed"` and applies/records nothing; the response `type` is the stored type. The replay check runs after validating `clientMutationId` and a supported `type` but before payload/photo validation or base64 decode, so a replay of an applied mutation does not revalidate its payload or decode its photo (e.g. a retry with the photo omitted succeeds); requesting the same `clientMutationId` with a different `type` returns 400 `VALIDATION_ERROR`. MutationService re-checks `client_mutations` as the first statement inside the TransactionTemplate before dispatch; a concurrent duplicate that passed the early lookup sees the committed stored result and returns replayed (no 409/duplicate error), after cleaning any prepared photo files. Failures are still not cached; rollback still transactional. The parser falls back to the legacy raw result when the wrapper is absent.

**Transaction and photo handling.** Photo base64 decode, size checks, `PhotoValidator` validation and disk writes happen outside the SQLite transaction/connection (via `PhotoService.prepareUploadBytes`, preceded by a brief edition existence/deleted/merged check query), so a large JPEG decode or disk write never holds the single SQLite connection. Inside the DB transaction (`TransactionTemplate`) are the photo DB insert (for `CREATE_FIND` via `savePreparedPhoto`), the catalogue/find dispatch, find validation (e.g. invalid place/date), sync changes and the idempotency row. On any failure after files are written — find validation, duplicate find 409, idempotency insert/commit failure — the prepared files are deleted using the prepared record's file keys (no DB lookup needed after rollback); failures are not cached, so the same id can be retried with a corrected request. A concurrent duplicate `clientMutationId` that passed the early lookup sees the committed stored result via a re-check inside the transaction and returns replayed (no 409/duplicate error), after cleaning any prepared photo files. `PhotoService.uploadBytes` remains the existing combined prepare+insert path (with orphan cleanup) for other callers.

### Effective time clamp

To handle wrong clocks on phones, effective scan time is clamped:

```
effective_found_at = clamp(client_found_at, received_at - SCAN_MAX_BACKDATE_DAYS, received_at)
```

- Future clock → `received_at` (server time when the mutation arrived).
- Older than max backdate → `received_at - SCAN_MAX_BACKDATE_DAYS`.
- Ties broken by `received_at` then id.

The clamp applies to both direct `/api/finds` requests and outbox/mutation `CREATE_FIND` finds submitted via `/api/sync/mutations`. A missing `client_found_at` defaults to `received_at`. Discoverer selection, title photo assignment and the +10 discovery bonus all use `effective_found_at` (not the raw client time). Pending scans in the UI show the client-reported scan time; confirmed finds display the found date based on `effective_found_at`. Effective time values are per-find and immutable; merges recompute discoverer, title photo and bonuses cluster-wide from the stored `effective_found_at` values rather than recomputing effective times (E3-S3).

### Pending items always visible

Pending items (offline actions not yet synced) are clearly shown in the UI with a "Waiting to sync" badge or indicator. The `/outbox` route (SPA route `/outbox`) lists waiting items — reachable from the Me tab button "Waiting to sync". `OutboxScreen` shows each item's name, type, scan time and status with friendly i18n error messages (never raw error codes), offers a per-item Retry for failed items and a "Sync waiting items" button; a successful flush triggers `notifyMutation()` so the sync manager refreshes the catalogue. The screen has loading, empty and error+retry states, each with a back button. Each waiting item has a Delete action with inline confirmation ("Delete this item?" Confirm Delete / Cancel) that calls `removeOutboxItem` and reloads the list. Per-item Retry is offered only for the earliest failed item; later failed items show "Retry or delete the earlier failed item first." and become retryable once the earlier ones are deleted or resolved. Pending items whose error is retryable (e.g. `NETWORK_ERROR`) display a friendly hint that they will sync automatically. Scan time uses the shared `formatDate` (DD.MM.YYYY), falling back to `createdAt` when `scanTime` is absent: `CREATE_FIND` items show "Scanned DD.MM.YYYY"; other mutation types show "Created DD.MM.YYYY" (new `outbox.createdTime`), using scanTime ?? createdAt with shared formatDate. The friendly error map additionally covers `EDITION_NOT_FOUND`, `FLAVOUR_NOT_FOUND`, `BRAND_NOT_FOUND`, `EAN_NOT_FOUND`, `PHOTO_DIMENSION_INVALID`, `PHOTO_STORAGE_FAILED`, `INVALID_REQUEST` and `UNAUTHENTICATED`; the generic message tells users to retry or delete. `/outbox` is an authenticated member route: the app renders it only after the loading/statusError/!user guards (an unauthenticated direct visit shows AuthScreen/Onboarding); the server-side SPA HTML mapping for `/outbox` stays public static HTML like the other app routes. Users can see what is queued and delete pending items if needed.

**Global pending banner (E2-S7).** A global `PendingBanner` in the authenticated app shell, below the offline banner, renders only on authenticated screens and is hidden on auth/onboarding/invite/recovery screens (and when outbox + pending scans total is 0): it displays "{count} waiting for network", category counts ("X changes · Y scans") and a ≥44px "View waiting items" button navigating to `/outbox` when outbox > 0, else `/pending-scans`. The text counts are wrapped in a `<span role="status">` live region (the navigation button stays outside it so screen readers announce count changes without re-reading the button). It refreshes on outbox-changed, pending-scans-changed, catalogue-updated, online/offline and visibility events. Logout/401/unauthenticated clears the local data (`clearLocalCatalogueData`) and then dispatches outbox-changed so the banner resets instead of showing stale counts. Pending finds additionally show a "Waiting for network" badge in My collection and on the edition page (`pending.itemWaiting`). All texts live in the i18n `pending` block.

### Offline screen behavior (E2-S7)

All network-only actions warn or hide their controls before any input, no data is invented offline, and the global PendingBanner plus the outbox/pending-scans/catalogue-updated/online/offline events keep screens current.

| Screen / action | Offline behavior | Why / notes |
|---|---|---|
| Catalogue tab / brand list | Reads local IndexedDB catalogue (with pending overlays); online screens merge pending overlays into fresh API responses; silent refresh on catalogue-updated/outbox-changed; unsynced notice with Retry | Local read adapters render the same DTO shapes as the API |
| Brand flavour list & Flavour edition list | Local data; name edit hidden with notice `offline.needsNetworkForEdits` before input; revision history replaced with `offline.revisionsOffline` | Edits/history need network; no client write |
| Edition page | Local truthful data (names, EANs, owner count/discoverer, places, my find/pending, title photo placeholder when image fails/offline, synced or derived points); online screens merge the pending overlay (pending myFind) into the API response; owner names unavailable notice (`offline.ownerNamesNeedNetwork`); hidden edit name/merge/admin delete with `offline.needsNetworkForEdits`; revision/merge history notices (`offline.revisionsOffline`, `offline.mergeHistoryOffline`); pending find badge; unsynced missing notice `offline.editionNotSaved` | Never fabricated: points from synced `edition.points` or derived locally |
| My collection | Local collection including pending outbox finds with "Waiting for network" badge; online screens merge pending finds into the API response; photo previews fail → placeholder; unsynced empty notice `offline.collectionNotSaved`; silent refresh | Photos only via authenticated `/api/photos` |
| Search | Fully local E5-S2 search; pending find counts as owned; Discovered by me uses synced discoverer only (known limitation); photos placeholder offline | Search runs against the local copy |
| Scan screen | Local EAN lookup first; known local hit opens local edition offline; offline/not-found EAN saved as pending scan ("Saved as pending scan"); OFF direct lookup needs network/cache; manual entry works offline | Nothing lost when offline |
| Create brand/flavour/edition/EAN flow | Offline hint before steps; existing offline queueing of CREATE_BRAND/FLAVOUR/EDITION/ATTACH_EAN; create-with-photo queues the composite CREATE_EDITION_FIND with photo blobs (its local flavourId reference is reconciled to the server id on flush), atomically on flush; online success triggers sync | Queued with local ids, reconciled on flush |
| Add find with photo | Works offline for known editions; photo blobs kept in outbox CREATE_FIND; "Saved offline..." card stays visible until Close, no input/photo lost; pending overlap collection/edition; exactly-once flush with client mutation ID | Blobs survive retries/failures |
| Pending scans list / Add details / Delete / Create from details | Works offline (drafts and outbox batch queue; pending scans change event) | PendingScans store + serialized outbox batch |
| Pending scans Resolve | Needs network for sync/OFF lookup (error message keeps pending scan) | Sync + OFF require connectivity |
| Outbox screen | Lists, deletes, retries offline (sending waits for network); no timers | Retries happen on the next flush trigger |
| Sync / sync now | Works only online; offline shows offline phase and keeps data; coming online flushes outbox then delta sync; triggers force-retry items whose backoff time has not yet elapsed | SyncManager skips network work while offline |
| Global pending banner | Visible offline and online whenever pending items exist; count and navigation | Refreshed by outbox/pending-scans/catalogue-updated/online/offline/visibility events |
| Name edit brand/flavour/edition; Merge/undo; Merge history; Revision history; Admin delete/restore | Need network; controls hidden/replaced by notices before input (no client write) | Server-side mutations only |
| Photos | Previews/photos served only by authenticated `/api/photos` and never service-worker cached; synced photos show placeholder/fallback offline; pending find photo preview only in FindForm before closing; outbox keeps blobs for upload | Privacy + offline limits |
| Sign-in/invite/recovery/account settings/admin/push/feed/leaderboard/achievements | Need network except cached-user offline startup and local edition/search/catalogue/collection data; network-only screens show offline/error states (no offline mutation) | Server features need a connection |

### Pending scans (E2-S5)

Unknown or offline scans are saved as pending scans so nothing is lost when the phone cannot resolve an EAN.

**Storage.** Pending scans live in their own IndexedDB database (`scanister-pending-scans`, version 1, object store `pendingScans`, keyPath `ean`, implemented in `frontend/src/offline/PendingScans.ts`); when IndexedDB is unavailable a single memory-only fallback store is used for the whole page session (data is not persisted across reloads in that mode; only a console warning is shown). A record is `{ean, scannedAt, draft?, createdAt, updatedAt}`; the optional `draft` carries offline-entered details (`brandName?`, `flavourName?`, `editionName?`, and `find?` placeholders for placeText/placeCountry/clientFoundAt); drafts are sanitized/trimmed on write (only non-empty trimmed strings kept, empty draft omitted). Saving deduplicates by EAN — one record per EAN: the first `scannedAt`/`createdAt` is preserved, incoming non-empty draft fields are merged in (`find` merged), and `updatedAt` is refreshed. The list is sorted newest scan first (`scannedAt` desc, `ean` asc). All store operations are serialized per store instance, and the IDB `save`/`updateDraft` read+merge+put run in one readwrite transaction, so concurrent saves merge safely. A data epoch guards writes: when localStorage is readable/writable (IndexedDB mode) it is persisted under `scanister.pendingScansEpoch:<dbName>` and cross-tab clears share the persisted epoch; if localStorage is unavailable, each store instance uses its own in-memory epoch and cross-tab protection is absent. `clearPendingScans()` bumps the epoch first and then clears, and `save`/`updateDraft` capture the epoch before reading and skip stale writes (`save` throws "Pending scans were cleared"; `updateDraft` returns null) so a write that captured the epoch before a clear (in-flight/queued before clear) cannot resurrect records after a clear/logout/401/identity change (same pattern as the outbox data epoch); it does not stop writes initiated after a clear from stale UI. Pending scans persist across app reloads and restarts (IndexedDB mode), and are cleared on logout, 401/unauthenticated or an identity change together with the local catalogue data via `clearPendingScans()` (App `clearLocalCatalogueData`); when no cached user exists on authenticated startup, pending scans are also cleared.

**Saving from the scan flow.** `ScanScreen` checks the local catalogue copy first (`CatalogueStore.lookupEan`) before the existing resolve flow; a local hit shows the local result without any server or OFF lookup and best-effort deletes any stale pending record for that EAN (same for a resolve result of `local`/`off`). When there is no local hit and the resolve outcome is `offline` or `not-found`, the EAN is saved as a pending scan with its scanned time (best effort, deduplicated) and the panel shows "Saved as pending scan. You can resolve it later." plus a "Pending scans" button navigating to `/pending-scans`; the existing Try again / Enter manually / Search catalogue actions remain. Unmount/close invalidates in-flight lookups (request-id bump + abort), so late lookup results do not set state or start a new pending save after leaving/close (a save already started may still complete).

**Route and screen.** `/pending-scans` is an SPA route added to PageController and is an authenticated member route: the client renders it only after the loading/statusError/!user guards (an unauthenticated direct visit shows AuthScreen/Onboarding). It is reachable from the Me tab button "Pending scans" and from the ScanScreen saved panel. `PendingScansScreen` lists pending scans (EAN in bold, scanned date DD.MM.YYYY via the shared `formatDate`, optional draft summary) with a Back button top-left and loading, empty and error+retry states (Retry shows a loading state while relisting). Per item: **Add details** (inline form editing Brand, Flavour, Edition, Place (optional) and Country (optional), saved offline via `updatePendingScanDraft`; find placeholders are sanitized/trimmed and preserved or cleared; an empty draft is omitted), **Delete** with inline confirmation ("Delete this pending scan?" Confirm Delete / Cancel; friendly errors), and **Resolve**. Saving details also refreshes the shown candidate panel snapshot for that EAN, so "Create from my details" never uses a stale draft.

**Resolution flow.** Resolve runs sync first (`SyncManager.syncNow()` via an App prop — flushes the outbox and fetches the catalogue delta; best-effort, a sync failure does not block the local catalogue or OFF lookup), then a local catalogue lookup (`CatalogueStore.lookupEan`), then a direct OFF lookup (through the existing cached/rate-limited OFF path, skipping the server EAN lookup). Resolve never mutates the pending record. The candidate shown:

- **Local edition** → "Open edition" navigating to `/editions/{id}?addFind=1` (choose/add find).
- **Local flavour** → "Open flavour" (`/catalog/flavours/{id}`) and "Create edition" (`/create?ean=...`).
- **OFF product** → product name/brands (with a "From cache" hint when cached) and "Create edition" navigating to `/create` with ean/name/brands/source=`OPEN_FOOD_FACTS` prefilled; the user confirms and creates the edition and find in the existing flow — nothing is created silently.
- **Not found** → "Still not found…" and "Enter manually" navigating to `/create?ean=...`.
- **Offline/error/rate-limited** → friendly message (for a rate limit, the remaining seconds), the pending scan is kept and Resolve can be retried.

Candidate handling: opening an existing local edition/flavour deletes the pending scan best-effort, then navigates (a delete failure does not block navigation). Actions that lead to `/create` — "Create edition" from a local flavour or OFF product, "Enter manually", or creating when not found — keep the pending scan until the create flow attaches the EAN and clears it on success (best-effort clear online or queued offline; backing out loses nothing). Not-found/OFF create navigate with encoded query params as before. If a draft with brandName + flavourName exists and resolution is not local, a "Create from my details" action calls `consumePendingScanDraft`: the four mutations `CREATE_BRAND`/`CREATE_FLAVOUR`/`CREATE_EDITION`/`ATTACH_EAN` are written under one serialized outbox batch operation (`enqueueOutboxMutations`, consecutive sequences; already-written records are rolled back if a later put fails) using `local-` temporary ids (edition name falls back to "brand flavour"), then the pending scan is deleted — and if that delete fails the enqueued outbox items are rolled back so a retry cannot duplicate the chain (rollback is best-effort: if the rollback itself fails a duplicate chain is possible; an error message is shown) — and the screen navigates to `/outbox`; this is allowed without silent junk because the user already entered the offline details. The queued chain creates brand/flavour/edition/EAN only; saved Place/Country find placeholders are not carried into the outbox because creating a find requires a photo captured later (the user adds the find and optional place on the edition page). The `scanister:outbox-changed` event is dispatched only after the pending scan delete succeeds. Normal unknown scans never auto-create entries: the user confirms the candidate/creation in the existing create/edition flow. If OFF is unavailable while resolving, an error message is shown and the pending scan is kept. Re-scanning the same EAN offline or as unknown stays deduplicated to one record.

### Sync triggers

Sync happens on:

- App open (authenticated start; the sync manager starts with the user and stops on logout/unmount)
- Coming back online (window `online` event)
- App becoming visible (document `visibilitychange` to visible)
- After mutation (optimistic update, then sync via `notifyMutation()`)
- Manual sync button ("Sync now" in the sync status card; labelled "Retry sync" in the error state)
- Outbox change (`scanister:outbox-changed` window event, dispatched on enqueue even while offline — UI refresh only; SyncManager skips network work while the browser is offline and runs when online returns)

Every sync run flushes the outbox automatically before fetching the catalogue delta, so server-recorded changes from flushed mutations are pulled by the same run. SyncManager skips `flushOutbox` and the catalogue fetch while `navigator.onLine === false`, reporting phase "offline" and leaving outbox attempts/`nextRetryAt` untouched; it runs on the `online` event or the next trigger. A manual sync (`syncNow()`, e.g. the "Sync now"/"Retry sync" buttons) still attempts one run even when `navigator.onLine` is false, so a browser falsely reporting offline cannot permanently block recovery; automatic triggers (start/online/visibility/outbox-changed) keep skipping while offline. Every sync run calls `flushOutbox` with `force: true` and `dispatchEvent: false`, so retryable items whose `nextRetryAt` is in the future (e.g. queued while `navigator.onLine` lied online and the immediate flush failed with NETWORK_ERROR) are retried on the next lifecycle/user trigger instead of waiting for a later trigger after the backoff elapsed; `failed` items still need manual retry and there are no timers. The `dispatchEvent: false` flag suppresses the outbox-changed event that a normal flush dispatches after applying/replaying items: that event is handled by this very sync run, so suppressing it avoids a redundant second rerun. Manual flushes (e.g. OutboxScreen "Sync waiting items") and enqueue/retry/delete still dispatch the event as before. Per-item submit failures are handled inside the flush (summary reported) and do not prevent the catalogue sync; store errors map to a sync error; stopping aborts via AbortController.

The cursor is reused only when the stored meta `userId` matches the current user; otherwise a full snapshot is requested. Delta pages are followed automatically while `hasMore` is true, but exhausting the page budget while still `hasMore` reports "error" rather than "synced". The SyncManager validates that the response's `currentUser.id` matches the active user before applying it. A successful sync reports phase "synced" with the last synced date (from server time); a network failure reports "offline"; any other failure reports "error" while keeping the previous data and cursor. After a successful apply + "synced" state, SyncManager dispatches a window event `scanister:catalogue-updated` (exported as `CATALOGUE_UPDATED_EVENT`) so screens can refresh from the updated local catalogue; aborted/stale/error runs never dispatch it. The Search screen listens for this event and silently reloads its catalogue mapping (see [Search UI (E5-S2)](#search-ui-e5-s2)). Successful online catalogue/find mutations also dispatch the outbox-changed event via `notifyCatalogueMutation()` so mounted screens refresh their local copy and, when online, SyncManager runs a flush/sync from that event.

**No background sync or polling.** The app never polls the server in the background; all sync is triggered by user actions or lifecycle events. There are no `setInterval`/`setTimeout` timers, no WebSockets and no Background Sync API. While a sync is in flight, further triggers are deduplicated: one rerun flag ensures exactly one fresh run starts immediately after the current one settles, and `syncNow()` during an in-flight sync waits for that rerun to finish. On start, meta is loaded before the initial sync so stale meta cannot overwrite newer sync state. Stopping (logout/unmount) aborts in-flight syncs via AbortController, discards stale responses, and resets state to idle.

**Sync status UI.** A status card rendered under the header in the authenticated main-shell tabs (Catalogue/Feed/Me) shows the phase text (not synced / syncing / up to date / offline / error), "Last synced: DD.MM.YYYY" from server time, a storage warning when running memory-only, and the manual sync button (min height 44px, disabled while syncing). Subroutes such as `/editions/...`, `/catalog/...`, `/scan`, `/admin`, `/collection`, `/about`, `/device-check`, `/install-guide` and `/create` do not currently render the status card; the manual sync button is reachable from the home/main-shell tabs.

### Offline startup and cached user

After one successful sign-in, the app caches the last known user in localStorage (`scanister.lastUser`). This allows the app to start offline without logging out or crashing:

- **Offline startup:** if the startup status request fails due to network, the app starts offline with the cached user and shows an offline hint ("Offline — showing the last signed-in user. Server features need a connection."). Local screens render the saved catalogue/collection/edition data (local read adapters) instead of API error screens. No logout, no crash, no raw browser error (e.g. "Load failed" or "Failed to fetch").
- **Server still requires valid session cookie:** even with cached user shown offline, server requests return 401 when session cookie is invalid or missing; the app clears the cached user on a real 401/unauthorized event and redirects to login.
- **Cache cleared on logout, 401 and identity change:** the cached user is cleared from localStorage on sign out and on a real 401/unauthorized response (not on the offline cached-user NetworkError path). The app calls `clearAll()` — which clears all nine stores including `outbox` and `meta` and increments the data epoch — on logout, on 401/unauthorized, and when the auth status comes back unauthenticated; outbox writes from a stale session are ignored via the epoch guard (see Data epoch / session safety), so a slow flush cannot re-add the previous user's records or photos. When no cached user exists on authenticated startup, the app checks the stored catalogue meta: if its `userId` differs from the active user or is unknown/null, local catalogue/outbox and pending scans are cleared; same-user data with matching meta is kept.
- **Scan test page accessible offline:** the `/device-check/scan` test page is accessible via service worker shell when offline.

**Service worker caching rules.** The service worker (`public/service-worker.js`, built with a build-time precache manifest generated by `frontend/vite.config.ts` + `src/pwa/serviceWorkerPrecachePlugin.ts`) caches only static shell assets: the critical shell (`/`, `/index.html`, `/manifest.json`, `/offline.html`, icons), Vite entry JS/CSS and static chunks, plus optional scanner assets (the dynamic barcode-detector chunk and local zxing WASM). Cache name is `scanister-shell-<version>` where version is a hash of all precache URLs AND content hashes of fixed-URL public assets (`manifest.json`, `/offline.html`, icons, `/wasm/zxing_reader.wasm`), the source `index.html`, and the service worker template; activation deletes only older `scanister-shell-*` caches. Registration passes `{updateViaCache:'none'}` so the main worker bypasses HTTP cache during update checks. Requests to `/api`, `/photos`, `/health`, `/invite`, `/recover` (exact or subpath), non-GET, cross-origin and Range requests are never intercepted or cached; navigation requests use network-first with offline fallback (cached request → `/index.html` → `/offline.html`); same-origin GET assets use cache-first with a runtime cache for cacheable responses only (non-ok, redirected, non-basic/default types, `Cache-Control: no-store`/`private`/`no-cache`/`max-age=0`/`must-revalidate`, `Pragma: no-cache`, `Vary: *` responses are skipped). API/photo/private responses are never cached. If an optional asset fails to precache (e.g. storage quota), the worker logs a console warning, posts `{type:'PRECACHE_WARNING', url}` to window clients and skips that asset so installation still completes; critical failures fail installation, delete the newly created partial cache if it did not exist before, keep the old cache/active worker, and do not auto-skip waiting. The new worker installs and waits; `registerServiceWorker` sees the waiting worker and UpdateBanner applies SKIP_WAITING. Push/notificationclick handling is preserved.

### iPhone home screen separate storage warning

Safari and the home-screen app have separate storage (IndexedDB, service worker cache, cookies). Users must install the app first before scanning or accepting invites, otherwise data will not persist. The invite-to-install flow:

1. Install the app from Safari (Share → Add to Home Screen).
2. Open the installed app.
3. Copy the invite code from the email/message.
4. Accept the invite in the installed app.

Install instructions are shown during onboarding and in the in-app InstallGuide as written step-by-step instructions (no install screenshots). See [`docs/device-testing.md`](device-testing.md) for detailed testing steps.

**In-app browser guidance:** when an invite link is opened in a messenger in-app browser (WhatsApp, Instagram, Facebook, etc.), the app shows prominent guidance to open it in Safari first: "Open this link in Safari first" with instructions (tap menu/Share → Open in Safari, then add to Home Screen).

## Catalogue, search, wish list, compare

### Browse catalogue

Implemented in E1-S8 (`frontend/src/catalog/BrandList.tsx`, `FlavourList.tsx`, `FlavourPage.tsx`, `EditionList.tsx`). The Catalogue tab shows the brand list, and tapping down through brand → flavour → edition navigates with progress at every level.

- **Brand list (Catalogue tab):** loaded from `GET /api/catalog/brands`. Each brand row shows the brand name, a progress text "{owned} of {total}" where owned = `ownedEditionCount` (distinct editions of that brand the current user owns) and total = `editionCount` (unique editions across the brand's flavours), plus the flavour count. Tapping a brand opens `/catalog/brands/{id}`.
- **Brand detail (`/catalog/brands/{id}`, FlavourList):** shows the brand name with the aggregate brand progress ("{owned} of {total}" over all its flavours) and one row per flavour with that flavour's own progress (per-flavour `editionCount` / `ownedEditionCount`). Tapping a flavour opens `/catalog/flavours/{id}`.
- **Flavour detail (`/catalog/flavours/{id}`, FlavourPage):** shows brand name, flavour name and the flavour's progress, then the flavour's known editions via the existing edition list (E1-S6): photos first — grey placeholder cards are shown for editions without a title photo (undiscovered), while editions owned by someone else still show their title photo — owner count ("Owned by {count}") and source badge. Tapping an edition opens `/editions/{id}`; "Yours" opens `/editions/{id}?addFind=1` with the add-find form pre-opened. The per-edition `owned` flag hides the "Yours" button on editions the current user already owns — they open the edition page via the card, which shows "I have it".
- **Edition page:** tapping an edition opens `/editions/{id}` (E1-S7 edition detail page).
- **States:** each level has its own loading state, error state with retry button, and empty state (brand with no flavours, flavour with no editions). The flavour page's empty copy is neutral ("No editions yet for this flavour.") because adding happens from the create wizard/scan flow.
- **Freshness:** progress counts reflect the current user's owned editions and are refetched when a level is reopened, so they update after adding a find.

API fields: `GET /api/catalog/brands` includes `ownedEditionCount`; brand detail (`GET /api/catalog/brands/{id}`) includes `ownedEditionCount` and per-flavour `editionCount`/`ownedEditionCount`; flavour detail (`GET /api/catalog/flavours/{id}`) includes `ownedEditionCount` and a per-edition `owned` flag. Since E3-S3 the owned counts are cluster-aware: `ownedEditionCount` (brand list/detail, flavour detail) counts distinct canonical editions owned via any find on a non-deleted edition of the cluster; brand/flavour `editionCount` stays the count of active canonical editions; the flavour detail editions list contains active canonical editions only, with summary `ownerCount`/discoverer/title fields cluster-wide and `owned` true when the caller owns any edition of the cluster.

**Routes:** `/catalog`, `/catalog/brands/{id}`, and `/catalog/flavours/{id}` are client-side routes served the SPA index by `PageController` and auth-gated (like other app routes).

### Catalogue entries

Catalogue entries are brands, flavours, and editions. Each entry has:

- **Name:** stripped, non-empty, at most 120 Unicode code points, and must contain at least one letter or digit after normalization (e.g. "!!!" or only whitespace/punctuation is rejected with 400). Names are normalized for duplicate detection: Unicode NFD decomposition removes accents (e.g., "Crème" → "creme"), all non-letter/digit characters become spaces, whitespace collapses, and the result is lowercased and trimmed. The normalization keeps Unicode letters (Lu/Ll/Lt/Lm/Lo) and decimal digits (Nd) only; fraction characters like ½ and Roman numerals like Ⅳ are dropped. Exact normalized duplicates within the same parent (brand name globally, flavour name per brand, edition name per flavour) are rejected with 409; similar names (e.g., "Red Bull" vs "Red Bull Summer") are allowed.
- **Source:** `OURS` (default) or `OPEN_FOOD_FACTS`. Tracks whether the entry was created manually by a member or imported from Open Food Facts.
- **Attribution:** `created_by` stores the user ID of the member who created the entry.

### EANs

EANs map product barcodes to catalogue entries:

- **Format:** digits only, length 8, 12, or 13. Invalid format is rejected with 400.
- **Target:** exactly one of `flavourId` or `editionId` must be provided. If both or neither are given, the request is rejected with 400. The target must exist (404 if not).
- **Conflict handling:** if an EAN code already exists, the existing mapping is returned unchanged with `existing: true` in the response; no error is thrown. This allows clients to safely attempt creating an EAN without checking first. Existing conflicts on a merged edition target still return the existing canonical-resolved mapping — but only for visible (non-deleted) targets: since E3-S5, when the existing stored target (resolved canonical edition or flavour) is soft-deleted, `POST /api/eans` returns 404 `EAN_NOT_FOUND` instead of leaking a deleted summary; creating a new EAN whose flavour target is soft-deleted returns 404 `FLAVOUR_NOT_FOUND`.
- **Lookup:** `GET /api/eans/{code}` returns the EAN mapping with nested summaries of the target flavour and edition (if present), including brand name, flavour name, and normalized names. Unknown EANs return 404; since E3-S5 a soft-deleted stored target also returns 404 `EAN_NOT_FOUND` (the resolved canonical edition or the target flavour being deleted). Since E3-S3 a merged edition target resolves to its canonical edition in the top-level `editionId` and the nested `edition` summary; `POST /api/eans` with an edition target resolves a merged alias to the canonical edition and stores the canonical `edition_id` (a deleted target returns 404 `EDITION_NOT_FOUND`; existing-conflict behavior is unchanged for visible targets — see Conflict handling above).

### Edition page

See [Editions and finds → Edition page](#edition-page) for details.

### Search

One search field for brand, flavour, edition, EAN, place. Typo-tolerant, on-device/offline: a pure TypeScript engine (`frontend/src/search/SearchEngine.ts`, no fetch/DOM/store imports) runs against the local IndexedDB catalogue copy; there is no server search endpoint and none is planned.

**Fields searched:** brand name, flavour name, edition name, every EAN of the edition, and each place text/country. The score is the maximum over all these normalized fields; with a non-empty query an edition scoring 0 on every field is excluded. Raw queries are capped at `MAX_QUERY_LENGTH = 200` Unicode code points (`normalizeSearchQuery`).

**Normalization:** `normalizeSearchText` applies Unicode NFD, strips combining marks, lowercases, replaces every non-letter/non-digit character with a space, collapses whitespace and trims — so matching is case-, diacritics-, whitespace- and punctuation-insensitive while digits (EANs) are preserved.

**Scoring bands** (`scoreField`, strict hierarchy; `scoreFields` takes the max across normalized raw fields): exact match 1000 > prefix match 800–850 > token match 600–699 (every query token matches a value token exactly or by prefix, and each query token must match a DISTINCT value token — repeated query tokens cannot reuse one value token) > fuzzy: whole-field trigram similarity `300 + 150 × similarity` when similarity ≥0.3 (Dice coefficient over character trigrams; strings shorter than 3 characters use the whole string; non-identical strings score below 450), or edit distance `250 + 100 × (1 − distance / maxLen)` when normalized query length ≥4 and distance ≤ threshold (`editDistanceThreshold`: ≤3 chars → 0, 4–6 chars → 1, ≥7 chars → 2; Levenshtein is skipped when the length difference already exceeds the threshold), plus a token-level fuzzy fallback: each query token fuzzy-matches a distinct value token (same helper and thresholds per query token) and the matched token scores are averaged; the result still stays in the fuzzy band (<600). No match → score 0.

**Filters** (multi-select, combined with AND):

- I have it — owned
- I miss it — not owned
- Nobody has it yet — missing or negative `ownerCount` counts as 0 owners
- Rare (rarity ≥4) — local rarity ≥4
- Discovered by me — `discovererId === currentUserId`

`have` and `miss` use the edition's `owned` flag and work without a current user; `discoveredByMe` requires `currentUserId` (missing user makes it false and excludes every edition). Missing optional values use their documented defaults (`ownerCount` 0, `owned` false); only a genuine non-match (for example `have`, `discoveredByMe` or `rare`) excludes an edition. Missing `owned` counts as not owned (`owned` defaults to false), so `miss` includes such editions.

**Local rarity:** same formula as the server [RarityCalculator](#rarity-formula) computed offline from `ownerCount`/`activeMembers`: 0 when k=0 or M=0; 5 when M=1 and k=1; 1 when M=1 and k>1; otherwise `clamp(1..5, 1 + floor(4·(M−k)/(M−1)))`. For each edition the engine reads owner count k from `points.ownerCount`, then `ownerCount`, default 0, and active member count M from `points.activeMembers`, then `activeMembers`, then `options.activeMembers`, default 0; the rarity value is always recomputed locally with this formula (a synced `points.rarity` is not trusted directly).

**Sort:**

- Relevance (default when the query is non-empty): score desc, then name case-insensitive asc, then id asc
- Newest: first-find date (`discoveredAt`) falling back to `createdAt`, both desc with missing dates last
- Rarest: rarity desc, then `ownerCount` asc, then name asc, then id asc
- Name: brand, flavour, edition names case-insensitive asc, then id asc

An empty or punctuation-only query returns all filtered editions sorted newest (unless an explicit sort is given); no matches return `[]`. Exports: `searchEditions` (alias `searchCatalogue`), `localRarity`, `editionRarity`. Files: `frontend/src/search/SearchEngine.ts`, `normalization.ts`, `scoring.ts`.

**Caller contract (E5-S2):** the engine is pure over an in-memory `SearchEdition[]`; it never reads IndexedDB. The locally stored/synced edition (`StoredEdition`/`SyncEdition`) has no `points`, `activeMembers`, `discoveredAt` or `owned`, so the search UI adapter builds each `SearchEdition` before calling `searchEditions`: `owned` from the current user's findings/collection, `discoveredAt` from the earliest known discovery date (`myFinds`/places `foundAt`; see [Features → Search UI (E5-S2)](features.md#search-ui-e5-s2) for the exact adapter mapping), `activeMembers` from active sync users (`options.activeMembers`), and brand/flavour names from the store.

### Search UI (E5-S2)

The search screen is implemented in `frontend/src/search/SearchScreen.tsx` (prop `offline?: boolean`) with two child components: `frontend/src/search/FilterChips.tsx` and `frontend/src/search/SortControl.tsx`. All strings live in the `search` block of `frontend/src/i18n/en.ts`.

**Route and entry points:** authenticated member route `/search`, served on refresh/deep links by the SPA fallback added to `PageController`; gated client-side like the other member routes (an unauthenticated direct visit shows AuthScreen/Onboarding). Reachable by tapping the "Search catalogue" button at the top of the Catalogue tab (home) and from both scan fallback controls: the unknown-EAN "Search catalogue" button and the scan screen bottom "Search or browse catalogue" link, both navigating to `/search`. The back button on `/search` returns to `/catalog`.

**Adapter/store mapping:** `SearchScreen` loads the saved catalogue from `CatalogueStore` (`listEditions`, `listCollection`, `listUsers`, `getMeta`) and maps each stored edition to a `SearchEdition`: `owned` from collection finds, `discoveredAt` = earliest non-empty date among the owned find's `effectiveFoundAt` and the edition's place `foundAt` timestamps (ISO min), falling back to null so the engine falls back to `createdAt`, `activeMembers` = count of active sync users passed as `options.activeMembers`, `currentUserId` from meta, `ownerCount` from the edition, denormalized brand/flavour names, EANs, places and `titlePhotoId`. The mapped list is passed to the E5-S1 `searchEditions` engine.

**Debounce:** local results are debounced 200 ms (`SEARCH_DEBOUNCE_MS`) after input changes before the engine runs.

**Controls:** heading is an `<h1>` ("Search"); the input label "Search catalogue" is visible above the prominent input (placeholder "Search brand, flavour, edition, EAN or place"); the input has HTML `maxLength` 200 (the engine still caps queries to 200 Unicode code points). `FilterChips` renders multi-select toggle chips (role group, `aria-pressed`) for I have it / I miss it / Nobody has it yet / Rare / Discovered by me; the engine combines them with AND; active chips use the gold accent. `SortControl` is an accessible labelled select (`Sort by`) with options Best match (`best`, default — engine default: relevance for a non-empty query, newest for an empty query), Newest, Rarest and Name; sort combines with the filters.

**Result rows:** list with aria-label "Search results"; each row is a full-width tap target (min-h-11, ≥44px) opening `/editions/{encodeURIComponent(id)}`. The row has no overriding `aria-label`: it carries a visually hidden "Open edition" prefix plus the visible text, so screen readers hear "Open edition", brand · flavour, edition name, rarity/"No owners yet" and the "In my collection" badge. Each row shows a preview via `photoUrl(titlePhotoId, true)` or the grey can-outline placeholder (also used as fallback when the image fails to load), brand · flavour muted, edition name bold, rarity hint gold "★ Rarity {rarity}" (or muted "No owners yet" when rarity is 0), and a gold "In my collection" badge when owned. Gold accents are used sparingly. All matching rows render in place — no pagination in E5-S2, acceptable for the moderate friend-group catalogue target.

**States:** keyed loading state; error state with Retry; empty-catalogue message; no-results message ("No editions match your search. Try a different word or clear filters."); offline indicator "Offline — searching your saved catalogue." shown when the app is offline or the browser reports offline (the `offline` prop).

**Pending offline discovery limitation:** offline pending finds count as owned immediately via the collection overlay, but the `Discovered by me` filter uses the synced edition's `discovererId`, so an offline-created pending find matches that filter only after sync updates the discoverer (known limitation).

**Sync refresh:** `SearchScreen` listens for the window event `scanister:catalogue-updated` (`CATALOGUE_UPDATED_EVENT` from `frontend/src/offline/SyncManager.ts`, dispatched after a successful sync apply + "synced" state) and silently reloads the local catalogue mapping — no loading spinner — so results, owned badges and rarity refresh when the screen mounted before the initial sync completed.

**Tests:** SearchScreen loading/error retry/debounce/filters/sort/typo/empty/no results/offline indicator/result navigation/mapping rarity+owned/badge/photo fallback/sync-refresh on `scanister:catalogue-updated`; SyncManager dispatches `CATALOGUE_UPDATED_EVENT` after successful sync and not on error; FilterChips toggle/combine; SortControl change; App route/entry/back/unauth; ScanScreen fallback `/search`; `CatalogueStore` `listUsers`; `SpaPageControllerTest` `/search`.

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

Rarity is calculated per canonical edition cluster based on how many active members own it (`RarityCalculator`):

```
M = number of active members: users with role ADMIN or MEMBER, disabled_at IS NULL and deleted_at IS NULL.
    Members who are not disabled (inactive-not-disabled) still count in M.
k = number of distinct active owners of the canonical edition cluster: non-deleted editions resolving to an
    active canonical edition; disabled/deleted owners are excluded from k.

R(k, M):
  R = 0                                             if k = 0 or M = 0
  R = 5                                             if M = 1 and k = 1 (defensive; real data always has k <= M,
                                                      so an impossible M=1,k>1 is clamped to 1 by the formula below)
  R = clamp(1..5, 1 + floor(4 * (M - k) / (M - 1))) otherwise
```

**Examples:**

- M=3: k=1 → 5 (very rare), k=2 → 3, k=3 → 1.
- M=5: k=1..5 → 5, 4, 3, 2, 1.
- M=15: k=1 → 5, k=2–4 → 4, k=5–8 → 3, k=9–11 → 2, k=12–15 → 1.

A new member increases M and keeps or raises the rarity for existing owners; disabled/deleted members leave both M and k.

### Discoverer bonus

Fixed **10-point discoverer bonus** awarded to the first person who found an edition and uploaded a photo. It is stored on the find as `discovery_bonus` (0 or 10); no schema change was needed for E4-S1. The earliest effective find with a photo in the canonical cluster keeps 10 — "earliest" is ordered by `effective_found_at`, then `received_at`, then id, the same rule as E1-S7. A later-effective find, a rarity change or an undo never removes the bonus; however, a later-uploaded backdated find whose effective time is earlier than the current discoverer's takes over as discoverer under that earliest-effective rule and moves the stored 10 to the new earliest find. On merge only the earliest effective find in the canonical merged cluster keeps the +10 discovery bonus; other finds' bonuses are set to 0 while merged (no stored suspended value). On undo each restored cluster recomputes the +10 bonus for its earliest effective find with a photo from stored effective times, restoring the pre-merge cluster bonuses. If the account is deleted, the bonus stays in discovery history but no longer counts in the active ranking (ADR-014): disabled/deleted users are excluded from M/k/ranking and their stored bonuses do not count for active users; an edition's `discovererBonus` may still show the historical stored 10 with `activeBonus: false`.

### Score calculation

```
score = sum(current rarity over owned active canonical clusters) + active bonuses
```

- Rarity is summed over distinct active canonical clusters the user owns (a cluster counts once per user; a duplicate owner on both sides of a merged cluster is counted once; a find on a deleted alias is excluded). Unowned editions give no points and are not in the breakdown.
- Bonuses count only when stored `discovery_bonus` sits on an active user's find in an active canonical cluster, with at most one 10 bonus per owned cluster.
- Soft-deleted canonical clusters (and their finds/bonuses) contribute no rarity or bonus and are omitted from the breakdown while deleted; restoring brings back the same rarity and stored bonus unchanged (`discovery_bonus` is untouched by delete/restore).
- Entering an edition without owning it (wish list, known edition) gives no points.
- Score is recomputed on every read after mutations: find creation, merge, undo, edition delete/restore, user create/disable/enable/delete. No stored running totals, background jobs or caching.
- New members can raise rarity (by owning rare editions), never lower it for existing owners.

### Points endpoint

`GET /api/points/me` requires a session (401 `UNAUTHENTICATED` without) and responds with `Cache-Control: private, no-store`. Response keys:

- `score`, `rank`, `discoveries` (distinct active canonical clusters where the user owns the earliest effective find with a photo), `activeMembers` (M), `raritySum`, `bonusSum`.
- `breakdown`: array sorted by rarity desc, then editionName case-insensitive asc, then editionId asc. Each entry: `{editionId (canonical), editionName, brandId, brandName, flavourId, flavourName, rarity, owners, activeMembers, bonus}`.
- `rarityExplanation`: formula explanation string.

An active user with no finds gets score 0 and an empty breakdown but still a rank; inactive/unknown users get score 0, `rank` null and an empty breakdown.

### Ranking

Rank is sequential 1..n over active members ordered by points desc, then discoveries desc, then account created_at asc, then user id asc (same tie-break as the ranking list). Ranking excludes inactive/disabled/deleted users. Tie-break order:

1. Points descending
2. Discoveries descending (number of editions discovered)
3. Account created earliest
4. User id ascending

#### Group ranking endpoint

`GET /api/ranking` requires a session (401 `UNAUTHENTICATED` without) and responds with `Cache-Control: private, no-store`. The response is a plain JSON array ordered by rank ascending (no envelope). Each entry:

- `rank`: sequential position 1..n.
- `userId`, `displayName`, `role`: the member's identity.
- `user`: nested summary `{id, displayName, role}`.
- `points`: integer score, identical to the `score` from `/api/points/me`.
- `ownedCount`: integer count of distinct owned active canonical clusters (same as the size of the points breakdown).
- `discoveries`: integer count of active canonical clusters where the user owns the earliest effective find with a photo.
- `isCurrentUser`: boolean, true for the requesting user's entry only.

The group is a single shared list: all active members see the same ordered entries; only `isCurrentUser` differs per caller. Ordering and tie-break are as listed above. Ranking excludes disabled/deleted/former members immediately. A new member appears at the bottom with 0 points. The list is recomputed on every read using the same E4-S1 points engine (no stored rank table, caching, background jobs or polling); it reflects new member join, disable/enable/delete, find creation, merge/undo, and edition delete/restore immediately via read-time computation. An empty group (no active members, service-level) returns `[]`.

### Edition points DTO

Edition DTOs carry a nested `points` object `{rarity, ownerCount, activeMembers, discovererBonus, activeBonus}` on:

- `GET /api/catalog/editions/{id}`
- `GET /api/catalog/flavours/{id}` editions summaries
- `GET /api/sync/catalog` snapshot/delta edition DTOs

For canonical active editions the values are cluster-wide; merged aliases and deleted tombstones keep per-edition fallback values for the other fields and use the per-edition ownerCount formula for points. `discovererBonus` = stored `discovery_bonus` of the cluster discoverer find (10 if discovered else 0); `activeBonus` = true iff `discovererBonus > 0` and the discoverer find's user is active (not disabled/deleted). Existing top-level `ownerCount` fields are unchanged.

Only these three read/sync DTOs carry `points`: creation (`POST /api/catalog/editions`) and name-correction (`PATCH /api/catalog/editions/{id}`) responses remain basic edition summary DTOs without a `points` object.

### UI (E4-S3)

Implemented in E4-S3. The API client [`frontend/src/api/points.ts`](../frontend/src/api/points.ts) exposes the types `PointsBreakdownEdition`, `MyPoints`, `RankingUser` and `RankingEntry` and the functions `getMyPoints()` (`GET /api/points/me`) and `getRanking()` (`GET /api/ranking`). All strings live in the new top-level `points` i18n block in `frontend/src/i18n/en.ts`.

- **Points chip on the edition page (`PointsChip`, `frontend/src/points/PointsChip.tsx`):** rendered after the discoverer paragraph; renders nothing when the edition has no `points` object. Shows a pill with gold ★ and gold "Rarity {rarity}" when `ownerCount > 0` and `rarity > 0`, otherwise muted grey "No owners yet"; below the pill an explanation line "Owned by {owners} of {activeMembers} friends" (or "Owned by {owners} of 1 friend" when `activeMembers = 1`). When `discovererBonus > 0` it appends gold "+{points} discoverer bonus" while `activeBonus` is true, or muted "+{points} discoverer bonus (inactive)" for a historical but inactive bonus. The owner count appears only in the explanation; the existing Owners card is unchanged. Tap target ≥44px.
- **Points breakdown on the Me tab (`PointsBreakdown`, `frontend/src/points/PointsBreakdown.tsx`):** rendered directly under the signed-in name; self-fetches `getMyPoints()` with keyed loading ("Loading your points…"), error+retry (server ApiError message or generic "Could not load your points.") and empty states. Card title "Your points", a decorative ★ before the gold score ("{points} points"/"1 point"), rank line ("Rank #{rank} of {activeMembers} friends" or "Not ranked"), summary labels Rarity points (`raritySum`), Discoverer bonuses (`bonusSum`) and Discoveries, a "How rarity works" heading with the localized `points.rarityExplanation` i18n string (same formula text as the API `rarityExplanation`; all UI strings come from `en.ts`, while `/api/points/me` still returns `rarityExplanation` for clients), and an "Editions" list of full-row buttons (min-h-11) showing edition name, "brandName · flavourName", "Rarity {rarity} · Owned by {owners} of {activeMembers} friends" and "+{bonus} bonus" when `bonus > 0`; tapping a row navigates to `/editions/{editionId}`. Empty breakdown: "No points yet. Add a can to your collection to start earning points."
- **Leaderboard route (`/leaderboard`):** authenticated member route rendered with a back button ("← Back", returns to the Me tab: sets the tab to `me` and navigates to `/`, so deep-linked visits land on Me, not Catalogue) and `<Leaderboard />`; the SPA fallback `PageController` serves it on refresh/deep links, and an unauthenticated direct visit shows the auth screen (client guard). The Me tab has a secondary "Leaderboard" button navigating there. Tapping a breakdown edition row still navigates to the edition page (the existing edition-page Back returns to the catalogue).
- **Leaderboard (`Leaderboard`, `frontend/src/points/Leaderboard.tsx`):** self-fetches `getRanking()` with loading ("Loading leaderboard…"), error+retry ("Could not load the leaderboard." or ApiError message) and empty ("No active members yet.") states; heading "Leaderboard". Rows follow the order returned by `/api/ranking` (sequential ranks, ties in tie-break order): visible "#1" (aria-hidden) with screen-reader text "Rank 1" (sr-only), display name plus a gold "You" badge for the current user, stats "{owned} owned · {discoveries} discoveries", and a decorative ★ before the gold points ("{points} points"/"1 point"). The current user's row is highlighted with a gold accent border and `data-current-user="true"` (other rows false). No row navigation in E4-S3. Rows ≥44px; gold accents used sparingly.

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

- **ADMIN:** manage users, invites, recovery links, soft-delete/restore editions (E3-S5; edition-only scope).
- **MEMBER:** create/correct/merge (E3-S3)/undo merges (E3-S4), manage own collection.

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

**In-app `/about` page ("About & attribution"):** implemented in E1-S5 (`frontend/src/app/About.tsx`), reachable from the scan screen (attribution link) and the Me tab. It shows:

- The Open Database License (ODbL) attribution for product data from Open Food Facts, the free collaborative food products database, with a direct link to the ODbL 1.0 license page (external link, `rel="noopener noreferrer"`).
- The CC BY-SA attribution for product photos, with a statement that photos are loaded directly from Open Food Facts with attribution and are never stored on Scanister servers, and a direct link to the CC BY-SA 4.0 license page (external link, `rel="noopener noreferrer"`).
- A link to [openfoodfacts.org](https://world.openfoodfacts.org) (external link, `rel="noopener noreferrer"`).
- A statement that Scanister itself is free and open source software, licensed under the MIT License.

Scanister itself is MIT licensed; see [`LICENSE`](../LICENSE).
