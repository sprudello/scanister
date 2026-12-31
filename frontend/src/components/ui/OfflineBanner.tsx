import { useState, useEffect } from 'react'
import { en } from '../../i18n/en'

type Props = {
  forcedOffline?: boolean
}

export default function OfflineBanner({ forcedOffline = false }: Props) {
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== 'undefined' && navigator.onLine === false,
  )

  useEffect(() => {
    const handleOffline = () => setBrowserOffline(true)
    const handleOnline = () => setBrowserOffline(false)

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  if (!forcedOffline && !browserOffline) {
    return null
  }

  return (
    <div role="status" className="mx-auto max-w-[480px] px-6 pt-2">
      <p className="rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-warning-text">
        {en.shell.offlineHint}
      </p>
    </div>
  )
}
