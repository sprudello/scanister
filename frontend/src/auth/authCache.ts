import type { AuthUser } from './webauthn'

export const CACHED_USER_KEY = 'scanister.lastUser'
export const UNAUTHORIZED_EVENT = 'scanister:unauthorized'

/**
 * Load the cached user from localStorage.
 * Returns null if no user is cached or if data is invalid.
 */
export function loadCachedUser(): AuthUser | null {
  try {
    const stored = localStorage.getItem(CACHED_USER_KEY)
    if (!stored) {
      return null
    }

    const parsed = JSON.parse(stored) as unknown

    // Validate shape: must have string id, string displayName, and role ADMIN or MEMBER
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as AuthUser).id === 'string' &&
      typeof (parsed as AuthUser).displayName === 'string' &&
      ((parsed as AuthUser).role === 'ADMIN' || (parsed as AuthUser).role === 'MEMBER')
    ) {
      return parsed as AuthUser
    }

    // Invalid shape, clear it
    localStorage.removeItem(CACHED_USER_KEY)
    return null
  } catch {
    // JSON parse error or localStorage access error
    try {
      localStorage.removeItem(CACHED_USER_KEY)
    } catch {
      // Ignore cleanup errors
    }
    return null
  }
}

/**
 * Save the user to localStorage.
 */
export function saveCachedUser(user: AuthUser): void {
  try {
    localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user))
  } catch {
    // Ignore localStorage errors (quota exceeded, etc.)
  }
}

/**
 * Clear the cached user from localStorage.
 */
export function clearCachedUser(): void {
  try {
    localStorage.removeItem(CACHED_USER_KEY)
  } catch {
    // Ignore localStorage errors
  }
}

/**
 * Notify that the session is unauthorized: clears cache and dispatches event.
 */
export function notifyUnauthorized(): void {
  clearCachedUser()
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT))
  }
}
