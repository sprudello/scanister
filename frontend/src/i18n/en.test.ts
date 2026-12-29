import { en } from './en'

function collectLeafValues(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value === 'object' && value !== null) {
    return Object.values(value).flatMap(collectLeafValues)
  }
  return []
}

describe('en', () => {
  it('has non-empty strings for every leaf value', () => {
    const values = collectLeafValues(en)
    expect(values.length).toBeGreaterThan(0)
    for (const value of values) {
      expect(value.trim()).not.toBe('')
    }
  })

  it('contains the key strings used across the app', () => {
    expect(en.auth.title).toBe('Scanister')
    expect(en.auth.tagline).toBe('Drink can collection for friends.')
    expect(en.auth.loading).toBe('Loading…')
    expect(en.auth.setupPrompt).toBe('Create the first admin account to get started.')
    expect(en.auth.displayName).toBe('Display name')
    expect(en.auth.setupButton).toBe('Create admin account')
    expect(en.auth.loginButton).toBe('Sign in with passkey')
    expect(en.passkeys.title).toBe('Passkeys')
    expect(en.passkeys.empty).toBe('No passkeys yet. Add one below.')
    expect(en.passkeys.addButton).toBe('Add passkey')
    expect(en.passkeys.save).toBe('Save')
    expect(en.passkeys.delete).toBe('Delete')
    expect(en.nav.scan).toBe('Scan')
    expect(en.nav.catalogue).toBe('Catalogue')
    expect(en.nav.feed).toBe('Feed')
    expect(en.nav.me).toBe('Me')
    expect(en.theme.toggleLabel).toBe('Toggle theme')
    expect(en.common.retry).toBe('Retry')
    expect(en.logout).toBe('Log out')
  })
})
