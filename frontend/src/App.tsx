import { useState, useEffect, useCallback } from 'react'
import type { ReactNode } from 'react'
import { getAuthStatus, logout } from './auth/webauthn'
import type { AuthUser } from './auth/webauthn'
import {
  UNAUTHORIZED_EVENT,
  clearCachedUser,
  loadCachedUser,
  saveCachedUser,
} from './auth/authCache'
import { isNetworkError, userFacingError } from './lib/errors'
import { clearCountryPreferences } from './lib/countries'
import { getCatalogueStore } from './offline/CatalogueStore'
import { clearEanCache } from './offline/eanCache'
import { OFF_APP_UUID_KEY } from './scanner/EanLookup'
import { clearPendingScans } from './offline/PendingScans'
import { dispatchOutboxChanged } from './offline/Outbox'
import AuthScreen from './auth/AuthScreen'
import About from './app/About'
import AdminUsers from './app/AdminUsers'
import { DeletedEditionsAdminSection } from './admin/AdminCatalogControls'
import BottomNav from './app/BottomNav'
import type { NavTab } from './app/BottomNav'
import DeviceCheck from './app/DeviceCheck'
import InstallGuide from './app/InstallGuide'
import Onboarding from './app/Onboarding'
import OutboxScreen from './app/OutboxScreen'
import PendingScansScreen from './app/PendingScansScreen'
import RecoveryComplete from './app/RecoveryComplete'
import ScannerTestPage from './app/ScannerTestPage'
import ScanScreen from './scanner/ScanScreen'
import SearchScreen from './search/SearchScreen'
import EditionPage from './collection/EditionPage'
import MyCollection from './collection/MyCollection'
import MemberCollection from './collection/MemberCollection'
import WishList from './collection/WishList'
import PointsBreakdown from './points/PointsBreakdown'
import Leaderboard from './points/Leaderboard'
import AchievementsScreen from './achievement/AchievementsScreen'
import WrappedScreen from './wrapped/WrappedScreen'
import MeScreen from './me/MeScreen'
import SettingsScreen from './settings/SettingsScreen'
import SyncScreen from './settings/SyncScreen'
import InviteScreen from './settings/InviteScreen'
import PushSettings from './push/PushSettings'
import DeleteAccount from './account/DeleteAccount'
import FeedScreen from './feed/FeedScreen'
import BrandList from './catalog/BrandList'
import FlavourList from './catalog/FlavourList'
import FlavourPage from './catalog/FlavourPage'
import CreateEditionFlow from './catalog/CreateEditionFlow'
import { parseCreateNewEditionParams } from './catalog/createEditionLinks'
import PasskeyList from './components/settings/PasskeyList'
import Button from './components/ui/Button'
import ErrorState from './components/ui/ErrorState'
import LoadingState from './components/ui/LoadingState'
import OfflineBanner from './components/ui/OfflineBanner'
import PendingBanner from './app/PendingBanner'
import UpdateBanner from './components/ui/UpdateBanner'
import { createSyncManager } from './offline/SyncManager'
import type { SyncManager } from './offline/SyncManager'
import { onServiceWorkerUpdate } from './pwa/registerServiceWorker'
import { initInstallPrompt, onInstallPromptChange, promptInstall } from './pwa/installPrompt'
import { navigate, usePath } from './app/router'
import { en } from './i18n/en'
import { applyTheme, getStoredTheme, setStoredTheme, toggleTheme } from './theme/theme'
import type { Theme } from './theme/theme'

function SunIcon() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z" />
    </svg>
  )
}

type ThemeToggleProps = {
  theme: Theme
  onToggle: () => void
}

function ThemeToggle({ theme, onToggle }: ThemeToggleProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={en.theme.toggleLabel}
      className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:text-accent-text"
    >
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}

/** Decode a URI component, falling back to the raw value on malformed input. */
function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

/** Clear all local catalogue data (called on logout/401/unauthenticated). */
function clearLocalCatalogueData(): void {
  // Country picker preferences belong to the previous user and must not
  // preselect their country for the next one. Synchronous and never throws,
  // so it runs before the async store/pending-scan clears below.
  clearCountryPreferences()
  // EAN cache, OFF app UUID and Wrapped "seen" flags belong to the previous user/install
  // session; clear them synchronously too (theme is kept).
  clearEanCache()
  try {
    localStorage.removeItem(OFF_APP_UUID_KEY)
    const wrappedSeenKeys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith('scanister.wrapped.seen.')) {
        wrappedSeenKeys.push(key)
      }
    }
    for (const key of wrappedSeenKeys) {
      localStorage.removeItem(key)
    }
  } catch {
    // Ignore storage errors.
  }
  // Clear the catalogue store and pending scans, then dispatch outbox-changed so
  // mounted screens (notably PendingBanner) refresh their counts after the clear.
  // Failures are non-critical: the event still fires so stale banners reset.
  void Promise.allSettled([
    getCatalogueStore()
      .then((store) => store.clearAll())
      .catch(() => {
        // Non-critical: if the store is unavailable, nothing to clear.
      }),
    clearPendingScans().catch(() => {
      // Non-critical: pending scans are cleared best-effort alongside the store.
    }),
  ]).finally(() => dispatchOutboxChanged())
}

export default function App() {
  const [loading, setLoading] = useState(true)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [tab, setTab] = useState<NavTab>('catalogue')
  const [theme, setTheme] = useState<Theme>(() => getStoredTheme())
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [installPromptAvailable, setInstallPromptAvailable] = useState(false)
  const [offline, setOffline] = useState(false)

  // Create sync manager once per mount (stable reference)
  const [syncManager] = useState<SyncManager>(() => createSyncManager())

  // Use the router hook to track current path for routing
  const path = usePath()

  const applyAuthenticatedUser = useCallback((authUser: AuthUser) => {
    const cached = loadCachedUser()
    if (cached && cached.id !== authUser.id) {
      clearLocalCatalogueData()
    } else if (!cached) {
      // No cached user: only keep local data if it is confirmed to belong to this user.
      void getCatalogueStore()
        .then(async (store) => {
          const meta = await store.getMeta().catch(() => null)
          if (!meta || meta.userId !== authUser.id) {
            clearLocalCatalogueData()
          }
        })
        .catch(() => {
          void clearPendingScans().catch(() => {})
        })
    }
    saveCachedUser(authUser)
    setUser(authUser)
    setOffline(false)
    setStatusError(null)
  }, [])

  useEffect(() => {
    applyTheme(theme)
  }, [theme])

  useEffect(() => {
    return onServiceWorkerUpdate(setUpdateAvailable)
  }, [])

  useEffect(() => {
    const cleanupInit = initInstallPrompt()
    const unsubscribe = onInstallPromptChange(setInstallPromptAvailable)
    return () => {
      unsubscribe()
      cleanupInit()
    }
  }, [])

  // Sync manager lifecycle: start when authenticated, stop on logout/unmount
  useEffect(() => {
    if (user?.id) {
      syncManager.start(user.id)
      return () => {
        syncManager.stop()
      }
    } else {
      syncManager.stop()
    }
  }, [user?.id, syncManager])

  // Listen for online/offline events and unauthorized event.
  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await getAuthStatus()
      if (status.authenticated && status.user) {
        applyAuthenticatedUser(status.user)
      } else {
        clearCachedUser()
        clearLocalCatalogueData()
        setUser(null)
        setOffline(false)
        setStatusError(null)
      }
    } catch (err: unknown) {
      if (isNetworkError(err)) {
        const cached = loadCachedUser()
        if (cached) {
          setUser(cached)
          setOffline(true)
          setStatusError(null)
        } else {
          setStatusError(userFacingError(err, en.auth.errors.statusFailed))
        }
      } else {
        setStatusError(userFacingError(err, en.auth.errors.statusFailed))
      }
    }
  }, [applyAuthenticatedUser])

  useEffect(() => {
    const handleOnline = () => {
      setOffline(false)
      void refreshAuthStatus()
    }
    const handleOffline = () => {
      setOffline(true)
    }
    const handleUnauthorized = () => {
      clearCachedUser()
      clearLocalCatalogueData()
      setUser(null)
      setOffline(false)
      setStatusError(null)
      setShowOnboarding(false)
      setTab('catalogue')
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized)
    }
  }, [refreshAuthStatus])

  const requestStatus = () => {
    return getAuthStatus()
      .then((status) => {
        if (status.authenticated && status.user) {
          applyAuthenticatedUser(status.user)
        } else {
          clearCachedUser()
          clearLocalCatalogueData()
          setUser(null)
          setOffline(false)
          setStatusError(null)
        }
      })
      .catch((err: unknown) => {
        if (isNetworkError(err)) {
          const cached = loadCachedUser()
          if (cached) {
            setUser(cached)
            setOffline(true)
            setStatusError(null)
          } else {
            setStatusError(userFacingError(err, en.auth.errors.statusFailed))
          }
        } else {
          setStatusError(userFacingError(err, en.auth.errors.statusFailed))
        }
      })
  }

  useEffect(() => {
    let cancelled = false
    getAuthStatus()
      .then((status) => {
        if (cancelled) return
        if (status.authenticated && status.user) {
          applyAuthenticatedUser(status.user)
        } else {
          clearCachedUser()
          clearLocalCatalogueData()
          setUser(null)
          setOffline(false)
          setStatusError(null)
        }
      })
      .catch((err: unknown) => {
        if (cancelled) return
        if (isNetworkError(err)) {
          const cached = loadCachedUser()
          if (cached) {
            setUser(cached)
            setOffline(true)
            setStatusError(null)
          } else {
            setStatusError(userFacingError(err, en.auth.errors.statusFailed))
          }
        } else {
          setStatusError(userFacingError(err, en.auth.errors.statusFailed))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [applyAuthenticatedUser])

  const retryFetch = () => {
    setLoading(true)
    setStatusError(null)
    requestStatus().finally(() => {
      setLoading(false)
    })
  }

  const handleThemeToggle = () => {
    const next = toggleTheme(theme)
    setTheme(next)
    setStoredTheme(next)
  }

  const handleAuthenticated = (authUser: AuthUser) => {
    applyAuthenticatedUser(authUser)
  }

  // Handler for invite/recovery routes that resets path and sets user
  const handleRouteAuthenticated = (authUser: AuthUser) => {
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/')
    }
    applyAuthenticatedUser(authUser)
  }

  const handleLogout = async () => {
    try {
      await logout()
    } catch (err: unknown) {
      // Log error but still reset state
      console.error('Logout failed:', err)
    } finally {
      clearCachedUser()
      clearLocalCatalogueData()
      setUser(null)
      setOffline(false)
      setTab('catalogue')
    }
  }

  // Account deleted server-side (sessions already revoked): clear local state like logout.
  const handleAccountDeleted = () => {
    clearCachedUser()
    clearLocalCatalogueData()
    setUser(null)
    setOffline(false)
    setTab('catalogue')
    navigate('/')
  }

  const handleNavigate = (next: NavTab) => {
    if (next === 'scan') {
      navigate('/scan')
      return
    }
    // Non-scan tabs live at '/'; navigate there so usePath updates, then set tab.
    navigate('/')
    setTab(next)
  }

  // Derive the active tab: /catalog always shows catalogue regardless of tab state.
  const activeTab: NavTab = path === '/catalog' ? 'catalogue' : tab

  // Route-based rendering for /invite/{token} and /recover/{token}
  if (path.startsWith('/invite/')) {
    const token = safeDecode(path.slice('/invite/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <Onboarding initialInviteToken={token} onAuthenticated={handleRouteAuthenticated} />
      </div>
    )
  }

  if (path.startsWith('/recover/')) {
    const token = safeDecode(path.slice('/recover/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <RecoveryComplete token={token} onAuthenticated={handleRouteAuthenticated} />
      </div>
    )
  }

  // Scanner test route: full-screen live camera (reachable from the Device Check page).
  // The offline hint is rendered inside ScannerTestPage's bottom panel, not here.
  if (path === '/device-check/scan' || path.startsWith('/settings/device-check/scan')) {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <ScannerTestPage offline={offline} />
      </div>
    )
  }

  // Device check route: capability diagnostics, reachable from Settings > Help
  // (and as a pre-auth fallback).
  if (path === '/device-check' || path.startsWith('/settings/device-check')) {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <DeviceCheck onBack={() => navigate(user ? '/settings' : '/')} />
      </div>
    )
  }

  // Install guide route: re-accessible from Settings > App (and pre-auth/onboarding).
  if (path === '/install-guide') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <InstallGuide
          onDismiss={() => navigate(user ? '/settings' : '/')}
          dismissLabel={user ? en.installGuide.back : undefined}
        />
      </div>
    )
  }

  if (loading) {
    return (
      <main className="shell flex flex-col gap-4">
        <header>
          <h1 className="text-2xl font-bold text-accent-text">{en.auth.title}</h1>
          <p className="mt-1 text-text-muted">{en.auth.tagline}</p>
        </header>
        <LoadingState />
      </main>
    )
  }

  if (statusError) {
    return (
      <main className="shell flex flex-col gap-4">
        <header>
          <h1 className="text-2xl font-bold text-accent-text">{en.auth.title}</h1>
          <p className="mt-1 text-text-muted">{en.auth.tagline}</p>
        </header>
        <ErrorState message={statusError} onRetry={retryFetch} />
      </main>
    )
  }

  if (!user) {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        {showOnboarding ? (
          <Onboarding
            onAuthenticated={handleAuthenticated}
            onBack={() => setShowOnboarding(false)}
          />
        ) : (
          <AuthScreen
            onAuthenticated={handleAuthenticated}
            onInvite={() => setShowOnboarding(true)}
          />
        )}
      </div>
    )
  }

  // Admin routes: reachable from Settings > Administration; only accessible
  // to authenticated ADMIN users.
  if (path === '/admin' || path === '/admin/users' || path === '/admin/recycle') {
    if (user.role !== 'ADMIN') {
      return (
        <div className="min-h-dvh bg-canvas text-text">
          {updateAvailable && <UpdateBanner />}
          <OfflineBanner forcedOffline={offline} />
          <PendingBanner active={Boolean(user)} />
          <main className="shell">
            <ErrorState message={en.admin.errors.adminRequired} />
          </main>
        </div>
      )
    }
    if (path === '/admin/recycle') {
      return (
        <div className="min-h-dvh bg-canvas text-text">
          {updateAvailable && <UpdateBanner />}
          <OfflineBanner forcedOffline={offline} />
          <PendingBanner active={Boolean(user)} />
          <main className="shell">
            <DeletedEditionsAdminSection />
          </main>
        </div>
      )
    }
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <AdminUsers onBack={() => navigate('/settings')} />
      </div>
    )
  }

  // About & attribution route: reachable from Settings > Help and the scan screen.
  if (path === '/about') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <About onBack={() => navigate('/settings')} />
      </div>
    )
  }

  // Scan route: full-screen scanner with camera and manual entry.
  if (path === '/scan') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <ScanScreen onClose={() => navigate('/catalog')} />
      </div>
    )
  }

  // Create-edition route: /create with optional scan context query params (E1-S6)
  // and direct targeted new-edition params (E11-S5).
  if (path === '/create') {
    const params = new URLSearchParams(window.location.search)
    const ean = params.get('ean') ?? undefined
    const name = params.get('name') ?? undefined
    const brandsParam = params.get('brands')
    const prefilledBrand = brandsParam ? brandsParam.split(',')[0] || undefined : undefined
    const sourceParam = params.get('source')
    const source =
      sourceParam === 'OPEN_FOOD_FACTS' || sourceParam === 'OURS' ? sourceParam : undefined
    // Direct targeted mode (E11-S5): flavourId/brandName/flavourName/openNew/
    // returnTo. Unsafe returnTo values are dropped by the parser.
    const createParams = parseCreateNewEditionParams(window.location.search)
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto max-w-[480px] p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <CreateEditionFlow
            ean={ean}
            prefilledName={name}
            prefilledBrand={prefilledBrand}
            source={source}
            prefilledFlavourId={createParams.prefilledFlavourId}
            prefilledBrandName={createParams.prefilledBrandName}
            prefilledFlavourName={createParams.prefilledFlavourName}
            openNewEdition={createParams.openNew}
            returnTo={createParams.returnTo}
          />
        </main>
      </div>
    )
  }

  // Edition detail route: /editions/{id} (E1-S7).
  if (path.startsWith('/editions/')) {
    const editionId = safeDecode(path.slice('/editions/'.length).split('/')[0])
    const addFind = new URLSearchParams(window.location.search).get('addFind') === '1'
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/catalog')}
              aria-label={en.editionPage.back}
            >
              ← {en.editionPage.back}
            </Button>
          </header>
          <EditionPage
            key={editionId}
            editionId={editionId}
            initialShowFindForm={addFind}
            isAdmin={user.role === 'ADMIN'}
          />
        </main>
      </div>
    )
  }

  // Outbox route: mutations waiting to sync, reachable from Settings > App > Sync
  // (and the global PendingBanner).
  // Authenticated member route: unauthenticated visitors get the auth screen.
  if (path === '/outbox') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <OutboxScreen
            onBack={() => navigate('/settings/sync')}
            onSynced={() => syncManager.notifyMutation()}
          />
        </main>
      </div>
    )
  }

  // Pending scans route: offline-saved scans awaiting resolution, reachable
  // from Settings > App > Sync (and the global PendingBanner).
  // Authenticated member route like /outbox.
  if (path === '/pending-scans') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <PendingScansScreen
            onBack={() => navigate('/settings/sync')}
            syncNow={() => syncManager.syncNow()}
          />
        </main>
      </div>
    )
  }

  // My collection route: /collection (E1-S9), via the Me "See all" link and
  // edition/leaderboard links.
  if (path === '/collection') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('me')
                navigate('/')
              }}
              aria-label={en.collection.back}
            >
              ← {en.collection.back}
            </Button>
          </header>
          <MyCollection />
        </main>
      </div>
    )
  }

  // Wish list route: /wishlist (E5-S3), reachable from the Me Wish list tile.
  // Authenticated member route like /collection.
  if (path === '/wishlist') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('me')
                navigate('/')
              }}
              aria-label={en.wishlist.back}
            >
              ← {en.wishlist.back}
            </Button>
          </header>
          <WishList />
        </main>
      </div>
    )
  }

  // Leaderboard route: /leaderboard (E4-S3), reachable from the Me tiles.
  // Authenticated member route like /collection.
  if (path === '/leaderboard') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('me')
                navigate('/')
              }}
              aria-label={en.points.leaderboardBack}
            >
              ← {en.points.leaderboardBack}
            </Button>
          </header>
          <Leaderboard />
        </main>
      </div>
    )
  }

  // Achievements route: /achievements (E6-S2), reachable from the Me tiles.
  // Authenticated member route like /leaderboard.
  if (path === '/achievements') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('me')
                navigate('/')
              }}
              aria-label={en.achievements.back}
            >
              ← {en.achievements.back}
            </Button>
          </header>
          <AchievementsScreen />
        </main>
      </div>
    )
  }

  // Wrapped route: /wrapped (E8-S2), reachable from the Me tiles.
  // Authenticated member route like /achievements.
  if (path === '/wrapped') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('me')
                navigate('/')
              }}
              aria-label={en.wrapped.back}
            >
              ← {en.wrapped.back}
            </Button>
          </header>
          <WrappedScreen />
        </main>
      </div>
    )
  }

  // Delete account route: /account/delete (E9-S1), reachable from Settings.
  if (path === '/account/delete') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <DeleteAccount
            displayName={user.displayName}
            onBack={() => navigate('/settings')}
            onDeleted={handleAccountDeleted}
          />
        </main>
      </div>
    )
  }

  // Points route: /points, reachable from the Me tab.
  // Authenticated member route like /achievements.
  if (path === '/points') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('me')
                navigate('/')
              }}
              aria-label={en.settings.back}
            >
              ← {en.settings.back}
            </Button>
          </header>
          <PointsBreakdown />
        </main>
      </div>
    )
  }

  // Settings route: /settings, reachable from the Me tab.
  // Authenticated member route like /achievements.
  if (path === '/settings') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('me')
                navigate('/')
              }}
              aria-label={en.settings.back}
            >
              ← {en.settings.back}
            </Button>
          </header>
          <SettingsScreen
            isAdmin={user.role === 'ADMIN'}
            theme={theme}
            onToggleTheme={handleThemeToggle}
            installPromptAvailable={installPromptAvailable}
            onPromptInstall={() => {
              void promptInstall()
            }}
            onLogout={() => {
              void handleLogout()
            }}
          />
        </main>
      </div>
    )
  }

  // Passkeys route: /settings/passkeys, reachable from Settings.
  // Authenticated member route like /achievements.
  if (path === '/settings/passkeys') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/settings')}
              aria-label={en.settings.back}
            >
              ← {en.settings.back}
            </Button>
          </header>
          <PasskeyList />
        </main>
      </div>
    )
  }

  // Sync route: /settings/sync, reachable from Settings.
  // Authenticated member route like /achievements.
  if (path === '/settings/sync') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/settings')}
              aria-label={en.settings.back}
            >
              ← {en.settings.back}
            </Button>
          </header>
          <SyncScreen manager={syncManager} />
        </main>
      </div>
    )
  }

  // Invite route: /settings/invite, reachable from Settings > Account > Invite someone.
  if (path === '/settings/invite') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/settings')}
              aria-label={en.settings.back}
            >
              ← {en.settings.back}
            </Button>
          </header>
          <InviteScreen />
        </main>
      </div>
    )
  }

  // Push settings route: /settings/notifications (E7-S5), reachable from
  // Settings > Account > Notifications.
  // Authenticated member route like /achievements.
  if (path === '/settings/notifications') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/settings')}
              aria-label={en.pushSettings.back}
            >
              ← {en.pushSettings.back}
            </Button>
          </header>
          <PushSettings />
        </main>
      </div>
    )
  }

  // Feed route: /feed (E7-S2), reachable from the Feed tab.
  // Authenticated member route like /leaderboard.
  if (path === '/feed') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => {
                setTab('catalogue')
                navigate('/')
              }}
              aria-label={en.feed.back}
            >
              ← {en.feed.back}
            </Button>
          </header>
          <FeedScreen />
        </main>
      </div>
    )
  }

  // Member collection route: /members/{userId} (E5-S4), reachable from the
  // leaderboard. Authenticated member route like /leaderboard.
  if (path.startsWith('/members/')) {
    const raw = path.slice('/members/'.length).split('/')[0]
    const memberId = safeDecode(raw)
    if (memberId) {
      return (
        <div className="min-h-dvh bg-canvas text-text">
          {updateAvailable && <UpdateBanner />}
          <OfflineBanner forcedOffline={offline} />
          <PendingBanner active={Boolean(user)} />
          <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
            <header>
              <Button
                variant="ghost"
                onClick={() => navigate('/leaderboard')}
                aria-label={en.memberCollection.back}
              >
                ← {en.memberCollection.back}
              </Button>
            </header>
            <MemberCollection key={memberId} userId={memberId} currentUserId={user.id} />
          </main>
        </div>
      )
    }
    // Blank segment: fall through to the home shell below.
  }

  // Search route: /search (E5-S2), reachable from the catalogue tab and scan fallback.
  if (path === '/search') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/catalog')}
              aria-label={en.search.back}
            >
              ← {en.search.back}
            </Button>
          </header>
          <SearchScreen offline={offline} />
        </main>
      </div>
    )
  }

  // Catalogue browse routes (E1-S8): brand -> flavour -> editions.
  if (path.startsWith('/catalog/brands/')) {
    const brandId = safeDecode(path.slice('/catalog/brands/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/catalog')}
              aria-label={en.catalogBrowse.back}
            >
              ← {en.catalogBrowse.back}
            </Button>
          </header>
          <FlavourList key={brandId} brandId={brandId} />
        </main>
      </div>
    )
  }

  if (path.startsWith('/catalog/flavours/')) {
    const flavourId = safeDecode(path.slice('/catalog/flavours/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <PendingBanner active={Boolean(user)} />
        <main className="mx-auto flex max-w-[480px] flex-col gap-4 p-6 pb-[calc(24px+env(safe-area-inset-bottom))]">
          <header>
            <Button
              variant="ghost"
              onClick={() => navigate('/catalog')}
              aria-label={en.catalogBrowse.back}
            >
              ← {en.catalogBrowse.back}
            </Button>
          </header>
          <FlavourPage key={flavourId} flavourId={flavourId} />
        </main>
      </div>
    )
  }

  const tabContent: Record<NavTab, ReactNode> = {
    scan: null, // Scan is now a route (/scan), not a tab
    catalogue: (
      <div className="flex flex-col gap-4">
        <Button variant="secondary" onClick={() => navigate('/search')}>
          {en.search.openButton}
        </Button>
        <BrandList />
      </div>
    ),
    feed: <FeedScreen />,
    me: <MeScreen displayName={user.displayName} />,
  }

  return (
    <div className="min-h-dvh bg-canvas text-text">
      {updateAvailable && <UpdateBanner />}
      <OfflineBanner forcedOffline={offline} />
      <PendingBanner active={Boolean(user)} />
      <header className="mx-auto flex max-w-[480px] items-center justify-between px-6 pt-[calc(16px+env(safe-area-inset-top))]">
        <div>
          <h1 className="text-2xl font-bold text-accent-text">{en.auth.title}</h1>
          <p className="text-sm text-text-muted">{en.auth.tagline}</p>
        </div>
        <ThemeToggle theme={theme} onToggle={handleThemeToggle} />
      </header>
      <main className="shell pt-4">
        <section aria-label={en.nav[activeTab]}>{tabContent[activeTab]}</section>
      </main>
      <BottomNav active={activeTab} onNavigate={handleNavigate} />
    </div>
  )
}
