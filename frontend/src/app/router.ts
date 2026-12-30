import { useState, useEffect } from 'react'

/**
 * Navigate to a new path using the History API and dispatch a popstate event
 * so that `usePath()` re-renders. Does not reload the page.
 *
 * Rejects anything that is not an absolute same-origin path (no protocol,
 * no host): prevents open-redirect style navigation via pushState.
 */
export function navigate(path: string): void {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new Error('Invalid navigation path')
  }
  window.history.pushState(null, '', path)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

/**
 * React hook that returns the current pathname and re-renders when the
 * route changes (via `navigate()` or browser back/forward).
 */
export function usePath(): string {
  const [path, setPath] = useState(() => window.location.pathname)

  useEffect(() => {
    const handlePopState = () => {
      setPath(window.location.pathname)
    }

    window.addEventListener('popstate', handlePopState)
    return () => {
      window.removeEventListener('popstate', handlePopState)
    }
  }, [])

  return path
}
