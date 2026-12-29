import { describe, it, expect } from 'vitest'
import serviceWorkerSource from '../../public/service-worker.js?raw'
import {
  BYPASS_PREFIXES,
  CACHE_NAME,
  PRECACHE_URLS,
  SW_PATH,
  isPrecacheUrl,
  offlineFallbackPath,
  shouldBypassFetch,
} from './serviceWorkerCore'

function get(pathname: string, overrides: Partial<Parameters<typeof shouldBypassFetch>[0]> = {}) {
  return shouldBypassFetch({
    pathname,
    sameOrigin: true,
    method: 'GET',
    hasRange: false,
    ...overrides,
  })
}

describe('shouldBypassFetch', () => {
  it('bypasses API paths, including the exact prefix', () => {
    expect(get('/api')).toBe(true)
    expect(get('/api/x')).toBe(true)
  })

  it('bypasses photos, health, invite and recovery paths', () => {
    expect(get('/photos/1')).toBe(true)
    expect(get('/health')).toBe(true)
    expect(get('/invite/abc')).toBe(true)
    expect(get('/recover/abc')).toBe(true)
  })

  it('bypasses non-GET methods', () => {
    expect(get('/', { method: 'POST' })).toBe(true)
    expect(get('/assets/app.js', { method: 'HEAD' })).toBe(true)
  })

  it('bypasses range requests', () => {
    expect(get('/assets/app.js', { hasRange: true })).toBe(true)
  })

  it('bypasses cross-origin requests', () => {
    expect(get('https://example.com/app.js', { sameOrigin: false })).toBe(true)
  })

  it('bypasses the service worker script itself', () => {
    expect(get(SW_PATH)).toBe(true)
  })

  it('does not bypass app-shell paths', () => {
    expect(get('/')).toBe(false)
    expect(get('/index.html')).toBe(false)
    expect(get('/assets/app.js')).toBe(false)
    expect(get('/manifest.json')).toBe(false)
  })
})

describe('isPrecacheUrl', () => {
  it('recognises every precached shell URL', () => {
    for (const url of PRECACHE_URLS) {
      expect(isPrecacheUrl(url)).toBe(true)
    }
  })

  it('does not recognise other paths', () => {
    expect(isPrecacheUrl('/assets/app.js')).toBe(false)
    expect(isPrecacheUrl('/api/catalogue')).toBe(false)
  })
})

describe('PRECACHE_URLS', () => {
  it('includes the shell, manifest, icons and offline page', () => {
    expect(PRECACHE_URLS).toContain('/')
    expect(PRECACHE_URLS).toContain('/index.html')
    expect(PRECACHE_URLS).toContain('/manifest.json')
    expect(PRECACHE_URLS).toContain('/offline.html')
    expect(PRECACHE_URLS).toContain('/icon-192.png')
    expect(PRECACHE_URLS).toContain('/icon-512.png')
    expect(PRECACHE_URLS).toContain('/icon-maskable-512.png')
  })
})

describe('offlineFallbackPath', () => {
  it('returns the offline page path', () => {
    expect(offlineFallbackPath()).toBe('/offline.html')
  })
})

describe('public/service-worker.js', () => {
  it('contains every precache URL', () => {
    for (const url of PRECACHE_URLS) {
      expect(serviceWorkerSource).toContain(`'${url}'`)
    }
  })

  it('contains every bypass prefix', () => {
    for (const prefix of BYPASS_PREFIXES) {
      expect(serviceWorkerSource).toContain(`'${prefix}'`)
    }
  })

  it('references the offline page, skip waiting message and cache name', () => {
    expect(serviceWorkerSource).toContain('/offline.html')
    expect(serviceWorkerSource).toContain('SKIP_WAITING')
    expect(serviceWorkerSource).toContain(CACHE_NAME)
  })

  it('registers push and notificationclick handlers', () => {
    expect(serviceWorkerSource).toContain("addEventListener('push'")
    expect(serviceWorkerSource).toContain("addEventListener('notificationclick'")
  })

  it('shows notifications with the app icon and opens the app on click', () => {
    expect(serviceWorkerSource).toContain('/icon-192.png')
    expect(serviceWorkerSource).toContain('showNotification')
    expect(serviceWorkerSource).toContain("openWindow('/')")
  })
})
