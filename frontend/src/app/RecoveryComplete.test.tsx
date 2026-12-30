import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import RecoveryComplete from './RecoveryComplete'

describe('RecoveryComplete', () => {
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
    render(<RecoveryComplete token="test-token" onAuthenticated={mockOnAuthenticated} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('shows error state when recovery fetch fails', async () => {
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

    render(<RecoveryComplete token="invalid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows recovery form when recovery is valid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              valid: true,
              displayName: 'Test User',
              expiresAt: '2025-12-31T23:59:59Z',
              publicKey: {
                challenge: 'dGVzdA',
                rp: { name: 'Scanister' },
                user: { id: 'dXNlcg', name: 'testuser', displayName: 'Test User' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    )

    render(<RecoveryComplete token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByText('Test User')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Register new passkey' })).toBeInTheDocument()
  })

  it('completes recovery flow successfully', async () => {
    const mockFetch = vi.fn()
    let callCount = 0

    mockFetch.mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        // Initial recovery fetch
        return Promise.resolve(
          new Response(
            JSON.stringify({
              valid: true,
              displayName: 'Test User',
              expiresAt: '2025-12-31T23:59:59Z',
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
        // Complete recovery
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

    render(<RecoveryComplete token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Register new passkey' })).toBeInTheDocument()
    })

    const registerButton = screen.getByRole('button', { name: 'Register new passkey' })
    fireEvent.click(registerButton)

    await waitFor(() => {
      expect(mockOnAuthenticated).toHaveBeenCalledWith({
        id: '1',
        displayName: 'Test User',
        role: 'MEMBER',
      })
    })
  })

  it('shows error when completion response lacks a valid user', async () => {
    const mockFetch = vi.fn()
    let callCount = 0

    mockFetch.mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              valid: true,
              displayName: 'Test User',
              expiresAt: '2025-12-31T23:59:59Z',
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
          new Response(JSON.stringify({ authenticated: false }), {
            status: 200,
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

    render(<RecoveryComplete token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Register new passkey' })).toBeInTheDocument()
    })

    const registerButton = screen.getByRole('button', { name: 'Register new passkey' })
    fireEvent.click(registerButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(mockOnAuthenticated).not.toHaveBeenCalled()
  })

  it('shows error when passkey creation fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(
            JSON.stringify({
              valid: true,
              displayName: 'Test User',
              expiresAt: '2025-12-31T23:59:59Z',
              publicKey: {
                challenge: 'dGVzdA',
                rp: { name: 'Scanister' },
                user: { id: 'dXNlcg', name: 'testuser', displayName: 'Test User' },
                pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        ),
      ),
    )

    vi.mocked(navigator.credentials.create).mockRejectedValue(new Error('User cancelled'))

    render(<RecoveryComplete token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Register new passkey' })).toBeInTheDocument()
    })

    const registerButton = screen.getByRole('button', { name: 'Register new passkey' })
    fireEvent.click(registerButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows error when recovery completion fails', async () => {
    const mockFetch = vi.fn()
    let callCount = 0

    mockFetch.mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              valid: true,
              displayName: 'Test User',
              expiresAt: '2025-12-31T23:59:59Z',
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
          new Response(JSON.stringify({ error: { message: 'Recovery failed' } }), {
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

    render(<RecoveryComplete token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Register new passkey' })).toBeInTheDocument()
    })

    const registerButton = screen.getByRole('button', { name: 'Register new passkey' })
    fireEvent.click(registerButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows friendly offline message when recovery fetch fails with network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))),
    )

    render(<RecoveryComplete token="test-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
    })
  })

  it('shows friendly offline message when register fails with network error', async () => {
    const mockFetch = vi.fn()
    let callCount = 0

    mockFetch.mockImplementation(() => {
      callCount++
      if (callCount === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              valid: true,
              displayName: 'Test User',
              expiresAt: '2025-12-31T23:59:59Z',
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

    render(<RecoveryComplete token="valid-token" onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Register new passkey' })).toBeInTheDocument()
    })

    const registerButton = screen.getByRole('button', { name: 'Register new passkey' })
    fireEvent.click(registerButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
    })
  })
})
