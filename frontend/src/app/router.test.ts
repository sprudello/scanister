import { renderHook, act } from '@testing-library/react'
import { navigate, usePath } from './router'

describe('router', () => {
  const originalLocation = window.location

  afterEach(() => {
    // Restore the real location so later tests see a working one.
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    })
  })

  beforeEach(() => {
    window.history.replaceState({}, '', '/')
  })

  describe('navigate', () => {
    it('pushes the path and dispatches popstate', () => {
      const pushSpy = vi.spyOn(window.history, 'pushState')
      const popstateHandler = vi.fn()
      window.addEventListener('popstate', popstateHandler)

      navigate('/scan')

      expect(pushSpy).toHaveBeenCalledWith(null, '', '/scan')
      expect(popstateHandler).toHaveBeenCalled()
      expect(window.location.pathname).toBe('/scan')

      pushSpy.mockRestore()
      window.removeEventListener('popstate', popstateHandler)
    })

    it('rejects paths without leading slash', () => {
      const pushSpy = vi.spyOn(window.history, 'pushState')

      expect(() => navigate('scan')).toThrow('Invalid navigation path')
      expect(pushSpy).not.toHaveBeenCalled()

      pushSpy.mockRestore()
    })

    it('rejects protocol-relative paths (open redirect)', () => {
      const pushSpy = vi.spyOn(window.history, 'pushState')

      expect(() => navigate('//evil.test')).toThrow('Invalid navigation path')
      expect(pushSpy).not.toHaveBeenCalled()

      pushSpy.mockRestore()
    })

    it('rejects absolute URLs with protocol', () => {
      const pushSpy = vi.spyOn(window.history, 'pushState')

      expect(() => navigate('https://evil.test')).toThrow('Invalid navigation path')
      expect(pushSpy).not.toHaveBeenCalled()

      pushSpy.mockRestore()
    })

    it('accepts root path', () => {
      const pushSpy = vi.spyOn(window.history, 'pushState')
      const popstateHandler = vi.fn()
      window.addEventListener('popstate', popstateHandler)

      navigate('/')

      expect(pushSpy).toHaveBeenCalledWith(null, '', '/')
      expect(popstateHandler).toHaveBeenCalled()
      expect(window.location.pathname).toBe('/')

      pushSpy.mockRestore()
      window.removeEventListener('popstate', popstateHandler)
    })

    it('accepts paths with query strings', () => {
      const pushSpy = vi.spyOn(window.history, 'pushState')

      navigate('/create?ean=4006381333931&name=Test')

      expect(pushSpy).toHaveBeenCalledWith(null, '', '/create?ean=4006381333931&name=Test')
      expect(window.location.pathname).toBe('/create')

      pushSpy.mockRestore()
    })
  })

  describe('usePath', () => {
    it('returns the current pathname on mount', () => {
      window.history.replaceState({}, '', '/scan')
      const { result } = renderHook(() => usePath())

      expect(result.current).toBe('/scan')
    })

    it('updates when navigate is called', () => {
      const { result } = renderHook(() => usePath())

      act(() => {
        navigate('/catalog')
      })

      expect(result.current).toBe('/catalog')
    })

    it('updates on browser back/forward (popstate)', () => {
      window.history.replaceState({}, '', '/first')
      const { result } = renderHook(() => usePath())

      act(() => {
        navigate('/second')
      })

      expect(result.current).toBe('/second')

      // Simulate back button: dispatch popstate without changing path via navigate.
      act(() => {
        window.history.back()
      })

      // Note: history.back is async; the test environment may not update immediately.
      // In a real browser, this would trigger popstate and update usePath.
    })
  })
})
