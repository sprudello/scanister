import { readFileSync } from 'node:fs'

// Read the source CSS directly so the assertions check the tokens as
// authored, not the built output. Vitest runs from the frontend/ directory
// (npm test / npx vitest), so a cwd-relative path is reliable here; a
// `?raw` import would return the Tailwind-processed CSS instead.
const css = readFileSync('src/index.css', 'utf8')

// Slice a CSS block by matching braces from its opening brace, so nested
// rules or later blocks cannot leak into the extracted token set.
function blockFrom(marker: string): string {
  const start = css.indexOf(marker)
  if (start === -1) throw new Error(`Marker ${marker} not found`)
  const open = css.indexOf('{', start)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    else if (css[i] === '}') {
      depth--
      if (depth === 0) return css.slice(start, i + 1)
    }
  }
  throw new Error(`Unbalanced braces after ${marker}`)
}

function tokenValue(block: string, name: string): string {
  const match = block.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))
  if (!match) throw new Error(`Token ${name} not found`)
  return match[1]
}

function luminance(hex: string): number {
  const clean = hex.replace('#', '')
  const channels = [0, 2, 4].map((i) => parseInt(clean.slice(i, i + 2), 16) / 255)
  const linear = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]
}

function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const darkBlock = blockFrom('@theme')
const lightBlock = blockFrom("html[data-theme='light']")

describe('theme tokens (E9-S2 contrast)', () => {
  it.each([
    ['dark', darkBlock],
    ['light', lightBlock],
  ])(
    '%s theme: body, muted, accent-text, danger and warning text meet WCAG AA 4.5:1',
    (_name, block) => {
      const surfaces = [tokenValue(block, '--color-canvas'), tokenValue(block, '--color-card')]
      for (const surface of surfaces) {
        expect(contrastRatio(tokenValue(block, '--color-text'), surface)).toBeGreaterThanOrEqual(
          4.5,
        )
        expect(
          contrastRatio(tokenValue(block, '--color-text-muted'), surface),
        ).toBeGreaterThanOrEqual(4.5)
        expect(
          contrastRatio(tokenValue(block, '--color-accent-text'), surface),
        ).toBeGreaterThanOrEqual(4.5)
        expect(contrastRatio(tokenValue(block, '--color-danger'), surface)).toBeGreaterThanOrEqual(
          4.5,
        )
        expect(
          contrastRatio(tokenValue(block, '--color-warning-text'), surface),
        ).toBeGreaterThanOrEqual(4.5)
      }
    },
  )

  it('gold fill keeps navy text at AA in both themes', () => {
    for (const block of [darkBlock, lightBlock]) {
      expect(contrastRatio('#141c30', tokenValue(block, '--color-accent'))).toBeGreaterThanOrEqual(
        4.5,
      )
    }
  })

  it('light theme darkens text-only tokens instead of reusing the gold fill', () => {
    expect(tokenValue(lightBlock, '--color-accent-text')).not.toBe(
      tokenValue(lightBlock, '--color-accent'),
    )
    expect(tokenValue(lightBlock, '--color-danger')).not.toBe('#f87171')
  })
})

describe('global accessibility rules (E9-S2)', () => {
  it('keeps a 16px minimum font-size for inputs, selects and textareas', () => {
    expect(css).toMatch(/input,\s*select,\s*textarea\s*\{[^}]*font-size:\s*16px/)
  })

  it('keeps a global focus-visible outline', () => {
    expect(css).toMatch(/:focus-visible\s*\{[^}]*outline:\s*2px solid/)
  })

  it('reduces motion, including scroll behaviour, under prefers-reduced-motion', () => {
    const block = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'))
    expect(block).toContain('transition-duration: 0.01ms !important')
    expect(block).toContain('animation-duration: 0.01ms !important')
    expect(block).toContain('animation-iteration-count: 1 !important')
    expect(block).toContain('scroll-behavior: auto !important')
  })

  it('keeps top and bottom safe-area padding on the phone-width shell', () => {
    expect(css).toContain('padding-top: calc(24px + env(safe-area-inset-top))')
    expect(css).toContain('padding-bottom: calc(96px + env(safe-area-inset-bottom))')
  })
})
