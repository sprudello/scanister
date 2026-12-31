/**
 * Push notification client: VAPID key fetch, subscription management and test push.
 * All calls require an authenticated session (credentials: 'include').
 */

import { NetworkError } from '../lib/errors'
import { notifyUnauthorized } from '../auth/authCache'

export type PushSubscriptionResult = { subscribed: boolean; message?: string }

export type TestPushResult = { delivered: number; failed: number }

export type PushConfig = { enabled: boolean; publicKey: string | null }

type SubscriptionJsonKeys = { p256dh: string; auth: string }

/**
 * Convert a base64url-encoded VAPID public key to raw bytes.
 */
export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padded = base64String.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (padded.length % 4)) % 4
  const withPadding = padded + '='.repeat(padLength)

  const binaryString = atob(withPadding)
  const bytes = new Uint8Array(new ArrayBuffer(binaryString.length))
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes
}

/** True when this browser can receive web push notifications. */
export function pushSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'serviceWorker' in navigator &&
    Boolean(navigator.serviceWorker) &&
    typeof window !== 'undefined' &&
    typeof window.PushManager !== 'undefined' &&
    typeof window.Notification !== 'undefined'
  )
}

async function fetchJson<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response
  try {
    response = await fetch(url, {
      ...options,
      credentials: 'include',
    })
  } catch {
    // Network failure (offline, DNS, etc.): surface a typed error so callers can react.
    throw new NetworkError()
  }

  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}: ${response.statusText}`
    try {
      const errorData = (await response.json()) as { error?: { message?: string; code?: string } }
      // Only an UNAUTHENTICATED session invalidation clears the cached user. Other 401s
      // (e.g. REGISTRATION_FAILED, CHALLENGE_INVALID from passkey flows) must not log out.
      if (response.status === 401 && errorData?.error?.code === 'UNAUTHENTICATED') {
        notifyUnauthorized()
      }
      if (errorData.error?.message) {
        errorMessage = errorData.error.message
      } else if (errorData.error?.code) {
        errorMessage = errorData.error.code
      }
    } catch {
      // Ignore JSON parse errors and use status text
    }
    throw new Error(errorMessage)
  }

  // Handle successful responses with empty body (e.g. 204 No Content from DELETE).
  if (response.status === 204) {
    return undefined as T
  }

  const text = await response.text()
  return text ? (JSON.parse(text) as T) : (undefined as T)
}

/** Fetch the server VAPID public key used to subscribe for push. */
export async function getVapidPublicKey(): Promise<string> {
  const data = await fetchJson<{ publicKey: string }>('/api/push/vapid-public-key')
  return data.publicKey
}

/** Fetch whether push is enabled on the server and its VAPID public key (null when disabled). */
export async function getPushConfig(): Promise<PushConfig> {
  return fetchJson<PushConfig>('/api/push/config')
}

function subscriptionKeys(subscription: PushSubscription): SubscriptionJsonKeys {
  const json = subscription.toJSON()
  const keys = json.keys as Record<string, string> | undefined
  if (!keys || typeof keys.p256dh !== 'string' || typeof keys.auth !== 'string') {
    throw new Error('Push subscription is missing its keys.')
  }
  return { p256dh: keys.p256dh, auth: keys.auth }
}

/**
 * Ask for notification permission and register this device for push.
 * Must only be called from a user gesture (permission prompt).
 */
export async function enablePushNotifications(): Promise<PushSubscriptionResult> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') {
    throw new Error('Notifications were not allowed.')
  }

  const publicKey = await getVapidPublicKey()
  if (!publicKey || publicKey.trim() === '') {
    throw new Error('Push notifications are not configured.')
  }

  const registration = await navigator.serviceWorker.ready
  const existing = await registration.pushManager.getSubscription()
  const subscription =
    existing ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    }))

  const { p256dh, auth } = subscriptionKeys(subscription)
  await fetchJson('/api/push/subscriptions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: subscription.endpoint, keys: { p256dh, auth } }),
  })

  return { subscribed: true }
}

/** Remove the current device subscription from the server and the browser. */
export async function disablePushNotifications(): Promise<void> {
  const registration = await navigator.serviceWorker.ready
  const subscription = await registration.pushManager.getSubscription()
  if (!subscription) return

  await fetchJson('/api/push/subscriptions', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: subscription.endpoint }),
  })

  await subscription.unsubscribe()
}

/** Ask the server to send a test push to this user's subscriptions. */
export async function sendTestPush(): Promise<TestPushResult> {
  return fetchJson<TestPushResult>('/api/push/test', { method: 'POST' })
}
