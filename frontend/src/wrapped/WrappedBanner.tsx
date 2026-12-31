import { useEffect, useState } from 'react'
import { getWrappedYears } from '../api/wrapped'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { en } from '../i18n/en'

export function wrappedSeenKey(year: number): string {
  return `scanister.wrapped.seen.${year}`
}

export function markWrappedSeen(year: number): void {
  try {
    window.localStorage.setItem(wrappedSeenKey(year), '1')
  } catch {
    // Storage unavailable: the banner simply reappears next visit.
  }
}

function hasSeenWrapped(year: number): boolean {
  try {
    return window.localStorage.getItem(wrappedSeenKey(year)) === '1'
  } catch {
    return false
  }
}

type Props = {
  onOpen: () => void
}

/**
 * January banner (E8-S2): shown on the Me tab only in January, when the
 * previous calendar year's Wrapped is available and has not been seen yet.
 * Tapping it marks the year seen and navigates to /wrapped. Fetch errors
 * hide the banner silently; there is no background or push behaviour.
 */
export default function WrappedBanner({ onOpen }: Props) {
  const [year, setYear] = useState<number | null>(null)

  useEffect(() => {
    const now = new Date()
    if (now.getMonth() !== 0) return
    const previousYear = now.getFullYear() - 1
    if (hasSeenWrapped(previousYear)) return
    let cancelled = false
    getWrappedYears()
      .then((years) => {
        if (!cancelled && years.includes(previousYear)) {
          setYear(previousYear)
        }
      })
      .catch(() => {
        // Hide silently on any fetch failure.
      })
    return () => {
      cancelled = true
    }
  }, [])

  if (year === null) return null

  return (
    <Card data-testid="wrapped-banner" className="flex flex-col gap-3 border border-accent">
      <p className="m-0 font-bold">{en.wrapped.bannerText.replace('{year}', String(year))}</p>
      <Button
        variant="primary"
        onClick={() => {
          markWrappedSeen(year)
          setYear(null)
          onOpen()
        }}
      >
        {en.wrapped.bannerButton}
      </Button>
    </Card>
  )
}
