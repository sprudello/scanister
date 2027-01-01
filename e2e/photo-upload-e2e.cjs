#!/usr/bin/env node
'use strict'

/**
 * Photo upload E2E test for story E12-S4 (package F3).
 *
 * Uploads real fixture photos through the real UI in Chromium and Playwright
 * WebKit at phone size (390x844), online and offline, and inspects the bytes
 * the server stored: JPEGs must be metadata-free (APP0 only, no EXIF/XMP/ICC)
 * and dimensions must reflect EXIF orientation applied exactly once (the
 * browser decodes with imageOrientation 'from-image' and re-encodes without
 * an orientation tag, so the server must not rotate again).
 *
 * Login happens once in Chromium with a virtual WebAuthn authenticator; the
 * session cookie is then reused in a Chromium phone context and a WebKit
 * phone context (WebKit has no CDP WebAuthn support).
 *
 * Requires a fresh runtime-build server with an empty data dir on port 24752.
 *
 * ExtraPhotoForm's success/queued text is transient: confirming notifies the
 * catalogue, KnownBarcodeScreen reloads and remounts the list, unmounting the
 * form before its text can be observed. Proof of an upload is therefore the
 * sync-mutation response (online), the IndexedDB outbox (offline) and the
 * stored bytes fetched from /api/photos, never the transient form text.
 */

const { chromium, webkit } = require('playwright-core')
const fs = require('fs')
const path = require('path')

const BASE_URL = process.env.BASE_URL || 'http://localhost:24752'
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || path.join(__dirname, 'screenshots')
const FIXTURES_DIR = path.join(__dirname, 'fixtures', 'photos')

const EAN = '5449000000996'
const EDITION_NAME = 'Classic 330ml'

const UNSUPPORTED_FORMAT_MESSAGE =
  "This photo format isn't supported on this device. Please take the photo with the camera or choose a JPG photo."
const DECODE_FAILED_MESSAGE = 'Could not read this image. Please choose another photo.'

/**
 * Fixture cases: expected stored (full) dimensions. `width`/`height` are the
 * Chromium expectations; `webkitWidth`/`webkitHeight` override where the
 * browser's createImageBitmap(imageOrientation: 'from-image') applies EXIF
 * orientation differently (measured directly in both engines: Chromium
 * rotates JPEG/PNG but not WebP; this WebKit build rotates JPEG but not
 * PNG eXIf). The server
 * only ever receives the browser's re-encoded JPEG, so stored dims follow
 * the browser decode exactly.
 */
const ONLINE_CASES = [
  { file: 'safari-canvas-exif.jpg', width: 800, height: 600 },
  { file: 'iphone-gps.jpg', width: 800, height: 600 },
  { file: 'iphone-displayp3.jpg', width: 400, height: 300 },
  { file: 'orient-6.jpg', width: 300, height: 400 },
  { file: 'png-metadata.png', width: 400, height: 300, webkitWidth: 300, webkitHeight: 400 },
  { file: 'webp-metadata.webp', width: 300, height: 400 },
  { file: 'no-metadata.jpg', width: 400, height: 300 }
]

function expectedDims(fixtureCase, browserLabel) {
  if (browserLabel === 'webkit' && typeof fixtureCase.webkitWidth === 'number') {
    return { width: fixtureCase.webkitWidth, height: fixtureCase.webkitHeight }
  }
  return { width: fixtureCase.width, height: fixtureCase.height }
}

const FORBIDDEN_BYTE_STRINGS = ['Exif\u0000\u0000', 'http://ns.adobe.com', 'Photoshop 3.0', 'ICC_PROFILE']

fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })

const pageErrors = []

function pass(label) {
  console.log('PASS ' + label)
}

function assert(condition, message) {
  if (!condition) {
    throw new Error('FAIL: ' + message)
  }
}

async function screenshot(page, name) {
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, name) })
}

/**
 * Adds a virtual WebAuthn authenticator to the browser context (Chromium only).
 */
async function addAuth(context, page) {
  const cdp = await context.newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true
    }
  })
}

function phoneContextOptions() {
  return {
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
    permissions: ['camera']
  }
}

function trackPage(page, label) {
  page.on('pageerror', (e) => {
    pageErrors.push(label + ': ' + e.message)
    console.log('PAGEERROR', label, e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('CONSOLE_ERROR', label, m.text())
  })
}

/**
 * Seeds one brand/flavour/edition plus an EAN via authenticated API calls.
 * Returns the edition id.
 */
async function seedEdition(page) {
  return await page.evaluate(async () => {
    const post = async (url, body) => {
      const r = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body)
      })
      if (!r.ok) throw new Error(url + ' ' + r.status + ' ' + (await r.text()))
      return r.json()
    }
    const b = await post('/api/catalog/brands', { name: 'Coca-Cola' })
    const f = await post('/api/catalog/flavours', { brandId: b.id, name: 'Classic' })
    const e = await post('/api/catalog/editions', { flavourId: f.id, name: 'Classic 330ml' })
    await post('/api/eans', { code: '5449000000996', editionId: e.id })
    return e.id
  })
}

async function getPhotoCount(page, editionId) {
  return await page.evaluate(async (id) => {
    const r = await fetch('/api/catalog/editions/' + encodeURIComponent(id), {
      credentials: 'include'
    })
    if (!r.ok) throw new Error('GET edition ' + r.status)
    const body = await r.json()
    if (typeof body.photoCount !== 'number') throw new Error('photoCount missing from edition detail')
    return body.photoCount
  }, editionId)
}

async function waitPhotoCount(page, editionId, expected, timeout) {
  await page.waitForFunction(
    async ({ id, expectedCount }) => {
      const r = await fetch('/api/catalog/editions/' + encodeURIComponent(id), {
        credentials: 'include'
      })
      if (!r.ok) return false
      const body = await r.json()
      return body.photoCount === expectedCount
    },
    { id: editionId, expectedCount: expected },
    { timeout: timeout || 30000 }
  )
}

/** Fetches a stored photo (full or preview) as a Buffer via the authenticated page. */
async function fetchPhotoBytes(page, photoId, preview) {
  const base64 = await page.evaluate(
    async ({ id, isPreview }) => {
      const r = await fetch('/api/photos/' + encodeURIComponent(id) + (isPreview ? '/preview' : ''), {
        credentials: 'include'
      })
      if (!r.ok) throw new Error('GET /api/photos/' + id + ' ' + r.status)
      const bytes = new Uint8Array(await r.arrayBuffer())
      let binary = ''
      const chunk = 0x8000
      for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk))
      }
      return btoa(binary)
    },
    { id: photoId, isPreview: preview }
  )
  return Buffer.from(base64, 'base64')
}

/**
 * Walks JPEG markers before SOS and returns the first SOF dimensions plus the
 * list of APPn/COM markers seen. Throws on malformed structure.
 */
function parseJpeg(buf, label) {
  assert(buf.length >= 4, label + ': JPEG too short (' + buf.length + ' bytes)')
  assert(buf[0] === 0xff && buf[1] === 0xd8, label + ': JPEG does not start with FF D8')
  assert(
    buf[buf.length - 2] === 0xff && buf[buf.length - 1] === 0xd9,
    label + ': JPEG does not end with FF D9'
  )
  const sofMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf])
  let i = 2
  let sof = null
  const appMarkers = []
  let sawSos = false
  while (i + 1 < buf.length) {
    assert(buf[i] === 0xff, label + ': expected marker prefix at offset ' + i)
    while (i < buf.length && buf[i] === 0xff) i += 1 // skip fill bytes
    assert(i < buf.length, label + ': truncated marker')
    const marker = buf[i]
    i += 1
    if (marker === 0xd8) continue // SOI
    if (marker === 0xd9) break // EOI
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue // standalone
    assert(i + 1 < buf.length, label + ': truncated segment length')
    const length = buf.readUInt16BE(i)
    assert(length >= 2, label + ': invalid segment length ' + length)
    if (marker === 0xda) {
      sawSos = true
      break
    }
    if (marker >= 0xe0 && marker <= 0xef) appMarkers.push(marker)
    if (marker === 0xfe) appMarkers.push(marker)
    if (sofMarkers.has(marker) && !sof) {
      assert(i + 5 < buf.length, label + ': truncated SOF segment')
      sof = { height: buf.readUInt16BE(i + 3), width: buf.readUInt16BE(i + 5) }
    }
    i += length
  }
  assert(sawSos, label + ': no SOS marker found')
  assert(sof !== null, label + ': no SOF marker found')
  return { width: sof.width, height: sof.height, appMarkers }
}

/** Expected preview dimensions: longest edge scaled to 200, never upscaled. */
function expectedPreviewDims(width, height) {
  const longest = Math.max(width, height)
  if (longest <= 200) return { width, height }
  const ratio = 200 / longest
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) }
}

/** Asserts a stored JPEG is metadata-free and has the expected dimensions. */
function assertSanitizedJpeg(buf, expectedWidth, expectedHeight, label) {
  const parsed = parseJpeg(buf, label)
  assert(
    parsed.width === expectedWidth && parsed.height === expectedHeight,
    label + ': stored dimensions ' + parsed.width + 'x' + parsed.height +
      ' != expected ' + expectedWidth + 'x' + expectedHeight
  )
  for (const marker of parsed.appMarkers) {
    assert(
      marker === 0xe0,
      label + ': forbidden JPEG marker 0x' + marker.toString(16).toUpperCase() +
        ' (only APP0/JFIF allowed before SOS)'
    )
  }
  for (const needle of FORBIDDEN_BYTE_STRINGS) {
    assert(!buf.includes(Buffer.from(needle, 'latin1')), label + ': forbidden byte string present: ' + JSON.stringify(needle))
  }
  return parsed
}

/** Fetches full + preview for a photo id and asserts both are sanitized. */
async function assertStoredPhoto(page, photoId, expectedWidth, expectedHeight, label) {
  const full = await fetchPhotoBytes(page, photoId, false)
  assertSanitizedJpeg(full, expectedWidth, expectedHeight, label + ' full')
  const preview = await fetchPhotoBytes(page, photoId, true)
  const expectedPreview = expectedPreviewDims(expectedWidth, expectedHeight)
  assertSanitizedJpeg(preview, expectedPreview.width, expectedPreview.height, label + ' preview')
  assert(
    Math.max(expectedPreview.width, expectedPreview.height) <= 200,
    label + ': preview longest edge exceeds 200px'
  )
  assert(
    expectedPreview.width < expectedWidth || expectedPreview.height < expectedHeight,
    label + ': preview is not smaller than full'
  )
}

/**
 * Opens the ExtraPhotoForm for the (already owned) edition via the known
 * barcode choice screen: /scan manual entry -> tile -> "Add another photo".
 */
async function openExtraPhotoForm(page, waitUntil) {
  await page.goto(BASE_URL + '/scan', { waitUntil: waitUntil || 'networkidle' })
  await page.getByRole('tab', { name: 'Manual entry' }).click()
  await page.getByLabel('EAN code').fill(EAN)
  await page.getByRole('button', { name: 'Look up' }).click()
  await page.getByText('Which one do you have?').waitFor({ timeout: 20000 })
  await page
    .getByRole('button', { name: new RegExp(EDITION_NAME.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '.*in my collection') })
    .first()
    .click()
  await page.getByRole('button', { name: 'Add another photo' }).waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Add another photo' }).click()
  await page.locator('input[type="file"]').waitFor({ timeout: 20000 })
}

/** Uploads one fixture through ExtraPhotoForm online; returns the new photo id. */
async function uploadExtraPhotoOnline(page, browserLabel, fixtureCase) {
  await openExtraPhotoForm(page)
  const responsePromise = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().includes('/api/sync/mutations'),
    { timeout: 30000 }
  )
  await page.locator('input[type="file"]').setInputFiles(path.join(FIXTURES_DIR, fixtureCase.file))
  await page.getByAltText('Photo preview').waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  const response = await responsePromise
  assert(response.ok(), browserLabel + ' ' + fixtureCase.file + ': sync mutation HTTP ' + response.status())
  const body = await response.json()
  assert(body.type === 'ADD_EDITION_PHOTO', browserLabel + ' ' + fixtureCase.file + ': unexpected mutation type ' + body.type)
  assert(body.result && typeof body.result.id === 'string', browserLabel + ' ' + fixtureCase.file + ': no result.id in mutation response')
  // No wait on the form's success text or the tile: confirming notifies the
  // catalogue, KnownBarcodeScreen reloads and remounts the list, and the
  // form comes back idle instead of showing its transient success state.
  // Proof is the mutation response above plus the stored bytes below; the
  // next case navigates to /scan fresh.
  await screenshot(page, 'photo-' + browserLabel + '-' + fixtureCase.file.replace(/\.[^.]+$/, '') + '.png')
  pass(browserLabel + ' online extra photo accepted: ' + fixtureCase.file + ' -> ' + body.result.id)
  const dims = expectedDims(fixtureCase, browserLabel)
  await assertStoredPhoto(page, body.result.id, dims.width, dims.height, browserLabel + ' ' + fixtureCase.file)
  pass(browserLabel + ' stored bytes sanitized, ' + dims.width + 'x' + dims.height + ': ' + fixtureCase.file)
  return body.result.id
}

/** First photo via the edition page "Add to my collection" FindForm. */
async function uploadFirstFind(page, browserLabel, fixtureCase, editionId) {
  await page.goto(BASE_URL + '/editions/' + encodeURIComponent(editionId), { waitUntil: 'networkidle' })
  await page.getByRole('heading', { level: 1, name: EDITION_NAME }).waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Add to my collection' }).click()
  await page.locator('input[type="file"]').waitFor({ timeout: 20000 })
  await page.locator('input[type="file"]').setInputFiles(path.join(FIXTURES_DIR, fixtureCase.file))
  await page.getByAltText('Photo preview').waitFor({ timeout: 20000 })
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.getByLabel('Place (optional)').waitFor({ timeout: 20000 })
  const responsePromise = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().includes('/api/photos'),
    { timeout: 30000 }
  )
  await page.getByRole('button', { name: 'Save find' }).click()
  const response = await responsePromise
  assert(response.ok(), browserLabel + ' first find: POST /api/photos HTTP ' + response.status())
  const body = await response.json()
  assert(typeof body.id === 'string', browserLabel + ' first find: no photo id in upload response')
  await page.getByText('I have it').waitFor({ timeout: 20000 })
  await screenshot(page, 'photo-' + browserLabel + '-first-find.png')
  pass(browserLabel + ' first find via Add to my collection: ' + fixtureCase.file + ' -> ' + body.id)
  await assertStoredPhoto(page, body.id, fixtureCase.width, fixtureCase.height, browserLabel + ' first find ' + fixtureCase.file)
  pass(browserLabel + ' first find stored bytes sanitized, ' + fixtureCase.width + 'x' + fixtureCase.height + ': ' + fixtureCase.file)
  return body.id
}

/**
 * Uploads a fixture that must fail client-side with a friendly message only,
 * and asserts no server photo was created.
 */
async function expectFriendlyError(page, browserLabel, file, allowedMessages, editionId) {
  const before = await getPhotoCount(page, editionId)
  await openExtraPhotoForm(page)
  await page.locator('input[type="file"]').setInputFiles(path.join(FIXTURES_DIR, file))
  await page.waitForFunction(
    (messages) => messages.some((m) => document.body.innerText.includes(m)),
    allowedMessages,
    { timeout: 20000 }
  )
  const text = await page.locator('body').innerText()
  const shown = allowedMessages.find((m) => text.includes(m))
  assert(shown !== undefined, browserLabel + ' ' + file + ': no friendly photoCapture message shown')
  assert(
    !/Exif|ICC_PROFILE|createImageBitmap|PHOTO_|ns\.adobe|Photoshop/i.test(text),
    browserLabel + ' ' + file + ': technical/metadata text leaked into UI'
  )
  await page.getByRole('button', { name: 'Retry' }).waitFor({ timeout: 10000 })
  await screenshot(page, 'photo-' + browserLabel + '-' + file.replace(/\.[^.]+$/, '') + '-error.png')
  pass(browserLabel + ' friendly error for ' + file + ': "' + shown + '" with Retry button')
  const after = await getPhotoCount(page, editionId)
  assert(after === before, browserLabel + ' ' + file + ': server photo count changed ' + before + ' -> ' + after)
  pass(browserLabel + ' no server photo created for ' + file)
  // Dismiss the capture error so the next case starts clean.
  const cancel = page.getByRole('button', { name: 'Cancel' })
  if (await cancel.count()) {
    await cancel.first().click().catch(() => {})
  }
}

/** Reads the outbox store from IndexedDB in the page. */
async function readOutbox(page) {
  return await page.evaluate(async () => {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('scanister-catalogue')
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    const tx = db.transaction('outbox', 'readonly')
    const all = await new Promise((res, rej) => {
      const r = tx.objectStore('outbox').getAll()
      r.onsuccess = () => res(r.result)
      r.onerror = () => rej(r.error)
    })
    db.close()
    return all.map((item) => ({ type: item.type, status: item.status, error: item.error ?? null }))
  })
}

async function waitOutboxEmpty(page, timeout) {
  await page.waitForFunction(
    async () => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('scanister-catalogue')
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      const tx = db.transaction('outbox', 'readonly')
      const all = await new Promise((res, rej) => {
        const r = tx.objectStore('outbox').getAll()
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      db.close()
      return all.length === 0
    },
    undefined,
    { timeout: timeout || 30000 }
  )
}

/**
 * Offline extra-photo upload: queue via ExtraPhotoForm, verify the outbox
 * holds an ADD_EDITION_PHOTO, go back online and verify exactly one new
 * sanitized photo on the server.
 */
async function offlineExtraPhoto(context, page, browserLabel, editionId) {
  // The sync status text only renders on /settings/sync (the home shell no
  // longer shows a global sync bar); waiting for it there proves the initial
  // sync finished before going offline.
  await page.goto(BASE_URL + '/settings/sync', { waitUntil: 'networkidle' })
  await page.getByText('Catalogue up to date', { exact: true }).waitFor({ timeout: 20000 })
  const before = await getPhotoCount(page, editionId)
  await context.setOffline(true)
  try {
    await openExtraPhotoForm(page, 'domcontentloaded')
    await page.locator('input[type="file"]').setInputFiles(path.join(FIXTURES_DIR, 'safari-canvas-exif.jpg'))
    await page.getByAltText('Photo preview').waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()
    // No wait on the form's queued text: it is transient (catalogue reload
    // remounts the list). Queueing proof is the outbox check below.
    await page.waitForFunction(
      async () => {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('scanister-catalogue')
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        const tx = db.transaction('outbox', 'readonly')
        const all = await new Promise((res, rej) => {
          const r = tx.objectStore('outbox').getAll()
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        db.close()
        return all.some((item) => item.type === 'ADD_EDITION_PHOTO')
      },
      undefined,
      { timeout: 20000 }
    )
    await screenshot(page, 'photo-' + browserLabel + '-offline-queued.png')
    const queued = await readOutbox(page)
    assert(queued.length >= 1, browserLabel + ' offline: outbox is empty after queueing')
    pass(browserLabel + ' offline extra photo queued in outbox: ' + JSON.stringify(queued))
  } catch (err) {
    if (err && /setOffline|offline/i.test(String(err.message))) {
      throw new Error(browserLabel + ' offline handling failed: ' + err.message)
    }
    throw err
  }

  const responsePromise = page.waitForResponse(
    (r) => r.request().method() === 'POST' && r.url().includes('/api/sync/mutations'),
    { timeout: 40000 }
  )
  await context.setOffline(false)
  await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: 'Me', exact: true }).waitFor({ timeout: 20000 })
  // The mutation response, empty outbox and photo count below prove the flush.
  const response = await responsePromise
  assert(response.ok(), browserLabel + ' offline flush: sync mutation HTTP ' + response.status())
  const body = await response.json()
  assert(body.type === 'ADD_EDITION_PHOTO', browserLabel + ' offline flush: unexpected mutation type ' + body.type)
  assert(body.result && typeof body.result.id === 'string', browserLabel + ' offline flush: no result.id')
  await waitOutboxEmpty(page)
  await waitPhotoCount(page, editionId, before + 1)
  pass(browserLabel + ' offline extra photo synced exactly once: ' + body.result.id)
  await assertStoredPhoto(page, body.result.id, 800, 600, browserLabel + ' offline safari-canvas-exif.jpg')
  pass(browserLabel + ' offline stored bytes sanitized, 800x600')
}

/**
 * Legacy failed outbox item auto-retry (Chromium only): seed a schema v2
 * IndexedDB with a failed ADD_EDITION_PHOTO (PHOTO_METADATA_REJECTED) on a
 * non-app page of the same origin (/offline.html), then load the app so the
 * v3 migration resets it to pending and the sync flushes it exactly once.
 */
async function legacyOutboxRetry(chromiumBrowser, cookies, editionId) {
  const context = await chromiumBrowser.newContext(phoneContextOptions())
  context.setDefaultTimeout(20000)
  const page = await context.newPage()
  trackPage(page, 'chromium-legacy')
  // Diagnostics for this step only: every console message and response, so a
  // failure shows whether the app really loaded and what the outbox holds.
  const legacyConsole = []
  const legacyResponses = []
  page.on('console', (m) => legacyConsole.push(m.type() + ': ' + m.text()))
  page.on('response', (r) => {
    legacyResponses.push(r.request().method() + ' ' + r.url() + ' -> ' + r.status())
    if (legacyResponses.length > 200) legacyResponses.shift()
  })
  try {
    await context.addCookies(cookies)
    // /offline.html is a static HTML shell with no scripts at all: a normal
    // document in the app origin where no app JS runs, so the catalogue DB
    // is not opened at v3 before we seed it at v2. (/health is JSON and
    // renders in Chromium's built-in JSON viewer, which made the following
    // navigation unreliable.)
    await page.goto(BASE_URL + '/offline.html', { waitUntil: 'domcontentloaded' })
    const seedPageTitle = await page.title()
    assert(seedPageTitle === 'Scanister — Offline', 'legacy seed page is not offline.html: ' + seedPageTitle)
    // Baseline read here, not captured earlier: the WebKit context uploads
    // more photos before this step runs, so any earlier count is stale.
    const photoCountBefore = await getPhotoCount(page, editionId)
    pass('chromium legacy photo count baseline: ' + photoCountBefore)
    const fullBase64 = fs.readFileSync(path.join(FIXTURES_DIR, 'safari-canvas-exif.jpg')).toString('base64')
    const clientMutationId = await page.evaluate(
      async ({ editionId: targetEditionId, fullBase64: fullB64 }) => {
        const keyPaths = {
          brands: 'id',
          flavours: 'id',
          editions: 'id',
          eans: 'code',
          users: 'id',
          collection: 'editionId',
          wishlist: 'editionId',
          meta: 'key',
          outbox: 'clientMutationId'
        }
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('scanister-catalogue', 2)
          r.onupgradeneeded = () => {
            const db = r.result
            for (const [name, keyPath] of Object.entries(keyPaths)) {
              if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath })
            }
          }
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        const binary = atob(fullB64)
        const fullBytes = new Uint8Array(binary.length)
        for (let i = 0; i < binary.length; i++) fullBytes[i] = binary.charCodeAt(i)
        const fullBuffer = fullBytes.buffer
        // Small preview: downscale the fixture through a canvas (200x150).
        const bitmap = await createImageBitmap(new Blob([fullBuffer], { type: 'image/jpeg' }))
        const canvas = document.createElement('canvas')
        canvas.width = 200
        canvas.height = 150
        canvas.getContext('2d').drawImage(bitmap, 0, 0, 200, 150)
        bitmap.close()
        const previewBuffer = await new Promise((res, rej) => {
          canvas.toBlob(async (blob) => {
            if (!blob) return rej(new Error('preview toBlob failed'))
            res(await blob.arrayBuffer())
          }, 'image/jpeg', 0.8)
        })
        // The app wipes local data on first authenticated load when the
        // store meta does not belong to the current user (user-switch
        // protection), so seed a meta record for this user or the outbox
        // item below would be cleared before the migration runs.
        const authStatus = await (await fetch('/api/auth/status', { credentials: 'include' })).json()
        if (!authStatus.user || typeof authStatus.user.id !== 'string') {
          throw new Error('legacy seed: no authenticated user on seed page')
        }
        const mutationId = 'legacy-photo-retry-' + Date.now()
        const tx = db.transaction(['meta', 'outbox'], 'readwrite')
        tx.objectStore('meta').put({
          key: 'sync',
          cursor: null,
          serverTime: null,
          lastSyncedAt: null,
          userId: authStatus.user.id,
          schemaVersion: 2
        })
        tx.objectStore('outbox').put({
          clientMutationId: mutationId,
          type: 'ADD_EDITION_PHOTO',
          payload: { editionId: targetEditionId },
          name: 'Classic 330ml',
          status: 'failed',
          error: 'PHOTO_METADATA_REJECTED',
          attempts: 3,
          nextRetryAt: null,
          sequence: 1,
          createdAt: new Date().toISOString(),
          fullBlob: { __scanisterBlob: true, type: 'image/jpeg', data: fullBuffer },
          previewBlob: { __scanisterBlob: true, type: 'image/jpeg', data: previewBuffer }
        })
        await new Promise((res, rej) => {
          tx.oncomplete = () => res()
          tx.onerror = () => rej(tx.error)
        })
        db.close()
        return mutationId
      },
      { editionId, fullBase64 }
    )
    pass('chromium legacy v2 outbox seeded with failed PHOTO_METADATA_REJECTED ADD_EDITION_PHOTO')
    // Read the record back on the seed page before navigating away, so a
    // later disappearance is attributable to the app, not the seeding.
    const seededRecord = await page.evaluate(async (id) => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('scanister-catalogue')
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      const tx = db.transaction('outbox', 'readonly')
      const item = await new Promise((res, rej) => {
        const r = tx.objectStore('outbox').get(id)
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      db.close()
      return item ? { status: item.status, error: item.error ?? null, attempts: item.attempts } : null
    }, clientMutationId)
    assert(
      seededRecord !== null && seededRecord.status === 'failed' && seededRecord.error === 'PHOTO_METADATA_REJECTED',
      'chromium legacy: seeded record not readable on seed page: ' + JSON.stringify(seededRecord)
    )
    pass('chromium legacy seeded record verified on seed page: ' + JSON.stringify(seededRecord))

    async function legacyDiagnostics(label) {
      console.log('LEGACY_DIAG ' + label + ' url=' + page.url())
      try {
        const hasController = await page.evaluate(() =>
          Boolean(navigator.serviceWorker && navigator.serviceWorker.controller)
        )
        console.log('LEGACY_DIAG serviceWorker.controller=' + hasController)
      } catch (e) {
        console.log('LEGACY_DIAG serviceWorker check failed: ' + (e && e.message ? e.message : e))
      }
      try {
        const dump = await page.evaluate(async (id) => {
          const db = await new Promise((res, rej) => {
            const r = indexedDB.open('scanister-catalogue')
            r.onsuccess = () => res(r.result)
            r.onerror = () => rej(r.error)
          })
          const tx = db.transaction('outbox', 'readonly')
          const all = await new Promise((res, rej) => {
            const r = tx.objectStore('outbox').getAll()
            r.onsuccess = () => res(r.result)
            r.onerror = () => rej(r.error)
          })
          db.close()
          return {
            seeded: all
              .filter((item) => item.clientMutationId === id)
              .map((item) => ({ status: item.status, error: item.error ?? null, attempts: item.attempts })),
            all: all.map((item) => ({
              clientMutationId: item.clientMutationId,
              type: item.type,
              status: item.status,
              error: item.error ?? null,
              attempts: item.attempts
            }))
          }
        }, clientMutationId)
        console.log('LEGACY_DIAG outbox dump=' + JSON.stringify(dump))
      } catch (e) {
        console.log('LEGACY_DIAG outbox read failed: ' + (e && e.message ? e.message : e))
      }
      console.log('LEGACY_DIAG last responses=' + JSON.stringify(legacyResponses.slice(-10)))
      console.log('LEGACY_DIAG console=' + JSON.stringify(legacyConsole.slice(-20)))
    }

    const responsePromise = page.waitForResponse(
      (r) => r.request().method() === 'POST' && r.url().includes('/api/sync/mutations'),
      { timeout: 40000 }
    )
    const catalogPromise = page.waitForResponse(
      (r) => r.request().method() === 'GET' && r.url().includes('/api/sync/catalog'),
      { timeout: 20000 }
    )
    try {
      await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
      await page.getByRole('button', { name: 'Me', exact: true }).waitFor({ timeout: 20000 })
      // The 'Me' button alone is not enough proof the app booted: the
      // catalogue sync request must also have gone out.
      const catalogResponse = await catalogPromise
      assert(catalogResponse.ok(), 'chromium legacy retry: GET /api/sync/catalog HTTP ' + catalogResponse.status())
    } catch (err) {
      await legacyDiagnostics('app-load-failed')
      throw err
    }
    let response
    try {
      response = await responsePromise
    } catch (err) {
      await legacyDiagnostics('mutation-response-timeout')
      throw err
    }
    assert(response.ok(), 'chromium legacy retry: sync mutation HTTP ' + response.status())
    const body = await response.json()
    assert(body.type === 'ADD_EDITION_PHOTO', 'chromium legacy retry: unexpected mutation type ' + body.type)
    assert(body.result && typeof body.result.id === 'string', 'chromium legacy retry: no result.id')
    await waitOutboxEmpty(page)
    await waitPhotoCount(page, editionId, photoCountBefore + 1)
    pass('chromium legacy failed outbox item auto-retried exactly once: ' + body.result.id)
    await assertStoredPhoto(page, body.result.id, 800, 600, 'chromium legacy safari-canvas-exif.jpg')
    pass('chromium legacy stored bytes sanitized, 800x600')
  } finally {
    await context.close()
  }
}

async function runTests() {
  const browserOptions = { args: ['--no-sandbox'], headless: true }
  if (process.env.CHROMIUM_PATH) {
    browserOptions.executablePath = process.env.CHROMIUM_PATH
  } else if (fs.existsSync('/usr/bin/chromium')) {
    browserOptions.executablePath = '/usr/bin/chromium'
  }

  const chromiumBrowser = await chromium.launch(browserOptions)
  let webkitBrowser = null
  try {
    // --- Login once in Chromium with the virtual WebAuthn authenticator. ---
    const loginContext = await chromiumBrowser.newContext(phoneContextOptions())
    loginContext.setDefaultTimeout(20000)
    const loginPage = await loginContext.newPage()
    trackPage(loginPage, 'chromium-login')
    await addAuth(loginContext, loginPage)
    await loginPage.goto(BASE_URL + '/', { waitUntil: 'networkidle' })

    const authStatus = await loginPage.evaluate(async () => {
      const r = await fetch('/api/auth/status', { credentials: 'include' })
      if (!r.ok) throw new Error('GET /api/auth/status failed: ' + r.status)
      return r.json()
    })
    if (authStatus.setupRequired !== true) {
      throw new Error(
        'Server is not fresh: expected setup mode (empty data dir). Use a scratch container with an empty data directory.'
      )
    }
    await loginPage.getByLabel('Display name').waitFor({ timeout: 15000 })
    await loginPage.getByLabel('Display name').fill('Alice')
    await loginPage.getByRole('button', { name: 'Create admin account' }).click()
    await loginPage.getByRole('button', { name: 'Me', exact: true }).waitFor()
    pass('signed in as Alice (Chromium virtual WebAuthn)')

    const editionId = await seedEdition(loginPage)
    pass('seeded edition via API: ' + editionId)
    const cookies = await loginContext.cookies()
    await loginContext.close()

    // --- Chromium phone context (cookie reuse). ---
    const chromiumContext = await chromiumBrowser.newContext(phoneContextOptions())
    chromiumContext.setDefaultTimeout(20000)
    const chromiumPage = await chromiumContext.newPage()
    trackPage(chromiumPage, 'chromium')
    await chromiumContext.addCookies(cookies)
    await chromiumPage.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
    await chromiumPage.getByRole('button', { name: 'Me', exact: true }).waitFor({ timeout: 20000 })
    pass('chromium phone context authenticated via reused cookie')

    await uploadFirstFind(chromiumPage, 'chromium', ONLINE_CASES[0], editionId)
    for (const fixtureCase of ONLINE_CASES.slice(1)) {
      await uploadExtraPhotoOnline(chromiumPage, 'chromium', fixtureCase)
    }
    await expectFriendlyError(chromiumPage, 'chromium', 'heic.heic', [UNSUPPORTED_FORMAT_MESSAGE], editionId)
    await expectFriendlyError(
      chromiumPage,
      'chromium',
      'truncated-header.jpg',
      [DECODE_FAILED_MESSAGE, UNSUPPORTED_FORMAT_MESSAGE],
      editionId
    )
    await offlineExtraPhoto(chromiumContext, chromiumPage, 'chromium', editionId)
    await chromiumContext.close()

    // --- WebKit phone context (cookie reuse; no CDP WebAuthn). ---
    webkitBrowser = await webkit.launch({ headless: true })
    const webkitContext = await webkitBrowser.newContext(phoneContextOptions())
    webkitContext.setDefaultTimeout(20000)
    const webkitPage = await webkitContext.newPage()
    trackPage(webkitPage, 'webkit')
    await webkitContext.addCookies(cookies)
    await webkitPage.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
    await webkitPage.getByRole('button', { name: 'Me', exact: true }).waitFor({ timeout: 20000 })
    pass('webkit phone context authenticated via reused cookie')

    for (const fixtureCase of ONLINE_CASES) {
      await uploadExtraPhotoOnline(webkitPage, 'webkit', fixtureCase)
    }
    await expectFriendlyError(webkitPage, 'webkit', 'heic.heic', [UNSUPPORTED_FORMAT_MESSAGE], editionId)
    await expectFriendlyError(
      webkitPage,
      'webkit',
      'truncated-header.jpg',
      [DECODE_FAILED_MESSAGE, UNSUPPORTED_FORMAT_MESSAGE],
      editionId
    )
    await offlineExtraPhoto(webkitContext, webkitPage, 'webkit', editionId)
    await webkitContext.close()

    // --- Legacy failed outbox auto-retry (Chromium only). ---
    await legacyOutboxRetry(chromiumBrowser, cookies, editionId)

    assert(pageErrors.length === 0, 'page errors occurred: ' + pageErrors.join(' | '))
    console.log('PASS all photo upload E2E checks (chromium + webkit, online + offline)')
  } finally {
    if (webkitBrowser) await webkitBrowser.close()
    await chromiumBrowser.close()
  }
}

runTests().catch((err) => {
  console.error('FAIL photo-upload-e2e: ' + (err && err.message ? err.message : err))
  if (err && err.stack) console.error(err.stack)
  process.exit(1)
})