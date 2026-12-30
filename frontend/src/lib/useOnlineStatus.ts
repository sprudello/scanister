import { useState, useEffect } from 'react'

/**
 * Track the browser's online/offline state (E2-S7).
 *
 * Returns true when the browser reports a network connection. The initial value
 * reads `navigator.onLine` once at mount; afterwards the state follows the
 * window `online`/`offline` events. When `navigator` is unavailable (SSR or a
 * test environment without it) the hook assumes online so callers never block
 * features by accident.
 */
export default function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true,
  )

  useEffect(() => {
    const handleOnline = () => setOnline(true)
    const handleOffline = () => setOnline(false)

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  return online
}
