#!/usr/bin/env node
'use strict'

/**
 * Offline E2E test for stories E2-S7, E11-S2 and E11-S3.
 * Tests the full offline flow: sign in, create edition/find, go offline, close/reopen app,
 * catalogue/collection visible, scan known/unknown cans with photos, back online,
 * items on server exactly once. Also covers creating an edition with a photo while
 * offline (edition+photo+find queued atomically and synced exactly once), and
 * creating a NEW brand + flavour + edition with a photo offline (a single composite
 * CREATE_EDITION_FIND queued, local IDs reconciled to server IDs, synced exactly once).
 * Also covers E11-S3: Standard editions created via the real UI with their discreet
 * display, the barcode question card (link online/offline, create special edition
 * offline with photo), and ATTACH_EAN outbox reconciliation of local edition IDs.
 *
 * Requires a fresh runtime-build server with an empty data dir on port 24752.
 */

const { chromium } = require('playwright-core')
const fs = require('fs')
const path = require('path')

const BASE_URL = process.env.BASE_URL || 'http://localhost:24752'
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || path.join(__dirname, 'screenshots')

// Ensure screenshot directory exists
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })

/**
 * Adds a virtual WebAuthn authenticator to the browser context.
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

/**
 * Generates a synthetic JPEG image via canvas.
 */
async function jpeg(page) {
  return await page.evaluate(async () => {
    const c = document.createElement('canvas')
    c.width = 400
    c.height = 400
    const x = c.getContext('2d')
    x.fillStyle = '#d4d4d8'
    x.fillRect(0, 0, 400, 400)
    x.fillStyle = '#dc2626'
    x.fillRect(120, 40, 160, 320)
    const b = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9))
    const u = new Uint8Array(await b.arrayBuffer())
    let s = ''
    for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i])
    return btoa(s)
  })
}

/**
 * Adds a find via the collection form.
 */
async function addFindViaForm(page, editionName, place) {
  await page.getByRole('button', { name: 'Add to my collection' }).click()
  await page.locator('input[type="file"]').waitFor()
  await page.locator('input[type="file"]').setInputFiles({
    name: 'can.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from(await jpeg(page), 'base64')
  })
  await page.getByAltText('Photo preview').waitFor({ timeout: 15000 })
  await page.getByRole('button', { name: 'Confirm', exact: true }).click()
  await page.getByLabel('Place (optional)').waitFor()
  if (place) await page.getByLabel('Place (optional)').fill(place)
  await page.getByRole('button', { name: 'Save find' }).click()
}

/**
 * Main test execution.
 */
async function runTests() {
  // Launch browser with fake camera
  const launchArgs = ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream']

  const browserOptions = {
    args: launchArgs,
    headless: true
  }

  if (process.env.CHROMIUM_PATH) {
    browserOptions.executablePath = process.env.CHROMIUM_PATH
  } else if (fs.existsSync('/usr/bin/chromium')) {
    browserOptions.executablePath = '/usr/bin/chromium'
  }

  const browser = await chromium.launch(browserOptions)

  try {
    // Create context with mobile viewport and camera permissions
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
      permissions: ['camera']
    })

    context.setDefaultTimeout(20000)
    const page = await context.newPage()
    page.on('pageerror', (e) => console.log('PAGEERROR', e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') console.log('CONSOLE_ERROR', m.text())
    })

    await addAuth(context, page)
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })

    // Freshness guard: the test creates the initial admin, so the server must be in setup mode.
    const authStatus = await page.evaluate(async () => {
      const r = await fetch('/api/auth/status', { credentials: 'include' })
      if (!r.ok) throw new Error('GET /api/auth/status failed: ' + r.status)
      return r.json()
    })
    if (authStatus.setupRequired !== true) {
      throw new Error(
        'Server is not fresh: expected setup mode (empty data dir). Use a scratch container with an empty data directory.'
      )
    }

    await page.getByLabel('Display name').waitFor({ timeout: 15000 })
    await page.getByLabel('Display name').fill('Alice')
    await page.getByRole('button', { name: 'Create admin account' }).click()
    await page.getByRole('button', { name: 'Me', exact: true }).waitFor()
    console.log('OK signed in')

    // Create an edition via the real UI (brand -> flavour -> edition) with unknown EAN context.
    await page.goto(BASE_URL + '/create?ean=4006381333931', { waitUntil: 'networkidle' })
    await page.getByLabel('Brand name').waitFor()
    await page.getByLabel('Brand name').fill('Red Bull')
    await page.getByRole('button', { name: 'Create brand' }).click()
    await page.getByLabel('Flavour name').waitFor()
    await page.getByLabel('Flavour name').fill('Original')
    await page.getByRole('button', { name: 'Create flavour' }).click()
    // E11-S3: first edition of a brand-new flavour is Standard (preselected, no name input).
    // Switch to Special so the Edition name field appears.
    await page.getByRole('radio', { name: 'Special edition' }).waitFor({ timeout: 20000 })
    await page.getByRole('radio', { name: 'Special edition' }).click()
    await page.getByLabel('Edition name').waitFor()
    await page.getByLabel('Edition name').fill('Original 250ml')
    await page.getByRole('button', { name: 'Create only' }).click()
    await page.getByRole('button', { name: 'Add to my collection' }).waitFor({ timeout: 20000 })
    const editionUrl = page.url()
    const editionId = decodeURIComponent(editionUrl.split('/editions/')[1].split('?')[0])
    console.log('OK created edition via UI', editionId)

    await addFindViaForm(page, 'Original 250ml', 'Zurich')
    await page.getByText('I have it').waitFor({ timeout: 20000 })
    console.log('OK created find via UI online')

    // Seed a second known edition (with EAN) online for offline scan.
    await page.evaluate(async () => {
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
    })

    // Trigger sync via reload and wait until local IndexedDB has both editions and the find.
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })

    await page.waitForFunction(
      async ({ id }) => {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('scanister-catalogue')
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        const tx = db.transaction(['editions', 'collection'], 'readonly')
        const getEd = (key) =>
          new Promise((res, rej) => {
            const r = tx.objectStore('editions').get(key)
            r.onsuccess = () => res(r.result)
            r.onerror = () => rej(r.error)
          })
        const found = await getEd(id)
        const allEd = await new Promise((res, rej) => {
          const r = tx.objectStore('editions').getAll()
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        const cc = allEd.some((e) => e.name === 'Classic 330ml')
        const finds = await new Promise((res, rej) => {
          const r = tx.objectStore('collection').getAll()
          r.onsuccess = () => res(r.result)
          r.onerror = () => rej(r.error)
        })
        db.close()
        return Boolean(found && cc && finds.some((f) => f.editionId === id))
      },
      { id: editionId },
      { timeout: 25000 }
    )
    console.log('OK local store synced edition + find + second edition')

    // Ensure SW controls page + cache before going offline.
    await page.waitForFunction(
      () => navigator.serviceWorker && navigator.serviceWorker.controller !== null,
      undefined,
      { timeout: 15000 }
    )
    await page.reload({ waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Open brand Red Bull' }).waitFor({ timeout: 20000 })

    // Offline create edition with photo (E11-S2): queues atomically and syncs exactly once.
    await page.goto(BASE_URL + '/create', { waitUntil: 'networkidle' })
    const brandButton = page.getByRole('button', { name: /Red Bull/ }).first()
    await brandButton.waitFor({ timeout: 20000 })
    await brandButton.click()
    const flavourButton = page.getByRole('button', { name: /Original/ }).first()
    await flavourButton.waitFor({ timeout: 20000 })
    await flavourButton.click()
    await page.getByRole('button', { name: 'Add new edition' }).waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: 'Add new edition' }).click()
    // E11-S3: Red Bull/Original has no Standard yet, so the type selector is shown with
    // Standard preselected; switch to Special to reveal the Edition name input.
    await page.getByRole('radio', { name: 'Special edition' }).waitFor({ timeout: 20000 })
    await page.getByRole('radio', { name: 'Special edition' }).click()
    await page.getByLabel('Edition name').fill('Offline Photo Edition')
    await page.locator('input[type="file"]').waitFor()
    await page.locator('input[type="file"]').setInputFiles({
      name: 'offline-create.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(await jpeg(page), 'base64')
    })
    await page.getByAltText('Photo preview').waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()
    await page.getByLabel('Place (optional)').fill('Basel')
    await page.getByLabel('Country (optional)').selectOption('CH')

    await context.setOffline(true)
    await page.getByRole('button', { name: 'Create and add to my collection' }).click()
    await page.getByText('Saved offline').waitFor({ timeout: 10000 })
    console.log('OK offline create with photo queued (edition+find)')

    await page.goto(BASE_URL + '/collection', { waitUntil: 'domcontentloaded' })
    await page.getByText('Offline Photo Edition').first().waitFor({ timeout: 15000 })
    await page.getByText('Waiting for network').first().waitFor({ timeout: 10000 })
    console.log('OK offline create pending overlay visible in collection')
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-create-pending.png') })

    // Back online: outbox flushes; verify the edition and find landed on the server exactly once.
    await context.setOffline(false)
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
    await page.getByText('Catalogue up to date').waitFor({ timeout: 20000 })

    // Wait until outbox store is empty (bounded condition, no fixed sleep).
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
      { timeout: 20000 }
    )

    const createCounts = await page.evaluate(async () => {
      const get = async (url) => {
        const r = await fetch(url, { credentials: 'include' })
        if (!r.ok) throw new Error(url + ' ' + r.status)
        return r.json()
      }
      const coll = await get('/api/collections/me')
      const allEditions = []
      const brands = await get('/api/catalog/brands')
      for (const b of brands) {
        const bd = await get('/api/catalog/brands/' + b.id)
        for (const f of bd.flavours) {
          const fd = await get('/api/catalog/flavours/' + f.id)
          for (const e of fd.editions) allEditions.push(e)
        }
      }
      const editions = allEditions.filter((e) => e.name === 'Offline Photo Edition')
      const items = coll.filter((c) => c.editionName === 'Offline Photo Edition')
      const item = items[0]
      return {
        editionCount: editions.length,
        findCount: items.length,
        placeText: item ? item.placeText : null,
        placeCountry: item ? item.placeCountry : null,
        hasPhoto: Boolean(item && item.photoId),
        isDiscoverer: Boolean(item && item.isDiscoverer)
      }
    })

    if (
      createCounts.editionCount !== 1 ||
      createCounts.findCount !== 1 ||
      createCounts.placeText !== 'Basel' ||
      createCounts.placeCountry !== 'CH' ||
      createCounts.hasPhoto !== true ||
      createCounts.isDiscoverer !== true
    ) {
      throw new Error('offline create with photo not synced exactly once: ' + JSON.stringify(createCounts))
    }
    console.log('OK offline create with photo synced exactly once', JSON.stringify(createCounts))

    // Return to home so the existing offline close/reopen block starts from the home route.
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })

    // Offline create of a NEW brand + flavour + edition with photo (E11-S2 composite):
    // queues a SINGLE CREATE_EDITION_FIND that reconciles local IDs and syncs atomically.
    await page.goto(BASE_URL + '/create', { waitUntil: 'networkidle' })
    await page.getByLabel('Brand name').waitFor()
    await context.setOffline(true)
    await page.getByLabel('Brand name').fill('Offline Brand')
    await page.getByRole('button', { name: 'Create brand' }).click()
    await page.getByLabel('Flavour name').waitFor()
    await page.getByLabel('Flavour name').fill('Offline Flavour')
    await page.getByRole('button', { name: 'Create flavour' }).click()
    // E11-S3: first edition of a brand-new flavour is Standard (preselected, no name input).
    await page.getByRole('radio', { name: 'Special edition' }).waitFor({ timeout: 20000 })
    await page.getByRole('radio', { name: 'Special edition' }).click()
    await page.getByLabel('Edition name').waitFor()
    await page.getByLabel('Edition name').fill('Offline Local Photo Edition')
    await page.locator('input[type="file"]').setInputFiles({
      name: 'offline-local.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(await jpeg(page), 'base64')
    })
    await page.getByAltText('Photo preview').waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()
    await page.getByLabel('Place (optional)').fill('Lugano')
    await page.getByLabel('Country (optional)').selectOption('CH')

    await page.getByRole('button', { name: 'Create and add to my collection' }).click()
    await page.getByText('Saved offline').waitFor({ timeout: 10000 })

    // The "Saved offline" text can also match a stale notice from an earlier step, so
    // confirm the composite mutation actually landed in the outbox (bounded condition).
    try {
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
          return all.some(
            (item) => item.type === 'CREATE_EDITION_FIND' && item.payload && item.payload.name === 'Offline Local Photo Edition'
          )
        },
        undefined,
        { timeout: 15000 }
      )
    } catch (e) {
      console.log(
        'OFFLINE_LOCAL_CREATE_BODY:',
        (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 1200)
      )
      const outboxDump = await page.evaluate(async () => {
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
        return JSON.stringify(all)
      })
      console.log('OFFLINE_LOCAL_CREATE_OUTBOX:', outboxDump)
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-create-local-fail.png') })
      throw e
    }
    console.log('OK offline new brand/flavour edition with photo queued')

    await page.goto(BASE_URL + '/collection', { waitUntil: 'domcontentloaded' })
    await page.getByText('Offline Local Photo Edition').first().waitFor({ timeout: 15000 })
    await page.getByText('Waiting for network').first().waitFor({ timeout: 10000 })
    console.log('OK offline new brand/flavour pending overlay visible in collection')
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-create-local-pending.png') })

    // Back online: the single composite CREATE_EDITION_FIND flushes; local IDs are
    // reconciled to server IDs and everything lands on the server exactly once.
    await context.setOffline(false)
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
    await page.getByText('Catalogue up to date').waitFor({ timeout: 20000 })

    // Wait until outbox store is empty (bounded condition, no fixed sleep).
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
      { timeout: 20000 }
    )

    const localCreateCounts = await page.evaluate(async () => {
      const get = async (url) => {
        const r = await fetch(url, { credentials: 'include' })
        if (!r.ok) throw new Error(url + ' ' + r.status)
        return r.json()
      }
      const brands = await get('/api/catalog/brands')
      const brandMatches = brands.filter((b) => b.name === 'Offline Brand')
      let flavourCount = 0
      let editionCount = 0
      for (const b of brandMatches) {
        const bd = await get('/api/catalog/brands/' + b.id)
        const flavourMatches = bd.flavours.filter((f) => f.name === 'Offline Flavour')
        flavourCount += flavourMatches.length
        for (const f of flavourMatches) {
          const fd = await get('/api/catalog/flavours/' + f.id)
          editionCount += fd.editions.filter((e) => e.name === 'Offline Local Photo Edition').length
        }
      }
      const coll = await get('/api/collections/me')
      const items = coll.filter((c) => c.editionName === 'Offline Local Photo Edition')
      const item = items[0]
      return {
        brandCount: brandMatches.length,
        flavourCount,
        editionCount,
        findCount: items.length,
        placeText: item ? item.placeText : null,
        placeCountry: item ? item.placeCountry : null,
        hasPhoto: Boolean(item && item.photoId),
        isDiscoverer: Boolean(item && item.isDiscoverer)
      }
    })

    if (
      localCreateCounts.brandCount !== 1 ||
      localCreateCounts.flavourCount !== 1 ||
      localCreateCounts.editionCount !== 1 ||
      localCreateCounts.findCount !== 1 ||
      localCreateCounts.placeText !== 'Lugano' ||
      localCreateCounts.placeCountry !== 'CH' ||
      localCreateCounts.hasPhoto !== true ||
      localCreateCounts.isDiscoverer !== true
    ) {
      throw new Error(
        'offline new brand/flavour edition+photo not synced exactly once: ' + JSON.stringify(localCreateCounts)
      )
    }
    console.log('OK offline new brand/flavour edition+photo+find synced exactly once', JSON.stringify(localCreateCounts))

    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })

    // Offline: close/reopen app (reload), catalogue + collection visible from phone.
    await context.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Open brand Red Bull' }).waitFor({ timeout: 15000 })
    const catText = await page.locator('body').innerText()
    if (catText.includes('Failed to load the catalogue')) throw new Error('catalogue still failed offline')
    console.log('OK offline reopen: catalogue visible')
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-catalogue.png') })

    await page.goto(BASE_URL + '/collection', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Open Original 250ml' }).waitFor({ timeout: 15000 })
    console.log('OK offline reopen: collection visible')
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-collection.png') })

    await page.goto(BASE_URL + '/editions/' + encodeURIComponent(editionId), { waitUntil: 'domcontentloaded' })
    await page.getByText('Original 250ml').first().waitFor({ timeout: 15000 })
    await page.getByText('I have it').first().waitFor()
    const edText = await page.locator('body').innerText()
    if (edText.includes('Failed to load the edition')) throw new Error('edition failed offline')
    if (!edText.includes('need a network connection')) throw new Error('offline edit notice missing')
    console.log('OK offline edition page visible with network-only edit notice')
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-edition.png') })

    // Scan known can offline: manual entry -> local lookup -> open edition -> add find with photo offline.
    await page.goto(BASE_URL + '/scan', { waitUntil: 'domcontentloaded' })
    await page.getByRole('tab', { name: 'Manual entry' }).click()
    await page.getByLabel('EAN code').fill('5449000000996')
    await page.getByRole('button', { name: 'Look up' }).click()
    await page.getByRole('button', { name: 'Open edition' }).waitFor({ timeout: 10000 })
    await page.getByRole('button', { name: 'Open edition' }).click()
    await page.getByRole('button', { name: 'Add to my collection' }).waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: 'Add to my collection' }).click()
    await page.locator('input[type="file"]').waitFor()
    await page.locator('input[type="file"]').setInputFiles({
      name: 'can2.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(await jpeg(page), 'base64')
    })
    await page.getByAltText('Photo preview').waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()
    await page.getByLabel('Place (optional)').fill('Bern')
    await page.getByRole('button', { name: 'Save find' }).click()

    try {
      await page.getByText('Saved offline').waitFor({ timeout: 8000 })
    } catch (e) {
      console.log('OFFLINE_FIND_BODY:', (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 1200))
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-find-fail.png') })
      throw e
    }
    console.log('OK offline known can find queued with photo')

    await page.getByText('waiting for network').first().waitFor({ timeout: 10000 })
    console.log('OK pending count visible')

    // Scan unknown can offline: saved as pending scan.
    await page.goto(BASE_URL + '/scan', { waitUntil: 'domcontentloaded' })
    await page.getByRole('tab', { name: 'Manual entry' }).click()
    await page.getByLabel('EAN code').fill('5901234123457')
    await page.getByRole('button', { name: 'Look up' }).click()
    await page.getByText('Saved as pending scan').waitFor({ timeout: 15000 })
    console.log('OK offline unknown can saved as pending scan')
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-pending-panel.png') })

    // Close/reopen while still offline: pending find/scan still visible with count.
    await page.goto(BASE_URL + '/', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Open brand Red Bull' }).waitFor({ timeout: 15000 })
    await page.getByText('waiting for network').first().waitFor()

    await page.goto(BASE_URL + '/collection', { waitUntil: 'domcontentloaded' })
    await page.getByRole('button', { name: 'Open Classic 330ml' }).waitFor({ timeout: 15000 })
    await page.getByText('Waiting for network').first().waitFor()
    console.log('OK offline reopen: pending collection item visible with waiting badge')
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'offline-pending-collection.png') })

    // Back online: outbox flushes; verify server has items exactly once; pending scan preserved.
    await context.setOffline(false)
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })

    // Wait until the sync status confirms the catalogue is up to date (bounded element wait).
    await page.getByText('Catalogue up to date').waitFor({ timeout: 20000 })

    // Wait until outbox store is empty (bounded condition, no fixed sleep).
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
      { timeout: 20000 }
    )

    const counts = await page.evaluate(async ({ id }) => {
      const get = async (url) => {
        const r = await fetch(url, { credentials: 'include' })
        if (!r.ok) throw new Error(url + ' ' + r.status)
        return r.json()
      }
      const coll = await get('/api/collections/me')
      const allEditions = []
      const brands = await get('/api/catalog/brands')
      for (const b of brands) {
        const bd = await get('/api/catalog/brands/' + b.id)
        for (const f of bd.flavours) {
          const fd = await get('/api/catalog/flavours/' + f.id)
          for (const e of fd.editions) allEditions.push(e)
        }
      }
      const created = allEditions.filter((e) => e.id === id).length
      const collected = coll.filter((c) => c.editionId === id).length
      const classic = coll.filter((c) => c.editionName === 'Classic 330ml').length
      return { created, collected, classic, total: coll.length }
    }, { id: editionId })

    console.log('SERVER_COUNTS', JSON.stringify(counts))
    if (counts.created !== 1 || counts.collected !== 1 || counts.classic !== 1) {
      throw new Error('duplicate or missing server item: ' + JSON.stringify(counts))
    }

    const pendingScans = await page.evaluate(async () => {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('scanister-pending-scans')
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      const tx = db.transaction('pendingScans', 'readonly')
      const all = await new Promise((res, rej) => {
        const r = tx.objectStore('pendingScans').getAll()
        r.onsuccess = () => res(r.result)
        r.onerror = () => rej(r.error)
      })
      db.close()
      return all.map((x) => x.ean)
    })

    if (!pendingScans.includes('5901234123457')) throw new Error('pending scan lost: ' + JSON.stringify(pendingScans))
    console.log('OK online: items on server exactly once; pending scan preserved')

    await page.goto(BASE_URL + '/collection', { waitUntil: 'networkidle' })
    await page.getByRole('button', { name: 'Open Classic 330ml' }).waitFor()
    await page.getByRole('button', { name: 'Open Original 250ml' }).waitFor()
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'online-collection-after-sync.png') })

    // -------------------------------------------------------------------------
    // E11-S3: Standard editions and the barcode question (real browser).
    // -------------------------------------------------------------------------

    // (a) Create a Standard edition via the real UI and verify its discreet display.
    await page.goto(BASE_URL + '/create', { waitUntil: 'networkidle' })
    const e11BrandButton = page.getByRole('button', { name: /Red Bull/ }).first()
    await e11BrandButton.waitFor({ timeout: 20000 })
    await e11BrandButton.click()
    const e11FlavourButton = page.getByRole('button', { name: /Original/ }).first()
    await e11FlavourButton.waitFor({ timeout: 20000 })
    await e11FlavourButton.click()
    await page.getByRole('button', { name: 'Add new edition' }).waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: 'Add new edition' }).click()

    // Standard is preselected with its hint; no Edition name input for Standard.
    const standardRadio = page.getByRole('radio', { name: 'Standard' })
    await standardRadio.waitFor({ timeout: 20000 })
    if (!(await standardRadio.isChecked())) {
      throw new Error('Standard edition type is not preselected')
    }
    await page.getByText('The default edition of this flavour.').waitFor({ timeout: 15000 })
    const nameInputCount = await page.getByLabel('Edition name').count()
    if (nameInputCount !== 0) {
      throw new Error('Edition name input must be hidden for Standard editions, found ' + nameInputCount)
    }

    await page.getByRole('button', { name: 'Create only' }).click()
    await page.waitForFunction(() => window.location.pathname.startsWith('/editions/'), undefined, {
      timeout: 20000
    })
    const standardId = decodeURIComponent(page.url().split('/editions/')[1].split('?')[0])
    console.log('OK created Standard edition via UI', standardId)

    // Standard editions show the flavour name with a discreet "Standard" badge.
    await page.getByRole('heading', { level: 1, name: 'Original' }).waitFor({ timeout: 20000 })
    await page.getByText('Standard', { exact: true }).first().waitFor({ timeout: 15000 })
    console.log('OK Standard edition shows flavour name with discreet badge')

    // Verify the server has a STANDARD edition of Red Bull/Original with this id.
    const standardCheck = await page.evaluate(async (id) => {
      const get = async (url) => {
        const r = await fetch(url, { credentials: 'include' })
        if (!r.ok) throw new Error(url + ' ' + r.status)
        return r.json()
      }
      const brands = await get('/api/catalog/brands')
      const brandMatches = brands.filter((b) => b.name === 'Red Bull')
      let found = null
      for (const b of brandMatches) {
        const bd = await get('/api/catalog/brands/' + b.id)
        for (const f of bd.flavours.filter((x) => x.name === 'Original')) {
          const fd = await get('/api/catalog/flavours/' + f.id)
          found = fd.editions.find((e) => e.id === id) || null
        }
      }
      return found ? { editionType: found.editionType, name: found.name } : null
    }, standardId)
    if (!standardCheck || standardCheck.editionType !== 'STANDARD') {
      throw new Error('Standard edition not on server as STANDARD: ' + JSON.stringify(standardCheck))
    }
    console.log('OK Standard edition verified on server', JSON.stringify(standardCheck))

    // (b) Online barcode question: link a scanned EAN to the existing Standard.
    await page.goto(BASE_URL + '/create?ean=4006381333932', { waitUntil: 'networkidle' })
    const e11BrandButton2 = page.getByRole('button', { name: /Red Bull/ }).first()
    await e11BrandButton2.waitFor({ timeout: 20000 })
    await e11BrandButton2.click()
    const e11FlavourButton2 = page.getByRole('button', { name: /Original/ }).first()
    await e11FlavourButton2.waitFor({ timeout: 20000 })
    await e11FlavourButton2.click()
    await page.getByText('Same can with another barcode?').waitFor({ timeout: 20000 })
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'e11s3-barcode-question.png') })
    await page.getByRole('button', { name: 'Link barcode to Original' }).click()
    await page.waitForFunction(
      (id) => window.location.pathname === '/editions/' + encodeURIComponent(id),
      standardId,
      { timeout: 20000 }
    )
    const linkCheck = await page.evaluate(async () => {
      const r = await fetch('/api/eans/4006381333932', { credentials: 'include' })
      if (!r.ok) throw new Error('GET /api/eans/4006381333932 ' + r.status)
      return r.json()
    })
    if (linkCheck.editionId !== standardId) {
      throw new Error(
        'linked EAN does not map to the Standard edition: ' + JSON.stringify(linkCheck.editionId)
      )
    }
    console.log('OK online barcode linked to Standard edition')

    // (c) Cold offline start with a barcode question: go offline FIRST, then navigate
    // to /create?ean=... so the shell is served by the service worker and the catalogue
    // comes from local IndexedDB. The barcode question still appears (local fallback),
    // linking queues ATTACH_EAN, and it syncs and maps on return.
    await context.setOffline(true)
    await page.goto(BASE_URL + '/create?ean=4006381333933', { waitUntil: 'domcontentloaded' })
    const e11BrandButton3 = page.getByRole('button', { name: /Red Bull/ }).first()
    await e11BrandButton3.waitFor({ timeout: 20000 })
    await e11BrandButton3.click()
    const e11FlavourButton3 = page.getByRole('button', { name: /Original/ }).first()
    await e11FlavourButton3.waitFor({ timeout: 20000 })
    await e11FlavourButton3.click()
    await page.getByText('Same can with another barcode?').waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: 'Link barcode to Original' }).click()

    // The cold offline link queues ATTACH_EAN targeting the Standard edition id.
    await page.waitForFunction(
      async (id) => {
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
        return all.some(
          (item) =>
            item.type === 'ATTACH_EAN' &&
            item.payload &&
            item.payload.code === '4006381333933' &&
            item.payload.editionId === id
        )
      },
      standardId,
      { timeout: 20000 }
    )
    console.log('OK offline barcode link queued ATTACH_EAN')

    await context.setOffline(false)
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
    await page.getByText('Catalogue up to date').waitFor({ timeout: 20000 })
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
      { timeout: 20000 }
    )
    const offlineLinkCheck = await page.evaluate(async (id) => {
      const r = await fetch('/api/eans/4006381333933', { credentials: 'include' })
      if (!r.ok) throw new Error('GET /api/eans/4006381333933 ' + r.status)
      const ean = await r.json()
      // Uniqueness: the EAN code is a single server-side mapping (unique per code),
      // so a correct resolution to exactly this edition proves there is no duplicate.
      return { editionId: ean.editionId, matchesStandard: ean.editionId === id }
    }, standardId)
    if (!offlineLinkCheck.matchesStandard) {
      throw new Error(
        'offline-linked EAN does not map to the Standard edition: ' + JSON.stringify(offlineLinkCheck)
      )
    }
    console.log('OK offline barcode link synced and mapped to Standard edition')

    // (d) Offline Special edition with photo created from the barcode question.
    await page.goto(BASE_URL + '/create?ean=4006381333934', { waitUntil: 'networkidle' })
    const e11BrandButton4 = page.getByRole('button', { name: /Red Bull/ }).first()
    await e11BrandButton4.waitFor({ timeout: 20000 })
    await e11BrandButton4.click()
    const e11FlavourButton4 = page.getByRole('button', { name: /Original/ }).first()
    await e11FlavourButton4.waitFor({ timeout: 20000 })
    await e11FlavourButton4.click()
    await page.getByText('Same can with another barcode?').waitFor({ timeout: 20000 })
    await page.getByRole('button', { name: 'Create special edition' }).click()
    await page.getByLabel('Edition name').waitFor({ timeout: 20000 })
    await page.getByLabel('Edition name').fill('Offline Barcode Special')
    await page.locator('input[type="file"]').waitFor()
    await page.locator('input[type="file"]').setInputFiles({
      name: 'e11s3-special.jpg',
      mimeType: 'image/jpeg',
      buffer: Buffer.from(await jpeg(page), 'base64')
    })
    await page.getByAltText('Photo preview').waitFor({ timeout: 15000 })
    await page.getByRole('button', { name: 'Confirm', exact: true }).click()

    await context.setOffline(true)
    await page.getByRole('button', { name: 'Create and add to my collection' }).click()
    await page.getByText('Saved offline').waitFor({ timeout: 10000 })

    // Both the composite CREATE_EDITION_FIND and the ATTACH_EAN (targeting the same
    // local edition id) must be queued before going back online.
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
        const createItem = all.find(
          (item) => item.type === 'CREATE_EDITION_FIND' && item.payload && item.payload.name === 'Offline Barcode Special'
        )
        if (!createItem || !createItem.payload || typeof createItem.payload.localId !== 'string') return false
        return all.some(
          (item) =>
            item.type === 'ATTACH_EAN' &&
            item.payload &&
            item.payload.code === '4006381333934' &&
            item.payload.editionId === createItem.payload.localId
        )
      },
      undefined,
      { timeout: 20000 }
    )
    console.log('OK offline barcode special edition with photo queued (CREATE_EDITION_FIND + ATTACH_EAN)')

    await context.setOffline(false)
    await page.goto(BASE_URL + '/', { waitUntil: 'networkidle' })
    await page.getByText('Catalogue up to date').waitFor({ timeout: 20000 })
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
      { timeout: 20000 }
    )

    const specialCheck = await page.evaluate(async (stdId) => {
      const get = async (url) => {
        const r = await fetch(url, { credentials: 'include' })
        if (!r.ok) throw new Error(url + ' ' + r.status)
        return r.json()
      }
      const brands = await get('/api/catalog/brands')
      const brandMatches = brands.filter((b) => b.name === 'Red Bull')
      let specialEditions = []
      let standardEditions = []
      for (const b of brandMatches) {
        const bd = await get('/api/catalog/brands/' + b.id)
        for (const f of bd.flavours.filter((x) => x.name === 'Original')) {
          const fd = await get('/api/catalog/flavours/' + f.id)
          specialEditions = specialEditions.concat(fd.editions.filter((e) => e.name === 'Offline Barcode Special'))
          standardEditions = standardEditions.concat(fd.editions.filter((e) => e.editionType === 'STANDARD'))
        }
      }
      const coll = await get('/api/collections/me')
      const items = coll.filter((c) => c.editionName === 'Offline Barcode Special')
      const r = await fetch('/api/eans/4006381333934', { credentials: 'include' })
      if (!r.ok) throw new Error('GET /api/eans/4006381333934 ' + r.status)
      const ean = await r.json()
      return {
        specialCount: specialEditions.length,
        specialType: specialEditions[0] ? specialEditions[0].editionType : null,
        specialId: specialEditions[0] ? specialEditions[0].id : null,
        findCount: items.length,
        hasPhoto: Boolean(items[0] && items[0].photoId),
        eanEditionId: ean.editionId,
        standardCount: standardEditions.length,
        standardType: standardEditions[0] ? standardEditions[0].editionType : null,
        standardMatches: standardEditions.some((e) => e.id === stdId)
      }
    }, standardId)

    if (
      specialCheck.specialCount !== 1 ||
      specialCheck.specialType !== 'SPECIAL' ||
      specialCheck.findCount !== 1 ||
      specialCheck.hasPhoto !== true ||
      specialCheck.eanEditionId !== specialCheck.specialId ||
      !specialCheck.standardMatches ||
      specialCheck.standardType !== 'STANDARD'
    ) {
      throw new Error('offline barcode special edition not synced/reconciled correctly: ' + JSON.stringify(specialCheck))
    }
    console.log('OK offline barcode special edition synced; EAN reconciled to server id', JSON.stringify(specialCheck))

    console.log('\n✓ All offline E2E tests passed!')
  } finally {
    await browser.close()
  }
}

// Run tests
runTests().catch((error) => {
  console.error('\nOFFLINE E2E FAILED:')
  console.error(error.message)
  console.error('\nStack trace:')
  console.error(error.stack)
  process.exit(1)
})
