/**
 * Shared API client for all /api calls.
 *
 * - Sends cookies with every request (credentials: 'include').
 * - Maps non-ok responses to a typed ApiError carrying status, code, message and details.
 * - A 401 with code UNAUTHENTICATED clears the cached user via notifyUnauthorized().
 * - A fetch rejection (offline, DNS, ...) throws NetworkError so callers can react.
 */

import { NetworkError } from '../lib/errors'
import { notifyUnauthorized } from '../auth/authCache'

/** Typed error for non-ok API responses. */
export class ApiError extends Error {
  status: number
  code: string
  details?: Record<string, unknown>

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    if (details !== undefined) {
      this.details = details
    }
  }
}

/** Minimal init shape accepted by apiFetch. */
export type ApiFetchInit = Omit<RequestInit, 'body'> & { body?: unknown }

/** Init shape for JSON requests: the body is serialized as JSON automatically. */
export type JsonInit = {
  method?: string
  body?: unknown
  headers?: Record<string, string>
  signal?: AbortSignal
}

/**
 * Perform an API request and return the parsed JSON body.
 *
 * - Always sends credentials ('include').
 * - If `options.body` is a plain object (not a string/FormData/Blob/etc.) it is
 *   JSON.stringified and Content-Type: application/json is set unless the caller
 *   already provided one. Strings, FormData and other RequestBody types pass through.
 * - Non-ok responses throw ApiError(status, code, message, details).
 * - 401 with code UNAUTHENTICATED additionally calls notifyUnauthorized().
 * - A fetch rejection throws NetworkError.
 * - 204 or an empty body resolves to undefined.
 */
export async function apiFetch<T>(path: string, options?: ApiFetchInit): Promise<T> {
  const { body, headers, ...rest } = options ?? {}

  let requestBody = body
  const requestHeaders: Record<string, string> = { ...((headers ?? {}) as Record<string, string>) }

  // Auto-serialize plain objects to JSON; leave strings, FormData, Blob etc. untouched.
  if (
    typeof body === 'object' &&
    body !== null &&
    !(body instanceof FormData) &&
    !(body instanceof Blob) &&
    !(body instanceof ArrayBuffer) &&
    !(body instanceof URLSearchParams) &&
    !ArrayBuffer.isView(body)
  ) {
    requestBody = JSON.stringify(body)
    if (!('Content-Type' in requestHeaders)) {
      requestHeaders['Content-Type'] = 'application/json'
    }
  }

  let response: Response
  try {
    response = await fetch(path, {
      ...rest,
      body: requestBody as BodyInit | undefined,
      headers: requestHeaders,
      credentials: 'include',
    })
  } catch {
    // Network failure (offline, DNS, etc.): surface a typed error so callers can react.
    throw new NetworkError()
  }

  if (!response.ok) {
    let code = 'ERROR'
    let message = response.statusText || `HTTP ${response.status}`
    let details: Record<string, unknown> | undefined

    try {
      const errorData = (await response.json()) as {
        error?: { code?: string; message?: string } & Record<string, unknown>
      }
      if (errorData?.error) {
        if (typeof errorData.error.code === 'string') code = errorData.error.code
        if (typeof errorData.error.message === 'string') message = errorData.error.message
        // Collect any extra keys beyond code/message as details.
        const rest = { ...errorData.error }
        delete rest.code
        delete rest.message
        if (Object.keys(rest).length > 0) {
          details = rest
        }
      }
    } catch {
      // Ignore JSON parse errors and use statusText fallback.
    }

    // Only an UNAUTHENTICATED session invalidation clears the cached user.
    if (response.status === 401 && code === 'UNAUTHENTICATED') {
      notifyUnauthorized()
    }

    throw new ApiError(response.status, code, message, details)
  }

  // Handle successful responses with empty body (e.g. 204 No Content).
  if (response.status === 204) {
    return undefined as T
  }

  const text = await response.text()
  return text ? (JSON.parse(text) as T) : (undefined as T)
}

/**
 * Convenience wrapper for JSON requests. Serializes `init.body` as JSON and
 * sets Content-Type: application/json automatically.
 */
export async function apiJson<T>(path: string, init?: JsonInit): Promise<T> {
  const body = init?.body !== undefined ? JSON.stringify(init.body) : undefined
  return apiFetch<T>(path, {
    method: init?.method,
    body,
    headers: { 'Content-Type': 'application/json', ...init?.headers },
    signal: init?.signal,
  })
}
