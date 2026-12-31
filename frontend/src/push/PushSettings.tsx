import { useCallback, useEffect, useRef, useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { isNetworkError, userFacingError } from '../lib/errors'
import { ApiError } from '../api/client'
import { isIOS, isIOSSafariNotStandalone, isStandalone } from '../lib/deviceDetect'
import {
  disablePushNotifications,
  getPushConfig,
  pushSupported,
  PushSubscriptionError,
  sendTestPush,
  subscribeWithPublicKey,
} from './pushClient'
import type { PushConfig, PushSubscriptionErrorCode } from './pushClient'
import { getPushPreferences, updatePushPreferences } from '../api/pushPreferences'
import type { PushPreferences } from '../api/pushPreferences'

type PreferenceKey = keyof PushPreferences
type BusyAction = 'master' | 'category' | 'subscribe' | 'unsubscribe' | 'test' | null

const ALL_TRUE: PushPreferences = {
  discoveries: true,
  finds: true,
  achievements: true,
  ranking: true,
}

const ALL_FALSE: PushPreferences = {
  discoveries: false,
  finds: false,
  achievements: false,
  ranking: false,
}

const CATEGORIES: { key: PreferenceKey; label: string }[] = [
  { key: 'discoveries', label: en.pushSettings.categoryDiscoveries },
  { key: 'finds', label: en.pushSettings.categoryFinds },
  { key: 'achievements', label: en.pushSettings.categoryAchievements },
  { key: 'ranking', label: en.pushSettings.categoryRanking },
]

function initialPermissionDenied(): boolean {
  return typeof Notification !== 'undefined' && Notification.permission === 'denied'
}

function codedPushError(code: PushSubscriptionErrorCode): Error {
  const err = new Error(code)
  Object.assign(err, { name: 'PushSubscriptionError', code })
  return err
}

function actionErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    return userFacingError(err, en.pushSettings.genericActionError)
  }
  if (isNetworkError(err)) {
    return en.common.networkError
  }
  return en.pushSettings.genericActionError
}

function pushErrorCode(err: unknown): PushSubscriptionErrorCode | null {
  if (typeof PushSubscriptionError !== 'undefined' && err instanceof PushSubscriptionError) {
    return err.code
  }
  if (
    err instanceof Error &&
    'code' in err &&
    (err.code === 'PUSH_PERMISSION_DENIED' ||
      err.code === 'PUSH_PERMISSION_DISMISSED' ||
      err.code === 'PUSH_NOT_CONFIGURED')
  ) {
    return err.code as PushSubscriptionErrorCode
  }
  return null
}

function SwitchRow({
  label,
  checked,
  disabled,
  onToggle,
}: {
  label: string
  checked: boolean
  disabled: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-left disabled:opacity-50"
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
          checked ? 'bg-accent' : 'bg-text/25'
        }`}
      >
        <span
          className={`absolute top-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
            checked ? 'translate-x-[22px]' : 'translate-x-0.5'
          }`}
        />
      </span>
    </button>
  )
}

export default function PushSettings() {
  const [config, setConfig] = useState<PushConfig | null>(null)
  const [prefs, setPrefs] = useState<PushPreferences | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [subscribed, setSubscribed] = useState(false)
  const [busyAction, setBusyAction] = useState<BusyAction>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [permissionDenied, setPermissionDenied] = useState(initialPermissionDenied)
  const [testResult, setTestResult] = useState<{ delivered: number; failed: number } | null>(null)

  const busyRef = useRef(false)
  const loadGenerationRef = useRef(0)
  const mountedRef = useRef(true)

  const isMounted = useCallback(() => mountedRef.current, [])

  const load = useCallback(() => {
    const generation = ++loadGenerationRef.current
    Promise.all([getPushConfig(), getPushPreferences()])
      .then(([loadedConfig, loadedPrefs]) => {
        if (!mountedRef.current || loadGenerationRef.current !== generation) return
        setConfig(loadedConfig)
        setPrefs(loadedPrefs)
        setLoading(false)
      })
      .catch((err: unknown) => {
        if (!mountedRef.current || loadGenerationRef.current !== generation) return
        setLoadError(userFacingError(err, en.pushSettings.loadFailed))
        setLoading(false)
      })
  }, [])

  const retryLoad = () => {
    queueMicrotask(() => {
      if (!mountedRef.current) return
      setLoading(true)
      setLoadError(null)
    })
    load()
  }

  useEffect(() => {
    mountedRef.current = true
    load()
    return () => {
      mountedRef.current = false
    }
  }, [load])

  // Detect an existing browser subscription on mount.
  useEffect(() => {
    let cancelled = false
    if (typeof navigator === 'undefined' || !navigator.serviceWorker?.ready) {
      return
    }
    navigator.serviceWorker.ready
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled && mountedRef.current) setSubscribed(Boolean(subscription))
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) setSubscribed(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  // Re-check permission when returning to the page so a latched denied state
  // can clear (or appear) while the component stays mounted.
  useEffect(() => {
    const checkPermission = () => {
      if (typeof Notification === 'undefined') return
      const denied = Notification.permission === 'denied'
      setPermissionDenied(denied)
      if (denied) {
        setNotice(null)
        setActionError(null)
      }
    }
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.hidden) return
      checkPermission()
    }
    window.addEventListener('focus', checkPermission)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      window.removeEventListener('focus', checkPermission)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  const beginBusy = (action: Exclude<BusyAction, null>): boolean => {
    if (busyRef.current) return false
    busyRef.current = true
    setBusyAction(action)
    return true
  }

  const endBusy = () => {
    busyRef.current = false
    if (mountedRef.current) setBusyAction(null)
  }

  const handleActionError = (err: unknown) => {
    if (!mountedRef.current) return
    const code = pushErrorCode(err)
    if (
      code === 'PUSH_PERMISSION_DENIED' ||
      (typeof Notification !== 'undefined' && Notification.permission === 'denied')
    ) {
      // Real denial: blocked card only, no duplicate action error.
      setPermissionDenied(true)
      setNotice(null)
      return
    }
    if (code === 'PUSH_PERMISSION_DISMISSED') {
      setPermissionDenied(false)
      setNotice(en.pushSettings.permissionDismissed)
      return
    }
    if (code === 'PUSH_NOT_CONFIGURED') {
      setActionError(en.pushSettings.notConfigured)
      return
    }
    setActionError(actionErrorMessage(err))
  }

  const ensureSubscribed = async (): Promise<void> => {
    if (subscribed) return
    const publicKey = config?.publicKey
    if (!publicKey) {
      throw codedPushError('PUSH_NOT_CONFIGURED')
    }
    await subscribeWithPublicKey(publicKey)
    if (!mountedRef.current) return
    setSubscribed(true)
  }

  const handleMasterToggle = async () => {
    if (!prefs || !beginBusy('master')) return
    setActionError(null)
    setNotice(null)
    setTestResult(null)
    const turningOn = !(subscribed && CATEGORIES.every(({ key }) => prefs[key]))
    try {
      if (turningOn) {
        await ensureSubscribed()
        if (!isMounted()) return
        const updated = await updatePushPreferences({ ...ALL_TRUE })
        if (!isMounted()) return
        setPrefs(updated)
      } else {
        let patchFailed = false
        let unsubscribeFailed = false
        try {
          const updated = await updatePushPreferences({ ...ALL_FALSE })
          if (!isMounted()) return
          setPrefs(updated)
        } catch {
          patchFailed = true
        }
        if (!isMounted()) return
        try {
          await disablePushNotifications()
          if (!isMounted()) return
          setSubscribed(false)
        } catch {
          unsubscribeFailed = true
        }
        if (!isMounted()) return
        if (patchFailed || unsubscribeFailed) {
          setActionError(en.pushSettings.genericActionError)
        }
      }
    } catch (err: unknown) {
      handleActionError(err)
    } finally {
      endBusy()
    }
  }

  const handleCategoryToggle = async (key: PreferenceKey) => {
    if (!prefs || !beginBusy('category')) return
    setActionError(null)
    setNotice(null)
    setTestResult(null)
    const next = !prefs[key]
    try {
      if (next) {
        await ensureSubscribed()
        if (!isMounted()) return
      }
      const updated = await updatePushPreferences({ [key]: next })
      if (!isMounted()) return
      setPrefs(updated)
    } catch (err: unknown) {
      handleActionError(err)
    } finally {
      endBusy()
    }
  }

  const handleSubscribe = async () => {
    if (!beginBusy('subscribe')) return
    setActionError(null)
    setNotice(null)
    setTestResult(null)
    try {
      const publicKey = config?.publicKey
      if (!publicKey) {
        throw codedPushError('PUSH_NOT_CONFIGURED')
      }
      await subscribeWithPublicKey(publicKey)
      if (!isMounted()) return
      setSubscribed(true)
    } catch (err: unknown) {
      handleActionError(err)
    } finally {
      endBusy()
    }
  }

  const handleUnsubscribe = async () => {
    if (!beginBusy('unsubscribe')) return
    setActionError(null)
    setNotice(null)
    setTestResult(null)
    try {
      let hasBrowserSubscription: boolean | null = null
      if (typeof navigator !== 'undefined' && navigator.serviceWorker?.ready) {
        try {
          const registration = await navigator.serviceWorker.ready
          if (!isMounted()) return
          hasBrowserSubscription = Boolean(await registration.pushManager.getSubscription())
        } catch {
          hasBrowserSubscription = null
        }
      }
      if (!isMounted()) return
      if (hasBrowserSubscription === false) {
        setSubscribed(false)
        setActionError(en.pushSettings.unsubscribeNotSubscribed)
        return
      }
      await disablePushNotifications()
      if (!isMounted()) return
      setSubscribed(false)
    } catch (err: unknown) {
      if (!isMounted()) return
      setActionError(actionErrorMessage(err))
    } finally {
      endBusy()
    }
  }

  const handleTest = async () => {
    if (!beginBusy('test')) return
    setActionError(null)
    setNotice(null)
    setTestResult(null)
    try {
      const result = await sendTestPush()
      if (!isMounted()) return
      setTestResult({ delivered: result.delivered, failed: result.failed })
    } catch (err: unknown) {
      if (!isMounted()) return
      setActionError(actionErrorMessage(err))
    } finally {
      endBusy()
    }
  }

  const busy = busyAction !== null

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold text-accent-text">{en.pushSettings.title}</h1>
        <LoadingState message={en.pushSettings.loading} />
      </div>
    )
  }

  if (loadError || !config || !prefs) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold text-accent-text">{en.pushSettings.title}</h1>
        <ErrorState message={loadError ?? en.pushSettings.loadFailed} onRetry={retryLoad} />
      </div>
    )
  }

  if (config.enabled === false) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold text-accent-text">{en.pushSettings.title}</h1>
        <Card>
          <p>{en.pushSettings.serverDisabled}</p>
        </Card>
      </div>
    )
  }

  if (isIOSSafariNotStandalone() || (isIOS() && !isStandalone())) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold text-accent-text">{en.pushSettings.title}</h1>
        <Card>
          <p>{en.pushSettings.iosInstall}</p>
        </Card>
      </div>
    )
  }

  if (!pushSupported()) {
    return (
      <div className="flex flex-col gap-4">
        <h1 className="text-2xl font-bold text-accent-text">{en.pushSettings.title}</h1>
        <Card>
          <p>{en.pushSettings.unsupported}</p>
        </Card>
      </div>
    )
  }

  const masterChecked = subscribed && CATEGORIES.every(({ key }) => prefs[key])

  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-2xl font-bold text-accent-text">{en.pushSettings.title}</h1>
      <p role="status">
        {subscribed ? en.pushSettings.subscribedStatus : en.pushSettings.notSubscribedStatus}
      </p>
      <p className="text-sm text-text-muted">{en.pushSettings.savedNote}</p>
      {permissionDenied && (
        <Card>
          <p role="alert" className="font-bold">
            {en.pushSettings.permissionDenied}
          </p>
          <p>{en.pushSettings.permissionDeniedHelp}</p>
        </Card>
      )}
      <Card className="flex flex-col gap-1">
        <SwitchRow
          label={en.pushSettings.masterLabel}
          checked={masterChecked}
          disabled={busy || permissionDenied}
          onToggle={() => void handleMasterToggle()}
        />
        {CATEGORIES.map(({ key, label }) => (
          <SwitchRow
            key={key}
            label={label}
            checked={prefs[key]}
            disabled={busy || permissionDenied}
            onToggle={() => void handleCategoryToggle(key)}
          />
        ))}
      </Card>
      <div className="flex flex-col gap-3">
        <Button
          variant="secondary"
          disabled={busy || permissionDenied}
          onClick={() => void handleSubscribe()}
        >
          {busyAction === 'subscribe'
            ? en.pushSettings.subscribing
            : subscribed
              ? en.pushSettings.resubscribeButton
              : en.pushSettings.subscribeButton}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void handleUnsubscribe()}>
          {busyAction === 'unsubscribe'
            ? en.pushSettings.unsubscribing
            : en.pushSettings.unsubscribeButton}
        </Button>
        <Button variant="secondary" disabled={busy} onClick={() => void handleTest()}>
          {busyAction === 'test' ? en.pushSettings.sendingTest : en.pushSettings.testButton}
        </Button>
      </div>
      {testResult && (
        <p role="status" className="text-sm text-accent-text">
          {en.pushSettings.testResult
            .replace('{delivered}', String(testResult.delivered))
            .replace('{failed}', String(testResult.failed))}
        </p>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {actionError && (
        <p role="alert" className="text-sm text-danger">
          {actionError}
        </p>
      )}
    </div>
  )
}
