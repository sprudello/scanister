import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import App from './App'
import * as webauthn from './auth/webauthn'
import * as installPrompt from './pwa/installPrompt'

vi.mock('./auth/webauthn')
vi.mock('./pwa/registerServiceWorker', () => ({
  onServiceWorkerUpdate: vi.fn((callback) => {
    // Simulate no update available by default
    callback(false)
    return () => {}
  }),
}))
vi.mock('./app/Onboarding', () => ({
  default: ({ initialInviteToken }: { initialInviteToken?: string }) => (
    <div data-testid="onboarding">onboarding:{initialInviteToken ?? 'none'}</div>
  ),
}))
vi.mock('./app/RecoveryComplete', () => ({
  default: ({ token }: { token: string }) => (
    <div data-testid="recovery-complete">recovery:{token}</div>
  ),
}))
vi.mock('./app/DeviceCheck', () => ({
  default: () => <div data-testid="device-check">device-check</div>,
}))
vi.mock('./app/InstallGuide', () => ({
  default: ({ onDismiss }: { onDismiss?: () => void }) => (
    <div data-testid="install-guide">
      install-guide{onDismiss ? ' with-dismiss' : ''}
      {onDismiss && <button onClick={onDismiss}>dismiss</button>}
    </div>
  ),
}))
vi.mock('./app/AdminUsers', () => ({
  default: () => <div data-testid="admin-users">admin-users</div>,
}))
vi.mock('./app/ScannerTestPage', () => ({
  default: () => <div data-testid="scanner-test-page">scanner-test-page</div>,
}))
vi.mock('./pwa/installPrompt', () => ({
  initInstallPrompt: vi.fn(() => () => {}),
  onInstallPromptChange: vi.fn((cb: (available: boolean) => void) => {
    cb(false)
    return () => {}
  }),
  promptInstall: vi.fn().mockResolvedValue('accepted'),
}))

const authenticatedUser = { id: '1', displayName: 'Alice', role: 'ADMIN' } as const

describe('App', () => {
  const originalLocation = window.location

  afterEach(() => {
    // Some tests replace window.location with a stub; restore the real one so
    // later tests (e.g. history.replaceState routing) see a working location.
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    })
  })

  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    // Reset pathname to root for most tests. Done before any location stub is
    // installed so the real history API is used.
    window.history.replaceState({}, '', '/')
  })

  it('shows loading state initially', () => {
    vi.mocked(webauthn.getAuthStatus).mockReturnValue(new Promise(() => {}))
    render(<App />)
    expect(screen.getByText('Loading…')).toBeInTheDocument()
  })

  it('renders AuthScreen when not authenticated', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })
    render(<App />)
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show setup form since setupRequired is true
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders authenticated shell with tagline, nav and signed-in user', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    expect(screen.getByText('Drink can collection for friends.')).toBeInTheDocument()
    // Bottom nav labels
    expect(screen.getByRole('button', { name: 'Scan' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Catalogue' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Feed' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    // Default tab is Scan; switch to Me for account content
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    expect(await screen.findByText(/Signed in as/)).toBeInTheDocument()
    expect(screen.getByTestId('signed-in-name')).toHaveTextContent('Alice')
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
  })

  it('switches tab content when navigating', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Feed' })).toBeInTheDocument()
    })
    // Default tab shows the scanner test card (E0-S10/E0-S11 central scan button).
    expect(screen.getByText('Scanner test')).toBeInTheDocument()
    expect(screen.getByText(/The full scanner screen arrives in E1-S4/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Feed' }))
    expect(await screen.findByText('Feed coming in a later step.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Feed' })).toHaveAttribute('aria-current', 'page')

    fireEvent.click(screen.getByRole('button', { name: 'Catalogue' }))
    expect(await screen.findByText('Catalogue coming in a later step.')).toBeInTheDocument()
  })

  it('toggles theme and persists it to localStorage', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Toggle theme' })).toBeInTheDocument()
    })

    const toggle = screen.getByRole('button', { name: 'Toggle theme' })
    fireEvent.click(toggle)

    expect(document.documentElement.dataset.theme).toBe('light')
    expect(window.localStorage.getItem('scanister.theme')).toBe('light')

    fireEvent.click(toggle)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('scanister.theme')).toBe('dark')
  })

  it('logs out and returns to auth screen', async () => {
    vi.mocked(webauthn.getAuthStatus)
      .mockResolvedValueOnce({
        authenticated: true,
        setupRequired: false,
        user: { ...authenticatedUser },
      })
      .mockResolvedValueOnce({
        authenticated: false,
        setupRequired: false,
        user: null,
      })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])
    vi.mocked(webauthn.logout).mockResolvedValue(undefined)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const logoutButton = await screen.findByRole('button', { name: 'Log out' })
    fireEvent.click(logoutButton)

    await waitFor(() => {
      expect(webauthn.logout).toHaveBeenCalled()
    })

    // After logout, AuthScreen remounts and calls getAuthStatus again (second mock returns unauthenticated)
    expect(await screen.findByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()
  })

  it('shows an error state with retry when the auth status fetch fails', async () => {
    vi.mocked(webauthn.getAuthStatus).mockRejectedValueOnce(new Error('Network down'))
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Network down')
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders Onboarding when path starts with /invite/', () => {
    window.history.replaceState({}, '', '/invite/test-token-123')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('onboarding')).toBeInTheDocument()
    expect(screen.getByTestId('onboarding')).toHaveTextContent('onboarding:test-token-123')
  })

  it('renders RecoveryComplete when path starts with /recover/', () => {
    window.history.replaceState({}, '', '/recover/recovery-token-456')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('recovery-complete')).toBeInTheDocument()
    expect(screen.getByTestId('recovery-complete')).toHaveTextContent('recovery:recovery-token-456')
  })

  it('renders DeviceCheck when path is /device-check', () => {
    window.history.replaceState({}, '', '/device-check')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('device-check')).toBeInTheDocument()
  })

  it('renders DeviceCheck when path is /settings/device-check', () => {
    window.history.replaceState({}, '', '/settings/device-check')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('device-check')).toBeInTheDocument()
  })

  it('shows a device check link in the Me tab that navigates to /device-check', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      value: { ...window.location, pathname: '/', assign },
      writable: true,
      configurable: true,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const deviceCheckButton = await screen.findByRole('button', { name: 'Device check' })
    fireEvent.click(deviceCheckButton)

    expect(assign).toHaveBeenCalledWith('/device-check')
  })

  it('shows an install guide link in the Me tab that navigates to /install-guide', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      value: { ...window.location, pathname: '/', assign },
      writable: true,
      configurable: true,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const installGuideButton = await screen.findByRole('button', { name: 'Install guide' })
    fireEvent.click(installGuideButton)

    expect(assign).toHaveBeenCalledWith('/install-guide')
  })

  it('renders InstallGuide when path is /install-guide', () => {
    window.history.replaceState({}, '', '/install-guide')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('install-guide')).toBeInTheDocument()
    expect(screen.getByTestId('install-guide')).toHaveTextContent('install-guide with-dismiss')
  })

  it('renders normal app flow when path is root', async () => {
    window.history.replaceState({}, '', '/')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('onboarding')).not.toBeInTheDocument()
    expect(screen.queryByTestId('recovery-complete')).not.toBeInTheDocument()
  })

  it('shows Admin button in Me tab for ADMIN user and navigates to /admin', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      value: { ...window.location, pathname: '/', assign },
      writable: true,
      configurable: true,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const adminButton = await screen.findByRole('button', { name: 'Admin' })
    fireEvent.click(adminButton)

    expect(assign).toHaveBeenCalledWith('/admin')
  })

  it('does not show Admin button in Me tab for MEMBER user', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { id: '2', displayName: 'Bob', role: 'MEMBER' },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    await waitFor(() => {
      expect(screen.getByText(/Signed in as/)).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument()
  })

  it('renders AdminUsers when path is /admin and user is ADMIN', async () => {
    window.history.replaceState({}, '', '/admin')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('admin-users')).toBeInTheDocument()
    })
  })

  it('renders admin required error when path is /admin and user is MEMBER', async () => {
    window.history.replaceState({}, '', '/admin')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { id: '2', displayName: 'Bob', role: 'MEMBER' },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows install prompt button when available and calls promptInstall on click', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    // Override the mock to report install prompt is available
    vi.mocked(installPrompt.onInstallPromptChange).mockImplementation((cb) => {
      cb(true)
      return () => {}
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const installButton = await screen.findByRole('button', { name: 'Install app' })
    fireEvent.click(installButton)

    await waitFor(() => {
      expect(installPrompt.promptInstall).toHaveBeenCalled()
    })
  })

  it('shows Onboarding when invite button is clicked on AuthScreen', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: false,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'I have an invite code' })).toBeInTheDocument()
    })

    const inviteButton = screen.getByRole('button', { name: 'I have an invite code' })
    fireEvent.click(inviteButton)

    await waitFor(() => {
      expect(screen.getByTestId('onboarding')).toBeInTheDocument()
    })
  })

  it('Scan button navigates to /device-check/scan and does not show placeholder', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      value: { ...window.location, pathname: '/', assign },
      writable: true,
      configurable: true,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Scan' })).toBeInTheDocument()
    })

    // Should show scanner test card, not placeholder
    expect(screen.getByText('Scanner test')).toBeInTheDocument()
    expect(screen.queryByText('Scanner coming in a later step.')).not.toBeInTheDocument()

    const scanButton = screen.getByRole('button', { name: 'Scan' })
    fireEvent.click(scanButton)

    expect(assign).toHaveBeenCalledWith('/device-check/scan')
  })

  it('UNAUTHORIZED_EVENT clears user and cache and shows AuthScreen', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })

    // Cache the user
    const { saveCachedUser } = await import('./auth/authCache')
    saveCachedUser(authenticatedUser)

    // Simulate the real invalid session check after a 401: the server now reports
    // unauthenticated, so AuthScreen stays mounted instead of signing the user back in.
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: false,
      user: null,
    })

    // Dispatch unauthorized event
    window.dispatchEvent(new Event('scanister:unauthorized'))

    // Should clear cache and show AuthScreen
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()
    })

    const { loadCachedUser } = await import('./auth/authCache')
    expect(loadCachedUser()).toBeNull()
  })

  it('logout clears CACHED_USER_KEY from localStorage', async () => {
    vi.mocked(webauthn.getAuthStatus)
      .mockResolvedValueOnce({
        authenticated: true,
        setupRequired: false,
        user: { ...authenticatedUser },
      })
      .mockResolvedValueOnce({
        authenticated: false,
        setupRequired: false,
        user: null,
      })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])
    vi.mocked(webauthn.logout).mockResolvedValue(undefined)

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })

    // Cache should be set after successful auth status
    const { loadCachedUser } = await import('./auth/authCache')
    expect(loadCachedUser()).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const logoutButton = await screen.findByRole('button', { name: 'Log out' })
    fireEvent.click(logoutButton)

    await waitFor(() => {
      expect(webauthn.logout).toHaveBeenCalled()
    })

    // After logout, cache should be cleared
    expect(loadCachedUser()).toBeNull()
  })

  it('renders ScannerTestPage when path is /device-check/scan', () => {
    window.history.replaceState({}, '', '/device-check/scan')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('scanner-test-page')).toBeInTheDocument()
  })
})
