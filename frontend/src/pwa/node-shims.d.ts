// Minimal ambient declarations for the small Node API surface used by the
// service worker precache Vite plugin, so the project does not need @types/node.
// Included via tsconfig.node.json (vite.config.ts build) and picked up by the
// app tsconfig through its "src" include.

declare module 'node:fs' {
  export function readFileSync(path: string): Uint8Array
  export function readFileSync(path: string, encoding: 'utf8'): string
  export function existsSync(path: string): boolean
}

declare module 'node:path' {
  export function resolve(...parts: string[]): string
}
