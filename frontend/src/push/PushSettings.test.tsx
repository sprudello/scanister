import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import PushSettings from './PushSettings'
import * as pushClient from './pushClient'
import * as pushPreferences from '../api/pushPreferences'
import * as deviceDetect from '../lib/deviceDetect'
import { ApiError } from '../api/client'
import { NetworkError } from '../lib/errors'
import { en } from '../i18n/en'

vi.mock('./pushClient')
vi.mock('../api/pushPreferences')
vi.mock('../lib/deviceDetect')

type PushPreferences = {
  discoveries: boolean
  finds: boolean
  achievements: boolean
  ranking: boolean
}

const ALL_FALSE: PushPreferences = {
  discoveries: false,
  finds: false,
  achievements: false,
  ranking: false,
}
const ALL_TRUE: PushPreferences = {
  discoveries: true,
  finds: true,
  achievements: true,
  ranking: true,
}

let currentPrefs: PushPreferences

function stubNotification(permission: NotificationPermission = 'default'): void {
  Object.defineProperty(window, 'Notification', {
    value: Object.assign(class MockNotification {}, {
      permission,
      requestPermission: vi.fn().mockResolvedValue('granted'),
    }),
    writable: true,
    configurable: true,
  })
}

function pushError(code: string): Error {
  const err = new Error(code)
  Object.assign(err, { name: 'PushSubscriptionError', code })
  return err
}

function setNotificationPermission(permission: NotificationPermission): void {
  Object.defineProperty(window.Notification, 'permission', {
    value: permission,
    writable: true,
    configurable: true,
  })
}

function notificationRequestPermission(): ReturnType<typeof vi.fn> {
  return (window.Notification as unknown as { requestPermission: ReturnType<typeof vi.fn> })
    .requestPermission
}

function stubServiceWorker(subscription: unknown): ReturnType<typeof vi.fn> {
  const getSubscription = vi.fn().mockResolvedValue(subscription)
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      ready: Promise.resolve({ pushManager: { getSubscription } }),
    },
    writable: true,
    configurable: true,
  })
  return getSubscription
}

function setPrefs(prefs: PushPreferences): void {
  currentPrefs = { ...prefs }
  vi.mocked(pushPreferences.getPushPreferences).mockResolvedValue({ ...prefs })
}

async function renderReady(): Promise<void> {
  render(<PushSettings />)
  await screen.findByRole('switch', { name: en.pushSettings.masterLabel })
}

describe('PushSettings', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentPrefs = { ...ALL_FALSE }
    stubNotification()
    stubServiceWorker(null)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(true)
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(pushClient.pushSupported).mockReturnValue(true)
    vi.mocked(pushClient.getPushConfig).mockResolvedValue({ enabled: true, publicKey: 'KEY' })
    vi.mocked(pushClient.subscribeWithPublicKey).mockResolvedValue({ subscribed: true })
    vi.mocked(pushClient.disablePushNotifications).mockResolvedValue(undefined)
    vi.mocked(pushClient.sendTestPush).mockResolvedValue({ delivered: 2, failed: 1 })
    setPrefs(ALL_FALSE)
    vi.mocked(pushPreferences.updatePushPreferences).mockImplementation(async (patch) => {
      currentPrefs = { ...currentPrefs, ...patch }
      return { ...currentPrefs }
    })
  })

  it('shows a loading state while fetching', async () => {
    vi.mocked(pushClient.getPushConfig).mockReturnValue(new Promise(() => {}))
    render(<PushSettings />)
    expect(screen.getByText(en.pushSettings.loading)).toBeInTheDocument()
  })

  it('shows an error with retry on load failure and recovers on retry', async () => {
    vi.mocked(pushClient.getPushConfig)
      .mockRejectedValueOnce(new Error('Server down'))
      .mockResolvedValue({ enabled: true, publicKey: 'KEY' })
    render(<PushSettings />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Server down')
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await screen.findByRole('switch', { name: en.pushSettings.masterLabel })
  })

  it('shows the server-disabled message and no controls when config is disabled', async () => {
    vi.mocked(pushClient.getPushConfig).mockResolvedValue({ enabled: false, publicKey: null })
    render(<PushSettings />)
    expect(await screen.findByText(en.pushSettings.serverDisabled)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    const notification = window.Notification as unknown as {
      requestPermission: ReturnType<typeof vi.fn>
    }
    expect(notification.requestPermission).not.toHaveBeenCalled()
  })

  it('shows iOS install instructions instead of controls when not standalone, even if unsupported', async () => {
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(true)
    vi.mocked(pushClient.pushSupported).mockReturnValue(false)
    render(<PushSettings />)
    expect(await screen.findByText(en.pushSettings.iosInstall)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(notificationRequestPermission()).not.toHaveBeenCalled()
  })

  it('shows the unsupported message instead of controls', async () => {
    vi.mocked(pushClient.pushSupported).mockReturnValue(false)
    render(<PushSettings />)
    expect(await screen.findByText(en.pushSettings.unsupported)).toBeInTheDocument()
    expect(screen.queryByRole('switch')).not.toBeInTheDocument()
    expect(notificationRequestPermission()).not.toHaveBeenCalled()
  })

  it('shows permission-denied explanation and disables controls, keeping saved prefs', async () => {
    stubNotification('denied')
    setPrefs(ALL_TRUE)
    await renderReady()
    expect(screen.getByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    expect(screen.getByText(en.pushSettings.permissionDeniedHelp)).toBeInTheDocument()
    const master = screen.getByRole('switch', { name: en.pushSettings.masterLabel })
    expect(master).toBeDisabled()
    expect(master).toHaveAttribute('aria-checked', 'false')
    expect(
      screen.getByRole('switch', { name: en.pushSettings.categoryDiscoveries }),
    ).toHaveAttribute('aria-checked', 'true')
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
    expect(notificationRequestPermission()).not.toHaveBeenCalled()
    expect(pushClient.subscribeWithPublicKey).not.toHaveBeenCalled()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })

  it('shows the denied explanation and does not PATCH when permission is denied at the prompt', async () => {
    vi.mocked(pushClient.subscribeWithPublicKey).mockRejectedValue(
      pushError('PUSH_PERMISSION_DENIED'),
    )
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.categoryFinds }))
    expect(await screen.findByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
    expect(screen.getByRole('switch', { name: en.pushSettings.categoryFinds })).toBeDisabled()
    expect(screen.getByRole('switch', { name: en.pushSettings.categoryFinds })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('shows a non-blocking dismissed message and keeps controls enabled when permission is dismissed', async () => {
    vi.mocked(pushClient.subscribeWithPublicKey).mockRejectedValue(
      pushError('PUSH_PERMISSION_DISMISSED'),
    )
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.categoryFinds }))
    expect(await screen.findByText(en.pushSettings.permissionDismissed)).toBeInTheDocument()
    expect(screen.queryByText(en.pushSettings.permissionDenied)).not.toBeInTheDocument()
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
    expect(screen.getByRole('switch', { name: en.pushSettings.categoryFinds })).not.toBeDisabled()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).not.toBeDisabled()
  })

  it('maps PUSH_NOT_CONFIGURED to the i18n message without subscribing or PATCHing', async () => {
    vi.mocked(pushClient.getPushConfig).mockResolvedValue({ enabled: true, publicKey: null })
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    expect(await screen.findByText(en.pushSettings.notConfigured)).toBeInTheDocument()
    expect(pushClient.subscribeWithPublicKey).not.toHaveBeenCalled()
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
  })

  it('clears the blocked state on focus when permission becomes granted', async () => {
    stubNotification('denied')
    await renderReady()
    expect(screen.getByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    setNotificationPermission('granted')
    fireEvent(window, new Event('focus'))
    await waitFor(() => {
      expect(screen.queryByText(en.pushSettings.permissionDenied)).not.toBeInTheDocument()
    })
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).not.toBeDisabled()
  })

  it('sets the blocked state on visibilitychange when permission becomes denied', async () => {
    await renderReady()
    setNotificationPermission('denied')
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => {
      expect(screen.getByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    })
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toBeDisabled()
  })

  it('clears the blocked state on focus when permission becomes default', async () => {
    stubNotification('denied')
    await renderReady()
    expect(screen.getByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toBeDisabled()
    setNotificationPermission('default')
    fireEvent(window, new Event('focus'))
    await waitFor(() => {
      expect(screen.queryByText(en.pushSettings.permissionDenied)).not.toBeInTheDocument()
    })
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).not.toBeDisabled()
    expect(screen.getByRole('button', { name: en.pushSettings.subscribeButton })).not.toBeDisabled()
    expect(screen.queryByText(en.pushSettings.genericActionError)).not.toBeInTheDocument()
    expect(screen.queryByText(en.pushSettings.permissionDismissed)).not.toBeInTheDocument()
  })

  it('clears the blocked state on visibilitychange when permission becomes default', async () => {
    stubNotification('denied')
    await renderReady()
    expect(screen.getByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    setNotificationPermission('default')
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => {
      expect(screen.queryByText(en.pushSettings.permissionDenied)).not.toBeInTheDocument()
    })
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).not.toBeDisabled()
  })

  it('clears a stale dismissed notice when a recheck finds permission denied, then clears the blocked state on default', async () => {
    vi.mocked(pushClient.subscribeWithPublicKey).mockRejectedValue(
      pushError('PUSH_PERMISSION_DISMISSED'),
    )
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.categoryFinds }))
    expect(await screen.findByText(en.pushSettings.permissionDismissed)).toBeInTheDocument()
    setNotificationPermission('denied')
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => {
      expect(screen.getByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    })
    expect(screen.queryByText(en.pushSettings.permissionDismissed)).not.toBeInTheDocument()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toBeDisabled()
    setNotificationPermission('default')
    fireEvent(window, new Event('focus'))
    await waitFor(() => {
      expect(screen.queryByText(en.pushSettings.permissionDenied)).not.toBeInTheDocument()
    })
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).not.toBeDisabled()
    expect(screen.queryByText(en.pushSettings.permissionDismissed)).not.toBeInTheDocument()
    expect(screen.queryByText(en.pushSettings.genericActionError)).not.toBeInTheDocument()
  })

  it('clears a stale action error when a recheck finds permission denied', async () => {
    vi.mocked(pushClient.subscribeWithPublicKey).mockRejectedValue(new Error('Subscribe failed'))
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.pushSettings.genericActionError)
    setNotificationPermission('denied')
    fireEvent(window, new Event('focus'))
    await waitFor(() => {
      expect(screen.getByText(en.pushSettings.permissionDenied)).toBeInTheDocument()
    })
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.queryByText(en.pushSettings.genericActionError)).not.toBeInTheDocument()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toBeDisabled()
  })

  it('master ON subscribes with the config public key, then PATCHes all four true', async () => {
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    await waitFor(() => {
      expect(pushPreferences.updatePushPreferences).toHaveBeenCalledWith({ ...ALL_TRUE })
    })
    expect(pushClient.subscribeWithPublicKey).toHaveBeenCalledWith('KEY')
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('keeps prefs off and does not PATCH when subscribing fails', async () => {
    vi.mocked(pushClient.subscribeWithPublicKey).mockRejectedValue(new Error('Subscribe failed'))
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.pushSettings.genericActionError)
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('shows the server message for an ApiError on subscribe', async () => {
    vi.mocked(pushClient.subscribeWithPublicKey).mockRejectedValue(
      new ApiError(400, 'BAD_REQUEST', 'Server says no'),
    )
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Server says no')
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
  })

  it('shows the network error message for a NetworkError on subscribe', async () => {
    vi.mocked(pushClient.subscribeWithPublicKey).mockRejectedValue(new NetworkError())
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.common.networkError)
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
  })

  it('category ON subscribes first, then PATCHes only that key', async () => {
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.categoryFinds }))
    await waitFor(() => {
      expect(pushPreferences.updatePushPreferences).toHaveBeenCalledWith({ finds: true })
    })
    expect(pushClient.subscribeWithPublicKey).toHaveBeenCalledWith('KEY')
    expect(screen.getByRole('switch', { name: en.pushSettings.categoryFinds })).toHaveAttribute(
      'aria-checked',
      'true',
    )
  })

  it('category OFF PATCHes false without subscribing', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    setPrefs({ ...ALL_FALSE, finds: true })
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.categoryFinds }))
    await waitFor(() => {
      expect(pushPreferences.updatePushPreferences).toHaveBeenCalledWith({ finds: false })
    })
    expect(pushClient.subscribeWithPublicKey).not.toHaveBeenCalled()
  })

  it('reverts the switch and shows an error when PATCH fails', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    vi.mocked(pushPreferences.updatePushPreferences).mockRejectedValue(new Error('PATCH failed'))
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.categoryFinds }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.pushSettings.genericActionError)
    expect(screen.getByRole('switch', { name: en.pushSettings.categoryFinds })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('partial prefs leave the master unchecked; tapping it turns all on', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    setPrefs({ ...ALL_FALSE, discoveries: true })
    await renderReady()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    await waitFor(() => {
      expect(pushPreferences.updatePushPreferences).toHaveBeenCalledWith({ ...ALL_TRUE })
    })
  })

  it('master OFF PATCHes all false and unsubscribes', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    setPrefs(ALL_TRUE)
    await renderReady()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    await waitFor(() => {
      expect(pushPreferences.updatePushPreferences).toHaveBeenCalledWith({ ...ALL_FALSE })
    })
    expect(pushClient.disablePushNotifications).toHaveBeenCalledTimes(1)
    expect(await screen.findByText(en.pushSettings.notSubscribedStatus)).toBeInTheDocument()
  })

  it('master OFF shows an error when unsubscribe fails but keeps the PATCHed prefs', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    setPrefs(ALL_TRUE)
    vi.mocked(pushClient.disablePushNotifications).mockRejectedValue(
      new Error('Unsubscribe failed'),
    )
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(pushPreferences.updatePushPreferences).toHaveBeenCalledWith({ ...ALL_FALSE })
    expect(screen.getByRole('switch', { name: en.pushSettings.categoryFinds })).toHaveAttribute(
      'aria-checked',
      'false',
    )
  })

  it('guards against double-taps while a toggle is in flight', async () => {
    let resolveSubscribe!: (value: { subscribed: boolean }) => void
    vi.mocked(pushClient.subscribeWithPublicKey).mockReturnValue(
      new Promise((resolve) => {
        resolveSubscribe = resolve
      }),
    )
    await renderReady()
    const master = screen.getByRole('switch', { name: en.pushSettings.masterLabel })
    fireEvent.click(master)
    fireEvent.click(master)
    expect(pushClient.subscribeWithPublicKey).toHaveBeenCalledTimes(1)
    resolveSubscribe({ subscribed: true })
    await waitFor(() => {
      expect(pushPreferences.updatePushPreferences).toHaveBeenCalledTimes(1)
    })
  })

  it('shows the loading label only on the active subscribe button while busy', async () => {
    let resolveSubscribe!: (value: { subscribed: boolean }) => void
    vi.mocked(pushClient.subscribeWithPublicKey).mockReturnValue(
      new Promise((resolve) => {
        resolveSubscribe = resolve
      }),
    )
    await renderReady()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.subscribeButton }))
    expect(screen.getByRole('button', { name: en.pushSettings.subscribing })).toBeDisabled()
    expect(screen.getByRole('button', { name: en.pushSettings.unsubscribeButton })).toBeDisabled()
    expect(screen.getByRole('button', { name: en.pushSettings.testButton })).toBeDisabled()
    expect(screen.getByRole('switch', { name: en.pushSettings.masterLabel })).toBeDisabled()
    resolveSubscribe({ subscribed: true })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.pushSettings.resubscribeButton })).toBeEnabled()
    })
  })

  it('does not show the subscribe loading label while a master toggle is in flight', async () => {
    let resolveSubscribe!: (value: { subscribed: boolean }) => void
    vi.mocked(pushClient.subscribeWithPublicKey).mockReturnValue(
      new Promise((resolve) => {
        resolveSubscribe = resolve
      }),
    )
    await renderReady()
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    expect(
      screen.queryByRole('button', { name: en.pushSettings.subscribing }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.pushSettings.subscribeButton })).toBeDisabled()
    expect(screen.getByRole('button', { name: en.pushSettings.testButton })).toBeDisabled()
    resolveSubscribe({ subscribed: true })
    await waitFor(() => {
      expect(pushPreferences.updatePushPreferences).toHaveBeenCalledTimes(1)
    })
  })

  it('does not PATCH after unmount during an in-flight subscribe', async () => {
    let resolveSubscribe!: (value: { subscribed: boolean }) => void
    vi.mocked(pushClient.subscribeWithPublicKey).mockReturnValue(
      new Promise((resolve) => {
        resolveSubscribe = resolve
      }),
    )
    const { unmount } = render(<PushSettings />)
    await screen.findByRole('switch', { name: en.pushSettings.masterLabel })
    fireEvent.click(screen.getByRole('switch', { name: en.pushSettings.masterLabel }))
    unmount()
    await act(async () => {
      resolveSubscribe({ subscribed: true })
    })
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
  })

  it('does not update state after unmount during an in-flight load', async () => {
    let resolveConfig!: (value: { enabled: boolean; publicKey: string | null }) => void
    vi.mocked(pushClient.getPushConfig).mockReturnValue(
      new Promise((resolve) => {
        resolveConfig = resolve
      }),
    )
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { unmount } = render(<PushSettings />)
    expect(screen.getByText(en.pushSettings.loading)).toBeInTheDocument()
    unmount()
    await act(async () => {
      resolveConfig({ enabled: true, publicKey: 'KEY' })
    })
    expect(consoleError).not.toHaveBeenCalledWith(expect.stringContaining('unmounted'))
    consoleError.mockRestore()
  })

  it('resubscribe re-registers with the server without PATCHing prefs', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    await renderReady()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.resubscribeButton }))
    await waitFor(() => {
      expect(pushClient.subscribeWithPublicKey).toHaveBeenCalledWith('KEY')
    })
    expect(pushPreferences.updatePushPreferences).not.toHaveBeenCalled()
  })

  it('unsubscribe removes the server and browser subscription', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    await renderReady()
    expect(screen.getByText(en.pushSettings.subscribedStatus)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.unsubscribeButton }))
    await waitFor(() => {
      expect(pushClient.disablePushNotifications).toHaveBeenCalledTimes(1)
    })
    expect(await screen.findByText(en.pushSettings.notSubscribedStatus)).toBeInTheDocument()
  })

  it('unsubscribe without a browser subscription reports honestly and does not call disable', async () => {
    await renderReady()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.unsubscribeButton }))
    expect(await screen.findByText(en.pushSettings.unsubscribeNotSubscribed)).toBeInTheDocument()
    expect(pushClient.disablePushNotifications).not.toHaveBeenCalled()
  })

  it('shows an error when unsubscribe fails', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    vi.mocked(pushClient.disablePushNotifications).mockRejectedValue(new Error('Delete failed'))
    await renderReady()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.unsubscribeButton }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.pushSettings.genericActionError)
    expect(screen.getByText(en.pushSettings.subscribedStatus)).toBeInTheDocument()
  })

  it('sends a test notification and shows delivered/failed counts', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    await renderReady()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.testButton }))
    expect(
      await screen.findByText(
        en.pushSettings.testResult.replace('{delivered}', '2').replace('{failed}', '1'),
      ),
    ).toBeInTheDocument()
    expect(pushClient.sendTestPush).toHaveBeenCalledTimes(1)
  })

  it('shows an error when the test notification fails', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    vi.mocked(pushClient.sendTestPush).mockRejectedValue(new Error('No subscriptions'))
    await renderReady()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.testButton }))
    expect(await screen.findByRole('alert')).toHaveTextContent(en.pushSettings.genericActionError)
  })

  it('enables the test button when not subscribed locally and shows a 404 ApiError', async () => {
    vi.mocked(pushClient.sendTestPush).mockRejectedValue(
      new ApiError(404, 'NO_PUSH_SUBSCRIPTION', 'No push subscription'),
    )
    await renderReady()
    expect(screen.getByText(en.pushSettings.notSubscribedStatus)).toBeInTheDocument()
    const testButton = screen.getByRole('button', { name: en.pushSettings.testButton })
    expect(testButton).toBeEnabled()
    fireEvent.click(testButton)
    expect(await screen.findByRole('alert')).toHaveTextContent('No push subscription')
  })

  it('sends a test notification when not subscribed locally', async () => {
    await renderReady()
    fireEvent.click(screen.getByRole('button', { name: en.pushSettings.testButton }))
    expect(
      await screen.findByText(
        en.pushSettings.testResult.replace('{delivered}', '2').replace('{failed}', '1'),
      ),
    ).toBeInTheDocument()
    expect(pushClient.sendTestPush).toHaveBeenCalledTimes(1)
  })

  it('reflects subscription status from the browser subscription', async () => {
    stubServiceWorker({ endpoint: 'https://push.example.com/1' })
    await renderReady()
    expect(screen.getByText(en.pushSettings.subscribedStatus)).toBeInTheDocument()
  })

  it('uses role=switch, aria-checked and a 44px row for category switches', async () => {
    await renderReady()
    const row = screen.getByRole('switch', { name: en.pushSettings.categoryRanking })
    expect(row).toHaveAttribute('aria-checked', 'false')
    expect(row.className).toContain('min-h-11')
  })
})
