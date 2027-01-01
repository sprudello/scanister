# Device testing — iPhone checklist

This checklist is for testing Scanister on a real iPhone. It is used by early stories (e.g. E0-S10). The goal is to verify that the PWA works correctly on iOS home screen, including camera scanning, passkeys, push notifications, and offline behavior.

---

## What to bring

- **iPhone** with Safari iOS 16.4+ (current iOS recommended).
- **HTTPS test URL** (e.g. `https://cans.example.com` or a tunnel like ngrok).
- **Invite link/code** from an admin or member account (any signed-in user can create invites in Settings → Account → Invite someone).
- **A few real cans** with EAN barcodes (test both successful scans and unknown EANs).

---

## Before you start

1. **Use the installed app, not Safari.** Safari and the home-screen app have separate storage (IndexedDB, service worker cache, cookies), so data will not persist if you scan in Safari.
2. **Install first:** open the invite link in Safari, follow install instructions (Share → Add to Home Screen), then open the installed Scanister app from your home screen.
3. **Accept invite in installed app:** copy the invite code from the email/message, open the installed app, and accept the invite there.

---

## Test steps

### 1. Install and first login

- [ ] Open invite link in Safari.
- [ ] Follow install instructions (Share → Add to Home Screen).
- [ ] Open installed Scanister app from home screen.
- [ ] Accept invite with code you copied.
- [ ] Create passkey (Face ID or Touch ID).
- [ ] Sign out and sign back in with passkey.

**Expected result:** App installs correctly, invite is accepted, passkey is created, login works.

**Notes:**

---

### 2. Device check page

Open the device check page: tap **Settings → Help → Device check**, or go directly to `/device-check` (also available at `/settings/device-check`). The page includes a **Live scanner test** card with an **Open live scanner test** button that opens `/device-check/scan`. Verify:

- [ ] **Standalone:** reports "yes" (app is running in standalone mode, not Safari).
- [ ] **Camera permission:** granted or prompt shown.
- [ ] **BarcodeDetector:** reports "missing" (iOS Safari does not support native BarcodeDetector API; app uses ZXing WASM instead).
- [ ] **WASM scanner loaded:** reports "loaded from own origin" (ZXing WASM is served locally, not from CDN).
- [ ] **Torch control:** shown or hidden based on device support. After the torch check completes (success or error), the camera stream is stopped and the camera indicator turns off.
- [ ] **Passkey available:** reports "yes" (WebAuthn is supported).
- [ ] **Push subscription permission:** prompt shown after tap (not on first launch).
- [ ] **Test notification received:** send a test push from settings; verify it arrives in the installed app and not in Safari.
- [ ] **Live scanner test card:** visible with "Open live scanner test" button; tapping it opens `/device-check/scan`.

**Expected result:** All checks pass or show expected behavior (e.g. BarcodeDetector missing is expected on iOS). Camera indicator turns off after torch check.

**Notes:**

---

### 3. Scanner test

The scanner is currently a clearly marked **TEST PAGE** (`TEST PAGE: Scanner test` badge) until the full scanner screen arrives in E1-S4. Open it from the central **Scan** tab/button (marked as test with a message that the full scanner screen arrives in E1-S4) or from Device check → **Live scanner test** card → **Open live scanner test**. Both routes `/device-check/scan` and `/settings/device-check/scan` serve the same page.

- [ ] **Test badge:** verify the page shows a clearly visible `TEST PAGE: Scanner test` badge, a description/hint, and a "Back to device check" button.
- [ ] **Live preview on first open:** full-screen camera preview shows a live picture immediately on first open (no black preview); last detected EAN is shown on the page. This was the black-preview bug: after the fix, the picture must appear without switching the app to background and back.
- [ ] **Scan a can EAN-13:** scan a real can barcode; verify it detects the EAN and shows the correct product.
- [ ] **Scan EAN-8 / UPC:** scan an EAN-8 or UPC barcode if available; verify detection works.
- [ ] **Manual EAN entry:** type an EAN manually; verify it looks up the product correctly.
- [ ] **Torch toggle:** if torch control is shown, toggle it on/off; verify it works and that the button reflects the real torch state (it reverts if applying the torch fails).
- [ ] **Debug panel values:** the test page shows a small debug panel with Video size, readyState, Paused, Track state, Open streams, Frames decoded, Last error, and Mode (`Installed app` or `Browser tab`). While the camera is live verify: video size is non-zero (e.g. 640×480), readyState is 4, Paused is no, Track state is live, Open streams is 1, Frames decoded increases, Last error shows none (`—`).
- [ ] **Camera-only notice:** the page always shows the exact notice `The camera is only used to read the barcode. Nothing is recorded.` (the app uses no recording APIs).
- [ ] **No-frame timeout + Try again:** if the camera starts but no video frames arrive within 3 seconds, the scanner stops the camera and shows a clear message ("The camera started but no video frames arrived...") with a `Try again` button; tap it and verify the camera restarts. (This normally does not trigger on a healthy device.)
- [ ] **One stream at a time:** while the scanner is live, Open streams stays 1; after stopping (Back or background) it drops to 0 — no leaked streams when reopening repeatedly.
- [ ] **Camera indicator off after leaving/background:** leave the scanner page (Back button) and switch the app to background; verify the camera tracks are stopped and the camera indicator turns off.
- [ ] **Background stop / return restart:** switch the app to background (camera stops, debug Open streams goes to 0), then return; verify the picture restarts automatically and detection works again without needing `Try again`.
- [ ] **Offline scan test page:** turn on airplane mode (or make server unreachable), reopen the installed app, open the Scan tab or Device check → live scanner test; verify the test page still loads (service worker shell) and the offline hint is shown.

**Expected result:** Scanner shows a live picture on first open, works online and offline, manual entry works, torch toggles if supported and reflects real state, camera indicator turns off after leaving/background, returning from background restarts the camera with a single stream, debug panel shows healthy values, camera-only notice always visible, offline scan test page accessible via service worker shell.

**Notes:**

---

### 4. Offline startup and cached user

After one successful sign-in, the app caches the last known user in localStorage (`scanister.lastUser`). This allows the app to start offline without logging out or crashing. Verify:

- [ ] **Sign in once:** complete a passkey login while online; verify the app works normally.
- [ ] **Airplane mode:** turn on airplane mode (or make server unreachable).
- [ ] **Reopen installed app:** close and reopen the installed app from home screen; verify it starts offline with the last signed-in user shown and an offline hint ("Offline — showing the last signed-in user. Server features need a connection."). No logout, no crash, no raw browser error (e.g. "Load failed" or "Failed to fetch").
- [ ] **Scan test page opens offline:** tap Scan tab or Device check → live scanner test; verify the test page loads via service worker shell and shows the offline hint.
- [ ] **Sign out clears cache:** turn off airplane mode, sign out; verify the cached user is cleared from localStorage.
- [ ] **Server still requires valid session cookie:** even with cached user shown offline, server requests (e.g. `/api/admin/users`) return 401 when session cookie is invalid or missing; the app clears the cached user on a real 401/unauthorized event and redirects to login.

**Expected result:** App starts offline with last signed-in user and offline hint, no logout/crash/raw error, scan test page accessible via service worker shell, sign out clears cache, server still rejects requests with 401 when session invalid.

**Notes:**

---

### 5. Push test

- [ ] **Enable test push in settings:** go to Settings → Notifications, enable a category (e.g. "Discoveries"), tap "Enable notifications", grant permission.
- [ ] **Lock phone:** lock the iPhone screen.
- [ ] **Receive test notification:** trigger an event (e.g. another user discovers an edition); verify you receive a push notification on the lock screen.
- [ ] **Tap opens app:** tap the notification; verify it opens the installed Scanister app and navigates to the relevant page.
- [ ] **Test denying permission:** disable notifications, re-enable, deny permission; verify the app handles denial gracefully (no crash, clear message).

**Expected result:** Push notifications arrive in the installed app only, tapping opens the app, permission denial is handled gracefully.

**Notes:**

---

### 6. Install/passkey recovery (optional)

- [ ] **Generate recovery link:** as admin, generate a recovery link for a test user.
- [ ] **Open recovery link:** open the recovery link in Safari or the installed app.
- [ ] **Register new passkey:** follow prompts to register a new passkey; verify old passkeys are revoked.
- [ ] **Login with new passkey:** sign out and sign back in with the new passkey.

**Expected result:** Recovery link works, old passkeys are revoked, new passkey can be used to login.

**Notes:**

---

### 7. Report form

Fill out the report form (or create a GitHub issue) with:

- **iOS version:** (e.g. iOS 17.2)
- **iPhone model:** (e.g. iPhone 14 Pro)
- **What worked:** (e.g. scanner works, passkey login works, push notifications arrive)
- **What failed:** (e.g. torch toggle does not work, offline scanner fails to load)
- **Screenshots:** attach screenshots of any errors or unexpected behavior.
- **Whether torch available:** yes/no
- **Whether push arrived:** yes/no
- **Whether offline scanner loaded:** yes/no

**Notes:**

---

### 8. Invite link in messenger in-app browser

When an invite link is opened in a messenger in-app browser (WhatsApp, Instagram, Facebook, etc.), the app shows guidance to open it in Safari first. Verify:

- [ ] **Open invite in WhatsApp/Instagram/Facebook/messenger:** tap the invite link from the message; verify the page loads in the in-app browser and shows prominent guidance: "Open this link in Safari first" with instructions (tap menu/Share → Open in Safari, then add to Home Screen).
- [ ] **Install guide written steps only:** verify the InstallGuide shows the written step-by-step instructions and no install screenshots/images.

**Expected result:** In-app browser shows clear guidance to open in Safari first; install guide shows written steps only (no images).

**Notes:**

---

---

### 9. Mobile, one-hand, accessibility and light-theme polish (E9-S2)

The automated headless-Chromium check (see "Automated browser verification
(E9-S2 polish)" below) is only a **route-load smoke test**: it visits each
route in the empty state, toggles the theme, and checks for console/page
errors. It does **not** verify interactions, touch feel, contrast in
practice, safe areas, reduced motion, or any populated content. Everything
below must be done by hand on a real iPhone; the items marked **real iPhone
only** cannot be verified automatically at all.

- [ ] **Me and Settings navigation:** open Me and check the home dashboard:
      profile card (opens Points), Latest cans row with See all, the four
      tiles (Achievements, Leaderboard, Wish list, Wrapped) and the single
      Settings row; then open Settings and check its groups and subpages —
      Account (Passkeys, Notifications), App (Appearance, Sync, Install
      guide, Install app when the prompt is available), Help (Device check,
      About & attribution), Administration (Admin, admin-only), Log out, and
      the separated red Delete account row. From Settings → App → Sync,
      check Sync now plus Waiting to sync and Pending scans. All controls
      stay reachable above the home indicator, and the bottom nav never
      covers content.
- [ ] **Wrapped:** open Wrapped from Me; swipe between cards, use prev/next and
      the progress dots; year selector switches years. **Real iPhone only:**
      swipe feel with a finger, January banner appearance, populated cards
      (the automated check only saw the empty state).
- [ ] **Feed:** open Feed; actor and edition links open the right screens;
      Refresh and Load more work; empty state shows when there are no events.
      **Real iPhone only:** all interactions with populated events (the
      automated check only visited the empty state).
- [ ] **Push settings:** open Settings → Account → Notifications; category switches toggle;
      enable/disable and test notification flow works. **Real iPhone only:**
      push delivery on the lock screen and the cooldown behaviour.
- [ ] **Leaderboard and Achievements:** rows open member collections; badges
      render earned/unearned/secret states. **Real iPhone only:** populated
      rows/badges (the automated check only saw empty states).
- [ ] **Delete account:** open Settings → Delete account; confirm button stays
      disabled until the display name matches exactly; **do not actually
      delete** during the polish check (use a throwaway account if testing
      deletion itself). **Real iPhone only:** the disabled-until-exact-match
      behaviour (the automated check only visited the route).
- [ ] **Light theme:** toggle the theme in the top bar; headings, links,
      errors and warning text stay readable on the light canvas/cards; toggle
      back to dark. **Real iPhone only:** readability in bright sunlight and
      link/error/warning readability in practice (the automated check only
      verified the `data-theme` attribute flips).
- [ ] **Reduced motion:** enable Reduce Motion in iOS Settings; spinners,
      theme fade and Wrapped card transitions are effectively instant.
      **Real iPhone only:** no automated check covers this.
- [ ] **Safe areas:** on a notched iPhone, no header, bottom panel or dialog
      (e.g. merge sheet) sits under the notch or home indicator.
      **Real iPhone only:** `env(safe-area-inset-*)` is 0 in the headless
      viewport, so this cannot be verified automatically.
- [ ] **44px targets:** every button, tab, switch, chip, dot and back arrow
      is easy to tap with one thumb; no accidental taps on neighbouring
      controls. **Real iPhone only:** tap feel cannot be verified
      automatically.
- [ ] **Input zoom:** focus every form field (search, find, create edition,
      name editor, delete-account confirmation); the page does not zoom in.
      **Real iPhone only:** iOS zoom behaviour is device-specific.
- [ ] **Keyboard focus (desktop/Safari):** tab through a screen; a visible
      focus outline appears on every control in both themes.
      **Real iPhone only:** keyboard navigation is not exercised by the
      automated check.

**Expected result:** all screens readable and tappable one-handed in both
themes, no content under safe areas, no input zoom, reduced motion honoured.

**Notes:**

---

## Remaining real-device checks not separately reported

The following items were not individually reported in the latest retest and remain optional checks. Never claim they passed without testing:

- [ ] **Torch toggle/state on test page:** if torch control is shown, toggle it on/off; verify it works and that the button reflects the actual torch state.
- [ ] **Background stop / return restart:** background the app while scanning (camera stops), return; verify the picture restarts automatically and detection works again.
- [ ] **Debug panel values:** verify the debug panel shows healthy values while live (non-zero video size, readyState 4, track live, Open streams 1, Frames decoded increasing, Last error none) and Open streams drops to 0 after stopping.
- [ ] **No-frame timeout + Try again:** if the no-frame message with `Try again` ever appears on a real device, report it (it should not appear on healthy hardware).
- [ ] **Camera-only notice and red camera indicator observation:** verify the exact notice `The camera is only used to read the barcode. Nothing is recorded.` is always shown; also note whether iOS shows a red camera indicator icon for the installed app (research was inconclusive — see Results below; do not assume it does or does not).
- [ ] **Offline WASM loading while scanning:** turn on airplane mode, open scanner; verify it still loads and works (WASM and scanner assets are precached).
- [ ] **Offline scanner with service worker active (installed PWA):** install/update the installed app so the service worker is active, then turn on airplane mode and open Scan from the installed app; verify the scanner (camera preview + local zxing WASM) loads from cache with no network and a barcode lookup works offline. After a service worker update, verify the old `scanister-shell-*` cache was replaced by the new versioned one. Manual check via devtools/WebKit remote inspection or on-device verification: the service worker cache should contain only shell/scanner chunk/WASM/icons/offline page entries and never `/api`, `/photos`, `/health`, `/invite` or `/recover` responses (automated service worker tests cover bypass, precache, cleanup and cache scoping; this item is a manual device check).
- [ ] **Push notification delivery:** enable notifications in the installed app, lock phone, trigger an event; verify push arrives on lock screen and tapping opens the app.
- [ ] **Camera indicator off after torch check/leaving scanner page:** verify camera tracks stop after torch check completes and when leaving the scanner page or backgrounding the app; camera indicator turns off.
- [ ] **Safari-first guidance in messenger in-app browser:** open invite link from WhatsApp/Instagram/Facebook/messenger; verify prominent "Open this link in Safari first" guidance shown (section 8 above).

**Never claim these checks passed without actual device testing.** Report results in the report form (section 7) or create a GitHub issue with iOS version, iPhone model, and detailed observations.

---

## Results

### Real-device retest after black-preview fix (E0-S10) — PASSED (2026-12-30)

Devices: iPhone (iOS 26) and Android.

- ✅ **First-open live preview:** the live camera preview shows immediately on first open of `/device-check/scan`; no black preview and no background switch needed.
- ✅ **EAN detection:** EAN codes are detected reliably in poor light.
- ✅ **Offline startup:** the installed app starts in airplane mode.
- ✅ **No external call on scan test page:** no external call is made on the scan test page, as intended.

Note: other checklist items (torch toggle, background return, debug values, timeout, camera notice, push delivery) were not separately reported in this retest.

### Real iPhone test (iPhone 15 Pro Max, iOS 26) — PASSED items

The following was tested on a real iPhone 15 Pro Max running iOS 26 with the installed PWA:

- ✅ **Install:** app installs correctly from Safari via Share → Add to Home Screen.
- ✅ **Invite flow:** invite accepted in installed app, passkey created and login works.
- ✅ **Passkey sign-in:** Face ID/Touch ID authentication works for login.
- ✅ **Push permission/setup:** push notification permission granted, subscription set up.
- ✅ **Camera permission:** camera access granted when scanner opened.
- ✅ **WASM loaded from own origin:** ZXing WASM served locally, not from CDN.
- ✅ **Torch detected:** torch control shown (device supports torch).

**Previously untested items after the test page fixes:** barcode scanning and torch toggle were not testable before the E0-S10/E0-S11 fixes added the `/device-check/scan` test page. Current status:

- ✅ **Barcode scanning:** EAN codes are detected reliably (see retest above).
- ⏳ **Torch toggle:** verify torch toggles on/off correctly using the new test page.
- ✅ **Offline startup behavior:** installed app starts in airplane mode (see retest above).
- ⏳ **Camera indicator off:** verify camera tracks stop after torch check and when leaving scanner page or backgrounding the app.
- ⏳ **Safari-first guidance in messenger in-app browser:** open invite link from WhatsApp/Instagram/Facebook/messenger; verify prominent "Open this link in Safari first" guidance shown (section 8 above).

### Automated browser verification (E9-S2 polish) — headless Chromium, not a real iPhone

Phone viewport (390×844, touch, iPhone user agent) against the production
build on a fresh server (`docker compose build app`, scratch container on
port 24752, script `/tmp/opencode/browser-e9/check.cjs` via the `e2e`
compose service). Screenshots in `/tmp/opencode/browser-e9/screenshots/`.

- ✅ Signed in as admin; Me dashboard and Settings groups/subpages verified.
- ✅ Wrapped route (empty state), Feed, Push settings, Leaderboard,
  Achievements, Delete account route (visited only, not deleted).
- ✅ Light-theme toggle sets `data-theme="light"` and back.
- ✅ No console or page errors on any visited route.

This is **not** a real iPhone test; the real-device items in section 9
marked "real iPhone only" remain open.

**Real iPhone only (never claim from automation):** push delivery/cooldown,
Wrapped swipe feel, year switching and January banner, Feed interactions with
populated events, Push category toggles, Leaderboard/Achievements populated
states, Delete-account confirm disabled-until-exact-match behaviour,
light-theme readability in practice and in bright sunlight, reduced motion,
safe areas (top and bottom), 44px touch-target feel, keyboard focus outlines,
offline flows with the real service worker, torch, camera indicator, input
zoom behaviour.

### Automated browser verification (headless Chromium and WebKit) — E0-S10/E0-S11

Automated tests were run in headless browsers (Chromium and WebKit via Playwright) at 390x844 phone viewport, serving the production build from the app container. These are **not real iPhone tests**; they verify behavior in a browser environment with virtual/fake authenticators and cameras.

**Chromium results (CDP virtual passkey + fake camera):**

- ✅ Admin setup completed.
- ✅ Central Scan opens test page with live `<video>` preview and TEST PAGE badge.
- ✅ Background/visibility hidden stops camera tracks.
- ✅ Device check headings shown; "Open live scanner test" button works.
- ✅ Torch check stops stream after checking.
- ✅ Service worker shell loaded.
- ✅ Offline reload restores last user Alice + offline hint without raw `Load failed` or error message.
- ✅ Me shows Alice (cached user restored).
- ✅ Offline central Scan opens scan test page with offline hint.
- ✅ Back online clears offline hint.
- ✅ Clearing session cookie gives `/api/admin/users` 401 and clears cached user → passkey login required.
- ✅ Offline logout clears cached user.
- ✅ WhatsApp in-app browser `/invite/...` shows Safari-first guidance and 0 `<img>` tags (no install images).

**WebKit results (Playwright WebKitGTK/WPE container with software ECDSA P-256 passkey authenticator shim, server-verified):**

- ✅ Admin setup/sign-in completed using a real software authenticator that produces real WebAuthn attestation/assertion verified by the backend.
- ✅ Service worker controls shell loaded.
- ✅ Offline reload restores cached user (WebKitAdmin) + offline hint.
- ✅ Me shows user (cached user restored).
- ✅ Offline central Scan opens scan test page with offline hint.
- ✅ Back online clears offline hint.
- ✅ Server returns 401 without valid session cookie.
- ✅ Cached user cleared on server 401.
- ✅ Passkey login works after cache cleared.

**Note:** Playwright WebKit has no CDP WebAuthn virtual authenticator; the test injected a software authenticator that produces real WebAuthn attestation/assertion verified by the backend. Screenshots from these automated tests are saved in `/tmp/opencode/e0s10s11-browser-shots/` (not committed to repo).

### Scanner black-preview fix verification (E0-S10) — automated, not a real device

**Reported symptom:** on iPhone iOS 26 (installed app and Safari) and Android, the scanner showed a black preview on first open of `/device-check/scan`; switching the app to background and back made the picture appear.

**Root cause (brief):** while the camera status was loading, the Scanner rendered a `LoadingState` overlay instead of the `<video>` element, so when `getUserMedia` resolved, `videoRef.current` was null and neither `srcObject` nor `play()` were ever called; after background→visible the effect reran with the video already mounted, which is why the picture appeared then. Fix: the `<video>` element is now always rendered from the first render (loading/error overlays on top), a single stable start function is used for first open, return from background, and "Try again", run-id generation cancels stale promises/timers, camera streams are video-only (`audio: false`) with one stream at a time, and no MediaRecorder/captureStream/getDisplayMedia APIs exist anywhere in the app or scanner libraries. If no video frame arrives within 3000 ms, the scanner stops the camera and shows a clear message with a `Try again` button; play() rejections are recorded as the debug "Last error" instead of being ignored.

**Automated real-Chromium fake-camera E2E test:** a new end-to-end test (`e2e/scanner-test-page.cjs`) runs real Chromium (Playwright) against the app container with a generated fake camera video showing EAN-13 `4006381333931` (640×480 Y4M, generated by `e2e/generate-ean13-video.cjs`). Run it with the app server reachable on port 24752:

```
docker compose --profile tools run --rm --name scratch-scanner-e2e e2e
```

Results after the fix (all passed):

- ✅ **First open:** live picture visible immediately (no background switch needed), `Detected code: 4006381333931`, camera-only notice shown, debug panel healthy (video size 640×480, readyState 4, Paused no, track live, Open streams 1, Frames decoded > 0, Last error `—`, Mode "Browser tab"). Screenshot: `e2e/screenshots/scanner-first-open.png`.
- ✅ **Reopen:** open → Back → open again; picture and code detection work again. Screenshot: `e2e/screenshots/scanner-reopen.png`.
- ✅ **Background/return without leak:** backgrounding (hidden) stops the camera (`video.srcObject` null, debug Open streams 0); returning restarts the picture and code detection with Open streams back to 1. Screenshots: `e2e/screenshots/scanner-background-return.png`.

Before the fix, the same test reproduced the bug in real Chromium: first open had videoWidth=0, readyState=0, paused=true, no srcObject (black preview); only after hidden→visible did the picture appear (640×480, readyState 4) and detection work.

**Caveats:**

- Headless Chromium with a fake camera is **not a real iPhone**; it verifies the fix in a browser environment only.
- **Red camera icon research was inconclusive:** no reliable source could confirm that iOS shows the red camera indicator for every installed web app using the camera (WebKit bug 252465 discusses the indicator with PWA camera failures; Apple docs describe the green camera indicator generally). The scan page therefore always shows the camera-only notice. Whether a red icon appears on a real iPhone was not independently confirmed and must not be claimed as resolved.
- **Real-device retest passed (2026-12-30):** the fix was re-tested on a real iPhone (iOS 26) and Android device; first-open preview, EAN detection in poor light, airplane-mode startup, and no external call on the scan test page all passed (see Results above). E0-S10/E0-S11 are done.

---

## Photo upload / sanitising (E12-S4) — needs manual test

Playwright WebKit on Linux is not a real iPhone and cannot decode HEIC, so the following must be checked manually on a real iPhone (iOS 17+ recommended). The automated `e2e-photo` service covers Chromium/WebKit sanitising, orientation and the HEIC message, but not these device-specific cases:

- [ ] **Camera photo upload:** take a photo with the camera in the find flow; the find succeeds and the stored photo displays correctly.
- [ ] **Library photo saved as HEIC (High Efficiency):** pick a HEIC photo from the library; it uploads successfully (Safari decodes HEIC natively / transcodes on file input) with no error.
- [ ] **Library photo saved as JPEG:** pick a JPEG photo from the library; the find succeeds.
- [ ] **Display P3 photo:** upload a photo with an embedded Display P3 ICC profile; colours look correct (converted to sRGB) and the find succeeds.
- [ ] **Portrait orientation:** upload a portrait photo taken in portrait; it is displayed upright (orientation applied once, not rotated twice).
- [ ] **No EXIF/GPS/ICC stored:** after uploading a photo with GPS/camera metadata, the stored photo (viewed in the app) shows no location or camera metadata — the server sanitises every upload (ADR-019).
- [ ] **Safari canvas EXIF block:** no error appears for Safari's own small APP1 EXIF block in canvas JPEGs (previously rejected with `PHOTO_METADATA_REJECTED`); the photo is accepted and sanitised.

## Friendly reminder

This checklist is for testing on a real device. If something fails, take notes and screenshots, then report the issue with as much detail as possible (iOS version, iPhone model, steps to reproduce, expected vs actual behavior). Thank you for helping test Scanister!
