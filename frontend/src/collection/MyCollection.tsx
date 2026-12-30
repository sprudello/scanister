import { useEffect, useState } from 'react'
import { getMyCollection } from '../api/collection'
import type { CollectionItem } from '../api/collection'
import { photoUrl } from '../api/photos'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import { countryName } from '../lib/countries'
import { formatDate } from '../lib/formatDate'
import { navigate } from '../app/router'

const PAGE_SIZE = 20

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

/** Map error codes to friendly messages. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.collection.errors.loadFailed
  }
  return en.collection.errors.loadFailed
}

/**
 * My collection view (E1-S9): grid of editions the user owns, with preview images,
 * brand/flavour/edition names, found date, and place. Tap to navigate to edition page.
 */
export default function MyCollection() {
  const [items, setItems] = useState<CollectionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(new Set())
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getMyCollection()
      .then((data) => {
        if (!cancelled) {
          setItems(data)
          setVisibleCount(PAGE_SIZE)
          setFailedImageIds(new Set())
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(errorMessageFor(err))
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  const handleImageError = (itemId: string) => {
    setFailedImageIds((prev) => new Set(prev).add(itemId))
  }

  if (loading) {
    return <LoadingState message={en.collection.loading} />
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        <p className="text-text-muted">{en.collection.empty}</p>
        <Button onClick={() => navigate('/scan')}>{en.collection.scanButton}</Button>
      </div>
    )
  }

  const visibleItems = items.slice(0, visibleCount)
  const hasMore = visibleCount < items.length

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">{en.collection.title}</h2>
      <div className="grid grid-cols-2 gap-3">
        {visibleItems.map((item) => {
          const photoId = item.titlePhotoId ?? item.photoId
          const hasImage = !item.deleted && photoId !== null && !failedImageIds.has(item.findId)

          if (item.deleted) {
            // Deleted edition: non-tappable card with grey placeholder and "Edition removed" message.
            return (
              <div key={item.findId} className="flex flex-col gap-2 rounded-lg bg-card p-3">
                <div className="flex aspect-square items-center justify-center rounded-lg bg-canvas text-text-muted">
                  <CanOutline />
                </div>
                <p className="m-0 text-sm font-bold">{item.editionName}</p>
                <p className="m-0 text-xs text-text-muted">{en.collection.editionRemoved}</p>
              </div>
            )
          }

          return (
            <button
              key={item.findId}
              type="button"
              onClick={() => navigate(`/editions/${encodeURIComponent(item.editionId)}`)}
              aria-label={en.collection.openEdition(item.editionName)}
              className="flex min-h-11 flex-col gap-2 rounded-lg bg-card p-3 text-left hover:bg-card/80"
            >
              {hasImage ? (
                <img
                  src={photoUrl(photoId, true)}
                  alt={item.editionName}
                  loading="lazy"
                  onError={() => handleImageError(item.findId)}
                  className="aspect-square w-full rounded-lg object-cover"
                />
              ) : (
                <div className="flex aspect-square items-center justify-center rounded-lg bg-canvas text-text-muted">
                  <CanOutline />
                </div>
              )}
              <div className="flex flex-col gap-1">
                <p className="m-0 text-xs text-text-muted">
                  {item.brandName} · {item.flavourName}
                </p>
                <p className="m-0 text-sm font-bold">{item.editionName}</p>
                <p className="m-0 text-xs text-text-muted">{formatDate(item.effectiveFoundAt)}</p>
                {(item.placeText || item.placeCountry) && (
                  <p className="m-0 text-xs text-text-muted">
                    {item.placeText && item.placeCountry
                      ? `${item.placeText} (${countryName(item.placeCountry)})`
                      : item.placeText
                        ? item.placeText
                        : countryName(item.placeCountry)}
                  </p>
                )}
                {item.isDiscoverer && (
                  <div className="inline-block self-start rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
                    {en.collection.discoverer}
                  </div>
                )}
              </div>
            </button>
          )
        })}
      </div>
      {hasMore && (
        <Button variant="secondary" onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}>
          {en.collection.loadMore}
        </Button>
      )}
    </div>
  )
}
