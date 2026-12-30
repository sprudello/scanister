import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'
import {
  buildPrecacheManifest,
  hashContentBytes,
  hashContentText,
  renderServiceWorkerSource,
  SW_MANIFEST_MARKER,
  type BundleAssetInfo,
} from './serviceWorkerManifest'

/** Fixed public files whose content feeds the fingerprint (relative to publicDir). */
const FIXED_PUBLIC_FILES = [
  'manifest.json',
  'offline.html',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-512.png',
  'wasm/zxing_reader.wasm',
] as const

/** Options for {@link createServiceWorkerPrecachePlugin} (mainly for tests). */
export type ServiceWorkerPrecachePluginOptions = {
  /** Service worker template source; defaults to publicDir/service-worker.js. */
  template?: string
  /** In-memory public files keyed by path relative to the public dir. */
  publicFiles?: Record<string, Uint8Array | string>
  /** index.html source fixture; defaults to <root>/index.html read from disk. */
  indexHtml?: string
}

/** Convert a bundle/fixture source (string or bytes) into fingerprint text. */
function hashSource(source: string | Uint8Array): string {
  return typeof source === 'string' ? hashContentText(source) : hashContentBytes(source)
}

/** Read one public file as raw bytes; throws when the required file is missing. */
function readPublicBytes(publicDir: string, rel: string): Uint8Array {
  const path = resolve(publicDir, rel)
  if (!existsSync(path)) throw new Error(`Missing precache public file: ${rel}`)
  return readFileSync(path)
}

/**
 * Create a Vite plugin that embeds the precache manifest into service-worker.js.
 * The plugin collects all bundle entries, hashes index.html, the service worker
 * template and the fixed public shell files as a content fingerprint (public
 * files are always hashed as raw bytes so binary changes cannot be lost to text
 * decoding; the template hash ensures template-only edits bump the version),
 * builds a deterministic manifest, and emits a generated service-worker.js at
 * the dist root (overwriting the public copy). The build fails when index.html,
 * the template or any fixed public file is missing instead of embedding an
 * incomplete fingerprint. index.html comes from the `indexHtml` option fixture
 * or is read from the project root (Vite 8/Rolldown do not include it in the
 * generateBundle output); the template comes from the `template` option or is
 * read from publicDir/service-worker.js.
 */
export function createServiceWorkerPrecachePlugin(
  options?: ServiceWorkerPrecachePluginOptions,
): Plugin {
  let publicDir = ''
  let root = ''

  return {
    name: 'scanister-precache-manifest',
    configResolved(config) {
      root = config.root
      publicDir = config.publicDir || resolve(config.root, 'public')
    },
    generateBundle(_options, bundle) {
      const assets: BundleAssetInfo[] = Object.entries(bundle).map(([fileName, output]) => ({
        fileName,
        type: output.type,
        isEntry: output.type === 'chunk' ? output.isEntry : false,
        isDynamicEntry: output.type === 'chunk' ? output.isDynamicEntry : false,
      }))

      // Read the template first so a template-only change still bumps the version:
      // its content hash feeds the fingerprint below.
      let template: string
      if (options?.template !== undefined) {
        template = options.template
      } else {
        const templatePath = publicDir === '' ? '' : resolve(publicDir, 'service-worker.js')
        if (templatePath === '' || !existsSync(templatePath)) {
          throw new Error('Missing service worker template: public/service-worker.js')
        }
        template = readFileSync(templatePath, 'utf8')
      }

      // Vite 8/Rolldown write index.html separately from the JS/CSS bundle, so
      // it is not present in generateBundle; read it from the project root.
      let indexHtmlSource: string | Uint8Array
      if (options?.indexHtml !== undefined) {
        indexHtmlSource = options.indexHtml
      } else {
        const indexPath = root === '' ? '' : resolve(root, 'index.html')
        if (indexPath === '' || !existsSync(indexPath)) {
          throw new Error('Missing index.html in build output for precache fingerprint')
        }
        indexHtmlSource = readFileSync(indexPath)
      }

      const fingerprintParts: string[] = [
        `index:${hashSource(indexHtmlSource)}`,
        `template:${hashContentText(template)}`,
      ]
      for (const rel of FIXED_PUBLIC_FILES) {
        const provided = options?.publicFiles?.[rel]
        if (provided !== undefined) {
          fingerprintParts.push(`${rel}:${hashSource(provided)}`)
          continue
        }
        // Without configResolved (e.g. direct hook invocation in tests) the
        // public dir is unknown; fail loudly instead of guessing a path.
        if (publicDir === '') {
          throw new Error(`Missing precache public file: ${rel}`)
        }
        const bytes = readPublicBytes(publicDir, rel)
        fingerprintParts.push(`${rel}:${hashContentBytes(bytes)}`)
      }

      const manifest = buildPrecacheManifest(assets, {
        contentFingerprint: fingerprintParts.join('|'),
      })

      if (!template.includes(SW_MANIFEST_MARKER)) {
        throw new Error('Service worker template is missing the precache manifest marker')
      }
      const source = renderServiceWorkerSource(template, manifest)

      this.emitFile({
        type: 'asset',
        fileName: 'service-worker.js',
        source,
      })
    },
  }
}
