import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import InviteAccept from './InviteAccept'

describe('InviteAccept', () => {
  const mockOnAuthenticated = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    // Stub WebAuthn support
    Object.defineProperty(window, 'PublicKeyCredential', {
      value: function PublicKeyCredential() {},
      configurable: true,
    })
    Object.defineProperty(navigator, 'credentials', {
      value: { create: vi.fn() },
      writable: true,
      configurable: true,
    })
  })

  afterEach(() => {
    Reflect.deleteProperty(window, 'PublicKeyCredential')
    vi.unstubAllGlobals()
  })

  it('shows loading state initially', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})), // Never resolves
    )
    render(<InviteAccept token="test-token" onAuthenticated={mockOnAuthenticated} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('shows error state when invite fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'Invalid or expired token' } }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    )

    render(<InviteAccept token="invalid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows form when invite is valid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ valid: true, expiresAt: '2025-12-31T23:59:59Z' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    )

    render(<InviteAccept token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Accept invite' })).toBeInTheDocument()
  })

  it('submits form and completes authentication flow', async () => {
    const mockFetch = vi.fn()
    let callCount = 0

    mockFetch.mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        // Initial invite fetch
        return Promise.resolve(
          new Response(JSON.stringify({ valid: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (callCount === 2) {
        // Accept invite -> returns publicKey options
        return Promise.resolve(
          new Response(
            JSON.stringify({
              publicKey: {
                challenge: 'dGVzdA',
                rp: { name: 'Scanister' },
                user: { id: 'dXNlcg', name: 'testuser', displayName: 'Test User' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      } else {
        // Complete authentication
        return Promise.resolve(
          new Response(
            JSON.stringify({
              authenticated: true,
              user: { id: '1', displayName: 'Test User', role: 'MEMBER' },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    const mockCredential = {
      id: 'cred-123',
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer,
        attestationObject: new Uint8Array([97, 116, 116]).buffer,
        getTransports: () => ['internal'],
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    vi.mocked(navigator.credentials.create).mockResolvedValue(mockCredential)

    render(<InviteAccept token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Test User' } })

    const submitButton = screen.getByRole('button', { name: 'Accept invite' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(mockOnAuthenticated).toHaveBeenCalledWith({
        id: '1',
        displayName: 'Test User',
        role: 'MEMBER',
      })
    })
  })

  it('shows error when passkey creation fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((url) => {
        if (url.includes('/invite/') && !url.includes('/accept')) {
          return Promise.resolve(
            new Response(JSON.stringify({ valid: true }), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          )
        } else if (url.includes('/accept')) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                publicKey: {
                  challenge: 'dGVzdA',
                  rp: { name: 'Scanister' },
                  user: { id: 'dXNlcg', name: 'testuser', displayName: 'Test User' },
                  pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
                },
              }),
              { status: 200, headers: { 'Content-Type': 'application/json' } },
            ),
          )
        }
        return Promise.resolve(new Response('{}', { status: 200 }))
      }),
    )

    vi.mocked(navigator.credentials.create).mockRejectedValue(new Error('User cancelled'))

    render(<InviteAccept token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Test User' } })

    const submitButton = screen.getByRole('button', { name: 'Accept invite' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows error when complete authentication fails', async () => {
    const mockFetch = vi.fn()
    let callCount = 0

    mockFetch.mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        return Promise.resolve(
          new Response(JSON.stringify({ valid: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (callCount === 2) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              publicKey: {
                challenge: 'dGVzdA',
                rp: { name: 'Scanister' },
                user: { id: 'dXNlcg', name: 'testuser', displayName: 'Test User' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'Authentication failed' } }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    const mockCredential = {
      id: 'cred-123',
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer,
        attestationObject: new Uint8Array([97, 116, 116]).buffer,
        getTransports: () => ['internal'],
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    vi.mocked(navigator.credentials.create).mockResolvedValue(mockCredential)

    render(<InviteAccept token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Test User' } })

    const submitButton = screen.getByRole('button', { name: 'Accept invite' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows friendly offline message when invite fetch fails with network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )

    render(<InviteAccept token="test-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
    })
  })

  it('shows friendly offline message when accept fails with network error', async () => {
    const mockFetch = vi.fn()
    let callCount = 0

    mockFetch.mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        return Promise.resolve(
          new Response(JSON.stringify({ valid: true }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.reject(new TypeError('Load failed'))
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    const mockCredential = {
      id: 'cred-123',
      rawId: new Uint8Array([1, 2, 3]).buffer,
      type: 'public-key' as PublicKeyCredentialType,
      response: {
        clientDataJSON: new Uint8Array([99, 108, 105]).buffer,
        attestationObject: new Uint8Array([97, 116, 116]).buffer,
        getTransports: () => ['internal'],
      },
      getClientExtensionResults: () => ({}),
    } as unknown as PublicKeyCredential

    vi.mocked(navigator.credentials.create).mockResolvedValue(mockCredential)

    render(<InviteAccept token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Test User' } })

    const submitButton = screen.getByRole('button', { name: 'Accept invite' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
    })
  })
})
