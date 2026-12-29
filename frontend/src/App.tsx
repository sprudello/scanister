import { useState, useEffect } from 'react'
import type { ReactNode } from 'react'
import { getAuthStatus, logout } from './auth/webauthn'
import type { AuthUser } from './auth/webauthn'
import AuthScreen from './auth/AuthScreen'
import AdminUsers from './app/AdminUsers'
import BottomNav from './app/BottomNav'
import type { NavTab } from './app/BottomNav'
import DeviceCheck from './app/DeviceCheck'
import InstallGuide from './app/InstallGuide'
import Onboarding from './app/Onboarding'
import RecoveryComplete from './app/RecoveryComplete'
import PasskeyList from './components/settings/PasskeyList'
import Button from './components/ui/Button'
import Card from './components/ui/Card'
import ErrorState from './components/ui/ErrorState'
import LoadingState from './components/ui/LoadingState'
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

  const requestStatus = () => {
    return getAuthStatus()
      .then((status) => {
        if (status.authenticated && status.user) {
          setUser(status.user)
        } else {
          setUser(null)
        }
      })
      .catch((err: unknown) => {
        setStatusError(err instanceof Error ? err.message : en.common.errorTitle)
      })
  }

  useEffect(() => {
    let cancelled = false
    getAuthStatus()
      .then((status) => {
        if (cancelled) return
        if (status.authenticated && status.user) {
          setUser(status.user)
        } else {
          setUser(null)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setStatusError(err instanceof Error ? err.message : en.common.errorTitle)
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
    setUser(authUser)
  }

  // Handler for invite/recovery routes that resets path and sets user
  const handleRouteAuthenticated = (authUser: AuthUser) => {
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', '/')
    }
    setUser(authUser)
  }

  const handleLogout = async () => {
    try {
      await logout()
    } catch (err: unknown) {
      // Log error but still reset state
      console.error('Logout failed:', err)
    } finally {
      setUser(null)
      setTab('scan')
    }
  }

  // Route-based rendering for /invite/{token} and /recover/{token}
  if (initialPath.startsWith('/invite/')) {
    const token = decodeURIComponent(initialPath.slice('/invite/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <Onboarding initialInviteToken={token} onAuthenticated={handleRouteAuthenticated} />
      </div>
    )
  }

  if (initialPath.startsWith('/recover/')) {
    const token = decodeURIComponent(initialPath.slice('/recover/'.length).split('/')[0])
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <RecoveryComplete token={token} onAuthenticated={handleRouteAuthenticated} />
      </div>
    )
  }

  // Device check route: capability diagnostics, reachable from the Me tab.
  if (initialPath === '/device-check' || initialPath.startsWith('/settings/device-check')) {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <DeviceCheck />
      </div>
    )
  }

  // Install guide route: re-accessible from the Me tab.
  if (initialPath === '/install-guide') {
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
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
          <main className="shell">
            <ErrorState message={en.admin.errors.adminRequired} />
          </main>
        </div>
      )
    }
    return (
      <div className="min-h-dvh bg-canvas text-text">
        {updateAvailable && <UpdateBanner />}
        <AdminUsers />
      </div>
    )
  }

  const tabContent: Record<NavTab, ReactNode> = {
    scan: <Placeholder title={en.nav.scan} message={en.shell.scanEmpty} />,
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
      <BottomNav active={tab} onNavigate={setTab} />
    </div>
  )
}
