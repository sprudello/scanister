import { useEffect, useState } from 'react'
import { getWishlist } from '../api/wishlist'
import { photoUrl } from '../api/photos'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { countryName } from '../lib/countries'
import { navigate } from '../app/router'
import {
  applyPendingWishlistOverlay,
  isLocalCatalogueSynced,
  readLocalWishlist,
} from '../offline/localCatalog'
import type { LocalWishlistItem } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'
import { editionDisplayName } from '../catalog/editionDisplay'

/** A wishlist card; `pending` marks items still waiting to sync (E5-S3). */
type WishlistCardItem = LocalWishlistItem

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
    return error.message || en.wishlist.errors.loadFailed
  }
  return en.wishlist.errors.loadFailed
}

/**
 * Wish list view (E5-S3): list of editions the user wants, with preview images,
 * brand/flavour/edition names, discoverer attribution and where it was found.
 * Tap to navigate to the edition page. Offline: shows the locally stored wish
 * list; a calm notice appears when nothing is saved yet.
 */
export default function WishList() {
  const online = useOnlineStatus()
  const [items, setItems] = useState<WishlistCardItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** Set when offline with no local data and the catalogue was never synced. */
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null)
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(new Set())
  const [reloadKey, setReloadKey] = useState(0)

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

    const loadLocal = async (): Promise<WishlistCardItem[] | null> => {
      try {
        return await readLocalWishlist()
      } catch {
        // A broken local store must not crash the screen; treat as no data.
        return null
      }
    }

    const showOfflineNotice = async () => {
      const synced = await isLocalCatalogueSynced().catch(() => false)
      if (cancelled) return
      setOfflineNotice(synced ? null : en.offline.wishlistNotSaved)
    }

    const run = async () => {
      // Clear any stale offline notice as soon as we know the outcome of this
      // run, so a reconnected device does not keep showing it while refetching.
      if (online) setOfflineNotice(null)

      if (!online) {
        // Offline: skip the API and read the local wish list.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null && local.length > 0) {
          setItems(local)
          setFailedImageIds(new Set())
          setError(null)
          setOfflineNotice(null)
        } else {
          setItems([])
          setError(null)
          await showOfflineNotice()
        }
        if (!cancelled) setLoading(false)
        return
      }

      try {
        const data = await getWishlist()
        // Overlay pending local-only wishlist mutations (added offline, not yet synced).
        const merged = await applyPendingWishlistOverlay(data)
        if (cancelled) return
        setItems(merged)
        setFailedImageIds(new Set())
        setError(null)
        setOfflineNotice(null)
      } catch (err: unknown) {
        if (!isNetworkError(err)) {
          // HTTP/API error while online: show the normal error screen; the
          // local wish list is not a valid fallback for server responses.
          if (cancelled) return
          setError(errorMessageFor(err))
          return
        }
        // Network error while online: fall back to the local wish list. An
        // empty synced list is a real empty state, not an error.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null && (local.length > 0 || (await isLocalCatalogueSynced()))) {
          setItems(local)
          setFailedImageIds(new Set())
          setError(null)
          setOfflineNotice(null)
        } else {
          setError(errorMessageFor(err))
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
    setLoading(true)
    setError(null)
    setOfflineNotice(null)
    setReloadKey((k) => k + 1)
  }

  const handleImageError = (editionId: string) => {
    setFailedImageIds((prev) => new Set(prev).add(editionId))
  }

  if (loading) {
    return <LoadingState message={en.wishlist.loading} />
  }

  if (offlineNotice !== null) {
    // Offline with nothing saved locally and no synced catalogue: a calm
    // status notice, not the generic error screen.
    return (
      <div role="status" className="flex flex-col items-start gap-3 py-4">
        <p>{offlineNotice}</p>
        <Button variant="secondary" onClick={retry}>
          {en.common.retry}
        </Button>
      </div>
    )
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-4 py-8">
        {!online && (
          <p role="status" className="m-0 text-sm text-text-muted">
            {en.wishlist.offline}
          </p>
        )}
        <p className="text-text-muted">{en.wishlist.empty}</p>
        <p className="m-0 text-sm text-text-muted">{en.wishlist.emptyHint}</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">{en.wishlist.title}</h2>
      {!online && (
        <p role="status" className="m-0 text-sm text-text-muted">
          {en.wishlist.offline}
        </p>
      )}
      <ul aria-label={en.wishlist.title} className="m-0 flex list-none flex-col gap-3 p-0">
        {items.map((item) => {
          const hasImage = item.titlePhotoId !== null && !failedImageIds.has(item.editionId)
          // Discreet Standard display (E11-S3): a STANDARD edition shows the
          // flavour name; SPECIAL (and legacy rows without an editionType) keep
          // their own name.
          const displayName = editionDisplayName(
            {
              name: item.editionName,
              editionType: item.editionType,
              flavourName: item.flavourName,
            },
            item.flavourName,
          )

          return (
            <li key={item.editionId}>
              <button
                type="button"
                onClick={() => navigate(`/editions/${encodeURIComponent(item.editionId)}`)}
                className="flex min-h-11 w-full flex-col gap-2 rounded-lg border border-text/25 bg-card p-3 text-left hover:bg-card/80"
              >
                {/* sr-only prefix: the accessible name is this prefix plus all
                    visible content (SearchScreen result-row pattern). */}
                <span className="sr-only">{en.wishlist.openEdition(displayName)}</span>
                {hasImage ? (
                  <img
                    src={photoUrl(item.titlePhotoId ?? '', true)}
                    alt=""
                    aria-hidden="true"
                    loading="lazy"
                    onError={() => handleImageError(item.editionId)}
                    className="aspect-square w-full rounded-lg object-cover"
                  />
                ) : (
                  <span
                    aria-hidden="true"
                    className="flex aspect-square items-center justify-center rounded-lg bg-canvas text-text-muted"
                  >
                    <CanOutline />
                  </span>
                )}
                {/* Phrasing spans styled as blocks: block elements are not
                    allowed inside a button. */}
                <span className="flex flex-col gap-1">
                  <span className="block text-xs text-text-muted">
                    {item.brandName} · {item.flavourName}
                  </span>
                  <span className="block text-sm font-bold">{displayName}</span>
                  <span className="block text-xs text-text-muted">
                    {item.discovererName !== null
                      ? en.wishlist.discovererLabel.replace('{name}', item.discovererName)
                      : en.wishlist.notDiscoveredYet}
                  </span>
                  {item.owners.length > 0 && (
                    <span className="block text-xs text-text-muted">
                      {en.wishlist.ownersLabel.replace(
                        '{names}',
                        item.owners.map((owner) => owner.displayName).join(', '),
                      )}
                    </span>
                  )}
                  {item.pending && (
                    <span className="inline-block self-start rounded-full border border-text/25 px-2 py-0.5 text-xs text-text-muted">
                      {en.pending.itemWaiting}
                    </span>
                  )}
                </span>
                {item.places.length > 0 && (
                  <span className="flex flex-col gap-1">
                    <span className="block text-xs font-bold">{en.wishlist.placesHeading}</span>
                    <span className="flex flex-col gap-1">
                      {item.places.map((place, idx) => (
                        <span key={`${place.userId}-${idx}`} className="block text-xs">
                          <span className="font-bold">{place.displayName}</span>
                          {place.placeText && (
                            <>
                              {' '}
                              — <span>{place.placeText}</span>
                            </>
                          )}
                          {place.placeCountry && (
                            <span className="text-text-muted">
                              {' '}
                              ({countryName(place.placeCountry)})
                            </span>
                          )}
                        </span>
                      ))}
                    </span>
                  </span>
                )}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
