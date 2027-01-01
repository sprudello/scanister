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
    expect(en.me.settings).toBe('Settings')
    expect(en.me.latestCans).toBe('Latest cans')
    expect(en.me.discoveriesCountOne).toBe('1 discovery')
    expect(en.settings.title).toBe('Settings')
    expect(en.settings.sectionAccount).toBe('Account')
    expect(en.settings.appearance).toBe('Appearance')
    expect(en.sync.title).toBe('Sync')
    expect(en.deleteAccount.back).toBe('Back to Settings')
    expect(en.points.rarityExplanation).toContain('10-point bonus')
    expect(en.inviteCreate.title).toBe('Invite someone')
    expect(en.inviteCreate.description).toBe(
      'Create an invite link for a friend. Each link works once and expires automatically.',
    )
    expect(en.inviteCreate.createButton).toBe('Create invite link')
    expect(en.inviteCreate.creating).toBe('Creating…')
    expect(en.inviteCreate.createdLabel).toBe('Invite link (share securely):')
    expect(en.inviteCreate.expires).toBe('Expires {date}')
    expect(en.inviteCreate.shareButton).toBe('Share')
    expect(en.inviteCreate.shareTitle).toBe('Scanister invite')
    expect(en.inviteCreate.errors.createFailed).toBe('Failed to create invite link')
    expect(en.inviteCreate.errors.copyFailed).toBe('Failed to copy to clipboard')
    expect(en.inviteCreate.errors.shareFailed).toBe('Failed to share invite link')
    expect(en.photoCapture.errors.unsupportedFormat).toBe(
      "This photo format isn't supported on this device. Please take the photo with the camera or choose a JPG photo.",
    )
    expect(en.outbox.errors.PHOTO_TOO_LARGE).toBe(
      'The photo is too large. Please choose a smaller photo.',
    )
    expect(en.outbox.errors.PHOTO_INVALID_IMAGE).toBe(
      'This photo could not be read. Please choose another photo or take a new one.',
    )
    expect(en.outbox.errors.PHOTO_INVALID_TYPE).toBe(
      'This photo format is not supported. Please choose a JPG, PNG or WebP photo.',
    )
    expect(en.outbox.errors.PHOTO_DIMENSION_INVALID).toBe(
      'The photo dimensions are not supported. Please choose another photo.',
    )
    expect(en.outbox.errors.PHOTO_STORAGE_FAILED).toBe('The photo could not be stored.')
    expect('PHOTO_METADATA_REJECTED' in en.outbox.errors).toBe(false)
  })
})
