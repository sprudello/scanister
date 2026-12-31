import { useEffect, useRef, useState } from 'react'
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
  TouchEvent as ReactTouchEvent,
} from 'react'
import { getWrapped, getWrappedYears } from '../api/wrapped'
import type { WrappedSnapshot } from '../api/wrapped'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import WrappedCard from './WrappedCard'
import { WRAPPED_CARD_TYPES, wrappedCardTitle } from './WrappedCard'
import { markWrappedSeen } from './WrappedBanner'

const SWIPE_THRESHOLD_PX = 50

function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.wrapped.loadFailed
  }
  return en.wrapped.loadFailed
}

/**
 * Wrapped screen (E8-S2): fetches available years, then the snapshot for the
 * selected year (newest by default), and renders a swipeable deck of seven
 * cards. Navigation works by touch/pointer swipe, previous/next buttons,
 * keyboard arrows and progress dots. No polling or timers.
 */
export default function WrappedScreen() {
  const [years, setYears] = useState<number[] | null>(null)
  const [yearsLoading, setYearsLoading] = useState(true)
  const [yearsError, setYearsError] = useState<string | null>(null)
  const [yearsReloadKey, setYearsReloadKey] = useState(0)

  const [selectedYear, setSelectedYear] = useState<number | null>(null)
  const [snapshot, setSnapshot] = useState<WrappedSnapshot | null>(null)
  const [snapshotLoading, setSnapshotLoading] = useState(true)
  const [snapshotError, setSnapshotError] = useState<string | null>(null)
  const [snapshotReloadKey, setSnapshotReloadKey] = useState(0)

  const [index, setIndex] = useState(0)
  const gestureRef = useRef<{
    startX: number | null
    startY: number | null
    handled: boolean
  }>({ startX: null, startY: null, handled: false })

  useEffect(() => {
    let cancelled = false
    getWrappedYears()
      .then((result) => {
        if (cancelled) return
        setYears(result)
        setYearsError(null)
        if (result.length > 0) {
          setSelectedYear(result[0])
          setIndex(0)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setYearsError(errorMessageFor(err))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setYearsLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [yearsReloadKey])

  useEffect(() => {
    if (selectedYear === null) return
    let cancelled = false
    getWrapped(selectedYear)
      .then((result) => {
        if (cancelled) return
        setSnapshot(result)
        setIndex(0)
        if (result.year === new Date().getFullYear() - 1) {
          markWrappedSeen(result.year)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setSnapshotError(errorMessageFor(err))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSnapshotLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [selectedYear, snapshotReloadKey])

  const goTo = (next: number) => {
    setIndex(Math.min(Math.max(next, 0), WRAPPED_CARD_TYPES.length - 1))
  }

  const handleKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      goTo(index - 1)
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      goTo(index + 1)
    }
  }

  const finishSwipe = (endX: number, endY?: number) => {
    const { startX, startY } = gestureRef.current
    if (startX === null || gestureRef.current.handled) return
    gestureRef.current.handled = true
    const deltaX = endX - startX
    if (startY !== null && endY !== undefined && Math.abs(endY - startY) >= Math.abs(deltaX)) {
      return
    }
    if (Math.abs(deltaX) < SWIPE_THRESHOLD_PX) return
    goTo(index + (deltaX < 0 ? 1 : -1))
  }

  const clearGesture = () => {
    gestureRef.current = { startX: null, startY: null, handled: false }
  }

  const handleTouchStart = (event: ReactTouchEvent<HTMLDivElement>) => {
    gestureRef.current = {
      startX: event.touches[0]?.clientX ?? null,
      startY: event.touches[0]?.clientY ?? null,
      handled: false,
    }
  }

  const handleTouchEnd = (event: ReactTouchEvent<HTMLDivElement>) => {
    const touch = event.changedTouches[0]
    if (touch) finishSwipe(touch.clientX, touch.clientY)
  }

  const handleTouchCancel = () => {
    clearGesture()
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // No active pointer (e.g. synthetic events in tests): swipe still works.
    }
    gestureRef.current = { startX: event.clientX, startY: event.clientY, handled: false }
  }

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    finishSwipe(event.clientX, event.clientY)
  }

  const handlePointerCancel = () => {
    clearGesture()
  }

  const retryYears = () => {
    setYearsLoading(true)
    setYearsError(null)
    setYearsReloadKey((k) => k + 1)
  }

  const retrySnapshot = () => {
    setSnapshotLoading(true)
    setSnapshotError(null)
    setSnapshotReloadKey((k) => k + 1)
  }

  const busy = yearsLoading || snapshotLoading

  if (yearsLoading) {
    return (
      <div data-testid="wrapped-screen" aria-busy="true" className="flex flex-col gap-4">
        <h2 className="m-0 text-xl font-bold">{en.wrapped.title}</h2>
        <LoadingState message={en.wrapped.loading} />
      </div>
    )
  }

  if (yearsError) {
    return (
      <div data-testid="wrapped-screen" className="flex flex-col gap-4">
        <h2 className="m-0 text-xl font-bold">{en.wrapped.title}</h2>
        <ErrorState message={yearsError} onRetry={retryYears} />
      </div>
    )
  }

  if (!years || years.length === 0) {
    return (
      <div data-testid="wrapped-screen" className="flex flex-col gap-4">
        <h2 className="m-0 text-xl font-bold">{en.wrapped.title}</h2>
        <Card>
          <p className="m-0 text-text-muted">{en.wrapped.empty}</p>
        </Card>
      </div>
    )
  }

  const yearSelector = (
    <div className="flex flex-col gap-2">
      <span id="wrapped-year-label" className="text-sm font-bold">
        {en.wrapped.yearLabel}
      </span>
      <div role="group" aria-labelledby="wrapped-year-label" className="flex flex-wrap gap-2">
        {years.map((year) => (
          <Button
            key={year}
            variant={year === selectedYear ? 'primary' : 'secondary'}
            aria-pressed={year === selectedYear}
            onClick={() => {
              if (year === selectedYear) return
              setSnapshotLoading(true)
              setSnapshotError(null)
              setSelectedYear(year)
              setIndex(0)
            }}
          >
            {year}
          </Button>
        ))}
      </div>
    </div>
  )

  return (
    <div data-testid="wrapped-screen" aria-busy={busy || undefined} className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">{en.wrapped.title}</h2>
      {yearSelector}

      {snapshotLoading && <LoadingState message={en.wrapped.loading} />}

      {snapshotError && !snapshotLoading && (
        <ErrorState message={snapshotError} onRetry={retrySnapshot} />
      )}

      {snapshot && !snapshotLoading && !snapshotError && (
        <>
          <div
            data-testid="wrapped-deck"
            role="region"
            aria-roledescription="carousel"
            aria-label={en.wrapped.deckLabel}
            tabIndex={0}
            onKeyDown={handleKeyDown}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
            onTouchCancel={handleTouchCancel}
            onPointerDown={handlePointerDown}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            className="overflow-hidden rounded-lg touch-pan-y"
          >
            <div
              className="flex transition-transform duration-300 ease-out motion-reduce:transition-none"
              style={{ transform: `translateX(-${index * 100}%)` }}
            >
              {WRAPPED_CARD_TYPES.map((card) => (
                <div key={card} className="w-full shrink-0 snap-center">
                  <WrappedCard
                    key={`${snapshot.year}-${card}-${snapshot.rarestCan?.titlePhotoId ?? ''}`}
                    snapshot={snapshot}
                    card={card}
                  />
                </div>
              ))}
            </div>
          </div>

          <p aria-live="polite" data-testid="wrapped-card-announcement" className="sr-only">
            {en.wrapped.cardProgress
              .replace('{current}', String(index + 1))
              .replace('{total}', String(WRAPPED_CARD_TYPES.length))
              .replace('{title}', wrappedCardTitle(WRAPPED_CARD_TYPES[index]))}
          </p>

          <div className="flex items-center justify-between gap-2">
            <Button
              variant="secondary"
              aria-label={en.wrapped.prev}
              disabled={index === 0}
              onClick={() => goTo(index - 1)}
            >
              ←
            </Button>
            <div className="flex items-center gap-1" role="group" aria-label={en.wrapped.deckLabel}>
              {WRAPPED_CARD_TYPES.map((card, dotIndex) => (
                <button
                  key={card}
                  type="button"
                  aria-label={en.wrapped.dotLabel
                    .replace('{index}', String(dotIndex + 1))
                    .replace('{title}', wrappedCardTitle(card))}
                  aria-current={dotIndex === index ? true : undefined}
                  onClick={() => goTo(dotIndex)}
                  className="flex min-h-11 min-w-11 items-center justify-center"
                >
                  <span
                    aria-hidden="true"
                    className={`block h-2.5 w-2.5 rounded-full ${dotIndex === index ? 'bg-accent' : 'bg-text/30'}`}
                  />
                </button>
              ))}
            </div>
            <Button
              variant="secondary"
              aria-label={en.wrapped.next}
              disabled={index === WRAPPED_CARD_TYPES.length - 1}
              onClick={() => goTo(index + 1)}
            >
              →
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
