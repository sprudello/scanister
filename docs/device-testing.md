# Device testing — iPhone checklist

This checklist is for testing Scanister on a real iPhone. It is used by early stories (e.g. E0-S10) and will be expanded with screenshots later. The goal is to verify that the PWA works correctly on iOS home screen, including camera scanning, passkeys, push notifications, and offline behavior.

---

## What to bring

- **iPhone** with Safari iOS 16.4+ (current iOS recommended).
- **HTTPS test URL** (e.g. `https://cans.example.com` or a tunnel like ngrok).
- **Invite link/code** from an admin account.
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
_____________________________________________________________________

### 2. Device check page

Open the device check page (e.g. `/settings/device-check` or similar) and verify:

- [ ] **Standalone:** reports "yes" (app is running in standalone mode, not Safari).
- [ ] **Camera permission:** granted or prompt shown.
- [ ] **BarcodeDetector:** reports "missing" (iOS Safari does not support native BarcodeDetector API; app uses ZXing WASM instead).
- [ ] **WASM scanner loaded:** reports "loaded from own origin" (ZXing WASM is served locally, not from CDN).
- [ ] **Torch control:** shown or hidden based on device support.
- [ ] **Passkey available:** reports "yes" (WebAuthn is supported).
- [ ] **Push subscription permission:** prompt shown after tap (not on first launch).
- [ ] **Test notification received:** send a test push from settings; verify it arrives in the installed app and not in Safari.

**Expected result:** All checks pass or show expected behavior (e.g. BarcodeDetector missing is expected on iOS).

**Notes:**  
_____________________________________________________________________

### 3. Scanner test

- [ ] **Scan a can EAN-13:** open scanner, scan a real can barcode; verify it detects the EAN and shows the correct product.
- [ ] **Manual EAN entry:** type an EAN manually; verify it looks up the product correctly.
- [ ] **Torch toggle:** if torch control is shown, toggle it on/off; verify it works.
- [ ] **Offline scanner:** turn on airplane mode (or make server unreachable), open scanner; verify it still loads and works (WASM and scanner assets are precached).

**Expected result:** Scanner works online and offline, manual entry works, torch toggles if supported.

**Notes:**  
_____________________________________________________________________

### 4. Push test

- [ ] **Enable test push in settings:** go to Settings → Notifications, enable a category (e.g. "Discoveries"), tap "Enable notifications", grant permission.
- [ ] **Lock phone:** lock the iPhone screen.
- [ ] **Receive test notification:** trigger an event (e.g. another user discovers an edition); verify you receive a push notification on the lock screen.
- [ ] **Tap opens app:** tap the notification; verify it opens the installed Scanister app and navigates to the relevant page.
- [ ] **Test denying permission:** disable notifications, re-enable, deny permission; verify the app handles denial gracefully (no crash, clear message).

**Expected result:** Push notifications arrive in the installed app only, tapping opens the app, permission denial is handled gracefully.

**Notes:**  
_____________________________________________________________________

### 5. Install/passkey recovery (optional)

- [ ] **Generate recovery link:** as admin, generate a recovery link for a test user.
- [ ] **Open recovery link:** open the recovery link in Safari or the installed app.
- [ ] **Register new passkey:** follow prompts to register a new passkey; verify old passkeys are revoked.
- [ ] **Login with new passkey:** sign out and sign back in with the new passkey.

**Expected result:** Recovery link works, old passkeys are revoked, new passkey can be used to login.

**Notes:**  
_____________________________________________________________________

### 6. Report form

Fill out the report form (or create a GitHub issue) with:

- **iOS version:** (e.g. iOS 17.2)
- **iPhone model:** (e.g. iPhone 14 Pro)
- **What worked:** (e.g. scanner works, passkey login works, push notifications arrive)
- **What failed:** (e.g. torch toggle does not work, offline scanner fails to load)
- **Screenshots:** attach screenshots of any errors or unexpected behavior.
- **Whether torch available:** yes/no
- **Whether push arrived:** yes/no
- **Whether offline scanner loaded:** yes/no

---

## Capturing install screenshots for docs/images/install/

Capture the following screenshots and save them in `docs/images/install/`:

1. **safari-add-to-home.png** — Safari share sheet showing "Add to Home Screen" option.
2. **invite-code-copy.png** — Invite code copy interface (from admin or invite email).
3. **passkey-registration.png** — Face ID/Touch ID passkey registration prompt.
4. **push-permission.png** — Push notification permission dialog in the installed app.

Use the iPhone's built-in screenshot feature (Side button + Volume Up, or Home button + Side button depending on model). Crop screenshots to remove status bar if desired, but keep enough context to show the UI clearly.

**Current status:** The files under `docs/images/install/` are **placeholders** (generated with Pillow showing "PLACEHOLDER" banners and replacement instructions). They must be replaced with real iPhone screenshots captured during device testing. See the checklist below for outstanding real-device verification tasks.

---

## E0-S10/E0-S11 real-device checks not yet executed

The following checks remain **OPEN** and have not been verified on a real iPhone:

- [ ] **Torch availability:** verify torch control appears/hides correctly based on device support (Device check → Check camera and torch).
- [ ] **Offline WASM loading:** turn on airplane mode, open scanner; verify it still loads and works (WASM and scanner assets are precached).
- [ ] **Face ID/Touch ID passkey:** register a new passkey using biometric authentication; verify it works for login.
- [ ] **Push notification delivery:** enable notifications in the installed app, lock phone, trigger an event; verify push arrives on lock screen and tapping opens the app.
- [ ] **Real screenshots capture:** replace all placeholder files under `docs/images/install/` with real iPhone screenshots as described above.

**Never claim these checks passed without actual device testing.** Report results in the report form (section 6) or create a GitHub issue with iOS version, iPhone model, and detailed observations.

---

## Friendly reminder

This checklist is for testing on a real device. If something fails, take notes and screenshots, then report the issue with as much detail as possible (iOS version, iPhone model, steps to reproduce, expected vs actual behavior). Thank you for helping test Scanister!
