import { NetworkError } from '../lib/errors'
import { notifyUnauthorized } from './authCache'

export type AuthUser = {
  id: string
  displayName: string
  role: 'ADMIN' | 'MEMBER'
}

export type AuthStatus = {
  authenticated: boolean
  setupRequired: boolean
  user: AuthUser | null
}

export type PasskeySummary = {
  id: string
  label: string
  createdAt: string
  lastUsedAt: string | null
}

export type AuthError = {
  code: string
  message: string
}

/**
 * Convert a base64url-encoded string to raw bytes.
 */
export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  // Replace URL-safe chars with standard base64 and add padding if needed
  const padded = value.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (padded.length % 4)) % 4
  const paddedWithEquals = padded + '='.repeat(padLength)

  const binaryString = atob(paddedWithEquals)
  const bytes = new Uint8Array(new ArrayBuffer(binaryString.length))
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i)
  }
  return bytes
}

/**
 * Convert raw bytes to a base64url-encoded string (no padding).
 */
export function bytesToBase64Url(bytes: ArrayBuffer | Uint8Array<ArrayBufferLike>): string {
  const uint8Array = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binaryString = ''
  for (let i = 0; i < uint8Array.length; i++) {
    binaryString += String.fromCharCode(uint8Array[i])
  }
  const base64 = btoa(binaryString)
  // Convert to base64url and remove padding
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
}

/**
 * Decode WebAuthn creation options from JSON (base64url strings -> Uint8Array).
 */
export function decodeCreationOptions(publicKey: {
  challenge: string
  rp: { name: string; id?: string }
  user: { id: string; name: string; displayName: string }
  pubKeyCredParams: Array<{ type: string; alg: number }>
  timeout?: number
  excludeCredentials?: Array<{ id: string; type: string; transports?: string[] }>
  authenticatorSelection?: {
    authenticatorAttachment?: string
    residentKey?: string
    userVerification?: string
  }
  attestation?: string
}): PublicKeyCredentialCreationOptions {
  const decoded: PublicKeyCredentialCreationOptions = {
    challenge: base64UrlToBytes(publicKey.challenge),
    rp: publicKey.rp,
    user: {
      id: base64UrlToBytes(publicKey.user.id),
      name: publicKey.user.name,
      displayName: publicKey.user.displayName,
    },
    pubKeyCredParams: publicKey.pubKeyCredParams as PublicKeyCredentialParameters[],
  }

  if (publicKey.timeout !== undefined) {
    decoded.timeout = publicKey.timeout
  }

  if (publicKey.excludeCredentials !== undefined) {
    decoded.excludeCredentials = publicKey.excludeCredentials.map((cred) => ({
      id: base64UrlToBytes(cred.id),
      type: cred.type as PublicKeyCredentialType,
      transports: cred.transports as AuthenticatorTransport[],
    }))
  }

  if (publicKey.authenticatorSelection !== undefined) {
    decoded.authenticatorSelection =
      publicKey.authenticatorSelection as AuthenticatorSelectionCriteria
  }

  if (publicKey.attestation !== undefined) {
    decoded.attestation = publicKey.attestation as PublicKeyCredentialCreationOptions['attestation']
  }

  return decoded
}

/**
 * Decode WebAuthn request options from JSON (base64url strings -> Uint8Array).
 */
export function decodeRequestOptions(publicKey: {
  challenge: string
  timeout?: number
  rpId?: string
  allowCredentials?: Array<{ id: string; type: string; transports?: string[] }>
  userVerification?: string
}): PublicKeyCredentialRequestOptions {
  const decoded: PublicKeyCredentialRequestOptions = {
    challenge: base64UrlToBytes(publicKey.challenge),
  }

  if (publicKey.timeout !== undefined) {
    decoded.timeout = publicKey.timeout
  }

  if (publicKey.rpId !== undefined) {
    decoded.rpId = publicKey.rpId
  }

  if (publicKey.allowCredentials !== undefined) {
    decoded.allowCredentials = publicKey.allowCredentials.map((cred) => ({
      id: base64UrlToBytes(cred.id),
      type: cred.type as PublicKeyCredentialType,
      transports: cred.transports as AuthenticatorTransport[],
    }))
  }

  if (publicKey.userVerification !== undefined) {
    decoded.userVerification = publicKey.userVerification as UserVerificationRequirement
  }

  return decoded
}

/**
 * Convert a PublicKeyCredential to JSON for transmission to the backend.
 */
export function credentialToJson(credential: PublicKeyCredential): object {
  const response = credential.response

  let responseJson: Record<string, unknown>

  // Duck-type check instead of instanceof (jsdom lacks AuthenticatorAttestationResponse/AuthenticatorAssertionResponse)
  if ('attestationObject' in response) {
    const attestation = response as AuthenticatorAttestationResponse
    const transports =
      typeof attestation.getTransports === 'function' ? attestation.getTransports() : undefined
    responseJson = {
      clientDataJSON: bytesToBase64Url(attestation.clientDataJSON),
      attestationObject: bytesToBase64Url(attestation.attestationObject),
      ...(transports !== undefined && { transports }),
    }
  } else if ('signature' in response) {
    const assertion = response as AuthenticatorAssertionResponse
    responseJson = {
      clientDataJSON: bytesToBase64Url(assertion.clientDataJSON),
      authenticatorData: bytesToBase64Url(assertion.authenticatorData),
      signature: bytesToBase64Url(assertion.signature),
      userHandle: assertion.userHandle ? bytesToBase64Url(assertion.userHandle) : null,
    }
  } else {
    throw new Error('Unsupported credential response type')
  }

  return {
    id: credential.id,
    rawId: bytesToBase64Url(credential.rawId),
    type: credential.type,
    response: responseJson,
    clientExtensionResults: credential.getClientExtensionResults(),
  }
}

/**
 * Check if WebAuthn/passkeys are supported on this device.
 */
export function isPasskeySupported(): boolean {
  return (
    typeof window !== 'undefined' && 'PublicKeyCredential' in window && 'credentials' in navigator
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

  return (await response.json()) as T
}

/**
 * Get the current authentication status.
 */
export async function getAuthStatus(): Promise<AuthStatus> {
  return fetchJson<AuthStatus>('/api/auth/status')
}

/**
 * Set up the first admin account with a passkey.
 */
export async function setupAdmin(displayName: string): Promise<void> {
  if (!isPasskeySupported()) {
    throw new Error('Passkeys are not supported on this device.')
  }

  const optionsResponse = await fetchJson<{
    publicKey: Parameters<typeof decodeCreationOptions>[0]
  }>('/api/auth/setup', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ displayName }),
  })

  const decodedOptions = decodeCreationOptions(optionsResponse.publicKey)

  const credential = (await navigator.credentials.create({
    publicKey: decodedOptions,
  })) as PublicKeyCredential | null
  if (credential === null) {
    throw new Error('Passkeys are not supported on this device.')
  }

  await fetchJson('/api/auth/passkeys/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      credential: credentialToJson(credential),
      displayName,
    }),
  })
}

/**
 * Log in with a passkey.
 */
export async function loginWithPasskey(): Promise<void> {
  if (!isPasskeySupported()) {
    throw new Error('Passkeys are not supported on this device.')
  }

  const optionsResponse = await fetchJson<{
    publicKey: Parameters<typeof decodeRequestOptions>[0]
  }>('/api/auth/passkeys/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ purpose: 'authentication' }),
  })

  const decodedOptions = decodeRequestOptions(optionsResponse.publicKey)

  const credential = (await navigator.credentials.get({
    publicKey: decodedOptions,
  })) as PublicKeyCredential | null
  if (credential === null) {
    throw new Error('Passkeys are not supported on this device.')
  }

  await fetchJson('/api/auth/passkeys/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential: credentialToJson(credential) }),
  })
}

/**
 * Log out the current user.
 */
export async function logout(): Promise<void> {
  await fetchJson('/api/auth/logout', { method: 'POST' })
}

/**
 * List all passkeys for the current user.
 */
export async function listPasskeys(): Promise<PasskeySummary[]> {
  return fetchJson<PasskeySummary[]>('/api/account/passkeys')
}

/**
 * Add a new passkey to the current user's account.
 */
export async function addPasskey(label?: string): Promise<void> {
  if (!isPasskeySupported()) {
    throw new Error('Passkeys are not supported on this device.')
  }

  const optionsResponse = await fetchJson<{
    publicKey: Parameters<typeof decodeCreationOptions>[0]
  }>('/api/account/passkeys/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label }),
  })

  const decodedOptions = decodeCreationOptions(optionsResponse.publicKey)

  const credential = (await navigator.credentials.create({
    publicKey: decodedOptions,
  })) as PublicKeyCredential | null
  if (credential === null) {
    throw new Error('Passkeys are not supported on this device.')
  }

  await fetchJson('/api/account/passkeys/complete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      credential: credentialToJson(credential),
      label,
    }),
  })
}

/**
 * Rename a passkey.
 */
export async function renamePasskey(id: string, label: string): Promise<void> {
  await fetchJson(`/api/account/passkeys/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ label }),
  })
}

/**
 * Delete a passkey.
 */
export async function deletePasskey(id: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(`/api/account/passkeys/${id}`, {
      method: 'DELETE',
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
}
