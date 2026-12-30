import {
  CACHED_USER_KEY,
  UNAUTHORIZED_EVENT,
  loadCachedUser,
  saveCachedUser,
  clearCachedUser,
  notifyUnauthorized,
} from './authCache'

describe('authCache', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  describe('saveCachedUser and loadCachedUser', () => {
    it('saves and loads a user correctly', () => {
      const user = { id: 'user-123', displayName: 'Alice', role: 'MEMBER' as const }
      saveCachedUser(user)
      const loaded = loadCachedUser()
      expect(loaded).toEqual(user)
    })

    it('returns null when no user is cached', () => {
      const loaded = loadCachedUser()
      expect(loaded).toBeNull()
    })

    it('handles invalid JSON in localStorage', () => {
      localStorage.setItem(CACHED_USER_KEY, 'not valid json')
      const loaded = loadCachedUser()
      expect(loaded).toBeNull()
      // Should have cleared the invalid data
      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
    })

    it('handles wrong shape (missing id)', () => {
      localStorage.setItem(
        CACHED_USER_KEY,
        JSON.stringify({ displayName: 'Alice', role: 'MEMBER' }),
      )
      const loaded = loadCachedUser()
      expect(loaded).toBeNull()
      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
    })

    it('handles wrong shape (missing displayName)', () => {
      localStorage.setItem(CACHED_USER_KEY, JSON.stringify({ id: 'user-123', role: 'MEMBER' }))
      const loaded = loadCachedUser()
      expect(loaded).toBeNull()
      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
    })

    it('handles wrong shape (invalid role)', () => {
      localStorage.setItem(
        CACHED_USER_KEY,
        JSON.stringify({ id: 'user-123', displayName: 'Alice', role: 'INVALID' }),
      )
      const loaded = loadCachedUser()
      expect(loaded).toBeNull()
      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
    })

    it('handles non-object JSON', () => {
      localStorage.setItem(CACHED_USER_KEY, '"just a string"')
      const loaded = loadCachedUser()
      expect(loaded).toBeNull()
      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
    })

    it('handles null in localStorage', () => {
      localStorage.setItem(CACHED_USER_KEY, 'null')
      const loaded = loadCachedUser()
      expect(loaded).toBeNull()
      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
    })
  })

  describe('clearCachedUser', () => {
    it('removes the cached user', () => {
      const user = { id: 'user-123', displayName: 'Alice', role: 'MEMBER' as const }
      saveCachedUser(user)
      expect(localStorage.getItem(CACHED_USER_KEY)).not.toBeNull()

      clearCachedUser()
      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
    })

    it('does not throw when no user is cached', () => {
      expect(() => clearCachedUser()).not.toThrow()
    })
  })

  describe('notifyUnauthorized', () => {
    it('clears the cached user and dispatches event', () => {
      const user = { id: 'user-123', displayName: 'Alice', role: 'MEMBER' as const }
      saveCachedUser(user)

      const handler = vi.fn()
      window.addEventListener(UNAUTHORIZED_EVENT, handler)

      notifyUnauthorized()

      expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()
      expect(handler).toHaveBeenCalledTimes(1)

      window.removeEventListener(UNAUTHORIZED_EVENT, handler)
    })

    it('dispatches event even when no user is cached', () => {
      const handler = vi.fn()
      window.addEventListener(UNAUTHORIZED_EVENT, handler)

      notifyUnauthorized()

      expect(handler).toHaveBeenCalledTimes(1)

      window.removeEventListener(UNAUTHORIZED_EVENT, handler)
    })
  })
})
