import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import AuthScreen from './AuthScreen'
import * as webauthn from './webauthn'

vi.mock('./webauthn')

describe('AuthScreen', () => {
  const mockOnAuthenticated = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(webauthn.getAuthStatus).mockReturnValue(new Promise(() => {}))
    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('renders setup form when setupRequired is true', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    expect(screen.getByText('Create the first admin account to get started.')).toBeInTheDocument()
    expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create admin account' })).toBeInTheDocument()
  })

  it('renders login button when setupRequired is false', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: false,
      user: null,
    })

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    expect(screen.getByText('Sign in with your passkey.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()
  })

  it('calls onAuthenticated if already authenticated', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { id: '1', displayName: 'Alice', role: 'ADMIN' },
    })

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(mockOnAuthenticated).toHaveBeenCalledWith({
        id: '1',
        displayName: 'Alice',
        role: 'ADMIN',
      })
    })
  })

  it('submits setup form and calls setupAdmin', async () => {
    vi.mocked(webauthn.getAuthStatus)
      .mockResolvedValueOnce({
        authenticated: false,
        setupRequired: true,
        user: null,
      })
      .mockResolvedValueOnce({
        authenticated: true,
        setupRequired: false,
        user: { id: '1', displayName: 'Alice', role: 'ADMIN' },
      })
    vi.mocked(webauthn.setupAdmin).mockResolvedValue(undefined)

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Alice' } })

    const submitButton = screen.getByRole('button', { name: 'Create admin account' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(webauthn.setupAdmin).toHaveBeenCalledWith('Alice')
    })

    await waitFor(() => {
      expect(mockOnAuthenticated).toHaveBeenCalledWith({
        id: '1',
        displayName: 'Alice',
        role: 'ADMIN',
      })
    })
  })

  it('calls loginWithPasskey when login button is clicked', async () => {
    vi.mocked(webauthn.getAuthStatus)
      .mockResolvedValueOnce({
        authenticated: false,
        setupRequired: false,
        user: null,
      })
      .mockResolvedValueOnce({
        authenticated: true,
        setupRequired: false,
        user: { id: '1', displayName: 'Alice', role: 'ADMIN' },
      })
    vi.mocked(webauthn.loginWithPasskey).mockResolvedValue(undefined)

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()
    })

    const loginButton = screen.getByRole('button', { name: 'Sign in with passkey' })
    fireEvent.click(loginButton)

    await waitFor(() => {
      expect(webauthn.loginWithPasskey).toHaveBeenCalled()
    })

    await waitFor(() => {
      expect(mockOnAuthenticated).toHaveBeenCalledWith({
        id: '1',
        displayName: 'Alice',
        role: 'ADMIN',
      })
    })
  })

  it('shows error message when setup fails', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })
    vi.mocked(webauthn.setupAdmin).mockRejectedValue(new Error('Setup failed'))

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Alice' } })

    const submitButton = screen.getByRole('button', { name: 'Create admin account' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Setup failed')
    })
  })

  it('shows error message when login fails', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: false,
      user: null,
    })
    vi.mocked(webauthn.loginWithPasskey).mockRejectedValue(new Error('Login failed'))

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()
    })

    const loginButton = screen.getByRole('button', { name: 'Sign in with passkey' })
    fireEvent.click(loginButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Login failed')
    })
  })

  it('calls onInvite when invite button is clicked', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: false,
      user: null,
    })

    const mockOnInvite = vi.fn()

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} onInvite={mockOnInvite} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'I have an invite code' })).toBeInTheDocument()
    })

    const inviteButton = screen.getByRole('button', { name: 'I have an invite code' })
    fireEvent.click(inviteButton)

    expect(mockOnInvite).toHaveBeenCalled()
  })

  it('shows friendly offline message when initial getAuthStatus fails with network error', async () => {
    vi.mocked(webauthn.getAuthStatus).mockRejectedValue(new TypeError('Load failed'))

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
    })
  })

  it('shows friendly offline message when login fails with network error', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: false,
      user: null,
    })
    vi.mocked(webauthn.loginWithPasskey).mockRejectedValue(new TypeError('Failed to fetch'))

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()
    })

    const loginButton = screen.getByRole('button', { name: 'Sign in with passkey' })
    fireEvent.click(loginButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
    })
  })

  it('shows friendly offline message when setup fails with network error', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })
    vi.mocked(webauthn.setupAdmin).mockRejectedValue(new TypeError('Load failed'))

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Alice' } })

    const submitButton = screen.getByRole('button', { name: 'Create admin account' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'You appear to be offline. Check your connection and try again.',
      )
    })
  })

  it('disables button and shows loading state while login is pending', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: false,
      user: null,
    })
    vi.mocked(webauthn.loginWithPasskey).mockReturnValue(new Promise(() => {}))

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()
    })

    const loginButton = screen.getByRole('button', { name: 'Sign in with passkey' })
    fireEvent.click(loginButton)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Signing in…/ })).toBeDisabled()
    })
    expect(screen.getByRole('button', { name: /Signing in…/ })).toHaveAttribute('aria-busy', 'true')
  })

  it('disables button and shows loading state while setup is pending', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })
    vi.mocked(webauthn.setupAdmin).mockReturnValue(new Promise(() => {}))

    render(<AuthScreen onAuthenticated={mockOnAuthenticated} />)

    await waitFor(() => {
      expect(screen.getByLabelText('Display name')).toBeInTheDocument()
    })

    const input = screen.getByLabelText('Display name')
    fireEvent.change(input, { target: { value: 'Alice' } })

    const submitButton = screen.getByRole('button', { name: 'Create admin account' })
    fireEvent.click(submitButton)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Creating…/ })).toBeDisabled()
    })
    expect(screen.getByRole('button', { name: /Creating…/ })).toHaveAttribute('aria-busy', 'true')
  })
})
