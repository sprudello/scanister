// Build-time precache manifest helpers for the service worker shell.
// Pure ES only (no crypto, no Node/DOM APIs) so this module can be imported
// from both the app bundle and vite.config.ts without extra dependencies.
//
// The Vite build embeds the manifest JSON directly into public/service-worker.js
// by replacing SW_MANIFEST_MARKER in the template source; there is no separate
// precache-manifest.js file anymore. Because the manifest literal lives inside
// the worker script itself, any change to the manifest (or its version) changes
// the worker bytes, which is what browsers use to detect service worker updates.

export const SW_CACHE_PREFIX = 'scanister-shell-'

/** Version used when no build precache manifest is available. */
export const SW_FALLBACK_VERSION = 'fallback'

/** Core app-shell URLs always precached, regardless of build output. */
export const SHELL_CORE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/offline.html',
  '/icon-192.png',
  '/icon-512.png',
  '/icon-maskable-512.png',
] as const

/** Scanner WASM binary; precached lazily (optional), never blocking the shell. */
export const SCANNER_WASM_URL = '/wasm/zxing_reader.wasm'

/**
 * Marker inside the service worker template that the build replaces with the
 * embedded manifest JSON literal. The marker is the comment only; the render
 * step also consumes any whitespace and the `null` placeholder that follows it,
 * so the replacement yields a complete assignment (`const X = {...};`). The
 * marker must appear exactly once in the template.
 */
export const SW_MANIFEST_MARKER = '/*__SCANISTER_PRECACHE_MANIFEST__*/'

export type PrecacheManifest = {
  version: string
  critical: string[]
  optional: string[]
}

/** Minimal view of a Vite output bundle entry used to build the manifest. */
export type BundleAssetInfo = {
  fileName: string
  type?: 'chunk' | 'asset'
  isEntry?: boolean
  isDynamicEntry?: boolean
}

/** Options for {@link buildPrecacheManifest}. */
export type BuildPrecacheOptions = {
  /** Content fingerprint of the inputs; changing it changes the version. */
  contentFingerprint?: string
}

/** File names emitted by the build that must never appear in the manifest. */
const IGNORED_FILE_NAMES = new Set(['service-worker.js', 'precache-manifest.js'])

/**
 * Deterministic FNV-1a 64-bit hash over URLs sorted and joined with newlines.
 * Returns 16 lowercase hex characters. No crypto import (must run in the Vite
 * build process as well as browser tests). The 64-bit space makes accidental
 * collisions between different precache inputs practically impossible.
 */
export function hashPrecacheUrls(urls: string[]): string {
  const joined = [...urls].sort().join('\n')
  return fnv1aHash(joined)
}

/** FNV-1a core shared by all hashing helpers; returns 16 lowercase hex chars. */
function fnv1aHash(text: string): string {
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i))
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return hash.toString(16).padStart(16, '0')
}

/** Deterministic FNV-1a 64-bit hash over raw bytes; returns 16 lowercase hex chars. */
export function hashContentBytes(bytes: Uint8Array): string {
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < bytes.length; i++) {
    hash ^= BigInt(bytes[i])
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn
  }
  return hash.toString(16).padStart(16, '0')
}

/** Deterministic FNV-1a 64-bit hash over text char codes; returns 16 lowercase hex chars. */
export function hashContentText(text: string): string {
  return fnv1aHash(text)
}

/** True when a bundle file name should be excluded from the manifest. */
function isIgnoredAsset(fileName: string): boolean {
  if (IGNORED_FILE_NAMES.has(fileName)) return true
  return fileName.endsWith('.map')
}

/** True when a bundle file name belongs in the precache manifest. */
function isIncludedBundleAsset(fileName: string): boolean {
  return !isIgnoredAsset(fileName) && fileName.startsWith('assets/')
}

/**
 * Build the precache manifest from Vite bundle output.
 *
 * - critical: shell core URLs (order preserved) followed by all non-dynamic
 *   bundle asset URLs, sorted alphabetically for determinism.
 * - optional: dynamic-entry bundle asset URLs (e.g. the scanner chunk) sorted
 *   alphabetically, plus the scanner WASM URL appended once.
 * - version: `v1-<hash>` over the sorted unique union of both lists plus the
 *   optional content fingerprint (`content:<fingerprint>`), so a change in
 *   file contents changes the version even when the URLs stay the same.
 */
export function buildPrecacheManifest(
  assets: BundleAssetInfo[],
  options?: BuildPrecacheOptions,
): PrecacheManifest {
  const criticalBundleUrls = new Set<string>()
  const optionalBundleUrls = new Set<string>()

  for (const asset of assets) {
    if (!isIncludedBundleAsset(asset.fileName)) continue
    const url = '/' + asset.fileName
    if (asset.isDynamicEntry === true) {
      optionalBundleUrls.add(url)
    } else {
      criticalBundleUrls.add(url)
    }
  }

  const critical: string[] = [...SHELL_CORE_URLS]
  for (const url of [...criticalBundleUrls].sort()) {
    if (!critical.includes(url)) critical.push(url)
  }

  const optional: string[] = []
  for (const url of [...optionalBundleUrls].sort()) {
    if (!optional.includes(url)) optional.push(url)
  }
  if (!optional.includes(SCANNER_WASM_URL)) optional.push(SCANNER_WASM_URL)

  const versionInput = [...new Set([...critical, ...optional])]
  if (options?.contentFingerprint) {
    versionInput.push(`content:${options.contentFingerprint}`)
  }
  const version = `v1-${hashPrecacheUrls(versionInput)}`

  return { version, critical, optional }
}

/**
 * Render the service worker source by replacing the manifest marker in the
 * template with the embedded manifest JSON literal. The marker must appear
 * exactly once and be followed (after optional whitespace) by the `null`
 * placeholder it replaces; otherwise the build fails loudly instead of shipping
 * a worker that silently falls back to stale caches.
 */
export function renderServiceWorkerSource(template: string, manifest: PrecacheManifest): string {
  const markerCount = template.split(SW_MANIFEST_MARKER).length - 1
  if (markerCount !== 1) {
    throw new Error('Service worker template is missing the precache manifest marker')
  }
  const escaped = SW_MANIFEST_MARKER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(escaped + '\\s*null')
  if (!pattern.test(template)) {
    throw new Error('Service worker template is missing the precache manifest marker')
  }
  // U+2028/U+2029 are valid JSON but were historically invalid inside JS string
  // literals; escape them so the embedded literal stays safe in every parser.
  const json = JSON.stringify({
    version: manifest.version,
    critical: manifest.critical,
    optional: manifest.optional,
  })
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  // Function replacer so `$&`, `$$` and `$'` inside URLs are inserted literally
  // instead of being interpreted as replacement patterns.
  return template.replace(pattern, () => json)
}
