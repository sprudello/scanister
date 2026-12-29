/**
 * Test that install guide screenshot files exist in public/docs/images/install/.
 * Uses Vite's import.meta.glob to avoid node:fs dependencies.
 */

describe('Install guide screenshots', () => {
  it('has all four expected screenshot files in public directory', () => {
    // Use Vite glob to check that the files exist at build time
    const images = import.meta.glob('../../public/docs/images/install/*.png', {
      eager: true,
      query: '?url',
      import: 'default',
    })

    const filenames = Object.keys(images).map((path) => path.split('/').pop())

    expect(filenames).toContain('safari-add-to-home.png')
    expect(filenames).toContain('invite-code-copy.png')
    expect(filenames).toContain('passkey-registration.png')
    expect(filenames).toContain('push-permission.png')
    expect(filenames).toHaveLength(4)
  })
})
