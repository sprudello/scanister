import { createServiceWorkerPrecachePlugin } from './serviceWorkerPrecachePlugin'
import { SW_MANIFEST_MARKER, type PrecacheManifest } from './serviceWorkerManifest'

type EmitFileOptions = { type: 'asset'; fileName: string; source: string | Uint8Array }
type MockPluginContext = { emitFile: (options: EmitFileOptions) => void }
type FakeBundleEntry = {
  type: 'chunk' | 'asset'
  isEntry?: boolean
  isDynamicEntry?: boolean
  source?: string | Uint8Array
}
type FakeBundle = Record<string, FakeBundleEntry>

const TEMPLATE = [
  '// service worker template',
  `const PRECACHE_MANIFEST = ${SW_MANIFEST_MARKER} null;`,
  'self.addEventListener("install", () => {});',
].join('\n')

/** All fixed public files required by the plugin (text fixtures). */
const BASE_PUBLIC_FILES: Record<string, string> = {
  'manifest.json': '{"name":"scanister"}',
  'offline.html': '<html>offline v1</html>',
  'icon-192.png': 'icon192-bytes',
  'icon-512.png': 'icon512-bytes',
  'icon-maskable-512.png': 'maskable-bytes',
  'wasm/zxing_reader.wasm': 'wasm-bytes',
}

/** Bundle with one entry chunk; index.html is not part of the Vite 8 bundle. */
const BASE_BUNDLE: FakeBundle = {
  'assets/index-A.js': { type: 'chunk', isEntry: true, isDynamicEntry: false },
}

/** Run the generateBundle hook with a mocked plugin context and return emitFile calls. */
function runGenerateBundle(
  plugin: ReturnType<typeof createServiceWorkerPrecachePlugin>,
  bundle: FakeBundle,
): EmitFileOptions[] {
  const emitted: EmitFileOptions[] = []
  const mockContext = {
    emitFile: (options: EmitFileOptions) => {
      emitted.push(options)
    },
  } as unknown as MockPluginContext

  const generateBundle = plugin.generateBundle as unknown as (
    this: MockPluginContext,
    options: unknown,
    bundle: FakeBundle,
  ) => void
  generateBundle.call(mockContext, {}, bundle)
  return emitted
}

function emittedSource(emitted: EmitFileOptions[]): string {
  const source = emitted[0]?.source
  if (typeof source !== 'string') throw new Error('emitted service-worker source is not a string')
  return source
}

function parseEmbeddedManifest(source: string): PrecacheManifest {
  const match = source.match(/const PRECACHE_MANIFEST = (.+);/)
  if (!match) throw new Error('no embedded manifest found in emitted source')
  return JSON.parse(match[1]) as PrecacheManifest
}

describe('createServiceWorkerPrecachePlugin', () => {
  it('returns plugin with correct name and hooks', () => {
    const plugin = createServiceWorkerPrecachePlugin()
    expect(plugin.name).toBe('scanister-precache-manifest')
    expect(typeof plugin.configResolved).toBe('function')
    expect(typeof plugin.generateBundle).toBe('function')
  })

  describe('generateBundle', () => {
    it('emits a single service-worker.js asset with the manifest embedded', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html><body>app</body></html>',
      })
      const fakeBundle: FakeBundle = {
        'assets/index-A.js': { type: 'chunk', isEntry: true, isDynamicEntry: false },
        'assets/index-A.css': { type: 'asset' },
        'assets/ponyfill-B.js': { type: 'chunk', isEntry: false, isDynamicEntry: true },
      }

      const emitted = runGenerateBundle(plugin, fakeBundle)

      expect(emitted).toHaveLength(1)
      expect(emitted[0].type).toBe('asset')
      expect(emitted[0].fileName).toBe('service-worker.js')

      const source = emittedSource(emitted)
      expect(source).not.toContain(SW_MANIFEST_MARKER)
      expect(source.startsWith('// service worker template')).toBe(true)

      const parsed = parseEmbeddedManifest(source)
      expect(parsed.version).toMatch(/^v1-[0-9a-f]{16}$/)
      expect(parsed.critical).toContain('/')
      expect(parsed.critical).toContain('/index.html')
      expect(parsed.critical).toContain('/assets/index-A.js')
      expect(parsed.critical).toContain('/assets/index-A.css')
      expect(parsed.optional).toContain('/assets/ponyfill-B.js')
      expect(parsed.optional).toContain('/wasm/zxing_reader.wasm')
    })

    it('changes the embedded manifest version when public file content changes', () => {
      const plugin1 = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })
      const plugin2 = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: { ...BASE_PUBLIC_FILES, 'offline.html': '<html>offline v2</html>' },
        indexHtml: '<html>app</html>',
      })

      const source1 = emittedSource(runGenerateBundle(plugin1, BASE_BUNDLE))
      const source2 = emittedSource(runGenerateBundle(plugin2, BASE_BUNDLE))

      const manifest1 = parseEmbeddedManifest(source1)
      const manifest2 = parseEmbeddedManifest(source2)
      // Same URLs, different content: only the version may change.
      expect(manifest1.critical).toEqual(manifest2.critical)
      expect(manifest1.optional).toEqual(manifest2.optional)
      expect(manifest1.version).not.toBe(manifest2.version)
    })

    it('changes the embedded manifest version when template content changes', () => {
      const plugin1 = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })
      // Same assets/publicFiles/indexHtml; only the template source differs.
      const template2 = [
        '// service worker template v2',
        `const PRECACHE_MANIFEST = ${SW_MANIFEST_MARKER} null;`,
        'self.addEventListener("install", () => {});',
      ].join('\n')
      const plugin2 = createServiceWorkerPrecachePlugin({
        template: template2,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })

      const source1 = emittedSource(runGenerateBundle(plugin1, BASE_BUNDLE))
      const source2 = emittedSource(runGenerateBundle(plugin2, BASE_BUNDLE))

      const manifest1 = parseEmbeddedManifest(source1)
      const manifest2 = parseEmbeddedManifest(source2)
      // Same URLs; the template hash alone bumps the version.
      expect(manifest1.critical).toEqual(manifest2.critical)
      expect(manifest1.optional).toEqual(manifest2.optional)
      expect(manifest1.version).not.toBe(manifest2.version)
      expect(source1).not.toBe(source2)
    })

    it('changes the version when a single byte of a binary public file changes', () => {
      const bytesA = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])
      const bytesB = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0b])

      const pluginA = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: { ...BASE_PUBLIC_FILES, 'icon-192.png': bytesA },
        indexHtml: '<html>app</html>',
      })
      const pluginB = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: { ...BASE_PUBLIC_FILES, 'icon-192.png': bytesB },
        indexHtml: '<html>app</html>',
      })

      const sourceA = emittedSource(runGenerateBundle(pluginA, BASE_BUNDLE))
      const sourceB = emittedSource(runGenerateBundle(pluginB, BASE_BUNDLE))

      expect(sourceA).not.toBe(sourceB)
      const manifestA = parseEmbeddedManifest(sourceA)
      const manifestB = parseEmbeddedManifest(sourceB)
      expect(manifestA.version).not.toBe(manifestB.version)
    })

    it('is stable for identical inputs', () => {
      const plugin1 = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })
      const plugin2 = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })

      expect(emittedSource(runGenerateBundle(plugin1, BASE_BUNDLE))).toBe(
        emittedSource(runGenerateBundle(plugin2, BASE_BUNDLE)),
      )
    })

    it('throws when the template has no manifest marker', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: '// no marker here',
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })
      expect(() => runGenerateBundle(plugin, BASE_BUNDLE)).toThrow(
        'Service worker template is missing the precache manifest marker',
      )
    })

    it('throws when a fixed public file is missing from provided publicFiles', () => {
      const incomplete: Record<string, string> = { ...BASE_PUBLIC_FILES }
      delete incomplete['wasm/zxing_reader.wasm']
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: incomplete,
        indexHtml: '<html>app</html>',
      })

      expect(() => runGenerateBundle(plugin, BASE_BUNDLE)).toThrow(
        'Missing precache public file: wasm/zxing_reader.wasm',
      )
    })

    it('throws when a fixed public file is missing on disk (no publicDir)', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        indexHtml: '<html>app</html>',
      })

      expect(() => runGenerateBundle(plugin, BASE_BUNDLE)).toThrow(
        'Missing precache public file: manifest.json',
      )
    })

    it('throws when index.html is unavailable (no fixture and no root)', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
      })

      expect(() => runGenerateBundle(plugin, BASE_BUNDLE)).toThrow(
        'Missing index.html in build output for precache fingerprint',
      )
    })

    it('throws when the on-disk template is missing (no fixture and no publicDir)', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })

      expect(() => runGenerateBundle(plugin, BASE_BUNDLE)).toThrow(
        'Missing service worker template: public/service-worker.js',
      )
    })

    it('ignores an index.html entry present in the bundle', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>fixture</html>',
      })
      const fakeBundle: FakeBundle = {
        'index.html': { type: 'asset', source: '<html>bundle copy</html>' },
        'assets/index-A.js': { type: 'chunk', isEntry: true, isDynamicEntry: false },
      }

      const emitted = runGenerateBundle(plugin, fakeBundle)
      expect(emitted).toHaveLength(1)
      expect(parseEmbeddedManifest(emittedSource(emitted)).version).toMatch(/^v1-[0-9a-f]{16}$/)
    })

    it('handles empty bundle with indexHtml fixture and still embeds shell core URLs and WASM', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })

      const emitted = runGenerateBundle(plugin, {})

      expect(emitted).toHaveLength(1)
      const parsed = parseEmbeddedManifest(emittedSource(emitted))
      expect(parsed.critical).toContain('/')
      expect(parsed.optional).toContain('/wasm/zxing_reader.wasm')
    })

    it('ignores .map files and service-worker.js in the embedded manifest', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })
      const fakeBundle: FakeBundle = {
        'assets/index-A.js': { type: 'chunk', isEntry: true, isDynamicEntry: false },
        'assets/index-A.js.map': { type: 'asset' },
        'service-worker.js': { type: 'asset' },
      }

      const parsed = parseEmbeddedManifest(emittedSource(runGenerateBundle(plugin, fakeBundle)))
      const allUrls = [...parsed.critical, ...parsed.optional]
      expect(allUrls.some((url) => url.endsWith('.map'))).toBe(false)
      expect(allUrls).not.toContain('/service-worker.js')
    })

    it('includes static non-entry chunks in critical and dynamic chunks in optional', () => {
      const plugin = createServiceWorkerPrecachePlugin({
        template: TEMPLATE,
        publicFiles: BASE_PUBLIC_FILES,
        indexHtml: '<html>app</html>',
      })
      const fakeBundle: FakeBundle = {
        'assets/index-A.js': { type: 'chunk', isEntry: true, isDynamicEntry: false },
        'assets/shared-C.js': { type: 'chunk', isEntry: false, isDynamicEntry: false },
        'assets/lazy-D.js': { type: 'chunk', isEntry: false, isDynamicEntry: true },
      }

      const parsed = parseEmbeddedManifest(emittedSource(runGenerateBundle(plugin, fakeBundle)))
      expect(parsed.critical).toContain('/assets/shared-C.js')
      expect(parsed.optional).toContain('/assets/lazy-D.js')
    })
  })
})
