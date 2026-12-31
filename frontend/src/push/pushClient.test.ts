import {
  urlBase64ToUint8Array,
  getVapidPublicKey,
  getPushConfig,
  pushSupported,
  enablePushNotifications,
  disablePushNotifications,
  sendTestPush,
  subscribeWithPublicKey,
  PushSubscriptionError,
} from './pushClient'
import { NetworkError } from '../lib/errors'
import { UNAUTHORIZED_EVENT, CACHED_USER_KEY, saveCachedUser } from '../auth/authCache'

type MockSubscription = {
  endpoint: string
  toJSON: () => { endpoint: string; keys?: Record<string, string> }
  unsubscribe: ReturnType<typeof vi.fn>
}

type MockPushManager = {
  getSubscription: ReturnType<typeof vi.fn>
  subscribe: ReturnType<typeof vi.fn>
}

type MockServiceWorkerContainer = {
  ready: Promise<{ pushManager: MockPushManager }>
  controller: ServiceWorker | null
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function makeSubscription(endpoint = 'https://push.example.com/sub/1'): MockSubscription {
  return {
    endpoint,
    toJSON: () => ({
      endpoint,
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    }),
    unsubscribe: vi.fn().mockResolvedValue(undefined),
  }
}

function stubNavigator(options: {
  pushManager?: Partial<MockPushManager>
  controller?: ServiceWorker | null
  permission?: NotificationPermission
}): MockPushManager {
  const pushManager: MockPushManager = {
    getSubscription: vi.fn().mockResolvedValue(null),
    subscribe: vi.fn().mockResolvedValue(makeSubscription()),
    ...options.pushManager,
  }

  const container: MockServiceWorkerContainer = {
    ready: Promise.resolve({ pushManager }),
    controller: options.controller ?? null,
  }

  Object.defineProperty(navigator, 'serviceWorker', {
    value: container,
    writable: true,
    configurable: true,
  })

  Object.defineProperty(window, 'PushManager', {
    value: class MockPushManager {},
    writable: true,
    configurable: true,
  })

  Object.defineProperty(window, 'Notification', {
    value: Object.assign(class MockNotification {}, {
      requestPermission: vi.fn().mockResolvedValue(options.permission ?? 'granted'),
    }),
    writable: true,
    configurable: true,
  })

  return pushManager
}

function mockRequestPermission(permission: NotificationPermission): void {
  const notification = window.Notification as unknown as {
    requestPermission: ReturnType<typeof vi.fn>
  }
  notification.requestPermission.mockResolvedValue(permission)
}

describe('urlBase64ToUint8Array', () => {
  it('decodes a known base64url vector with padding characters', () => {
    // 'hello' in base64 is 'aGVsbG8='; without padding: 'aGVsbG8' (base64url-safe)
    const bytes = urlBase64ToUint8Array('aGVsbG8')
    expect(Array.from(bytes)).toEqual([104, 101, 108, 108, 111])
  })

  it('converts base64url characters (- and _) back to + and /', () => {
    // Bytes [251, 239] encode as '++8=' in base64 and '--8' in base64url
    const bytes = urlBase64ToUint8Array('--8')
    expect(Array.from(bytes)).toEqual([251, 239])
  })

  it('decodes an unpadded length that is a multiple of 4', () => {
    // 'abcd' -> 'YWJjZA==' (no padding needed after stripping '=')
    const bytes = urlBase64ToUint8Array('YWJjZA')
    expect(Array.from(bytes)).toEqual([97, 98, 99, 100])
  })

  it('returns an empty array for an empty string', () => {
    const bytes = urlBase64ToUint8Array('')
    expect(bytes.length).toBe(0)
  })
})

describe('pushSupported', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns true when serviceWorker, PushManager and Notification exist', () => {
    stubNavigator({})
    expect(pushSupported()).toBe(true)
  })

  it('returns false when PushManager is missing', () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: { ready: Promise.resolve({}), controller: null },
      writable: true,
      configurable: true,
    })
    // Delete the property entirely: a defined-but-undefined global still passes
    // `'PushManager' in window`, so only deletion exercises the missing case.
    delete (window as unknown as { PushManager?: unknown }).PushManager
    Object.defineProperty(window, 'Notification', {
      value: class MockNotification {},
      writable: true,
      configurable: true,
    })
    expect(pushSupported()).toBe(false)
  })

  it('returns false when Notification is missing', () => {
    stubNavigator({})
    delete (window as unknown as { Notification?: unknown }).Notification
    expect(pushSupported()).toBe(false)
  })
})

describe('getVapidPublicKey', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns the public key from the server', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ publicKey: 'BEltestkey' }))
    vi.stubGlobal('fetch', mockFetch)

    const key = await getVapidPublicKey()

    expect(key).toBe('BEltestkey')
    expect(mockFetch).toHaveBeenCalledWith('/api/push/vapid-public-key', {
      credentials: 'include',
    })
  })

  it('throws the backend error message on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { message: 'Push is disabled', code: 'PUSH_DISABLED' } }, 503),
        ),
    )

    await expect(getVapidPublicKey()).rejects.toThrow('Push is disabled')
  })

  it('falls back to the error code when no message is present', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { code: 'UNAUTHORIZED' } }, 401)),
    )

    await expect(getVapidPublicKey()).rejects.toThrow('UNAUTHORIZED')
  })
})

describe('getPushConfig', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns enabled config with the public key', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(jsonResponse({ enabled: true, publicKey: 'BEltestkey' }))
    vi.stubGlobal('fetch', mockFetch)

    const config = await getPushConfig()

    expect(config).toEqual({ enabled: true, publicKey: 'BEltestkey' })
    expect(mockFetch).toHaveBeenCalledWith('/api/push/config', { credentials: 'include' })
  })

  it('returns disabled config with a null public key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ enabled: false, publicKey: null })),
    )

    await expect(getPushConfig()).resolves.toEqual({ enabled: false, publicKey: null })
  })

  it('throws the backend error message on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse({ error: { message: 'Push is disabled', code: 'PUSH_DISABLED' } }, 503),
        ),
    )

    await expect(getPushConfig()).rejects.toThrow('Push is disabled')
  })

  it('throws NetworkError on network failure', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Load failed')))

    await expect(getPushConfig()).rejects.toThrow(NetworkError)
  })

  it('dispatches unauthorized event on 401 UNAUTHENTICATED', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          jsonResponse(
            { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } },
            401,
          ),
        ),
    )
    saveCachedUser({ id: '1', displayName: 'Alice', role: 'ADMIN' })
    const unauthorizedHandler = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)
    try {
      await expect(getPushConfig()).rejects.toThrow('Authentication required')
    } finally {
      window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)
    }
    expect(unauthorizedHandler).toHaveBeenCalled()
    expect(window.localStorage.getItem(CACHED_USER_KEY)).toBeNull()
  })
})

describe('enablePushNotifications', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('throws when permission is denied', async () => {
    stubNavigator({})
    mockRequestPermission('denied')

    await expect(enablePushNotifications()).rejects.toThrow('Notifications were not allowed.')
  })

  it('throws when the server has no VAPID key configured', async () => {
    stubNavigator({})
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ publicKey: '' })))

    await expect(enablePushNotifications()).rejects.toThrow(
      'Push notifications are not configured.',
    )
  })

  it('subscribes with the VAPID key and POSTs endpoint and keys for a new subscription', async () => {
    const pushManager = stubNavigator({})
    const subscription = makeSubscription()
    pushManager.subscribe.mockResolvedValue(subscription)

    // A Response body can only be read once, so build a fresh one per call.
    const mockFetch = vi.fn().mockImplementation(async () => jsonResponse({ publicKey: 'aGVsbG8' }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await enablePushNotifications()

    expect(result).toEqual({ subscribed: true })
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array('aGVsbG8'),
    })
    expect(mockFetch).toHaveBeenCalledTimes(2)
    const postCall = mockFetch.mock.calls[1]
    expect(postCall[0]).toBe('/api/push/subscriptions')
    const init = postCall[1] as RequestInit
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({
      endpoint: subscription.endpoint,
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    })
  })

  it('reuses an existing subscription without subscribing again', async () => {
    const existing = makeSubscription('https://push.example.com/existing')
    const pushManager = stubNavigator({
      pushManager: { getSubscription: vi.fn().mockResolvedValue(existing) },
    })

    // A Response body can only be read once, so build a fresh one per call.
    const mockFetch = vi.fn().mockImplementation(async () => jsonResponse({ publicKey: 'aGVsbG8' }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await enablePushNotifications()

    expect(result).toEqual({ subscribed: true })
    expect(pushManager.subscribe).not.toHaveBeenCalled()
    const postCall = mockFetch.mock.calls[1]
    expect(JSON.parse(String((postCall[1] as RequestInit).body))).toEqual({
      endpoint: 'https://push.example.com/existing',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    })
  })

  it('throws when the VAPID key fetch fails', async () => {
    stubNavigator({})
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { message: 'Unauthorized' } }, 401)),
    )

    await expect(enablePushNotifications()).rejects.toThrow('Unauthorized')
  })

  it('throws when the subscription POST fails', async () => {
    stubNavigator({})
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ publicKey: 'aGVsbG8' }))
      .mockResolvedValueOnce(
        jsonResponse({ error: { message: 'Invalid push subscription keys' } }, 400),
      )
    vi.stubGlobal('fetch', mockFetch)

    await expect(enablePushNotifications()).rejects.toThrow('Invalid push subscription keys')
  })

  it('throws when the subscription has no keys', async () => {
    const broken: MockSubscription = {
      endpoint: 'https://push.example.com/broken',
      toJSON: () => ({ endpoint: 'https://push.example.com/broken' }),
      unsubscribe: vi.fn(),
    }
    stubNavigator({ pushManager: { subscribe: vi.fn().mockResolvedValue(broken) } })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ publicKey: 'aGVsbG8' })))

    await expect(enablePushNotifications()).rejects.toThrow(
      'Push subscription is missing its keys.',
    )
  })
})

describe('subscribeWithPublicKey', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('requests permission first and subscribes with the supplied key, then POSTs', async () => {
    const pushManager = stubNavigator({})
    const subscription = makeSubscription()
    pushManager.subscribe.mockResolvedValue(subscription)
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)
    const requestPermission = (
      window.Notification as unknown as { requestPermission: ReturnType<typeof vi.fn> }
    ).requestPermission

    const result = await subscribeWithPublicKey('aGVsbG8')

    expect(requestPermission).toHaveBeenCalledTimes(1)
    expect(requestPermission.mock.invocationCallOrder[0]).toBeLessThan(
      pushManager.subscribe.mock.invocationCallOrder[0],
    )
    expect(result).toEqual({ subscribed: true })
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array('aGVsbG8'),
    })
    expect(mockFetch).toHaveBeenCalledTimes(1)
    const init = mockFetch.mock.calls[0][1] as RequestInit
    expect(mockFetch.mock.calls[0][0]).toBe('/api/push/subscriptions')
    expect(init.method).toBe('POST')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({
      endpoint: subscription.endpoint,
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    })
  })

  it('rejects when permission is denied and does not subscribe or POST', async () => {
    const pushManager = stubNavigator({})
    mockRequestPermission('denied')
    const mockFetch = vi.fn()
    vi.stubGlobal('fetch', mockFetch)

    let caught: unknown
    try {
      await subscribeWithPublicKey('aGVsbG8')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(PushSubscriptionError)
    expect((caught as PushSubscriptionError).code).toBe('PUSH_PERMISSION_DENIED')
    expect(pushManager.subscribe).not.toHaveBeenCalled()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects when permission is dismissed (default)', async () => {
    const pushManager = stubNavigator({})
    mockRequestPermission('default')
    const mockFetch = vi.fn()
    vi.stubGlobal('fetch', mockFetch)

    let caught: unknown
    try {
      await subscribeWithPublicKey('aGVsbG8')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(PushSubscriptionError)
    expect((caught as PushSubscriptionError).code).toBe('PUSH_PERMISSION_DISMISSED')
    expect(pushManager.subscribe).not.toHaveBeenCalled()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('rejects for a blank public key without subscribing or POSTing', async () => {
    const pushManager = stubNavigator({})
    const mockFetch = vi.fn()
    vi.stubGlobal('fetch', mockFetch)
    const requestPermission = (
      window.Notification as unknown as { requestPermission: ReturnType<typeof vi.fn> }
    ).requestPermission

    let caught: unknown
    try {
      await subscribeWithPublicKey('  ')
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(PushSubscriptionError)
    expect((caught as PushSubscriptionError).code).toBe('PUSH_NOT_CONFIGURED')
    expect(requestPermission).toHaveBeenCalledTimes(1)
    expect(pushManager.subscribe).not.toHaveBeenCalled()
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('reuses an existing subscription without subscribing again', async () => {
    const existing = makeSubscription('https://push.example.com/existing')
    const pushManager = stubNavigator({
      pushManager: { getSubscription: vi.fn().mockResolvedValue(existing) },
    })
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ ok: true }))
    vi.stubGlobal('fetch', mockFetch)

    await expect(subscribeWithPublicKey('aGVsbG8')).resolves.toEqual({ subscribed: true })
    expect(pushManager.subscribe).not.toHaveBeenCalled()
    expect(JSON.parse(String((mockFetch.mock.calls[0][1] as RequestInit).body))).toEqual({
      endpoint: 'https://push.example.com/existing',
      keys: { p256dh: 'p256dh-key', auth: 'auth-key' },
    })
  })

  it('throws the backend error when the POST fails', async () => {
    stubNavigator({})
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { message: 'Unauthorized' } }, 401)),
    )

    await expect(subscribeWithPublicKey('aGVsbG8')).rejects.toThrow('Unauthorized')
  })
})

describe('disablePushNotifications', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('DELETEs the endpoint and unsubscribes locally', async () => {
    const subscription = makeSubscription('https://push.example.com/sub/9')
    stubNavigator({
      pushManager: { getSubscription: vi.fn().mockResolvedValue(subscription) },
    })

    // The backend answers 204 with no body; the client must not try to parse it.
    const mockFetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', mockFetch)

    await disablePushNotifications()

    expect(mockFetch).toHaveBeenCalledTimes(1)
    const call = mockFetch.mock.calls[0]
    expect(call[0]).toBe('/api/push/subscriptions')
    const init = call[1] as RequestInit
    expect(init.method).toBe('DELETE')
    expect(init.credentials).toBe('include')
    expect(JSON.parse(String(init.body))).toEqual({ endpoint: 'https://push.example.com/sub/9' })
    expect(subscription.unsubscribe).toHaveBeenCalledTimes(1)
  })

  it('does nothing when there is no subscription', async () => {
    stubNavigator({})
    const mockFetch = vi.fn()
    vi.stubGlobal('fetch', mockFetch)

    await disablePushNotifications()

    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('throws the backend error message when DELETE fails', async () => {
    stubNavigator({
      pushManager: { getSubscription: vi.fn().mockResolvedValue(makeSubscription()) },
    })
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { message: 'Not subscribed' } }, 404)),
    )

    await expect(disablePushNotifications()).rejects.toThrow('Not subscribed')
  })
})

describe('sendTestPush', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('returns delivered and failed counts', async () => {
    const mockFetch = vi.fn().mockResolvedValue(jsonResponse({ delivered: 2, failed: 0 }))
    vi.stubGlobal('fetch', mockFetch)

    const result = await sendTestPush()

    expect(result).toEqual({ delivered: 2, failed: 0 })
    expect(mockFetch).toHaveBeenCalledWith('/api/push/test', {
      method: 'POST',
      credentials: 'include',
    })
  })

  it('throws the backend error message on failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(jsonResponse({ error: { message: 'No subscriptions' } }, 409)),
    )

    await expect(sendTestPush()).rejects.toThrow('No subscriptions')
  })
})

describe('pushClient network and auth errors', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('throws NetworkError on network TypeError', async () => {
    const mockFetch = vi.fn().mockRejectedValue(new TypeError('Load failed'))
    vi.stubGlobal('fetch', mockFetch)

    await expect(getVapidPublicKey()).rejects.toThrow(NetworkError)
  })

  it('dispatches unauthorized event and clears cache on 401 UNAUTHENTICATED', async () => {
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } },
          401,
        ),
      )
    vi.stubGlobal('fetch', mockFetch)

    // Seed the cache so we can verify it is cleared by notifyUnauthorized.
    saveCachedUser({ id: '1', displayName: 'Alice', role: 'ADMIN' })
    expect(window.localStorage.getItem(CACHED_USER_KEY)).not.toBeNull()

    const unauthorizedHandler = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)

    try {
      await expect(getVapidPublicKey()).rejects.toThrow('Authentication required')
    } finally {
      window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)
    }

    expect(unauthorizedHandler).toHaveBeenCalled()
    // notifyUnauthorized clears the cached user before dispatching the event.
    expect(window.localStorage.getItem(CACHED_USER_KEY)).toBeNull()
  })

  it('does not dispatch unauthorized event on 401 with a non-UNAUTHENTICATED code', async () => {
    // A 401 that is not a session invalidation must not clear the cached user.
    const mockFetch = vi
      .fn()
      .mockResolvedValue(
        jsonResponse(
          { error: { code: 'CHALLENGE_INVALID', message: 'Passkey challenge invalid or expired' } },
          401,
        ),
      )
    vi.stubGlobal('fetch', mockFetch)

    saveCachedUser({ id: '1', displayName: 'Alice', role: 'ADMIN' })
    expect(window.localStorage.getItem(CACHED_USER_KEY)).not.toBeNull()

    const unauthorizedHandler = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)

    try {
      await expect(getVapidPublicKey()).rejects.toThrow('Passkey challenge invalid or expired')
    } finally {
      window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedHandler)
    }

    expect(unauthorizedHandler).not.toHaveBeenCalled()
    // The cached user must survive a non-session 401.
    expect(window.localStorage.getItem(CACHED_USER_KEY)).not.toBeNull()
  })
})
