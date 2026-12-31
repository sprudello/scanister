import { describe, it, expect } from 'vitest'
import serviceWorkerSource from '../../public/service-worker.js?raw'
import { SW_MANIFEST_MARKER } from './serviceWorkerManifest'
import {
  BYPASS_PREFIXES,
  CACHE_NAME,
  CACHE_PREFIX,
  PRECACHE_URLS,
  SCANNER_WASM_PRECACHE_URL,
  STATIC_ASSET_PATHS,
  STATIC_ASSET_PREFIXES,
  SW_FALLBACK_VERSION,
  SW_PATH,
  cacheNameForVersion,
  isBypassPath,
  isNonCanonicalPath,
  isOwnCache,
  isPrecacheUrl,
  isStaticAssetPath,
  normalizePathname,
  offlineFallbackPath,
  offlinePage,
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
  it('bypasses API paths, including the exact prefix and subpaths', () => {
    expect(get('/api')).toBe(true)
    expect(get('/api/x')).toBe(true)
    expect(get('/api/catalogue/delta')).toBe(true)
  })

  it('bypasses photos, health, invite and recovery paths (exact and subpaths)', () => {
    expect(get('/photos')).toBe(true)
    expect(get('/photos/1')).toBe(true)
    expect(get('/health')).toBe(true)
    expect(get('/health/x')).toBe(true)
    expect(get('/invite')).toBe(true)
    expect(get('/invite/abc')).toBe(true)
    expect(get('/recover')).toBe(true)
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

  it('bypasses force-reload and no-store cache modes', () => {
    expect(get('/assets/index-a.js', { cacheMode: 'no-store' })).toBe(true)
    expect(get('/assets/index-a.js', { cacheMode: 'reload' })).toBe(true)
    expect(get('/assets/index-a.js', { cacheMode: 'default' })).toBe(false)
  })

  it('bypasses traversal paths that resolve to bypass prefixes', () => {
    expect(get('/assets/..%2fapi/x')).toBe(true)
    expect(get('/as%73ets/%2e%2e/api/x')).toBe(true)
    expect(get('/assets/../api/x')).toBe(true)
  })

  it('bypasses non-canonical raw paths (encoded traversal, backslash, etc.)', () => {
    // Encoded traversal and backslash tricks are rejected as non-canonical.
    expect(get('/assets/%5capi/x')).toBe(true)
    expect(get('/assets/%252e%252e%252fapi/x')).toBe(true)
    expect(get('/assets/..\\api/x')).toBe(true)
    // Raw dot segments are non-canonical even when they resolve safely.
    expect(get('/../etc/passwd')).toBe(true)
    expect(get('/assets/./index.js')).toBe(true)
  })

  it('does not bypass canonical paths', () => {
    expect(get('/assets/index-a.js')).toBe(false)
    expect(get('/wasm/zxing_reader.wasm')).toBe(false)
    expect(get('/manifest.json')).toBe(false)
  })
})

describe('isNonCanonicalPath', () => {
  it('rejects paths that do not start with /', () => {
    expect(isNonCanonicalPath('api/x')).toBe(true)
    expect(isNonCanonicalPath('')).toBe(true)
  })

  it('rejects percent-encoded characters', () => {
    expect(isNonCanonicalPath('/assets/%2e%2e/api/x')).toBe(true)
    expect(isNonCanonicalPath('/assets/%5capi/x')).toBe(true)
    expect(isNonCanonicalPath('/api%2Fx')).toBe(true)
  })

  it('rejects backslashes', () => {
    expect(isNonCanonicalPath('/assets/\\api/x')).toBe(true)
  })

  it('rejects semicolons (path params)', () => {
    expect(isNonCanonicalPath('/api;v=1/x')).toBe(true)
  })

  it('rejects repeated slashes', () => {
    expect(isNonCanonicalPath('//api/x')).toBe(true)
    expect(isNonCanonicalPath('/assets//index.js')).toBe(true)
  })

  it('rejects . and .. dot segments', () => {
    expect(isNonCanonicalPath('/assets/../api/x')).toBe(true)
    expect(isNonCanonicalPath('/assets/./index.js')).toBe(true)
    expect(isNonCanonicalPath('/../etc/passwd')).toBe(true)
  })

  it('accepts canonical paths', () => {
    expect(isNonCanonicalPath('/assets/index-a.js')).toBe(false)
    expect(isNonCanonicalPath('/wasm/zxing_reader.wasm')).toBe(false)
    expect(isNonCanonicalPath('/manifest.json')).toBe(false)
    expect(isNonCanonicalPath('/api/x')).toBe(false)
  })
})

describe('normalizePathname', () => {
  it('lower-cases the path', () => {
    expect(normalizePathname('/API/x')).toBe('/api/x')
  })

  it('decodes percent-encoded characters safely', () => {
    expect(normalizePathname('/api%2Fx')).toBe('/api/x')
  })

  it('keeps invalid encodings unchanged instead of throwing', () => {
    expect(() => normalizePathname('/api%ZZ')).not.toThrow()
    expect(normalizePathname('/api%ZZ')).toBe('/api%zz')
  })

  it('collapses repeated slashes', () => {
    expect(normalizePathname('//api//x')).toBe('/api/x')
  })

  it('strips ;... path params per segment', () => {
    expect(normalizePathname('/api;v=1/x;y')).toBe('/api/x')
  })

  it('resolves . and .. segments', () => {
    expect(normalizePathname('/assets/./index-a.js')).toBe('/assets/index-a.js')
    expect(normalizePathname('/assets/../api/x')).toBe('/api/x')
    expect(normalizePathname('/assets/..%2fapi/x')).toBe('/api/x')
    expect(normalizePathname('/as%73ets/%2e%2e/api/x')).toBe('/api/x')
  })

  it('handles leading .. segments safely', () => {
    expect(normalizePathname('/../etc/passwd')).toBe('/etc/passwd')
    expect(normalizePathname('/..')).toBe('/')
  })
})

describe('isBypassPath', () => {
  it('matches prefixes case-insensitively', () => {
    expect(isBypassPath('/API/x')).toBe(true)
    expect(isBypassPath('/Photos/1')).toBe(true)
  })

  it('matches after decoding percent-encoded separators', () => {
    expect(isBypassPath('/api%2Fx')).toBe(true)
  })

  it('matches with collapsed repeated slashes', () => {
    expect(isBypassPath('//api/x')).toBe(true)
  })

  it('matches with ;... path params stripped', () => {
    expect(isBypassPath('/api;v=1/x')).toBe(true)
  })

  it('matches after resolving dot-segment traversal', () => {
    expect(isBypassPath('/assets/..%2fapi/x')).toBe(true)
    expect(isBypassPath('/as%73ets/%2e%2e/api/x')).toBe(true)
    expect(isBypassPath('/assets/../api/x')).toBe(true)
  })

  it('does not match lookalike paths that only share a prefix string', () => {
    // '/apifoo' is not '/api' nor under '/api/'.
    expect(isBypassPath('/apifoo')).toBe(false)
    expect(isBypassPath('/photosx')).toBe(false)
  })

  it('does not bypass app-shell paths', () => {
    expect(isBypassPath('/')).toBe(false)
    expect(isBypassPath('/index.html')).toBe(false)
    expect(isBypassPath('/assets/app.js')).toBe(false)
  })
})

describe('isStaticAssetPath', () => {
  it('allows /assets/ and /wasm/ prefixes', () => {
    for (const prefix of STATIC_ASSET_PREFIXES) {
      expect(isStaticAssetPath(prefix + 'file.bin')).toBe(true)
    }
    expect(isStaticAssetPath('/assets/index-a.js')).toBe(true)
    expect(isStaticAssetPath('/wasm/zxing_reader.wasm')).toBe(true)
  })

  it('allows the exact static paths', () => {
    for (const path of STATIC_ASSET_PATHS) {
      expect(isStaticAssetPath(path)).toBe(true)
    }
    expect(isStaticAssetPath('/manifest.json')).toBe(true)
    expect(isStaticAssetPath('/offline.html')).toBe(true)
    expect(isStaticAssetPath('/icon-192.png')).toBe(true)
    expect(isStaticAssetPath('/icon-512.png')).toBe(true)
    expect(isStaticAssetPath('/icon-maskable-512.png')).toBe(true)
  })

  it('rejects arbitrary same-origin paths', () => {
    expect(isStaticAssetPath('/private.json')).toBe(false)
    expect(isStaticAssetPath('/api/me')).toBe(false)
    expect(isStaticAssetPath('/')).toBe(false)
    expect(isStaticAssetPath('/index.html')).toBe(false)
    expect(isStaticAssetPath('/secret/file.js')).toBe(false)
  })

  it('rejects lookalike prefixes', () => {
    expect(isStaticAssetPath('/assetsx/file.js')).toBe(false)
    expect(isStaticAssetPath('/wasmx/file.wasm')).toBe(false)
  })

  it('rejects traversal paths that resolve outside the allowlist', () => {
    expect(isStaticAssetPath('/assets/../private.json')).toBe(false)
    expect(isStaticAssetPath('/assets/..%2fapi/x')).toBe(false)
    expect(isStaticAssetPath('/as%73ets/%2e%2e/api/x')).toBe(false)
  })

  it('allows traversal paths that resolve inside the allowlist', () => {
    expect(isStaticAssetPath('/assets/./index-a.js')).toBe(true)
    expect(isStaticAssetPath('/assets//index-a.js')).toBe(true)
  })
})

describe('isPrecacheUrl', () => {
  it('recognises every fallback shell URL', () => {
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

  it('does not include the optional scanner wasm (optional, not critical)', () => {
    expect(PRECACHE_URLS).not.toContain(SCANNER_WASM_PRECACHE_URL)
  })
})

describe('cache naming', () => {
  it('derives the fallback cache name from prefix and version', () => {
    expect(CACHE_PREFIX).toBe('scanister-shell-')
    expect(SW_FALLBACK_VERSION).toBe('fallback')
    expect(CACHE_NAME).toBe(CACHE_PREFIX + SW_FALLBACK_VERSION)
    expect(cacheNameForVersion('v1-abc12345')).toBe('scanister-shell-v1-abc12345')
  })

  it('recognises own caches by prefix only', () => {
    expect(isOwnCache('scanister-shell-v1')).toBe(true)
    expect(isOwnCache(CACHE_NAME)).toBe(true)
    expect(isOwnCache('other-app-cache')).toBe(false)
    expect(isOwnCache('shell')).toBe(false)
  })
})

describe('offlinePage', () => {
  it('points at the offline fallback page', () => {
    expect(offlinePage).toBe('/offline.html')
  })

  it('exposes the same path via offlineFallbackPath()', () => {
    expect(offlineFallbackPath()).toBe(offlinePage)
  })
})

describe('public/service-worker.js template', () => {
  it('contains the precache manifest marker', () => {
    expect(serviceWorkerSource).toContain(SW_MANIFEST_MARKER)
  })

  it('throws when evaluated without an embedded manifest', () => {
    expect(serviceWorkerSource).toContain('missing precache manifest (build artifact required)')
  })

  it('does not use importScripts or a separate manifest script', () => {
    expect(serviceWorkerSource).not.toContain('importScripts')
    expect(serviceWorkerSource).not.toContain('/precache-manifest.js')
  })

  it('does not call skipWaiting inside the install handler', () => {
    // skipWaiting may only appear in the SKIP_WAITING message handler.
    const installStart = serviceWorkerSource.indexOf("addEventListener('install'")
    const activateStart = serviceWorkerSource.indexOf("addEventListener('activate'")
    expect(installStart).toBeGreaterThan(-1)
    expect(activateStart).toBeGreaterThan(installStart)
    const installBlock = serviceWorkerSource.slice(installStart, activateStart)
    expect(installBlock).not.toContain('skipWaiting')
  })

  it('contains the cache prefix and versioned cache name derivation', () => {
    expect(serviceWorkerSource).toContain(CACHE_PREFIX)
    expect(serviceWorkerSource).toContain('CACHE_NAME = CACHE_PREFIX + PRECACHE_MANIFEST.version')
  })

  it('contains every bypass prefix', () => {
    for (const prefix of BYPASS_PREFIXES) {
      expect(serviceWorkerSource).toContain(`'${prefix}'`)
    }
  })

  it('references the offline page and skip waiting message', () => {
    expect(serviceWorkerSource).toContain(offlinePage)
    expect(serviceWorkerSource).toContain('SKIP_WAITING')
  })

  it('registers push and notificationclick handlers', () => {
    expect(serviceWorkerSource).toContain("addEventListener('push'")
    expect(serviceWorkerSource).toContain("addEventListener('notificationclick'")
  })

  it('shows notifications with the app icon and opens the app on click', () => {
    expect(serviceWorkerSource).toContain('/icon-192.png')
    expect(serviceWorkerSource).toContain('showNotification')
    expect(serviceWorkerSource).toContain('openWindow(url)')
  })

  it('push handler forwards a string tag and the full payload as data', () => {
    expect(serviceWorkerSource).toContain("typeof payload.tag === 'string'")
    expect(serviceWorkerSource).toContain('options.tag = payload.tag')
    expect(serviceWorkerSource).toContain('data: payload')
  })

  it('notificationclick only navigates to safe same-origin paths', () => {
    expect(serviceWorkerSource).toContain('function safeUrl(value)')
    expect(serviceWorkerSource).toContain("value.startsWith('//')")
    expect(serviceWorkerSource).toContain("value.includes('\\\\')")
    expect(serviceWorkerSource).toContain('client.navigate(url)')
    expect(serviceWorkerSource).toContain('event.notification.data && event.notification.data.url')
  })

  it('safeUrl rejects ASCII control characters and push normalizes non-object payloads', () => {
    expect(serviceWorkerSource).toContain('\\u0000-\\u001f\\u007f')
    expect(serviceWorkerSource).toContain('Array.isArray(parsed)')
    expect(serviceWorkerSource).toContain("typeof parsed === 'object'")
  })

  it('contains every static asset path from core constants', () => {
    for (const prefix of STATIC_ASSET_PREFIXES) {
      expect(serviceWorkerSource).toContain(`'${prefix}'`)
    }
    for (const path of STATIC_ASSET_PATHS) {
      expect(serviceWorkerSource).toContain(`'${path}'`)
    }
  })

  it('resolves dot-segment traversal in normalizePathname', () => {
    expect(serviceWorkerSource).toContain("segment === '..'")
    expect(serviceWorkerSource).toContain('segments.pop()')
  })

  it('uses normalized path for static asset checks', () => {
    const staticFnStart = serviceWorkerSource.indexOf('function isStaticAssetPath')
    expect(staticFnStart).toBeGreaterThan(-1)
    const staticFnBlock = serviceWorkerSource.slice(
      staticFnStart,
      serviceWorkerSource.indexOf('\n}', staticFnStart) + 2,
    )
    expect(staticFnBlock).toContain('normalizePathname(pathname)')
  })
})
