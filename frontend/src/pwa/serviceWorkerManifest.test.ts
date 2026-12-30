import {
  SW_CACHE_PREFIX,
  SW_FALLBACK_VERSION,
  SHELL_CORE_URLS,
  SCANNER_WASM_URL,
  SW_MANIFEST_MARKER,
  hashPrecacheUrls,
  hashContentBytes,
  hashContentText,
  buildPrecacheManifest,
  renderServiceWorkerSource,
  type BundleAssetInfo,
  type PrecacheManifest,
} from './serviceWorkerManifest'

describe('serviceWorkerManifest constants', () => {
  it('exports expected cache prefix and fallback version', () => {
    expect(SW_CACHE_PREFIX).toBe('scanister-shell-')
    expect(SW_FALLBACK_VERSION).toBe('fallback')
  })

  it('exports shell core URLs in expected order', () => {
    expect(SHELL_CORE_URLS).toEqual([
      '/',
      '/index.html',
      '/manifest.json',
      '/offline.html',
      '/icon-192.png',
      '/icon-512.png',
      '/icon-maskable-512.png',
    ])
  })

  it('exports scanner WASM URL', () => {
    expect(SCANNER_WASM_URL).toBe('/wasm/zxing_reader.wasm')
  })

  it('exports the precache manifest marker', () => {
    expect(SW_MANIFEST_MARKER).toBe('/*__SCANISTER_PRECACHE_MANIFEST__*/')
  })
})

describe('hashPrecacheUrls', () => {
  it('returns 16 lowercase hex characters', () => {
    const hash = hashPrecacheUrls(['/index.html', '/manifest.json'])
    expect(hash).toMatch(/^[0-9a-f]{16}$/)
  })

  it('is deterministic for same input regardless of order', () => {
    const urls1 = ['/a.js', '/b.css', '/c.png']
    const urls2 = ['/c.png', '/a.js', '/b.css']
    expect(hashPrecacheUrls(urls1)).toBe(hashPrecacheUrls(urls2))
  })

  it('changes when URLs change', () => {
    const hash1 = hashPrecacheUrls(['/index.html'])
    const hash2 = hashPrecacheUrls(['/index-v2.html'])
    expect(hash1).not.toBe(hash2)
  })

  it('handles empty array', () => {
    const hash = hashPrecacheUrls([])
    expect(hash).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('hashContentBytes', () => {
  it('returns 16 lowercase hex characters', () => {
    const bytes = new TextEncoder().encode('hello world')
    expect(hashContentBytes(bytes)).toMatch(/^[0-9a-f]{16}$/)
  })

  it('is deterministic for the same bytes', () => {
    const a = new TextEncoder().encode('same content')
    const b = new TextEncoder().encode('same content')
    expect(hashContentBytes(a)).toBe(hashContentBytes(b))
  })

  it('changes when bytes change', () => {
    const a = new TextEncoder().encode('content A')
    const b = new TextEncoder().encode('content B')
    expect(hashContentBytes(a)).not.toBe(hashContentBytes(b))
  })

  it('handles empty input', () => {
    expect(hashContentBytes(new Uint8Array())).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('hashContentText', () => {
  it('returns 16 lowercase hex characters', () => {
    expect(hashContentText('hello world')).toMatch(/^[0-9a-f]{16}$/)
  })

  it('is deterministic for the same text', () => {
    expect(hashContentText('same content')).toBe(hashContentText('same content'))
  })

  it('changes when text changes', () => {
    expect(hashContentText('text A')).not.toBe(hashContentText('text B'))
  })

  it('handles empty input', () => {
    expect(hashContentText('')).toMatch(/^[0-9a-f]{16}$/)
  })
})

describe('buildPrecacheManifest', () => {
  const sampleAssets: BundleAssetInfo[] = [
    { fileName: 'assets/index-ABC.js', type: 'chunk', isEntry: true },
    { fileName: 'assets/index-ABC.css', type: 'asset' },
    { fileName: 'assets/ponyfill-XYZ.js', type: 'chunk', isDynamicEntry: true },
    { fileName: 'assets/shared-123.js', type: 'chunk', isEntry: false },
    { fileName: 'assets/index-ABC.js.map', type: 'asset' },
    { fileName: 'service-worker.js', type: 'asset' },
  ]

  it('includes shell core URLs in critical list', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    for (const url of SHELL_CORE_URLS) {
      expect(manifest.critical).toContain(url)
    }
  })

  it('includes entry chunk and CSS in critical list', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    expect(manifest.critical).toContain('/assets/index-ABC.js')
    expect(manifest.critical).toContain('/assets/index-ABC.css')
  })

  it('includes static non-entry chunk in critical list', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    expect(manifest.critical).toContain('/assets/shared-123.js')
  })

  it('includes dynamic scanner chunk in optional list', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    expect(manifest.optional).toContain('/assets/ponyfill-XYZ.js')
  })

  it('includes WASM URL in optional list', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    expect(manifest.optional).toContain(SCANNER_WASM_URL)
  })

  it('ignores .map files and service-worker.js', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    const allUrls = [...manifest.critical, ...manifest.optional]
    expect(allUrls.some((url) => url.endsWith('.map'))).toBe(false)
    expect(allUrls).not.toContain('/service-worker.js')
  })

  it('ignores precache-manifest.js', () => {
    const assetsWithManifest: BundleAssetInfo[] = [
      ...sampleAssets,
      { fileName: 'precache-manifest.js', type: 'asset' },
    ]
    const manifest = buildPrecacheManifest(assetsWithManifest)
    expect(manifest.critical).not.toContain('/precache-manifest.js')
    expect(manifest.optional).not.toContain('/precache-manifest.js')
  })

  it('ignores files not under assets/', () => {
    const assetsWithRoot: BundleAssetInfo[] = [
      ...sampleAssets,
      { fileName: 'favicon.ico', type: 'asset' },
    ]
    const manifest = buildPrecacheManifest(assetsWithRoot)
    expect(manifest.critical).not.toContain('/favicon.ico')
  })

  it('generates version starting with v1- and 16 hex chars', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    expect(manifest.version).toMatch(/^v1-[0-9a-f]{16}$/)
  })

  it('is deterministic regardless of input asset order', () => {
    const reordered: BundleAssetInfo[] = [
      sampleAssets[3], // shared
      sampleAssets[2], // ponyfill
      sampleAssets[5], // service-worker.js (ignored)
      sampleAssets[0], // index.js
      sampleAssets[4], // .map (ignored)
      sampleAssets[1], // css
    ]
    const manifest1 = buildPrecacheManifest(sampleAssets)
    const manifest2 = buildPrecacheManifest(reordered)
    expect(manifest1.version).toBe(manifest2.version)
    expect(manifest1.critical).toEqual(manifest2.critical)
    expect(manifest1.optional).toEqual(manifest2.optional)
  })

  it('changes version when asset file name changes', () => {
    const manifest1 = buildPrecacheManifest(sampleAssets)
    const changed: BundleAssetInfo[] = [
      { fileName: 'assets/index-DEF.js', type: 'chunk', isEntry: true },
      ...sampleAssets.slice(1),
    ]
    const manifest2 = buildPrecacheManifest(changed)
    expect(manifest1.version).not.toBe(manifest2.version)
  })

  it('handles empty assets array', () => {
    const manifest = buildPrecacheManifest([])
    expect(manifest.critical).toEqual([...SHELL_CORE_URLS])
    expect(manifest.optional).toEqual([SCANNER_WASM_URL])
    expect(manifest.version).toMatch(/^v1-[0-9a-f]{16}$/)
  })

  it('deduplicates URLs', () => {
    const duplicated: BundleAssetInfo[] = [
      { fileName: 'assets/index-ABC.js', type: 'chunk', isEntry: true },
      { fileName: 'assets/index-ABC.js', type: 'chunk', isEntry: true },
    ]
    const manifest = buildPrecacheManifest(duplicated)
    const criticalCount = manifest.critical.filter((url) => url === '/assets/index-ABC.js').length
    expect(criticalCount).toBe(1)
  })

  it('sorts bundle-derived critical URLs alphabetically', () => {
    const unsorted: BundleAssetInfo[] = [
      { fileName: 'assets/z-last.js', type: 'chunk' },
      { fileName: 'assets/a-first.js', type: 'chunk' },
      { fileName: 'assets/m-middle.js', type: 'chunk' },
    ]
    const manifest = buildPrecacheManifest(unsorted)
    // Find the bundle URLs in critical (after shell core)
    const bundleUrls = manifest.critical.slice(SHELL_CORE_URLS.length)
    expect(bundleUrls).toEqual(['/assets/a-first.js', '/assets/m-middle.js', '/assets/z-last.js'])
  })

  it('sorts optional dynamic URLs alphabetically and appends WASM', () => {
    const multipleDynamic: BundleAssetInfo[] = [
      { fileName: 'assets/zz-scanner.js', type: 'chunk', isDynamicEntry: true },
      { fileName: 'assets/aa-other.js', type: 'chunk', isDynamicEntry: true },
    ]
    const manifest = buildPrecacheManifest(multipleDynamic)
    expect(manifest.optional).toEqual([
      '/assets/aa-other.js',
      '/assets/zz-scanner.js',
      SCANNER_WASM_URL,
    ])
  })

  it('does not duplicate WASM if already in optional', () => {
    const withWasm: BundleAssetInfo[] = [
      { fileName: 'assets/wasm/zxing_reader.wasm', type: 'asset' },
    ]
    const manifest = buildPrecacheManifest(withWasm)
    const wasmCount = manifest.optional.filter((url) => url === SCANNER_WASM_URL).length
    expect(wasmCount).toBe(1)
  })

  it('union of critical and optional contains all expected URLs', () => {
    const manifest = buildPrecacheManifest(sampleAssets)
    const union = new Set([...manifest.critical, ...manifest.optional])
    for (const url of SHELL_CORE_URLS) {
      expect(union.has(url)).toBe(true)
    }
    expect(union.has('/assets/index-ABC.js')).toBe(true)
    expect(union.has('/assets/index-ABC.css')).toBe(true)
    expect(union.has('/assets/shared-123.js')).toBe(true)
    expect(union.has('/assets/ponyfill-XYZ.js')).toBe(true)
    expect(union.has(SCANNER_WASM_URL)).toBe(true)
  })

  describe('contentFingerprint', () => {
    it('changes version when fingerprint changes even with same URLs', () => {
      const manifest1 = buildPrecacheManifest(sampleAssets, { contentFingerprint: 'fp-aaa' })
      const manifest2 = buildPrecacheManifest(sampleAssets, { contentFingerprint: 'fp-bbb' })
      expect(manifest1.version).not.toBe(manifest2.version)
      // URLs are identical; only the version differs.
      expect(manifest1.critical).toEqual(manifest2.critical)
      expect(manifest1.optional).toEqual(manifest2.optional)
    })

    it('is stable for the same fingerprint', () => {
      const manifest1 = buildPrecacheManifest(sampleAssets, { contentFingerprint: 'fp-stable' })
      const manifest2 = buildPrecacheManifest(sampleAssets, { contentFingerprint: 'fp-stable' })
      expect(manifest1.version).toBe(manifest2.version)
    })

    it('differs from the no-fingerprint version', () => {
      const without = buildPrecacheManifest(sampleAssets)
      const withFp = buildPrecacheManifest(sampleAssets, { contentFingerprint: 'fp-x' })
      expect(without.version).not.toBe(withFp.version)
    })

    it('ignores empty fingerprint string', () => {
      const without = buildPrecacheManifest(sampleAssets)
      const withEmpty = buildPrecacheManifest(sampleAssets, { contentFingerprint: '' })
      expect(withEmpty.version).toBe(without.version)
    })
  })
})

describe('renderServiceWorkerSource', () => {
  const sampleTemplate = [
    '// service worker template',
    'const PRECACHE_MANIFEST = /*__SCANISTER_PRECACHE_MANIFEST__*/ null;',
    'self.addEventListener("install", () => {});',
  ].join('\n')

  const sampleManifest: PrecacheManifest = {
    version: 'v1-abc12345',
    critical: ['/index.html'],
    optional: [SCANNER_WASM_URL],
  }

  it('replaces the marker with the embedded manifest JSON literal', () => {
    const source = renderServiceWorkerSource(sampleTemplate, sampleManifest)
    expect(source).not.toContain(SW_MANIFEST_MARKER)
    expect(source).toContain(
      'const PRECACHE_MANIFEST = {"version":"v1-abc12345","critical":["/index.html"],' +
        '"optional":["/wasm/zxing_reader.wasm"]};',
    )
  })

  it('embedded JSON parses back to the manifest', () => {
    const source = renderServiceWorkerSource(sampleTemplate, sampleManifest)
    const match = source.match(/const PRECACHE_MANIFEST = (.+);/)
    expect(match).not.toBeNull()
    if (match) {
      const parsed = JSON.parse(match[1]) as PrecacheManifest
      expect(parsed.version).toBe(sampleManifest.version)
      expect(parsed.critical).toEqual(sampleManifest.critical)
      expect(parsed.optional).toEqual(sampleManifest.optional)
    }
  })

  it('throws when the template has no marker', () => {
    const templateWithoutMarker = '// service worker without marker\nconst x = 1;'
    expect(() => renderServiceWorkerSource(templateWithoutMarker, sampleManifest)).toThrow(
      'Service worker template is missing the precache manifest marker',
    )
  })

  it('throws when the marker appears more than once', () => {
    const duplicatedMarker = `${sampleTemplate}\nconst AGAIN = ${SW_MANIFEST_MARKER} null;`
    expect(() => renderServiceWorkerSource(duplicatedMarker, sampleManifest)).toThrow(
      'Service worker template is missing the precache manifest marker',
    )
  })

  it('throws when the marker is not followed by the null placeholder', () => {
    const templateWithoutNull = `// template\nconst PRECACHE_MANIFEST = ${SW_MANIFEST_MARKER};`
    expect(() => renderServiceWorkerSource(templateWithoutNull, sampleManifest)).toThrow(
      'Service worker template is missing the precache manifest marker',
    )
  })

  it('round-trips through build and render', () => {
    const assets: BundleAssetInfo[] = [
      { fileName: 'assets/main-XYZ.js', type: 'chunk', isEntry: true },
      { fileName: 'assets/lazy-ABC.js', type: 'chunk', isDynamicEntry: true },
    ]
    const manifest = buildPrecacheManifest(assets)
    const source = renderServiceWorkerSource(sampleTemplate, manifest)
    const match = source.match(/const PRECACHE_MANIFEST = (.+);/)
    expect(match).not.toBeNull()
    if (match) {
      const parsed = JSON.parse(match[1]) as PrecacheManifest
      expect(parsed.version).toBe(manifest.version)
      expect(parsed.critical).toEqual(manifest.critical)
      expect(parsed.optional).toEqual(manifest.optional)
    }
  })

  it('inserts replacement-pattern characters in URLs literally', () => {
    const tricky: PrecacheManifest = {
      version: 'v1-abc12345',
      critical: ['/assets/$&.js', '/assets/$$.css', "/assets/$'.png"],
      optional: [SCANNER_WASM_URL],
    }
    const source = renderServiceWorkerSource(sampleTemplate, tricky)
    const match = source.match(/const PRECACHE_MANIFEST = (.+);/)
    expect(match).not.toBeNull()
    if (match) {
      const parsed = JSON.parse(match[1]) as PrecacheManifest
      expect(parsed.critical).toEqual(tricky.critical)
    }
    // The raw `$&`/`$$`/`$'` sequences survive verbatim in the source.
    expect(source).toContain('/assets/$&.js')
    expect(source).toContain('/assets/$$.css')
    expect(source).toContain("/assets/$'.png")
  })

  it('escapes U+2028 and U+2029 in embedded URLs so the JSON stays parseable', () => {
    const tricky: PrecacheManifest = {
      version: 'v1-abc12345',
      critical: ['/assets/\u2028line.js', '/assets/\u2029para.css'],
      optional: [SCANNER_WASM_URL],
    }
    const source = renderServiceWorkerSource(sampleTemplate, tricky)
    // The raw line/paragraph separators must not appear in the embedded literal.
    expect(source).not.toContain('\u2028')
    expect(source).not.toContain('\u2029')
    expect(source).toContain('\\u2028')
    expect(source).toContain('\\u2029')
    const match = source.match(/const PRECACHE_MANIFEST = (.+);/)
    expect(match).not.toBeNull()
    if (match) {
      const parsed = JSON.parse(match[1]) as PrecacheManifest
      expect(parsed.critical).toEqual(tricky.critical)
    }
  })
})
