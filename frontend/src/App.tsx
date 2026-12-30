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
import AuthScreen from './auth/AuthScreen'
import AdminUsers from './app/AdminUsers'
import BottomNav from './app/BottomNav'
import type { NavTab } from './app/BottomNav'
import DeviceCheck from './app/DeviceCheck'
import InstallGuide from './app/InstallGuide'
import Onboarding from './app/Onboarding'
import RecoveryComplete from './app/RecoveryComplete'
import ScannerTestPage from './app/ScannerTestPage'
import PasskeyList from './components/settings/PasskeyList'
import Button from './components/ui/Button'
import Card from './components/ui/Card'
import ErrorState from './components/ui/ErrorState'
import LoadingState from './components/ui/LoadingState'
import OfflineBanner from './components/ui/OfflineBanner'
import UpdateBanner from './components/ui/UpdateBanner'
import { onServiceWorkerUpdate } from './pwa/registerServiceWorker'
import { initInstallPrompt, onInstallPromptChange, promptInstall } from './pwa/installPrompt'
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
      className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:text-accent"
    >
      {theme === 'dark' ? <SunIcon /> : <MoonIcon />}
    </button>
  )
}

function Placeholder({ title, message }: { title: string; message: string }) {
  return (
    <Card className="flex flex-col gap-2">
      <h2 className="m-0 text-xl font-bold">{title}</h2>
      <p className="text-text-muted">{message}</p>
    </Card>
  )
}

export default function App() {
  const [loading, setLoading] = useState(true)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [user, setUser] = useState<AuthUser | null>(null)
  const [tab, setTab] = useState<NavTab>('scan')
  const [theme, setTheme] = useState<Theme>(() => getStoredTheme())
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const [showOnboarding, setShowOnboarding] = useState(false)
  const [installPromptAvailable, setInstallPromptAvailable] = useState(false)
  const [offline, setOffline] = useState(false)

  // Determine initial path once for routing (invite/recovery flows)
  const initialPath = typeof window !== 'undefined' ? window.location.pathname : '/'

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

  // Listen for online/offline events and unauthorized event.
  const refreshAuthStatus = useCallback(async () => {
    try {
      const status = await getAuthStatus()
      if (status.authenticated && status.user) {
        saveCachedUser(status.user)
        setUser(status.user)
        setOffline(false)
        setStatusError(null)
      } else {
        clearCachedUser()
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
  }, [])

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
      setUser(null)
      setOffline(false)
      setStatusError(null)
      setShowOnboarding(false)
      setTab('scan')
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
          saveCachedUser(status.user)
          setUser(status.user)
          setOffline(false)
          setStatusError(null)
        } else {
          clearCachedUser()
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
          saveCachedUser(status.user)
          setUser(status.user)
          setOffline(false)
          setStatusError(null)
        } else {
          clearCachedUser()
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
  }, [])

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
    saveCachedUser(authUser)
    setUser(authUser)
    setOffline(false)
  }

  // Handler for invite/recovery routes that resets path and sets user
  const handleRouteAuthenticated = (authUser: AuthUser) => {
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/')
    }
    saveCachedUser(authUser)
    setUser(authUser)
    setOffline(false)
  }

  const handleLogout = async () => {
    try {
      await logout()
    } catch (err: unknown) {
      // Log error but still reset state
      console.error('Logout failed:', err)
    } finally {
      clearCachedUser()
      setUser(null)
      setOffline(false)
      setTab('scan')
    }
  }

  const handleNavigate = (next: NavTab) => {
    if (next === 'scan') {
      window.location.assign('/device-check/scan')
      return
    }
    setTab(next)
  }

  // Route-based rendering for /invite/{token} and /recover/{token}
  if (initialPath.startsWith('/invite/')) {
    const token = decodeURIComponent(initialPath.slice('/invite/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <Onboarding initialInviteToken={token} onAuthenticated={handleRouteAuthenticated} />
      </div>
    )
  }

  if (initialPath.startsWith('/recover/')) {
    const token = decodeURIComponent(initialPath.slice('/recover/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <RecoveryComplete token={token} onAuthenticated={handleRouteAuthenticated} />
      </div>
    )
  }

  // Scanner test route: full-screen live camera (reachable from the Scan button).
  // The offline hint is rendered inside ScannerTestPage's bottom panel, not here.
  if (
    initialPath === '/device-check/scan' ||
    initialPath.startsWith('/settings/device-check/scan')
  ) {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <ScannerTestPage offline={offline} />
      </div>
    )
  }

  // Device check route: capability diagnostics, reachable from the Me tab.
  if (initialPath === '/device-check' || initialPath.startsWith('/settings/device-check')) {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <DeviceCheck />
      </div>
    )
  }

  // Install guide route: re-accessible from the Me tab.
  if (initialPath === '/install-guide') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <InstallGuide onDismiss={() => window.location.assign('/')} />
      </div>
    )
  }

  if (loading) {
    return (
      <main className="shell flex flex-col gap-4">
        <header>
          <h1 className="text-2xl font-bold text-accent">{en.auth.title}</h1>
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
          <h1 className="text-2xl font-bold text-accent">{en.auth.title}</h1>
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

  // Admin routes: only accessible to authenticated ADMIN users.
  if (initialPath === '/admin' || initialPath === '/admin/users') {
    if (user.role !== 'ADMIN') {
      return (
        <div className="min-h-dvh bg-canvas text-text">
          {updateAvailable && <UpdateBanner />}
          <OfflineBanner forcedOffline={offline} />
          <main className="shell">
            <ErrorState message={en.admin.errors.adminRequired} />
          </main>
        </div>
      )
    }
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <OfflineBanner forcedOffline={offline} />
        <AdminUsers />
      </div>
    )
  }

  const tabContent: Record<NavTab, ReactNode> = {
    scan: (
      <Card className="flex flex-col gap-2">
        <h2 className="m-0 text-xl font-bold">{en.shell.scanTestTitle}</h2>
        <p className="text-text-muted">{en.shell.scanTestMessage}</p>
        <Button onClick={() => window.location.assign('/device-check/scan')}>
          {en.shell.openScanTest}
        </Button>
      </Card>
    ),
    catalogue: <Placeholder title={en.nav.catalogue} message={en.shell.catalogueEmpty} />,
    feed: <Placeholder title={en.nav.feed} message={en.shell.feedEmpty} />,
    me: (
      <div className="flex flex-col gap-4">
        <p>
          {en.shell.signedInAs} <span data-testid="signed-in-name">{user.displayName}</span>
        </p>
        <PasskeyList />
        {user.role === 'ADMIN' && (
          <Button variant="secondary" onClick={() => window.location.assign('/admin')}>
            {en.me.admin}
          </Button>
        )}
        <Button variant="secondary" onClick={() => window.location.assign('/device-check')}>
          {en.me.deviceCheck}
        </Button>
        <Button variant="secondary" onClick={() => window.location.assign('/install-guide')}>
          {en.me.installGuide}
        </Button>
        {installPromptAvailable && (
          <Button
            variant="secondary"
            onClick={() => {
              void promptInstall()
            }}
          >
            {en.me.installApp}
          </Button>
        )}
        <Button variant="secondary" onClick={handleLogout}>
          {en.logout}
        </Button>
      </div>
    ),
  }

  return (
    <div className="min-h-dvh bg-canvas text-text">
      {updateAvailable && <UpdateBanner />}
      <OfflineBanner forcedOffline={offline} />
      <header className="mx-auto flex max-w-[480px] items-center justify-between px-6 pt-[calc(16px+env(safe-area-inset-top))]">
        <div>
          <h1 className="text-2xl font-bold text-accent">{en.auth.title}</h1>
          <p className="text-sm text-text-muted">{en.auth.tagline}</p>
        </div>
        <ThemeToggle theme={theme} onToggle={handleThemeToggle} />
      </header>
      <main className="shell pt-4">
        <section aria-label={en.nav[tab]}>{tabContent[tab]}</section>
      </main>
      <BottomNav active={tab} onNavigate={handleNavigate} />
    </div>
  )
}
