import { useEffect, useState } from 'react'
import { getMyCollection } from '../api/collection'
import type { CollectionItem } from '../api/collection'
import { ApiError } from '../api/client'
import { getMyPoints } from '../api/points'
import type { MyPoints } from '../api/points'
import { photoUrl } from '../api/photos'
import ErrorState from '../components/ui/ErrorState'
import SettingsRow from '../components/ui/SettingsRow'
import { editionDisplayName } from '../catalog/editionDisplay'
import { en } from '../i18n/en'
import { navigate } from '../app/router'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { readLocalCollection } from '../offline/localCatalog'
import type { LocalCollectionItem } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'

/** A collection card; `pending` marks items still waiting to sync. */
type CollectionCardItem = CollectionItem & { pending?: boolean }

/** Can outline SVG for placeholder when no photo or image load fails. */
function CanOutline() {
  return (
    <svg
      aria-hidden="true"
      width="64"
      height="64"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 3h8v2H8zM6 7c0-1.1.9-2 2-2h8c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H8c-1.1 0-2-.9-2-2V7z" />
      <path d="M9 3v2M15 3v2" />
    </svg>
  )
}

/** Map latest-cans errors to a friendly message. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.me.latestCansLoadFailed
  }
  return en.me.latestCansLoadFailed
}

function foundAtTime(item: CollectionCardItem): number {
  const time = new Date(item.effectiveFoundAt).getTime()
  return Number.isNaN(time) ? 0 : time
}

export default function MeScreen({ displayName }: { displayName: string }) {
  const online = useOnlineStatus()
  const [points, setPoints] = useState<MyPoints | null>(null)
  const [pointsLoading, setPointsLoading] = useState(true)
  const [pointsError, setPointsError] = useState(false)
  const [items, setItems] = useState<CollectionCardItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(new Set())
  const [reloadKey, setReloadKey] = useState(0)

  // Points summary: separate fetch, independent of the latest-cans list.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const data = await getMyPoints()
        if (cancelled) return
        setPoints(data)
        setPointsError(false)
      } catch {
        if (cancelled) return
        setPoints(null)
        setPointsError(true)
      } finally {
        if (!cancelled) setPointsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // Silent refresh on sync/outbox changes: bump reloadKey without flipping
  // loading so the current data stays visible during the refetch.
  useEffect(() => {
    const handleUpdated = () => setReloadKey((k) => k + 1)
    window.addEventListener(CATALOGUE_UPDATED_EVENT, handleUpdated)
    window.addEventListener(OUTBOX_CHANGED_EVENT, handleUpdated)
    return () => {
      window.removeEventListener(CATALOGUE_UPDATED_EVENT, handleUpdated)
      window.removeEventListener(OUTBOX_CHANGED_EVENT, handleUpdated)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    const loadLocal = async (): Promise<LocalCollectionItem[] | null> => {
      try {
        return await readLocalCollection()
      } catch {
        // A broken local store must not crash the screen; treat as no data.
        return null
      }
    }

    const run = async () => {
      try {
        if (!online) {
          // Offline: skip the API and read the local collection only.
          const local = await loadLocal()
          if (cancelled) return
          if (local !== null) {
            setItems(local)
            setFailedImageIds(new Set())
            setError(null)
          } else {
            setError(en.me.latestCansLoadFailed)
          }
          return
        }

        try {
          const data = await getMyCollection()
          if (cancelled) return
          // Merge pending local-only collection items (created offline, not yet synced).
          const local = await loadLocal()
          if (cancelled) return
          const apiEditionIds = new Set(data.map((item) => item.editionId))
          const pendingOnly = (local ?? []).filter(
            (item) => item.pending === true && !apiEditionIds.has(item.editionId),
          )
          setItems([...pendingOnly, ...data])
          setFailedImageIds(new Set())
          setError(null)
        } catch (err: unknown) {
          if (!isNetworkError(err)) {
            // HTTP/API error while online: show the error state; the local
            // collection is not a valid fallback for server responses.
            if (cancelled) return
            setError(errorMessageFor(err))
            return
          }
          // Network error while online: fall back to the local collection.
          // An empty local collection is a real empty state, not an error.
          const local = await loadLocal()
          if (cancelled) return
          if (local !== null) {
            setItems(local)
            setFailedImageIds(new Set())
            setError(null)
          } else {
            setError(en.me.latestCansLoadFailed)
          }
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [online, reloadKey])

  const retry = () => {
    setError(null)
    setLoading(true)
    setReloadKey((k) => k + 1)
  }

  const handleImageError = (itemId: string) => {
    setFailedImageIds((prev) => new Set(prev).add(itemId))
  }

  const latest = [...items]
    .filter((item) => item.deleted !== true)
    .sort((a, b) => {
      const timeCompare = foundAtTime(b) - foundAtTime(a)
      if (timeCompare !== 0) return timeCompare
      return a.findId.localeCompare(b.findId)
    })
    .slice(0, 6)

  const scoreText =
    points !== null
      ? points.score === 1
        ? en.points.breakdownScoreOne
        : en.points.breakdownScore.replace('{points}', String(points.score))
      : ''
  const rankText =
    points !== null
      ? points.rank === null
        ? en.points.breakdownUnranked
        : en.points.breakdownRank
            .replace('{rank}', String(points.rank))
            .replace('{activeMembers}', String(points.activeMembers))
      : ''
  const discoveriesText =
    points !== null
      ? points.discoveries === 1
        ? en.me.discoveriesCountOne
        : en.me.discoveriesCount.replace('{count}', String(points.discoveries))
      : ''

  const tiles: Array<{ label: string; path: string }> = [
    { label: en.me.achievements, path: '/achievements' },
    { label: en.points.leaderboardButton, path: '/leaderboard' },
    { label: en.wishlist.button, path: '/wishlist' },
    { label: en.me.wrapped, path: '/wrapped' },
  ]

  return (
    <div className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => navigate('/points')}
        data-testid="me-profile-card"
        className="flex w-full flex-col gap-2 rounded-lg bg-card p-4 text-left hover:bg-card/80"
      >
        <span data-testid="signed-in-name" className="text-lg font-bold">
          {displayName}
        </span>{' '}
        {pointsLoading ? (
          <span className="text-sm text-text-muted">{en.me.pointsLoading}</span>
        ) : pointsError || points === null ? (
          <span className="text-sm text-text-muted">{en.me.pointsUnavailable}</span>
        ) : (
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="flex items-center gap-1 font-bold text-accent-text">
              <span aria-hidden="true">★</span>
              {scoreText}
            </span>{' '}
            <span>{rankText}</span> <span>{discoveriesText}</span>
          </span>
        )}
      </button>

      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="m-0 text-base font-bold">{en.me.latestCans}</h2>
          <button
            type="button"
            onClick={() => navigate('/collection')}
            className="min-h-11 rounded-lg px-3 text-sm text-accent-text"
          >
            {en.me.seeAll}
          </button>
        </div>
        {loading ? (
          <p role="status" className="m-0 text-sm text-text-muted">
            {en.me.latestCansLoading}
          </p>
        ) : error ? (
          <ErrorState message={error} onRetry={retry} />
        ) : latest.length === 0 ? (
          <p className="m-0 text-sm text-text-muted">{en.me.noCans}</p>
        ) : (
          <div className="flex gap-2 overflow-x-auto pb-1">
            {latest.map((item) => {
              const displayNameForItem = editionDisplayName(
                {
                  name: item.editionName,
                  editionType: item.editionType,
                  flavourName: item.flavourName,
                },
                item.flavourName,
              )
              const photoId = item.titlePhotoId ?? item.photoId
              const hasImage = photoId !== null && !failedImageIds.has(item.findId)
              return (
                <button
                  key={item.findId}
                  type="button"
                  onClick={() => navigate('/editions/' + encodeURIComponent(item.editionId))}
                  aria-label={en.collection.openEdition(displayNameForItem)}
                  className="flex min-h-11 w-16 shrink-0 flex-col items-center gap-1 rounded-lg bg-card p-1 hover:bg-card/80"
                >
                  {hasImage ? (
                    <img
                      src={photoUrl(photoId, true)}
                      alt=""
                      loading="lazy"
                      onError={() => handleImageError(item.findId)}
                      className="h-16 w-16 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex h-16 w-16 items-center justify-center rounded-lg bg-canvas text-text-muted">
                      <CanOutline />
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-2 gap-3">
        {tiles.map((tile) => (
          <button
            key={tile.path}
            type="button"
            onClick={() => navigate(tile.path)}
            className="flex min-h-20 items-center justify-between gap-2 rounded-lg bg-card p-4 text-left text-base font-bold text-text hover:bg-card/80"
          >
            <span>{tile.label}</span>
            <span aria-hidden="true" className="text-text-muted">
              ›
            </span>
          </button>
        ))}
      </div>

      <div className="rounded-lg bg-card">
        <SettingsRow label={en.me.settings} chevron onClick={() => navigate('/settings')} />
      </div>
    </div>
  )
}
