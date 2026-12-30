#!/usr/bin/env node
'use strict'

/**
 * E2E test for scanner test page with fake camera video.
 * Tests that the scanner properly shows preview and detects EAN-13 barcode 4006381333931.
 */

const { chromium } = require('playwright-core')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { generateEan13Video } = require('./generate-ean13-video.cjs')

const BASE_URL = process.env.BASE_URL || 'http://localhost:24752'
const SCREENSHOT_DIR = process.env.SCREENSHOT_DIR || path.join(os.tmpdir(), 'scanister-e2e-shots')

// Ensure screenshot directory exists
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true })

/**
 * Probes the video element and debug values from the page.
 */
async function probe(page) {
  return await page.evaluate(() => {
    const video = document.querySelector('video')
    if (!video) {
      return { hasVideo: false }
    }

    // Get debug values if present
    const debugFields = {}
    const debugContainer = document.querySelector('[data-testid="scanner-debug"]')
    if (debugContainer) {
      const fields = [
        'debug-video-size',
        'debug-ready-state',
        'debug-paused',
        'debug-track-state',
        'debug-open-streams',
        'debug-frames-decoded',
        'debug-last-error',
        'debug-mode'
      ]
      
      fields.forEach((fieldName) => {
        const el = debugContainer.querySelector(`[data-testid="${fieldName}"]`)
        if (el) {
          debugFields[fieldName] = el.textContent?.trim() || ''
        }
      })
    }

    // Sample video pixels via canvas
    let pixelData = null
    try {
      const canvas = document.createElement('canvas')
      canvas.width = 160
      canvas.height = 120
      const ctx = canvas.getContext('2d')
      
      if (video.readyState >= 2 && video.videoWidth > 0) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
        const data = imageData.data
        
        let brightPixels = 0
        let darkPixels = 0
        
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i]
          const g = data[i + 1]
          const b = data[i + 2]
          const luminance = 0.299 * r + 0.587 * g + 0.114 * b
          
          if (luminance > 128) {
            brightPixels++
          } else {
            darkPixels++
          }
        }
        
        pixelData = { brightPixels, darkPixels }
      }
    } catch (err) {
      // Canvas sampling failed, continue without pixel data
    }

    return {
      hasVideo: true,
      videoWidth: video.videoWidth,
      videoHeight: video.videoHeight,
      readyState: video.readyState,
      paused: video.paused,
      srcObject: !!video.srcObject,
      trackState: video.srcObject?.getVideoTracks()?.[0]?.readyState || 'none',
      debugFields,
      pixelData
    }
  })
}

/**
 * Prints diagnostics and saves a failure screenshot.
 */
async function printDiagnostics(page, label) {
  const probeData = await probe(page)
  const bodyText = await page.locator('body').textContent()
  
  const diagnostics = {
    label,
    probeData,
    bodyText: bodyText?.substring(0, 500) || ''
  }
  
  console.error('Diagnostics:', JSON.stringify(diagnostics, null, 2))
  await page.screenshot({ path: path.join(SCREENSHOT_DIR, `fail-${label}.png`) })
}

/**
 * Waits for picture and barcode detection with comprehensive checks.
 * On pre-fix pages the debug panel is absent, so we wait for detected code first
 * with a short timeout to fail fast with clear black-preview diagnostics.
 */
async function waitPictureAndCode(page, label) {
  // First, wait for detected code (fails fast on pre-fix black preview)
  try {
    await page.getByText(/Detected code: 4006381333931/).waitFor({ timeout: 10000 })
  } catch (err) {
    await printDiagnostics(page, label)
    throw new Error(`Timeout waiting for barcode detection (${label})`)
  }
  
  // Detected code found, now verify video state with condition wait
  try {
    await page.waitForFunction(() => {
      const video = document.querySelector('video')
      if (!video) return false
      
      // Check basic video properties
      if (video.readyState < 2) return false
      if (video.videoWidth === 0) return false
      if (video.paused) return false
      if (!video.srcObject) return false
      
      const track = video.srcObject?.getVideoTracks()?.[0]
      if (!track || track.readyState !== 'live') return false
      
      // Check debug fields if present
      const debugContainer = document.querySelector('[data-testid="scanner-debug"]')
      if (debugContainer) {
        const framesDecodedEl = debugContainer.querySelector('[data-testid="debug-frames-decoded"]')
        if (framesDecodedEl) {
          const framesDecoded = parseInt(framesDecodedEl.textContent?.trim() || '0', 10)
          if (framesDecoded === 0) return false
        }
        
        const openStreamsEl = debugContainer.querySelector('[data-testid="debug-open-streams"]')
        if (openStreamsEl && openStreamsEl.textContent?.trim() !== '1') {
          return false
        }
      }
      
      // Check pixel data via canvas sampling
      try {
        const canvas = document.createElement('canvas')
        canvas.width = 160
        canvas.height = 120
        const ctx = canvas.getContext('2d')
        
        if (video.readyState >= 2 && video.videoWidth > 0) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const data = imageData.data
          
          let brightPixels = 0
          let darkPixels = 0
          
          for (let i = 0; i < data.length; i += 4) {
            const r = data[i]
            const g = data[i + 1]
            const b = data[i + 2]
            const luminance = 0.299 * r + 0.587 * g + 0.114 * b
            
            if (luminance > 128) {
              brightPixels++
            } else {
              darkPixels++
            }
          }
          
          if (brightPixels <= 1000 || darkPixels <= 100) return false
        }
      } catch (err) {
        // Canvas sampling failed, skip pixel check
      }
      
      return true
    }, null, { timeout: 15000 })
  } catch (err) {
    await printDiagnostics(page, label)
    throw new Error(`Timeout waiting for video state (${label})`)
  }
  
  // Verify debug fields if present (hard failures)
  const probeData = await probe(page)
  const debug = probeData.debugFields || {}
  
  if (debug['debug-last-error'] && debug['debug-last-error'] !== '—') {
    throw new Error(`Last error present: ${debug['debug-last-error']}`)
  }
  
  if (debug['debug-mode'] && debug['debug-mode'] !== 'Browser tab') {
    throw new Error(`Unexpected mode: ${debug['debug-mode']}`)
  }
  
  console.log(`OK: ${label} - picture and code detected`)
}

/**
 * Main test execution.
 */
async function runTests() {
  // Generate fake camera video
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanister-e2e-video-'))
  const videoPath = path.join(tempDir, 'ean13.y4m')
  
  try {
    generateEan13Video(videoPath)
    console.log(`Generated test video: ${videoPath}`)
    
    // Launch browser with fake camera
    const launchArgs = [
      '--no-sandbox',
      '--use-fake-ui-for-media-stream',
      '--use-fake-device-for-media-stream',
      `--use-file-for-fake-video-capture=${videoPath}`
    ]
    
    const browserOptions = {
      args: launchArgs,
      headless: true
    }
    
    if (process.env.CHROMIUM_PATH) {
      browserOptions.executablePath = process.env.CHROMIUM_PATH
    }
    
    const browser = await chromium.launch(browserOptions)
    
    try {
      // Create context with mobile viewport and camera permissions
      const context = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
        isMobile: true,
        hasTouch: true,
        permissions: ['camera']
      })
      
      const page = await context.newPage()
      
      // Test a) First open
      console.log('\n=== Test a) First open ===')
      await page.goto(`${BASE_URL}/device-check/scan`)
      
      // Wait for TEST PAGE badge
      await page.waitForSelector('text=TEST PAGE', { timeout: 10000 })
      
      // Wait for picture and code without any background/visibility change.
      // This runs before the camera notice check so that on pre-fix pages it fails
      // with black-preview diagnostics instead of failing at the notice first.
      await waitPictureAndCode(page, 'first-open')
      
      // Assert camera notice exact text is visible
      await page.getByText('The camera is only used to read the barcode. Nothing is recorded.').waitFor({ timeout: 5000 })
      console.log('OK: Camera notice visible')
      
      // Verify srcObject is set
      const hasSrcObject = await page.evaluate(() => {
        const video = document.querySelector('video')
        return video && !!video.srcObject
      })
      
      if (!hasSrcObject) {
        throw new Error('Video srcObject not set after first open')
      }
      
      console.log('OK: Video srcObject is set')
      
      // Take screenshot
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scanner-first-open.png') })
      console.log(`Screenshot saved: scanner-first-open.png`)
      
      // Test b) open → back → open again
      console.log('\n=== Test b) Reopen ===')
      
      // Click back button
      await page.click('button:has-text("Back to device check")')
      await page.waitForURL(/\/device-check$/, { timeout: 5000 })
      console.log('OK: Navigated back to /device-check')
      
      // Click open scanner test button
      await page.click('button:has-text("Open live scanner test")')
      await page.waitForURL(/\/device-check\/scan/, { timeout: 5000 })
      console.log('OK: Navigated to /device-check/scan')
      
      // Wait for TEST PAGE
      await page.waitForSelector('text=TEST PAGE', { timeout: 10000 })
      
      // Wait for picture and code on reopen
      await waitPictureAndCode(page, 'reopen')
      
      // Take screenshot
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scanner-reopen.png') })
      console.log(`Screenshot saved: scanner-reopen.png`)
      
      // Test c) background → return
      console.log('\n=== Test c) Background and return ===')
      
      // Simulate going to background
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          value: 'hidden',
          configurable: true
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      
      // Wait for camera to stop AND stale detection cleared while hidden: the
      // debug DOM must show open-streams 0, video.srcObject must be null, and
      // the body must again show "No barcode detected yet." (proving the last
      // detected code was cleared). The track can disappear before the debug
      // interval updates the DOM, so waiting on either alone races with it.
      try {
        await page.waitForFunction(() => {
          const video = document.querySelector('video')
          if (!video) return false
          
          if (video.srcObject !== null) return false
          
          const debugContainer = document.querySelector('[data-testid="scanner-debug"]')
          if (!debugContainer) return false
          
          const openStreamsEl = debugContainer.querySelector('[data-testid="debug-open-streams"]')
          if (!openStreamsEl || openStreamsEl.textContent?.trim() !== '0') return false
          
          // Stale code must be cleared while hidden: the placeholder text is
          // shown again only when the last detected code has been reset.
          if (!document.body.innerText.includes('No barcode detected yet.')) return false
          
          return true
        }, null, { timeout: 5000 })
      } catch (err) {
        await printDiagnostics(page, 'background-hidden')
        throw new Error('Timeout waiting for camera to stop and detection cleared when hidden')
      }
      
      console.log('OK: Camera stopped when hidden')
      
      // Verify camera tracks stopped via debug open streams
      const finalProbe = await probe(page)
      const finalDebug = finalProbe.debugFields || {}
      
      if (finalDebug['debug-open-streams'] !== '0') {
        throw new Error(`Camera not properly stopped - open streams: ${finalDebug['debug-open-streams']}`)
      }
      
      console.log('OK: Camera tracks confirmed stopped')
      
      // Simulate returning to foreground
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          value: 'visible',
          configurable: true
        })
        document.dispatchEvent(new Event('visibilitychange'))
      })
      
      // Wait for picture and code after returning. waitPictureAndCode waits for
      // "Detected code: 4006381333931" to appear again, proving a fresh detection
      // (the stale code was cleared while hidden above).
      await waitPictureAndCode(page, 'background-return')
      
      // Verify only one stream (no leak)
      const resumeProbe = await probe(page)
      const resumeDebug = resumeProbe.debugFields || {}
      
      if (resumeDebug['debug-open-streams'] !== '1') {
        throw new Error(`Stream leak detected - open streams: ${resumeDebug['debug-open-streams']}`)
      }
      
      console.log('OK: No stream leak after resume')
      
      // Take screenshot
      await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'scanner-background-return.png') })
      console.log(`Screenshot saved: scanner-background-return.png`)
      
      console.log('\n✓ All tests passed!')
      
    } finally {
      await browser.close()
    }
    
  } catch (error) {
    console.error('\nSCANNER E2E FAILED:')
    console.error(error.message)
    console.error('\nStack trace:')
    console.error(error.stack)
    process.exit(1)
  } finally {
    // Clean up temporary video directory
    try {
      fs.rmSync(tempDir, { recursive: true, force: true })
      console.log(`Cleaned up temporary directory: ${tempDir}`)
    } catch (err) {
      console.error(`Failed to clean up temporary directory: ${err.message}`)
    }
  }
}

// Run tests
runTests()
