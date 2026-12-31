import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import App from './App'
import * as webauthn from './auth/webauthn'
import * as installPrompt from './pwa/installPrompt'
import * as pointsApi from './api/points'
import * as collectionApi from './api/collection'
import * as localCatalog from './offline/localCatalog'
import { en } from './i18n/en'

vi.mock('./auth/webauthn')
vi.mock('./api/points', () => ({
  getMyPoints: vi.fn(),
  getRanking: vi.fn(async () => []),
}))
vi.mock('./api/collection', () => ({
  getMyCollection: vi.fn(),
}))
vi.mock('./offline/localCatalog', () => ({
  readLocalCollection: vi.fn(async () => []),
}))
vi.mock('./lib/useOnlineStatus', () => ({
  default: () => true,
}))
vi.mock('./settings/SyncScreen', () => ({
  default: ({ manager }: { manager: unknown }) => (
    <div data-testid="sync-screen">sync-screen:{manager ? 'with-manager' : 'no-manager'}</div>
  ),
}))
vi.mock('./components/settings/PasskeyList', () => ({
  default: () => <div data-testid="passkey-list">passkey-list</div>,
}))
vi.mock('./settings/InviteScreen', () => ({
  default: () => <div data-testid="invite-screen">invite-screen</div>,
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
  default: ({ onBack }: { onBack?: () => void }) => (
    <div data-testid="device-check">
      device-check{onBack ? ' with-back' : ''}
      {onBack && <button onClick={onBack}>back</button>}
    </div>
  ),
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
  default: ({ onBack }: { onBack?: () => void }) => (
    <div data-testid="admin-users">
      admin-users{onBack ? ' with-back' : ''}
      {onBack && <button onClick={onBack}>back</button>}
    </div>
  ),
}))
vi.mock('./app/About', () => ({
  default: ({ onBack }: { onBack?: () => void }) => (
    <div data-testid="about-page">
      about-page{onBack ? ' with-back' : ''}
      {onBack && <button onClick={onBack}>back</button>}
    </div>
  ),
}))
vi.mock('./app/ScannerTestPage', () => ({
  default: () => <div data-testid="scanner-test-page">scanner-test-page</div>,
}))
vi.mock('./scanner/ScanScreen', () => ({
  default: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="scan-screen">
      scan-screen
      <button onClick={onClose}>close</button>
    </div>
  ),
}))
vi.mock('./collection/EditionPage', () => ({
  default: ({
    editionId,
    initialShowFindForm,
  }: {
    editionId: string
    initialShowFindForm?: boolean
  }) => (
    <div data-testid="edition-page">
      edition-page:{editionId}:addFind={initialShowFindForm ? 'true' : 'false'}
    </div>
  ),
}))
vi.mock('./collection/MyCollection', () => ({
  default: () => <div data-testid="my-collection">my-collection</div>,
}))
vi.mock('./collection/MemberCollection', () => ({
  default: ({ userId }: { userId: string }) => (
    <div data-testid="member-collection" data-user-id={userId}>
      member-collection
    </div>
  ),
}))
vi.mock('./collection/WishList', () => ({
  default: () => <div data-testid="wish-list">wish-list</div>,
}))
vi.mock('./catalog/BrandList', () => ({
  default: () => <div data-testid="brand-list">brand-list</div>,
}))
vi.mock('./search/SearchScreen', () => ({
  default: () => <div data-testid="search-screen">search-screen</div>,
}))
vi.mock('./catalog/FlavourList', () => ({
  default: ({ brandId }: { brandId: string }) => (
    <div data-testid="flavour-list">flavour-list:{brandId}</div>
  ),
}))
vi.mock('./catalog/FlavourPage', () => ({
  default: ({ flavourId }: { flavourId: string }) => (
    <div data-testid="flavour-page">flavour-page:{flavourId}</div>
  ),
}))
vi.mock('./catalog/CreateEditionFlow', () => ({
  default: ({
    ean,
    prefilledName,
    prefilledBrand,
    source,
    prefilledFlavourId,
    prefilledBrandName,
    prefilledFlavourName,
    openNewEdition,
    returnTo,
  }: {
    ean?: string
    prefilledName?: string
    prefilledBrand?: string
    source?: string
    prefilledFlavourId?: string
    prefilledBrandName?: string
    prefilledFlavourName?: string
    openNewEdition?: boolean
    returnTo?: string
  }) => (
    <div data-testid="create-edition-flow">
      create-edition-flow:{ean ?? 'none'}:{prefilledName ?? 'none'}:{prefilledBrand ?? 'none'}:
      {source ?? 'none'}:flavourId={prefilledFlavourId ?? 'none'}:brandName=
      {prefilledBrandName ?? 'none'}:flavourName={prefilledFlavourName ?? 'none'}:openNew=
      {openNewEdition ? 'true' : 'false'}:returnTo={returnTo ?? 'none'}
    </div>
  ),
}))
vi.mock('./app/OutboxScreen', () => ({
  default: ({ onBack, onSynced }: { onBack?: () => void; onSynced?: () => void }) => (
    <div data-testid="outbox-screen">
      outbox-screen{onBack ? ' with-back' : ''}
      {onBack && <button onClick={onBack}>back</button>}
      {onSynced && <button onClick={onSynced}>synced</button>}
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
vi.mock('./points/PointsBreakdown', () => ({
  default: () => <div data-testid="points-breakdown">points-breakdown</div>,
}))
vi.mock('./points/Leaderboard', () => ({
  default: () => <div data-testid="leaderboard">leaderboard</div>,
}))
vi.mock('./achievement/AchievementsScreen', () => ({
  default: () => <div data-testid="achievements-screen">achievements-screen</div>,
}))
vi.mock('./wrapped/WrappedScreen', () => ({
  default: () => <div data-testid="wrapped-screen">wrapped-screen</div>,
}))
vi.mock('./wrapped/WrappedBanner', () => ({
  default: () => <div data-testid="wrapped-banner-mock">wrapped-banner-mock</div>,
}))
vi.mock('./feed/FeedScreen', () => ({
  default: () => <div data-testid="feed-screen">feed-screen</div>,
}))
vi.mock('./push/PushSettings', () => ({
  default: () => <div data-testid="push-settings">push-settings</div>,
}))
vi.mock('./account/DeleteAccount', () => ({
  default: ({
    displayName,
    onBack,
    onDeleted,
  }: {
    displayName: string
    onBack?: () => void
    onDeleted: () => void
  }) => (
    <div data-testid="delete-account">
      delete-account:{displayName}
      {onBack && <button onClick={onBack}>back</button>}
      <button onClick={onDeleted}>confirm-delete</button>
    </div>
  ),
}))
vi.mock('./offline/PendingScans', () => ({
  clearPendingScans: vi.fn(async () => {}),
}))
vi.mock('./offline/Outbox', async () => {
  const actual = await vi.importActual<typeof import('./offline/Outbox')>('./offline/Outbox')
  return { ...actual, dispatchOutboxChanged: vi.fn() }
})
vi.mock('./app/PendingBanner', () => ({
  default: ({ active }: { active?: boolean }) =>
    active ? <div data-testid="pending-banner" /> : null,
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
    // Real MeScreen fetches on mount; default to a minimal points payload and
    // an empty collection so no test sees unhandled rejections.
    vi.mocked(pointsApi.getMyPoints).mockResolvedValue({
      score: 42,
      rank: 1,
      discoveries: 3,
      activeMembers: 5,
      raritySum: 30,
      bonusSum: 12,
      breakdown: [],
      rarityExplanation: '',
    })
    vi.mocked(collectionApi.getMyCollection).mockResolvedValue([])
    vi.mocked(localCatalog.readLocalCollection).mockResolvedValue([])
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
    // PendingBanner is hidden on unauthenticated screens (active={Boolean(user)}).
    expect(screen.queryByTestId('pending-banner')).not.toBeInTheDocument()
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
    // PendingBanner renders on authenticated screens.
    expect(screen.getByTestId('pending-banner')).toBeInTheDocument()
    // Default tab is Catalogue; switch to Me for account content
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
    expect(screen.getByTestId('signed-in-name')).toHaveTextContent('Alice')
    expect(screen.getByText(en.me.latestCans)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.seeAll })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.achievements })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.points.leaderboardButton })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.wishlist.button })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.wrapped })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.settings })).toBeInTheDocument()
    // Old Me-tab controls are gone.
    expect(screen.queryByTestId('points-breakdown')).not.toBeInTheDocument()
    expect(screen.queryByTestId('passkey-list')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Log out' })).not.toBeInTheDocument()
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
    // Default tab is Catalogue (scan is now a route, not a tab)
    expect(screen.getByTestId('brand-list')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Feed' }))
    expect(await screen.findByTestId('feed-screen')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Feed' })).toHaveAttribute('aria-current', 'page')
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
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const logoutButton = await screen.findByRole('button', { name: 'Log out' })
    fireEvent.click(logoutButton)

    await waitFor(() => {
      expect(webauthn.logout).toHaveBeenCalled()
    })

    // After logout, AuthScreen remounts and calls getAuthStatus again (second mock returns unauthenticated)
    expect(await screen.findByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()

    // Pending scans are cleared on logout alongside the catalogue store.
    const { clearPendingScans } = await import('./offline/PendingScans')
    expect(clearPendingScans).toHaveBeenCalled()

    // E2-S7 finding: after clearing, outbox-changed is dispatched so mounted
    // screens (notably PendingBanner) refresh and any stale pending banner resets.
    const { dispatchOutboxChanged } = await import('./offline/Outbox')
    await waitFor(() => {
      expect(vi.mocked(dispatchOutboxChanged)).toHaveBeenCalled()
    })
  })

  it('clears country picker preferences on logout', async () => {
    // E11-S4 security finding: last-used/recent country preferences persist in
    // localStorage and must not preselect a previous user's country for the
    // next one. They are cleared together with catalogue store and pending scans.

    // Cache the authenticated user BEFORE render so applyAuthenticatedUser sees a
    // matching cached user on mount and does NOT call clearLocalCatalogueData
    // (which would clear the preference keys before the Log out click). Without
    // this, the mocked getMeta returns userId: null, triggering a meta mismatch
    // that clears local data on mount.
    const { saveCachedUser } = await import('./auth/authCache')
    saveCachedUser({ ...authenticatedUser })

    window.localStorage.setItem('scanister.countryPicker.lastUsed', 'CH')
    window.localStorage.setItem('scanister.countryPicker.recent', '["CH"]')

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

    // Assert the preference keys are still present BEFORE clicking Log out.
    // This proves they were not cleared by a mount-time clearLocalCatalogueData call.
    expect(window.localStorage.getItem('scanister.countryPicker.lastUsed')).toBe('CH')
    expect(window.localStorage.getItem('scanister.countryPicker.recent')).toBe('["CH"]')

    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const logoutButton = await screen.findByRole('button', { name: 'Log out' })
    fireEvent.click(logoutButton)

    await waitFor(() => {
      expect(webauthn.logout).toHaveBeenCalled()
    })

    // After logout, AuthScreen remounts and calls getAuthStatus again (second mock returns unauthenticated)
    expect(await screen.findByRole('button', { name: 'Sign in with passkey' })).toBeInTheDocument()

    // Both preference keys are gone after logout.
    await waitFor(() => {
      expect(window.localStorage.getItem('scanister.countryPicker.lastUsed')).toBeNull()
      expect(window.localStorage.getItem('scanister.countryPicker.recent')).toBeNull()
    })

    // The in-memory fallback is reset too, so no stale country leaks into the next session.
    const { getLastUsedCountry } = await import('./lib/countries')
    expect(getLastUsedCountry()).toBe('')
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

  it('shows a device check row in Settings that navigates to /device-check', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const deviceCheckButton = await screen.findByRole('button', { name: 'Device check' })
    fireEvent.click(deviceCheckButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/device-check')
    })
    expect(screen.getByTestId('device-check')).toBeInTheDocument()
  })

  it('shows an install guide row in Settings that navigates to /install-guide', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const installGuideButton = await screen.findByRole('button', { name: 'Install guide' })
    fireEvent.click(installGuideButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/install-guide')
    })
    expect(screen.getByTestId('install-guide')).toBeInTheDocument()
  })

  it('authenticated /device-check back navigates to /settings', async () => {
    window.history.replaceState({}, '', '/device-check')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    // Wait until the authenticated user is applied (pending banner appears)
    // so the onBack closure sees the user and targets /settings.
    await waitFor(() => {
      expect(screen.getByTestId('pending-banner')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'back' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
  })

  it('unauthenticated /device-check back navigates to /', async () => {
    window.history.replaceState({}, '', '/device-check')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('device-check')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'back' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
  })

  it('authenticated /install-guide dismiss navigates to /settings', async () => {
    window.history.replaceState({}, '', '/install-guide')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('pending-banner')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'dismiss' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
  })

  it('unauthenticated /install-guide dismiss navigates to /', async () => {
    window.history.replaceState({}, '', '/install-guide')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    expect(screen.getByTestId('install-guide')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'dismiss' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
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

  it('shows Administration Admin row in Settings for ADMIN user and navigates to /admin', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    expect(await screen.findByText(en.settings.sectionAdministration)).toBeInTheDocument()
    const adminButton = screen.getByRole('button', { name: 'Admin' })
    fireEvent.click(adminButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/admin')
    })
    expect(screen.getByTestId('admin-users')).toBeInTheDocument()
  })

  it('does not show Administration Admin row in Settings for MEMBER user', async () => {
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
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.settings.title })).toBeInTheDocument()
    })
    expect(screen.queryByText(en.settings.sectionAdministration)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Admin' })).not.toBeInTheDocument()
  })

  it('back button in /admin navigates to /settings', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'back' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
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

  it('shows install prompt row in Settings when available and calls promptInstall on click', async () => {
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
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const installButton = await screen.findByRole('button', { name: 'Install app' })
    fireEvent.click(installButton)

    await waitFor(() => {
      expect(installPrompt.promptInstall).toHaveBeenCalled()
    })
  })

  it('does not show install prompt row in Settings when not available', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])
    // Explicitly report unavailable: clearAllMocks keeps the previous test's
    // cb(true) implementation, so reset it here.
    vi.mocked(installPrompt.onInstallPromptChange).mockImplementation((cb) => {
      cb(false)
      return () => {}
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.settings.title })).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Install app' })).not.toBeInTheDocument()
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

  it('Scan button navigates to /scan route', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Scan' })).toBeInTheDocument()
    })

    // Default tab is Catalogue, not Scan (scan is now a route)
    expect(screen.getByTestId('brand-list')).toBeInTheDocument()

    const scanButton = screen.getByRole('button', { name: 'Scan' })
    fireEvent.click(scanButton)

    // Should navigate to /scan and render ScanScreen
    await waitFor(() => {
      expect(screen.getByTestId('scan-screen')).toBeInTheDocument()
    })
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
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const logoutButton = await screen.findByRole('button', { name: 'Log out' })
    fireEvent.click(logoutButton)

    await waitFor(() => {
      expect(webauthn.logout).toHaveBeenCalled()
    })

    // After logout, cache should be cleared
    expect(loadCachedUser()).toBeNull()
  })

  it('renders About when path is /about', async () => {
    window.history.replaceState({}, '', '/about')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('about-page')).toBeInTheDocument()
    })
  })

  it('shows an About & attribution row in Settings that navigates to /about', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const aboutButton = await screen.findByRole('button', { name: 'About & attribution' })
    fireEvent.click(aboutButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/about')
    })
    expect(screen.getByTestId('about-page')).toBeInTheDocument()
  })

  it('back button in /about navigates to /settings', async () => {
    window.history.replaceState({}, '', '/about')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('about-page')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'back' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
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

  it('renders EditionPage when path is /editions/{id}', async () => {
    window.history.replaceState({}, '', '/editions/abc-123')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('edition-page')).toBeInTheDocument()
    })
    // No addFind query param -> initialShowFindForm is false.
    expect(screen.getByTestId('edition-page')).toHaveTextContent(
      'edition-page:abc-123:addFind=false',
    )
  })

  it('passes initialShowFindForm=true to EditionPage when ?addFind=1', async () => {
    window.history.replaceState({}, '', '/editions/abc-123?addFind=1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('edition-page')).toBeInTheDocument()
    })
    expect(screen.getByTestId('edition-page')).toHaveTextContent(
      'edition-page:abc-123:addFind=true',
    )
  })

  it('renders EditionPage with raw segment when path has malformed percent encoding', async () => {
    // Malformed percent encoding: safeDecode falls back to the raw string.
    window.history.replaceState({}, '', '/editions/%E0%A4%A')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    // Should not throw; EditionPage receives the raw (undecodable) segment.
    await waitFor(() => {
      expect(screen.getByTestId('edition-page')).toBeInTheDocument()
    })
    expect(screen.getByTestId('edition-page')).toHaveTextContent(
      'edition-page:%E0%A4%A:addFind=false',
    )
  })

  it('renders MyCollection when path is /collection', async () => {
    window.history.replaceState({}, '', '/collection')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('my-collection')).toBeInTheDocument()
    })
  })

  it('back button in /collection navigates to /', async () => {
    window.history.replaceState({}, '', '/collection')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('my-collection')).toBeInTheDocument()
    })
    // Click back button (aria-label from en.collection.back = 'Back')
    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
    expect(screen.getByTestId('signed-in-name')).toHaveTextContent('Alice')
  })

  it('shows See all in Me tab latest cans that navigates to /collection', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const collectionButton = await screen.findByRole('button', { name: en.me.seeAll })
    fireEvent.click(collectionButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/collection')
    })
    expect(screen.getByTestId('my-collection')).toBeInTheDocument()
  })

  it('Me tab profile card navigates to /points and back returns to the Me tab', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    fireEvent.click(await screen.findByTestId('me-profile-card'))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/points')
    })
    expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.settings.back }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
  })

  it('Me tab shows a Leaderboard tile that navigates to /leaderboard', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const leaderboardButton = await screen.findByRole('button', { name: 'Leaderboard' })
    fireEvent.click(leaderboardButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/leaderboard')
    })
    expect(screen.getByTestId('leaderboard')).toBeInTheDocument()
  })

  it('renders Leaderboard when path is /leaderboard', async () => {
    window.history.replaceState({}, '', '/leaderboard')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard')).toBeInTheDocument()
    })
  })

  it('back button in /leaderboard navigates to /', async () => {
    window.history.replaceState({}, '', '/leaderboard')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('leaderboard')).toBeInTheDocument()
    })
    // Click back button (aria-label from en.points.leaderboardBack = 'Back')
    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    // Deep-linked back lands on the Me tab.
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /leaderboard', async () => {
    window.history.replaceState({}, '', '/leaderboard')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not Leaderboard
    expect(screen.queryByTestId('leaderboard')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('Me tab shows an Achievements button that navigates to /achievements', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const achievementsButton = await screen.findByRole('button', { name: en.me.achievements })
    fireEvent.click(achievementsButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/achievements')
    })
    expect(screen.getByTestId('achievements-screen')).toBeInTheDocument()
  })

  it('renders AchievementsScreen when path is /achievements', async () => {
    window.history.replaceState({}, '', '/achievements')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('achievements-screen')).toBeInTheDocument()
    })
  })

  it('back button in /achievements navigates to /', async () => {
    window.history.replaceState({}, '', '/achievements')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('achievements-screen')).toBeInTheDocument()
    })
    const backButton = screen.getByRole('button', { name: en.achievements.back })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /achievements', async () => {
    window.history.replaceState({}, '', '/achievements')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('achievements-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('Me tab shows a Wrapped button that navigates to /wrapped', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const wrappedButton = await screen.findByRole('button', { name: en.me.wrapped })
    fireEvent.click(wrappedButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/wrapped')
    })
    expect(screen.getByTestId('wrapped-screen')).toBeInTheDocument()
  })

  it('Settings shows a Delete account row that navigates to /account/delete', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const deleteButton = await screen.findByRole('button', { name: en.me.deleteAccount })
    fireEvent.click(deleteButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/account/delete')
    })
    expect(screen.getByTestId('delete-account')).toBeInTheDocument()
  })

  it('back button in /account/delete navigates to /settings', async () => {
    window.history.replaceState({}, '', '/account/delete')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('delete-account')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'back' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
  })

  it('renders DeleteAccount when path is /account/delete', async () => {
    window.history.replaceState({}, '', '/account/delete')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('delete-account')).toBeInTheDocument()
    })
  })

  it('shows AuthScreen for unauthenticated /account/delete', async () => {
    window.history.replaceState({}, '', '/account/delete')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('delete-account')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('successful account deletion clears local data and navigates to auth', async () => {
    window.history.replaceState({}, '', '/account/delete')
    window.localStorage.setItem(
      'scanister.lastUser',
      JSON.stringify({ id: '1', displayName: 'Alice', role: 'ADMIN' }),
    )
    // First status check authenticates; after deletion the AuthScreen re-check
    // must see the user as gone, otherwise it would re-save the cached user.
    vi.mocked(webauthn.getAuthStatus)
      .mockResolvedValueOnce({
        authenticated: true,
        setupRequired: false,
        user: { ...authenticatedUser },
      })
      .mockResolvedValue({
        authenticated: false,
        setupRequired: false,
        user: null,
      })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('delete-account')).toBeInTheDocument()
    })
    window.localStorage.setItem('scanister.eanCache.v1', '{"123":"cached"}')
    window.localStorage.setItem('scanister.appUuid', 'uuid-1')
    window.localStorage.setItem('scanister.wrapped.seen.2025', 'true')
    window.localStorage.setItem('scanister.theme', 'dark')

    fireEvent.click(screen.getByRole('button', { name: 'confirm-delete' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(window.localStorage.getItem('scanister.lastUser')).toBeNull()
    expect(window.localStorage.getItem('scanister.eanCache.v1')).toBeNull()
    expect(window.localStorage.getItem('scanister.appUuid')).toBeNull()
    expect(window.localStorage.getItem('scanister.wrapped.seen.2025')).toBeNull()
    // Theme is kept across account deletion.
    expect(window.localStorage.getItem('scanister.theme')).toBe('dark')
    const { clearPendingScans } = await import('./offline/PendingScans')
    expect(vi.mocked(clearPendingScans)).toHaveBeenCalled()
  })

  it('renders WrappedScreen when path is /wrapped', async () => {
    window.history.replaceState({}, '', '/wrapped')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('wrapped-screen')).toBeInTheDocument()
    })
  })

  it('back button in /wrapped navigates to / and shows the Me tab', async () => {
    window.history.replaceState({}, '', '/wrapped')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('wrapped-screen')).toBeInTheDocument()
    })
    const backButton = screen.getByRole('button', { name: en.wrapped.back })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /wrapped', async () => {
    window.history.replaceState({}, '', '/wrapped')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('wrapped-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('Settings shows a Notifications row that navigates to /settings/notifications', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    const notificationsButton = await screen.findByRole('button', { name: en.me.notifications })
    fireEvent.click(notificationsButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings/notifications')
    })
    expect(screen.getByTestId('push-settings')).toBeInTheDocument()
  })

  it('renders PushSettings when path is /settings/notifications', async () => {
    window.history.replaceState({}, '', '/settings/notifications')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('push-settings')).toBeInTheDocument()
    })
  })

  it('back button in /settings/notifications navigates to /settings', async () => {
    window.history.replaceState({}, '', '/settings/notifications')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('push-settings')).toBeInTheDocument()
    })
    const backButton = screen.getByRole('button', { name: en.pushSettings.back })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
    expect(await screen.findByRole('heading', { name: en.settings.title })).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /settings/notifications', async () => {
    window.history.replaceState({}, '', '/settings/notifications')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('push-settings')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders FeedScreen when path is /feed', async () => {
    window.history.replaceState({}, '', '/feed')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('feed-screen')).toBeInTheDocument()
    })
  })

  it('back button in /feed navigates to / and shows the catalogue tab', async () => {
    window.history.replaceState({}, '', '/feed')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('feed-screen')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.feed.back }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(screen.getByTestId('brand-list')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /feed', async () => {
    window.history.replaceState({}, '', '/feed')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('feed-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders MemberCollection when path is /members/u1', async () => {
    window.history.replaceState({}, '', '/members/u1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('member-collection')).toBeInTheDocument()
    })
    expect(screen.getByTestId('member-collection')).toHaveAttribute('data-user-id', 'u1')
  })

  it('passes the decoded id to MemberCollection for an encoded /members path', async () => {
    window.history.replaceState({}, '', '/members/u%2F1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('member-collection')).toBeInTheDocument()
    })
    expect(screen.getByTestId('member-collection')).toHaveAttribute('data-user-id', 'u/1')
  })

  it('back button in /members/u1 navigates to /leaderboard', async () => {
    window.history.replaceState({}, '', '/members/u1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('member-collection')).toBeInTheDocument()
    })
    // Click back button (aria-label from en.memberCollection.back = 'Back')
    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/leaderboard')
    })
    expect(screen.getByTestId('leaderboard')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /members/u1', async () => {
    window.history.replaceState({}, '', '/members/u1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not MemberCollection
    expect(screen.queryByTestId('member-collection')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('Settings Sync row navigates to /settings/sync with a manager', async () => {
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
    // No global sync status / Sync now in the home shell.
    expect(screen.queryByRole('button', { name: en.sync.syncNow })).not.toBeInTheDocument()
    expect(screen.queryByTestId('sync-status')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    fireEvent.click(await screen.findByRole('button', { name: en.sync.title }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings/sync')
    })
    expect(screen.getByTestId('sync-screen')).toHaveTextContent('sync-screen:with-manager')
  })

  it('renders AuthScreen when unauthenticated user visits /pending-scans', async () => {
    window.history.replaceState({}, '', '/pending-scans')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not PendingScansScreen
    expect(screen.queryByTestId('pending-scans-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('authenticated /pending-scans renders PendingScansScreen with a back button to /settings/sync', async () => {
    window.history.replaceState({}, '', '/pending-scans')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('pending-scans-screen')).toBeInTheDocument()
    })
    // The screen receives onBack; clicking it navigates to the sync screen.
    fireEvent.click(screen.getByRole('button', { name: 'back' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings/sync')
    })
    expect(screen.getByTestId('sync-screen')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /collection', async () => {
    window.history.replaceState({}, '', '/collection')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not MyCollection
    expect(screen.queryByTestId('my-collection')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders WishList when path is /wishlist', async () => {
    window.history.replaceState({}, '', '/wishlist')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('wish-list')).toBeInTheDocument()
    })
  })

  it('back button in /wishlist navigates to /', async () => {
    window.history.replaceState({}, '', '/wishlist')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('wish-list')).toBeInTheDocument()
    })
    // Click back button (aria-label from en.wishlist.back = 'Back')
    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
  })

  it('shows Wish list button in Me tab that navigates to /wishlist', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    const wishlistButton = await screen.findByRole('button', { name: 'Wish list' })
    fireEvent.click(wishlistButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/wishlist')
    })
    expect(screen.getByTestId('wish-list')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /wishlist', async () => {
    window.history.replaceState({}, '', '/wishlist')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not WishList
    expect(screen.queryByTestId('wish-list')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /outbox', async () => {
    window.history.replaceState({}, '', '/outbox')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not OutboxScreen
    expect(screen.queryByTestId('outbox-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('authenticated /outbox renders OutboxScreen and onSynced triggers notifyMutation', async () => {
    window.history.replaceState({}, '', '/outbox')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('outbox-screen')).toBeInTheDocument()
    })

    // Click the synced button to trigger onSynced -> notifyMutation
    const syncedButton = screen.getByRole('button', { name: 'synced' })
    fireEvent.click(syncedButton)

    // The click should not throw; notifyMutation is called internally
    // (We cannot easily assert notifyMutation was called without mocking SyncManager,
    //  but the test verifies the button exists and is clickable.)

    // Back navigates to the sync screen.
    fireEvent.click(screen.getByRole('button', { name: 'back' }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings/sync')
    })
    expect(screen.getByTestId('sync-screen')).toBeInTheDocument()
  })

  it('renders CreateEditionFlow when path is /create with scan context query params', async () => {
    window.history.replaceState(
      {},
      '',
      '/create?ean=4006381333931&name=Test&brands=Brand,Other&source=OPEN_FOOD_FACTS',
    )
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('create-edition-flow')).toBeInTheDocument()
    })
    // First comma-separated brand only; name and source passed through.
    expect(screen.getByTestId('create-edition-flow')).toHaveTextContent(
      'create-edition-flow:4006381333931:Test:Brand:OPEN_FOOD_FACTS:flavourId=none:brandName=none:flavourName=none:openNew=false:returnTo=none',
    )
  })

  it('renders CreateEditionFlow without query params on plain /create', async () => {
    window.history.replaceState({}, '', '/create')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('create-edition-flow')).toBeInTheDocument()
    })
    expect(screen.getByTestId('create-edition-flow')).toHaveTextContent(
      'create-edition-flow:none:none:none:none:flavourId=none:brandName=none:flavourName=none:openNew=false:returnTo=none',
    )
  })

  it('passes direct new-edition params to CreateEditionFlow on /create (E11-S5)', async () => {
    window.history.replaceState(
      {},
      '',
      '/create?flavourId=f1&brandName=Red%20Bull&flavourName=Original&openNew=1&ean=4006381333931&returnTo=%2Fscan',
    )
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('create-edition-flow')).toBeInTheDocument()
    })
    expect(screen.getByTestId('create-edition-flow')).toHaveTextContent(
      'create-edition-flow:4006381333931:none:none:none:flavourId=f1:brandName=Red Bull:flavourName=Original:openNew=true:returnTo=/scan',
    )
  })

  it('ignores an unsafe returnTo on /create (E11-S5)', async () => {
    window.history.replaceState(
      {},
      '',
      '/create?flavourId=f1&openNew=1&returnTo=//evil.example.com',
    )
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('create-edition-flow')).toBeInTheDocument()
    })
    // Unsafe returnTo dropped by the parser; other params still passed.
    expect(screen.getByTestId('create-edition-flow')).toHaveTextContent(
      'flavourId=f1:brandName=none:flavourName=none:openNew=true:returnTo=none',
    )
  })

  it('treats openNew values other than 1 as false on /create (E11-S5)', async () => {
    window.history.replaceState({}, '', '/create?flavourId=f1&openNew=yes')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('create-edition-flow')).toBeInTheDocument()
    })
    expect(screen.getByTestId('create-edition-flow')).toHaveTextContent(
      'flavourId=f1:brandName=none:flavourName=none:openNew=false:returnTo=none',
    )
  })

  it('renders AuthScreen when unauthenticated user visits /create', async () => {
    window.history.replaceState({}, '', '/create')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not CreateEditionFlow
    expect(screen.queryByTestId('create-edition-flow')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /editions/{id}', async () => {
    window.history.replaceState({}, '', '/editions/abc-123')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not EditionPage
    expect(screen.queryByTestId('edition-page')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders BrandList when path is /catalog', async () => {
    window.history.replaceState({}, '', '/catalog')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('brand-list')).toBeInTheDocument()
    })
    // BottomNav should show Catalogue as active
    expect(screen.getByRole('button', { name: 'Catalogue' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  })

  it('renders FlavourList when path is /catalog/brands/{id}', async () => {
    window.history.replaceState({}, '', '/catalog/brands/b-1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('flavour-list')).toBeInTheDocument()
    })
    expect(screen.getByTestId('flavour-list')).toHaveTextContent('flavour-list:b-1')
  })

  it('renders FlavourPage when path is /catalog/flavours/{id}', async () => {
    window.history.replaceState({}, '', '/catalog/flavours/f-1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('flavour-page')).toBeInTheDocument()
    })
    expect(screen.getByTestId('flavour-page')).toHaveTextContent('flavour-page:f-1')
  })

  it('renders AuthScreen when unauthenticated user visits /catalog/brands/{id}', async () => {
    window.history.replaceState({}, '', '/catalog/brands/b-1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not FlavourList
    expect(screen.queryByTestId('flavour-list')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('back button in /catalog/brands/{id} navigates to /catalog', async () => {
    window.history.replaceState({}, '', '/catalog/brands/b-1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('flavour-list')).toBeInTheDocument()
    })
    // Click back button (aria-label from en.catalogBrowse.back = 'Back')
    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/catalog')
    })
  })

  it('back button in /catalog/flavours/{id} navigates to /catalog', async () => {
    window.history.replaceState({}, '', '/catalog/flavours/f-1')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('flavour-page')).toBeInTheDocument()
    })
    // Click back button (aria-label from en.catalogBrowse.back = 'Back')
    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/catalog')
    })
  })

  it('from Me tab -> click Scan -> close (onClose navigates /catalog) -> BrandList shown (tab reset)', async () => {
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
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    // Now on Me tab, click Scan
    const scanButton = screen.getByRole('button', { name: 'Scan' })
    fireEvent.click(scanButton)

    await waitFor(() => {
      expect(screen.getByTestId('scan-screen')).toBeInTheDocument()
    })

    // Click close (onClose navigates /catalog)
    const closeButton = screen.getByRole('button', { name: 'close' })
    fireEvent.click(closeButton)

    // Should navigate to /catalog and show BrandList (tab reset to catalogue)
    await waitFor(() => {
      expect(screen.getByTestId('brand-list')).toBeInTheDocument()
    })
    expect(window.location.pathname).toBe('/catalog')
  })

  it('clears local catalogue data when authenticated identity changes', async () => {
    // First render: user A is cached and authenticated.
    const { saveCachedUser } = await import('./auth/authCache')
    saveCachedUser({ id: 'user-a', displayName: 'Alice', role: 'ADMIN' })

    // E11-S4 security finding: country picker preferences must be cleared on identity change.
    window.localStorage.setItem('scanister.countryPicker.lastUsed', 'CH')
    window.localStorage.setItem('scanister.countryPicker.recent', '["CH"]')

    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser }, // id: '1' (different from cached 'user-a')
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    // Wait for the authenticated shell to appear.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })

    // The catalogue store should have been cleared because the identity changed.
    const { getCatalogueStore } = await import('./offline/CatalogueStore')
    expect(getCatalogueStore).toHaveBeenCalled()
    const results = vi.mocked(getCatalogueStore).mock.results
    expect(results.length).toBeGreaterThan(0)
    let cleared = false
    for (const result of results) {
      const store = await result.value
      if (vi.mocked(store.clearAll).mock.calls.length > 0) cleared = true
    }
    expect(cleared).toBe(true)

    // The new user should be cached.
    const { loadCachedUser } = await import('./auth/authCache')
    expect(loadCachedUser()?.id).toBe('1')

    // Pending scans are cleared when the identity changes too.
    const { clearPendingScans } = await import('./offline/PendingScans')
    expect(clearPendingScans).toHaveBeenCalled()

    // Country picker preferences are also cleared on identity change (E11-S4 security finding).
    await waitFor(() => {
      expect(window.localStorage.getItem('scanister.countryPicker.lastUsed')).toBeNull()
      expect(window.localStorage.getItem('scanister.countryPicker.recent')).toBeNull()
    })
    const { getLastUsedCountry } = await import('./lib/countries')
    expect(getLastUsedCountry()).toBe('')
  })

  it('clears pending scans on authenticated startup when no cached user exists', async () => {
    // No cached user (fresh session / corrupt cache / unavailable storage):
    // pending scans from a previous session must not be kept.
    const { loadCachedUser } = await import('./auth/authCache')
    expect(loadCachedUser()).toBeNull()

    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    // Wait for the authenticated shell to appear.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })

    const { clearPendingScans } = await import('./offline/PendingScans')
    await waitFor(() => {
      expect(clearPendingScans).toHaveBeenCalled()
    })

    // Also assert that the catalogue store was cleared (meta.userId is null in mock,
    // which does not match the authenticated user id, so clearLocalCatalogueData fires).
    const { getCatalogueStore } = await import('./offline/CatalogueStore')
    expect(getCatalogueStore).toHaveBeenCalled()
    const results = vi.mocked(getCatalogueStore).mock.results
    expect(results.length).toBeGreaterThan(0)
    let cleared = false
    for (const result of results) {
      const store = await result.value
      if (vi.mocked(store.clearAll).mock.calls.length > 0) cleared = true
    }
    expect(cleared).toBe(true)
  })

  it('does not clear local data when no cached user but meta.userId matches authenticated user', async () => {
    // No cached user, but the catalogue store meta confirms this is the same user.
    const { loadCachedUser } = await import('./auth/authCache')
    expect(loadCachedUser()).toBeNull()

    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    // Override the getCatalogueStore mock to return a store whose meta.userId matches.
    const { getCatalogueStore } = await import('./offline/CatalogueStore')
    const matchingUserId = authenticatedUser.id
    type ResolvedCatalogueStore = Awaited<ReturnType<typeof getCatalogueStore>>
    const matchingStore = {
      memoryOnly: false,
      clearAll: vi.fn(async () => {}),
      getMeta: vi.fn(async () => ({
        key: 'sync' as const,
        cursor: null,
        serverTime: null,
        lastSyncedAt: null,
        userId: matchingUserId,
        schemaVersion: 1,
      })),
      applySyncResponse: vi.fn(async () => ({
        key: 'sync' as const,
        cursor: 0,
        serverTime: '2026-12-30T12:00:00Z',
        lastSyncedAt: '2026-12-30T12:00:00Z',
        userId: matchingUserId,
        schemaVersion: 1,
      })),
    } as unknown as ResolvedCatalogueStore
    vi.mocked(getCatalogueStore).mockResolvedValueOnce(matchingStore)

    render(<App />)

    // Wait for the authenticated shell to appear.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })

    // Neither clearAll nor clearPendingScans should have been called.
    const { clearPendingScans } = await import('./offline/PendingScans')
    expect(clearPendingScans).not.toHaveBeenCalled()

    // Wait for the async getCatalogueStore().then() to settle, then check that
    // clearAll was not called on any store instance.
    await waitFor(() => {
      const results = vi.mocked(getCatalogueStore).mock.results
      expect(results.length).toBeGreaterThan(0)
    })
    const results = vi.mocked(getCatalogueStore).mock.results
    let cleared = false
    for (const result of results) {
      const store = await result.value
      if (vi.mocked(store.clearAll).mock.calls.length > 0) cleared = true
    }
    expect(cleared).toBe(false)
  })

  it('shows a Search catalogue button on the default catalogue tab that navigates to /search', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })
    vi.mocked(webauthn.listPasskeys).mockResolvedValue([])

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('brand-list')).toBeInTheDocument()
    })

    const searchButton = screen.getByRole('button', { name: 'Search catalogue' })
    fireEvent.click(searchButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/search')
    })
    expect(screen.getByTestId('search-screen')).toBeInTheDocument()
  })

  it('renders SearchScreen when path is /search and Back navigates to /catalog', async () => {
    window.history.replaceState({}, '', '/search')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('search-screen')).toBeInTheDocument()
    })

    // Click back button (aria-label from en.search.back = 'Back')
    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    await waitFor(() => {
      expect(window.location.pathname).toBe('/catalog')
    })
    expect(screen.getByTestId('brand-list')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /search', async () => {
    window.history.replaceState({}, '', '/search')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Scanister' })).toBeInTheDocument()
    })
    // Should show AuthScreen, not SearchScreen
    expect(screen.queryByTestId('search-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('Me tab renders MeScreen without the old full-width controls', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))

    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
    expect(screen.getByTestId('signed-in-name')).toHaveTextContent('Alice')
    expect(screen.getByText(en.me.latestCans)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.seeAll })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.achievements })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.points.leaderboardButton })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.wishlist.button })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.wrapped })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.settings })).toBeInTheDocument()
    expect(screen.queryByTestId('points-breakdown')).not.toBeInTheDocument()
    expect(screen.queryByTestId('passkey-list')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'My collection' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Waiting to sync' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Pending scans$/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.me.notifications })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.me.admin })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.me.deviceCheck })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.me.installGuide })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.me.about })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.me.deleteAccount })).not.toBeInTheDocument()
    // Sync status / Sync now live only on /settings/sync, not in the home shell.
    expect(screen.queryByRole('button', { name: en.sync.syncNow })).not.toBeInTheDocument()
    expect(screen.queryByTestId('sync-status')).not.toBeInTheDocument()
  })

  it('Me Settings row navigates to /settings', async () => {
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Me' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Me' }))
    fireEvent.click(await screen.findByRole('button', { name: en.me.settings }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
    expect(await screen.findByRole('heading', { name: en.settings.title })).toBeInTheDocument()
  })

  it('renders SettingsScreen with groups and rows for ADMIN at /settings', async () => {
    window.history.replaceState({}, '', '/settings')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    expect(await screen.findByRole('heading', { name: en.settings.title })).toBeInTheDocument()
    expect(screen.getByText(en.settings.sectionAccount)).toBeInTheDocument()
    expect(screen.getByText(en.settings.sectionApp)).toBeInTheDocument()
    expect(screen.getByText(en.settings.sectionHelp)).toBeInTheDocument()
    expect(screen.getByText(en.settings.sectionAdministration)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.passkeys.title })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.notifications })).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: new RegExp(en.settings.appearance) }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.sync.title })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.installGuide })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.deviceCheck })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.about })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.admin })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Log out' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.deleteAccount })).toBeInTheDocument()
  })

  it('Settings Appearance row toggles theme and persists it to localStorage', async () => {
    window.history.replaceState({}, '', '/settings')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    const appearance = await screen.findByRole('button', {
      name: new RegExp(en.settings.appearance),
    })
    fireEvent.click(appearance)

    expect(document.documentElement.dataset.theme).toBe('light')
    expect(window.localStorage.getItem('scanister.theme')).toBe('light')

    fireEvent.click(appearance)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(window.localStorage.getItem('scanister.theme')).toBe('dark')
  })

  it('Settings Passkeys row navigates to /settings/passkeys', async () => {
    window.history.replaceState({}, '', '/settings')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: en.passkeys.title }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings/passkeys')
    })
    expect(screen.getByTestId('passkey-list')).toBeInTheDocument()
  })

  it('renders PointsBreakdown when path is /points', async () => {
    window.history.replaceState({}, '', '/points')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })
  })

  it('back button in /points navigates to / and shows the Me tab', async () => {
    window.history.replaceState({}, '', '/points')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('points-breakdown')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.settings.back }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /points', async () => {
    window.history.replaceState({}, '', '/points')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('points-breakdown')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('back button in /settings navigates to / and shows the Me tab', async () => {
    window.history.replaceState({}, '', '/settings')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.settings.title })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.settings.back }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/')
    })
    expect(await screen.findByTestId('me-profile-card')).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /settings', async () => {
    window.history.replaceState({}, '', '/settings')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: en.settings.title })).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders PasskeyList stub when path is /settings/passkeys', async () => {
    window.history.replaceState({}, '', '/settings/passkeys')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('passkey-list')).toBeInTheDocument()
    })
  })

  it('back button in /settings/passkeys navigates to /settings', async () => {
    window.history.replaceState({}, '', '/settings/passkeys')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('passkey-list')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.settings.back }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
    expect(await screen.findByRole('heading', { name: en.settings.title })).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /settings/passkeys', async () => {
    window.history.replaceState({}, '', '/settings/passkeys')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('passkey-list')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders SyncScreen stub with a manager when path is /settings/sync', async () => {
    window.history.replaceState({}, '', '/settings/sync')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('sync-screen')).toBeInTheDocument()
    })
    expect(screen.getByTestId('sync-screen')).toHaveTextContent('sync-screen:with-manager')
  })

  it('back button in /settings/sync navigates to /settings', async () => {
    window.history.replaceState({}, '', '/settings/sync')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('sync-screen')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.settings.back }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
    expect(await screen.findByRole('heading', { name: en.settings.title })).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /settings/sync', async () => {
    window.history.replaceState({}, '', '/settings/sync')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('sync-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('renders InviteScreen stub when path is /settings/invite and back navigates to /settings', async () => {
    window.history.replaceState({}, '', '/settings/invite')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByTestId('invite-screen')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.settings.back }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings')
    })
    expect(await screen.findByRole('heading', { name: en.settings.title })).toBeInTheDocument()
  })

  it('renders AuthScreen when unauthenticated user visits /settings/invite', async () => {
    window.history.replaceState({}, '', '/settings/invite')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: false,
      setupRequired: true,
      user: null,
    })

    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: en.auth.title })).toBeInTheDocument()
    })
    expect(screen.queryByTestId('invite-screen')).not.toBeInTheDocument()
    expect(await screen.findByLabelText('Display name')).toBeInTheDocument()
  })

  it('Settings Invite someone row navigates to /settings/invite', async () => {
    window.history.replaceState({}, '', '/settings')
    vi.mocked(webauthn.getAuthStatus).mockResolvedValue({
      authenticated: true,
      setupRequired: false,
      user: { ...authenticatedUser },
    })

    render(<App />)

    fireEvent.click(await screen.findByRole('button', { name: en.inviteCreate.title }))

    await waitFor(() => {
      expect(window.location.pathname).toBe('/settings/invite')
    })
    expect(screen.getByTestId('invite-screen')).toBeInTheDocument()
  })
})
