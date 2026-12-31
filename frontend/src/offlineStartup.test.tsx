import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import App from './App'
import * as webauthn from './auth/webauthn'
import { loadCachedUser, saveCachedUser } from './auth/authCache'

vi.mock('./auth/webauthn')
vi.mock('./api/points', () => ({
  getMyPoints: vi.fn(async () => ({
    score: 0,
    rank: null,
    discoveries: 0,
    activeMembers: 1,
    raritySum: 0,
    bonusSum: 0,
    breakdown: [],
    rarityExplanation: '',
  })),
}))
vi.mock('./api/collection', () => ({
  getMyCollection: vi.fn(async () => []),
}))
vi.mock('./lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))
vi.mock('./offline/localCatalog', () => ({
  readLocalCollection: vi.fn(async () => []),
}))
vi.mock('./offline/CatalogueStore', () => ({
  getCatalogueStore: vi.fn(async () => ({
    memoryOnly: false,
    clearAll: vi.fn(async () => {}),
    getMeta: vi.fn(async () => ({
      key: 'sync',
      cursor: null,
      serverTime: null,
      lastSyncedAt: null,
      userId: null,
      schemaVersion: 1,
    })),
    applySyncResponse: vi.fn(async () => ({
      key: 'sync',
      cursor: 0,
      serverTime: '2026-12-30T12:00:00Z',
      lastSyncedAt: '2026-12-30T12:00:00Z',
      userId: 'test-user',
      schemaVersion: 1,
    })),
  })),
}))
vi.mock('./app/SyncStatus', () => ({
  default: () => <div data-testid="sync-status">sync-status</div>,
}))
vi.mock('./pwa/registerServiceWorker', () => ({
  onServiceWorkerUpdate: vi.fn((callback) => {
    callback(false)
    return () => {}
  }),
}))
vi.mock('./app/Onboarding', () => ({
  default: () => <div data-testid="onboarding">onboarding</div>,
}))
vi.mock('./app/RecoveryComplete', () => ({
  default: () => <div data-testid="recovery-complete">recovery</div>,
}))
vi.mock('./app/DeviceCheck', () => ({
  default: () => <div data-testid="device-check">device-check</div>,
}))
vi.mock('./app/InstallGuide', () => ({
  default: () => <div data-testid="install-guide">install-guide</div>,
}))
vi.mock('./app/AdminUsers', () => ({
  default: () => <div data-testid="admin-users">admin-users</div>,
}))
vi.mock('./app/ScannerTestPage', () => ({
  default: ({ offline }: { offline?: boolean }) => (
    <div data-testid="scanner-test-page">
      {/* Mirrors the real page: renders the offline hint inside its bottom panel. */}
      {offline && (
        <p>Offline — showing the last signed-in user. Server features need a connection.</p>
      )}
    </div>
  ),
}))
vi.mock('./scanner/ScanScreen', () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="scan-screen">
      scan-screen
      <button onClick={onClose}>close</button>
    </div>
  ),
}))
vi.mock('./app/OutboxScreen', () => ({
  default: ({ onBack }: { onBack?: () => void }) => (
    <div data-testid="outbox-screen">
      outbox-screen{onBack ? ' with-back' : ''}
      {onBack && <button onClick={onBack}>back</button>}
    </div>
  ),
}))
vi.mock('./app/PendingScansScreen', () => ({
  default: ({ onBack }: { onBack?: () => void }) => (
    <div data-testid="pending-scans-screen">
      pending-scans-screen{onBack ? ' with-back' : ''}
      {onBack && <button onClick={onBack}>back</button>}
    </div>
  ),
}))
vi.mock('./offline/PendingScans', () => ({
  clearPendingScans: vi.fn(async () => {}),
  listPendingScans: vi.fn(async () => []),
  PENDING_SCANS_CHANGED_EVENT: 'scanister:pending-scans-changed',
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

describe('Offline startup with cached user', () => {
  const originalLocation = window.location
  let originalOnLine: boolean

  afterEach(() => {
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    })
    Object.defineProperty(navigator, 'onLine', {
      value: originalOnLine,
      writable: true,
      configurable: true,
    })
  })

  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
    document.documentElement.removeAttribute('data-theme')
    window.history.replaceState({}, '', '/')
    originalOnLine = navigator.onLine
  })

  it('restores cached user on offline startup and shows offline hint', async () => {
    // First render: online, authenticated
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    const { unmount } = render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })

    // Cache should be saved
    expect(loadCachedUser()).not.toBeNull()

    unmount()

    // Second render: offline startup with cached user
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      writable: true,
      configurable: true,
    })

    vi.mocked(webauthn.getAuthStatus).mockRejectedValue(new TypeError('Load failed'))

    render(<App />)

    // Should show offline hint and cached user name, no error
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })

    expect(screen.getByText(/Offline — showing the last signed-in user/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    expect(await screen.findByTestId('signed-in-name')).toHaveTextContent('Alice')
  })

  it('shows error on offline startup when no cached user exists', async () => {
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      writable: true,
      configurable: true,
    })

    vi.mocked(webauthn.getAuthStatus).mockRejectedValue(new TypeError('Load failed'))

    render(<App />)

    // Should show friendly error message, not raw 'Load failed'
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByText('Load failed')).not.toBeInTheDocument()
  })

  it('Scan button navigates to /scan route when offline', async () => {
    // Cache a user first
    saveCachedUser(authenticatedUser)

    Object.defineProperty(navigator, 'onLine', {
      value: false,
      writable: true,
      configurable: true,
    })

    vi.mocked(webauthn.getAuthStatus).mockRejectedValue(new TypeError('Load failed'))

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Scan' })).toBeInTheDocument()
    })

    const scanButton = screen.getByRole('button', { name: 'Scan' })
    fireEvent.click(scanButton)

    // Should navigate to /scan and render ScanScreen
    await waitFor(() => {
      expect(screen.getByTestId('scan-screen')).toBeInTheDocument()
    })
  })

  it('renders ScannerTestPage when offline and path is /device-check/scan', async () => {
    saveCachedUser(authenticatedUser)

    Object.defineProperty(navigator, 'onLine', {
      value: false,
      writable: true,
      configurable: true,
    })

    vi.mocked(webauthn.getAuthStatus).mockRejectedValue(new TypeError('Load failed'))

    window.history.replaceState({}, '', '/device-check/scan')

    render(<App />)

    // Should show scanner test page and offline hint
    expect(await screen.findByTestId('scanner-test-page')).toBeInTheDocument()
    expect(screen.getByText(/Offline — showing the last signed-in user/)).toBeInTheDocument()
  })

  it('UNAUTHORIZED_EVENT clears cache and shows AuthScreen', async () => {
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

    // Cache should be set
    expect(loadCachedUser()).not.toBeNull()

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

    expect(loadCachedUser()).toBeNull()
  })

  it('logout clears cached user', async () => {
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

    // Cache should be set
    expect(loadCachedUser()).not.toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    fireEvent.click(await screen.findByRole('button', { name: 'Settings' }))

    const logoutButton = await screen.findByRole('button', { name: 'Log out' })
    fireEvent.click(logoutButton)

    await waitFor(() => {
      expect(webauthn.logout).toHaveBeenCalled()
    })

    // Cache should be cleared after logout
    expect(loadCachedUser()).toBeNull()
  })
})
