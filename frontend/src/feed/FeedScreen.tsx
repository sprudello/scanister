import { useCallback, useEffect, useRef, useState } from 'react'
import type { TouchEvent as ReactTouchEvent } from 'react'
import { getFeed } from '../api/feed'
import type { FeedEvent } from '../api/feed'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import FeedCard from './FeedCard'

const PULL_THRESHOLD_PX = 70

function errorMessageFor(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    return error.message || fallback
  }
  return fallback
}

function touchClientY(event: ReactTouchEvent<HTMLElement>): number | null {
  const touch = event.touches[0] ?? event.changedTouches[0]
  return touch ? touch.clientY : null
}

function isAtTop(): boolean {
  return window.scrollY <= 0
}

/**
 * Feed screen (E7-S2): self-fetches the first page on mount, paginates with
 * "Load more", and refreshes manually or by pulling down at the top of the
 * page. No polling or timers.
 *
 * Top-level loads (initial load / refresh) and load-more requests use
 * separate request tokens and in-flight flags, so a refresh can supersede a
 * pending load-more without leaving either loading flag stuck.
 */
export default function FeedScreen() {
  const [events, setEvents] = useState<FeedEvent[]>([])
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refreshError, setRefreshError] = useState<string | null>(null)
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null)
  const [pulling, setPulling] = useState(false)

  const containerRef = useRef<HTMLDivElement>(null)
  const mountedRef = useRef(false)
  const topRequestIdRef = useRef(0)
  const moreRequestIdRef = useRef(0)
  const topInFlightRef = useRef(false)
  const moreInFlightRef = useRef(false)
  const nextCursorRef = useRef<string | null>(null)
  const touchStartYRef = useRef<number | null>(null)
  const touchDeltaRef = useRef(0)
  const nativeTouchMoveAttachedRef = useRef(false)

  const preventPullTouchMove = useCallback((event: TouchEvent) => {
    if (touchStartYRef.current === null) return
    if (!isAtTop()) return
    const touch = event.touches[0]
    if (!touch) return
    if (touch.clientY - touchStartYRef.current > 0) {
      event.preventDefault()
    }
  }, [])

  const attachNativeTouchMove = useCallback(() => {
    if (nativeTouchMoveAttachedRef.current) return
    const container = containerRef.current
    if (!container) return
    container.addEventListener('touchmove', preventPullTouchMove, { passive: false })
    nativeTouchMoveAttachedRef.current = true
  }, [preventPullTouchMove])

  const detachNativeTouchMove = useCallback(() => {
    if (!nativeTouchMoveAttachedRef.current) return
    containerRef.current?.removeEventListener('touchmove', preventPullTouchMove)
    nativeTouchMoveAttachedRef.current = false
  }, [preventPullTouchMove])

  const loadFirstPage = useCallback(async (isRefresh: boolean) => {
    // Guard rapid double-taps / overlapping top-level loads: only one
    // top-level request runs at a time.
    if (topInFlightRef.current) return
    const requestId = ++topRequestIdRef.current
    topInFlightRef.current = true
    // Supersede any pending load-more: its response is dropped via the
    // more-token bump and its loading flag is reset here, so it cannot
    // leave the UI stuck.
    moreRequestIdRef.current += 1
    moreInFlightRef.current = false
    setLoadingMore(false)
    if (isRefresh) {
      setRefreshing(true)
      setLoading(false)
    } else {
      setLoading(true)
      setRefreshing(false)
    }
    setError(null)
    setRefreshError(null)
    setLoadMoreError(null)
    try {
      const page = await getFeed()
      if (requestId !== topRequestIdRef.current || !mountedRef.current) return
      setEvents(page.events)
      setNextCursor(page.nextCursor)
      nextCursorRef.current = page.nextCursor
    } catch (err: unknown) {
      if (requestId !== topRequestIdRef.current || !mountedRef.current) return
      if (isRefresh) {
        setRefreshError(errorMessageFor(err, en.feed.loadFailed))
      } else {
        setError(errorMessageFor(err, en.feed.loadFailed))
      }
    } finally {
      // Only the current request clears the top-level flags: a superseded
      // request settling must not clear loading/refreshing or reopen the
      // in-flight guard while a newer request is still pending.
      if (requestId === topRequestIdRef.current) {
        if (mountedRef.current) {
          setLoading(false)
          setRefreshing(false)
        }
        topInFlightRef.current = false
      }
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    // Initial load inlined (rather than calling loadFirstPage) so state is
    // only set from async callbacks, not synchronously in the effect.
    // `loading` starts true; the top-level token/in-flight flag are shared
    // with loadFirstPage so a refresh cannot overlap this request.
    const requestId = ++topRequestIdRef.current
    topInFlightRef.current = true
    getFeed()
      .then((page) => {
        if (requestId === topRequestIdRef.current && mountedRef.current) {
          setEvents(page.events)
          setNextCursor(page.nextCursor)
          nextCursorRef.current = page.nextCursor
        }
      })
      .catch((err: unknown) => {
        if (requestId === topRequestIdRef.current && mountedRef.current) {
          setError(errorMessageFor(err, en.feed.loadFailed))
        }
      })
      .finally(() => {
        // Only the current request clears the top-level flags: a
        // superseded request (e.g. the first StrictMode mount) settling
        // must not clear loading or reopen the guard while the current
        // request is still pending.
        if (requestId === topRequestIdRef.current) {
          if (mountedRef.current) {
            setLoading(false)
            setRefreshing(false)
          }
          topInFlightRef.current = false
        }
      })
    return () => {
      mountedRef.current = false
      detachNativeTouchMove()
    }
  }, [detachNativeTouchMove])

  const loadMore = useCallback(async () => {
    const cursor = nextCursorRef.current
    if (cursor === null || moreInFlightRef.current || topInFlightRef.current) return
    const requestId = ++moreRequestIdRef.current
    moreInFlightRef.current = true
    setLoadingMore(true)
    setLoadMoreError(null)
    try {
      const page = await getFeed({ before: cursor })
      if (requestId !== moreRequestIdRef.current || !mountedRef.current) return
      setEvents((previous) => [...previous, ...page.events])
      setNextCursor(page.nextCursor)
      nextCursorRef.current = page.nextCursor
    } catch (err: unknown) {
      if (requestId !== moreRequestIdRef.current || !mountedRef.current) return
      setLoadMoreError(errorMessageFor(err, en.feed.loadMoreFailed))
    } finally {
      // Only the current load-more clears its flag: a superseded request
      // was already cleared by the top-level load that replaced it, and
      // must not clear a newer load-more started after that.
      if (requestId === moreRequestIdRef.current) {
        if (mountedRef.current) {
          setLoadingMore(false)
        }
        moreInFlightRef.current = false
      }
    }
  }, [])

  const handleTouchStart = (event: ReactTouchEvent<HTMLElement>) => {
    const y = touchClientY(event)
    touchStartYRef.current = y
    touchDeltaRef.current = 0
    if (isAtTop()) {
      attachNativeTouchMove()
    }
  }

  const handleTouchMove = (event: ReactTouchEvent<HTMLElement>) => {
    if (touchStartYRef.current === null) return
    if (!isAtTop()) return
    const y = touchClientY(event)
    if (y === null) return
    touchDeltaRef.current = y - touchStartYRef.current
    setPulling(touchDeltaRef.current > PULL_THRESHOLD_PX)
  }

  const handleTouchEnd = () => {
    const shouldRefresh =
      isAtTop() &&
      touchDeltaRef.current > PULL_THRESHOLD_PX &&
      !loading &&
      !loadingMore &&
      !refreshing &&
      !topInFlightRef.current &&
      !moreInFlightRef.current
    touchStartYRef.current = null
    touchDeltaRef.current = 0
    setPulling(false)
    detachNativeTouchMove()
    if (shouldRefresh) {
      void loadFirstPage(true)
    }
  }

  const handleTouchCancel = () => {
    touchStartYRef.current = null
    touchDeltaRef.current = 0
    setPulling(false)
    detachNativeTouchMove()
  }

  const busy = loading || refreshing || loadingMore

  return (
    <div
      ref={containerRef}
      data-testid="feed-screen"
      aria-busy={busy || undefined}
      className="flex flex-col gap-4 overscroll-y-contain"
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-xl font-bold">{en.feed.title}</h2>
        <Button
          variant="secondary"
          onClick={() => void loadFirstPage(true)}
          disabled={loading || refreshing}
          aria-label={en.feed.refresh}
        >
          {en.feed.refresh}
        </Button>
      </div>

      {(pulling || refreshing) && (
        <p role="status" aria-live="polite" className="m-0 text-sm text-text-muted">
          {refreshing ? en.feed.refreshing : en.feed.pullRefreshHint}
        </p>
      )}

      {loading ? (
        <LoadingState message={en.feed.loading} />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadFirstPage(false)} />
      ) : (
        <>
          {refreshError && (
            <div role="alert" className="flex flex-col items-start gap-3">
              <p className="m-0">{refreshError}</p>
              <Button variant="secondary" onClick={() => void loadFirstPage(true)}>
                {en.common.retry}
              </Button>
            </div>
          )}

          {events.length === 0 ? (
            <Card>
              <p className="m-0 text-text-muted">{en.feed.empty}</p>
            </Card>
          ) : (
            <>
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {events.map((event) => (
                  <li key={event.id}>
                    <FeedCard event={event} />
                  </li>
                ))}
              </ul>

              {loadMoreError && (
                <div role="alert" className="flex flex-col items-start gap-3">
                  <p className="m-0">{loadMoreError}</p>
                  <Button variant="secondary" onClick={() => void loadMore()}>
                    {en.common.retry}
                  </Button>
                </div>
              )}

              {loadingMore ? (
                <LoadingState message={en.feed.loadingMore} />
              ) : nextCursor !== null ? (
                <Button variant="secondary" onClick={() => void loadMore()} disabled={busy}>
                  {en.feed.loadMore}
                </Button>
              ) : (
                <p className="m-0 text-center text-sm text-text-muted">{en.feed.noMore}</p>
              )}
            </>
          )}
        </>
      )}
    </div>
  )
}
