import { useEffect, useState } from 'react'
import { getEdition, updateEditionName } from '../api/catalog'
import { photoUrl } from '../api/photos'
import { ApiError } from '../api/client'
import { addToWishlist, getWishlist, removeFromWishlist } from '../api/wishlist'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import MergeDialog from '../catalog/MergeDialog'
import MergeHistory from '../catalog/MergeHistory'
import NameEditor from '../catalog/NameEditor'
import RevisionHistory from '../catalog/RevisionHistory'
import { DeleteEditionControl } from '../admin/AdminCatalogControls'
import { navigate } from '../app/router'
import PointsChip from '../points/PointsChip'
import { en } from '../i18n/en'
import { countryName } from '../lib/countries'
import { formatDate } from '../lib/formatDate'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import type { LocalEditionDetail } from '../offline/localCatalog'
import { isLocalCatalogueSynced, readLocalEdition, editionWishState } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT, notifyCatalogueMutation } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT, enqueueOutboxMutation } from '../offline/Outbox'
import { editionDisplayName, editionTypeOf } from '../catalog/editionDisplay'
import { buildCreateNewEditionUrl } from '../catalog/createEditionLinks'
import FindForm from './FindForm'
import OffContributionDialog from '../off/OffContributionDialog'

type Props = {
  editionId: string
  /** When true (e.g. `?addFind=1`), the add-find form is open on first render. */
  initialShowFindForm?: boolean
  /** When true, shows admin controls like soft-delete (E3-S5). */
  isAdmin?: boolean
}

/** Can outline SVG for placeholder when no title photo exists. */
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
    if (error.status === 404 && error.code === 'EDITION_NOT_FOUND') {
      return en.editionPage.errors.notFound
    }
    return error.message || en.editionPage.errors.loadFailed
  }
  return en.editionPage.errors.loadFailed
}

/**
 * Edition detail page (E1-S7): shows title photo or placeholder, discoverer,
 * owners, places visited, source badge, and "I have it" status with add button.
 */
export default function EditionPage({ editionId, initialShowFindForm, isAdmin }: Props) {
  const online = useOnlineStatus()
  const [edition, setEdition] = useState<LocalEditionDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [showFindForm, setShowFindForm] = useState<boolean>(initialShowFindForm ?? false)
  // True once the find form queued a find offline; keeps the queued status card
  // visible until the user closes it (E2-S7).
  const [findQueued, setFindQueued] = useState(false)
  const [showMergeDialog, setShowMergeDialog] = useState(false)
  // Opt-in OFF contribution offer, shown only after a find was just saved (E10-S1).
  const [showOffOffer, setShowOffOffer] = useState(false)
  const [showOffDialog, setShowOffDialog] = useState(false)
  const [titlePhotoFailedId, setTitlePhotoFailedId] = useState<string | null>(null)
  // Wish list toggle (E5-S3).
  const [wished, setWished] = useState(false)
  const [wishSaving, setWishSaving] = useState(false)
  const [wishPending, setWishPending] = useState(false)
  const [wishError, setWishError] = useState<string | null>(null)
  // Edition id for which wish state has finished loading; the toggle stays
  // disabled until it matches so a quick tap cannot race the async load.
  const [wishLoadedFor, setWishLoadedFor] = useState<string | null>(null)

  // Reload silently when the catalogue or outbox changes elsewhere (E2-S7).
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
    if (!online) {
      readLocalEdition(editionId)
        .then(async (local) => {
          if (cancelled) return
          if (local) {
            setEdition(local)
            setError(null)
            setNotice(null)
          } else {
            const synced = await isLocalCatalogueSynced().catch(() => false)
            if (cancelled) return
            if (!synced) {
              setNotice(en.offline.editionNotSaved)
            } else {
              setError(en.editionPage.errors.loadFailed)
            }
          }
        })
        .catch(() => {
          if (cancelled) return
          setError(en.editionPage.errors.loadFailed)
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
      return () => {
        cancelled = true
      }
    }
    // Online: fetch; clear any offline notice once data or fallback resolves.
    getEdition(editionId)
      .then(async (data) => {
        if (cancelled) return
        // Keep a pending outbox find visible while online but not yet flushed:
        // the server has not received it, so merge it over the API response.
        const local = await readLocalEdition(editionId).catch(() => null)
        if (cancelled) return
        setNotice(null)
        if (local?.myFindPending && local.myFind && !data.myFind) {
          setEdition({ ...data, myFind: local.myFind, myFindPending: true, editionPending: false })
        } else {
          setEdition(data)
        }
      })
      .catch(async (err: unknown) => {
        if (cancelled) return
        // Fall back to the local store only for network errors or a pending
        // edition created offline that the server does not know yet (404).
        const local = await readLocalEdition(editionId).catch(() => null)
        if (cancelled) return
        setNotice(null)
        if (
          local &&
          (isNetworkError(err) ||
            (local.editionPending === true && err instanceof ApiError && err.status === 404))
        ) {
          setEdition(local)
          setError(null)
        } else {
          setError(errorMessageFor(err))
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [editionId, reloadKey, online])

  // Load wish state when edition loads or online/offline changes (E5-S3).
  useEffect(() => {
    if (!edition) return
    let cancelled = false

    const loadWishState = async () => {
      try {
        if (online) {
          // Online: fetch server wishlist and check against it. Any failure
          // (network or API) falls back to the local store with pending overlay.
          const serverItems = await getWishlist().catch(() => null)
          if (cancelled) return
          const state = await editionWishState(edition.id, serverItems)
          if (!cancelled) {
            setWished(state.wished)
            setWishPending(state.pending)
            setWishLoadedFor(edition.id)
          }
        } else {
          // Offline: check local store with pending overlays.
          const state = await editionWishState(edition.id, null)
          if (!cancelled) {
            setWished(state.wished)
            setWishPending(state.pending)
            setWishLoadedFor(edition.id)
          }
        }
      } catch {
        // Wish state load failure should not break the page; leave wished as-is.
      }
    }

    loadWishState()
    return () => {
      cancelled = true
    }
  }, [edition, online, reloadKey])

  const retry = () => {
    setLoading(true)
    setError(null)
    setNotice(null)
    setReloadKey((k) => k + 1)
  }

  // Reset the OFF offer when the edition changes or connectivity drops.
  // Deferred so the reset does not cascade renders from the effect body.
  useEffect(() => {
    queueMicrotask(() => {
      setShowOffOffer(false)
      setShowOffDialog(false)
    })
  }, [editionId])

  useEffect(() => {
    if (!online) {
      queueMicrotask(() => {
        setShowOffOffer(false)
        setShowOffDialog(false)
      })
    }
  }, [online])

  // Consume the one-shot marker set by CreateEditionFlow after an online
  // new-edition+find save that navigated here.
  useEffect(() => {
    if (!online || editionId.startsWith('local-')) return
    try {
      const key = `scanister:off-offer:${editionId}`
      if (sessionStorage.getItem(key) !== null) {
        sessionStorage.removeItem(key)
        queueMicrotask(() => setShowOffOffer(true))
      }
    } catch {
      // Storage unavailable: no marker to consume.
    }
  }, [editionId, online])

  const handleFindCreated = () => {
    setShowFindForm(false)
    setFindQueued(false)
    if (online && !editionId.startsWith('local-')) {
      setShowOffOffer(true)
    }
    notifyCatalogueMutation()
    retry()
  }

  /** Toggle wish list state (E5-S3). */
  const handleWishToggle = async () => {
    if (!edition || wishSaving || wishLoadedFor !== edition.id) return
    setWishSaving(true)
    setWishError(null)

    const next = !wished
    const displayName = editionDisplayName(edition, edition.flavourName)

    try {
      // If offline OR a pending wishlist mutation exists for this edition,
      // queue through outbox instead of direct API call. This prevents a pending
      // ADD then online REMOVE from bypassing the outbox and being reversed by
      // a late flush.
      if (!online || wishPending) {
        await enqueueOutboxMutation({
          type: next ? 'WISHLIST_ADD' : 'WISHLIST_REMOVE',
          payload: { editionId: edition.id },
          name: displayName,
        })
        setWished(next)
        setWishPending(true)
      } else {
        // Online and not pending: call API directly.
        if (next) {
          await addToWishlist(edition.id)
        } else {
          await removeFromWishlist(edition.id)
        }
        setWished(next)
        setWishPending(false)
        notifyCatalogueMutation()
      }
    } catch (err: unknown) {
      if (isNetworkError(err)) {
        // Network error while online: fall back to outbox.
        try {
          await enqueueOutboxMutation({
            type: next ? 'WISHLIST_ADD' : 'WISHLIST_REMOVE',
            payload: { editionId: edition.id },
            name: displayName,
          })
          setWished(next)
          setWishPending(true)
        } catch {
          // Enqueue failed: show error, leave state unchanged.
          setWishError(en.editionPage.wishErrors.toggleFailed)
        }
      } else {
        // Other error (e.g. 500): show error, leave state unchanged.
        setWishError(en.editionPage.wishErrors.toggleFailed)
      }
    } finally {
      setWishSaving(false)
    }
  }

  if (loading) {
    return <LoadingState message={en.editionPage.loading} />
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  if (!edition) {
    // Offline notice: edition not in local store and catalogue never synced.
    if (notice && !online) {
      return (
        <div
          role="status"
          className="flex flex-col gap-3 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-4 text-sm text-warning-text"
        >
          <p className="m-0">{notice}</p>
          <Button variant="secondary" onClick={retry}>
            {en.common.retry}
          </Button>
        </div>
      )
    }
    // Online with no edition and no error: show loading (fetch in flight or just cleared notice).
    if (online) {
      return <LoadingState message={en.editionPage.loading} />
    }
    return null
  }

  const sourceLabel =
    edition.source === 'OURS' ? en.editionPage.sourceOurs : en.editionPage.sourceOff
  const ownerCount = edition.ownerCount ?? 0
  const places = edition.places ?? []
  const owners = edition.owners ?? []
  const myFind = edition.myFind
  // Standard editions show the flavour name discreetly (E11-S3); Special keeps its own name.
  const displayName = editionDisplayName(edition, edition.flavourName)
  const isStandard = editionTypeOf(edition) === 'STANDARD'

  return (
    <div className="flex flex-col gap-4">
      {/* Source badge */}
      <div
        role="status"
        className="inline-block self-start rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]"
      >
        {sourceLabel}
      </div>

      {/* Breadcrumb: brand · flavour */}
      <p className="m-0 text-sm text-text-muted">
        {edition.brandName} · {edition.flavourName}
      </p>

      {/* Edition name (Standard shows the flavour name with a discreet badge) */}
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="m-0 text-2xl font-bold">{displayName}</h1>
        {isStandard && (
          <span className="rounded-full bg-card px-2 py-0.5 text-xs text-text-muted">
            {en.editionPage.standardBadge}
          </span>
        )}
      </div>

      {/* Actions: edit name, merge */}
      {!online ? (
        <p
          role="status"
          className="m-0 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-warning-text"
        >
          {en.offline.needsNetworkForEdits}
        </p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {/* Edit name (E3-S2); hidden for Standard editions, which cannot be renamed. */}
          {!isStandard && (
            <NameEditor
              currentName={edition.name}
              inputId="edit-edition-name"
              onSave={async (name: string) => {
                await updateEditionName(edition.id, name)
              }}
              onSaved={retry}
            />
          )}

          {/* Merge edition (E3-S3): only for active editions. */}
          {!edition.mergedIntoId && (
            <Button variant="secondary" onClick={() => setShowMergeDialog(true)}>
              {en.merge.action}
            </Button>
          )}

          {/* Admin soft-delete (E3-S5) */}
          {isAdmin === true && (
            <DeleteEditionControl
              editionId={edition.id}
              editionName={displayName}
              onDeleted={() => navigate('/catalog')}
            />
          )}
        </div>
      )}

      {/* Add another edition for this flavour (E11-S5); works online and offline. */}
      <Button
        variant="secondary"
        aria-label={en.createEdition.addEditionAria.replace('{name}', displayName)}
        onClick={() =>
          navigate(
            buildCreateNewEditionUrl({
              flavourId: edition.flavourId,
              brandName: edition.brandName ?? '',
              flavourName: edition.flavourName || edition.name,
              returnTo: `/editions/${encodeURIComponent(edition.id)}`,
            }),
          )
        }
      >
        {en.createEdition.addEditionButton}
      </Button>

      {/* Wish list toggle (E5-S3) */}
      <div className="flex flex-col gap-2">
        <Button
          variant={wished ? 'secondary' : 'primary'}
          onClick={handleWishToggle}
          disabled={wishSaving || wishLoadedFor !== edition.id}
          aria-pressed={wished}
          className="min-h-11"
        >
          {wished ? en.editionPage.wishlisted : en.editionPage.wishButton}
        </Button>
        {wishPending && (
          <p role="status" className="m-0 text-sm text-warning-text">
            {en.pending.itemWaiting}
          </p>
        )}
        {wishError && (
          <p role="alert" className="m-0 text-sm text-danger">
            {wishError}
          </p>
        )}
      </div>

      {/* Title photo or placeholder */}
      {edition.titlePhotoId && titlePhotoFailedId !== edition.id ? (
        <img
          src={photoUrl(edition.titlePhotoId)}
          alt={displayName}
          className="w-full rounded-lg"
          onError={() => setTitlePhotoFailedId(edition.id)}
        />
      ) : (
        <Card className="flex flex-col items-center justify-center gap-3 py-12 text-text-muted">
          <div role="img" aria-label={en.editionPage.placeholderAlt}>
            <CanOutline />
          </div>
          <p className="m-0 text-sm">
            {edition.titlePhotoId ? en.offline.photoUnavailable : en.editionPage.notDiscoveredYet}
          </p>
        </Card>
      )}

      {/* Discoverer */}
      {edition.discovererName ? (
        <p className="m-0 text-text-muted">
          {en.editionPage.discovererLabel.replace('{name}', edition.discovererName)}
        </p>
      ) : (
        <p className="m-0 text-text-muted">{en.editionPage.notDiscoveredYet}</p>
      )}

      {/* Points chip (E4-S3) */}
      {edition.points && <PointsChip points={edition.points} />}

      {/* Owners */}
      {(owners.length > 0 || ownerCount > 0) && (
        <Card className="flex flex-col gap-2">
          <h2 className="m-0 text-base font-bold">{en.editionPage.ownersHeading}</h2>
          {ownerCount === 1 && (
            <p className="m-0 text-sm text-text-muted">{en.editionPage.ownerCountOne}</p>
          )}
          {ownerCount > 1 && (
            <p className="m-0 text-sm text-text-muted">
              {en.editionPage.ownerCountOther.replace('{count}', String(ownerCount))}
            </p>
          )}
          {ownerCount === 0 && (
            <p className="m-0 text-sm text-text-muted">{en.editionPage.ownerCountZero}</p>
          )}
          {owners.length > 0 ? (
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {owners.map((owner) => (
                <li key={owner.userId} className="flex items-center gap-2">
                  <span>{owner.displayName}</span>
                  {owner.isDiscoverer && (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
                      {en.editionPage.discovererBadge}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            ownerCount > 0 && (
              <p className="m-0 text-sm text-text-muted">{en.offline.ownerNamesNeedNetwork}</p>
            )
          )}
        </Card>
      )}

      {/* Places visited */}
      {places.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="m-0 text-base font-bold">{en.editionPage.placesHeading}</h2>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {places.map((place, idx) => (
              <li key={`${place.userId}-${idx}`} className="text-sm">
                <span className="font-bold">{place.displayName}</span>
                {place.placeText && (
                  <>
                    {' '}
                    — <span>{place.placeText}</span>
                  </>
                )}
                {place.placeCountry && (
                  <span className="text-text-muted"> ({countryName(place.placeCountry)})</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* I have it section */}
      {myFind ? (
        <Card className="flex flex-col gap-2">
          <h2 className="m-0 text-base font-bold">{en.editionPage.iHaveItHeading}</h2>
          <p className="m-0 text-sm">
            {en.editionPage.foundOnLabel.replace('{date}', formatDate(myFind.effectiveFoundAt))}
          </p>
          {(() => {
            const placeDisplay = [
              myFind.placeText,
              myFind.placeCountry ? `(${countryName(myFind.placeCountry)})` : null,
            ]
              .filter(Boolean)
              .join(' ')
            return placeDisplay ? (
              <p className="m-0 text-sm text-text-muted">
                {en.editionPage.placeLabel.replace('{place}', placeDisplay)}
              </p>
            ) : null
          })()}
          {myFind.discoveryBonus > 0 && (
            <div className="inline-block self-start rounded-full bg-accent px-2 py-1 text-xs font-bold text-[#141C30]">
              {en.editionPage.discoveryBonusBadge.replace(
                '{points}',
                String(myFind.discoveryBonus),
              )}
            </div>
          )}
          {myFind.isDiscoverer && (
            <p className="m-0 text-sm font-bold text-accent-text">
              {en.editionPage.youDiscoveredThis}
            </p>
          )}
          {(edition.myFindPending ?? false) && (
            <p role="status" className="m-0 text-sm text-warning-text">
              {en.pending.itemWaiting}
            </p>
          )}
        </Card>
      ) : (
        !showFindForm && (
          <Button onClick={() => setShowFindForm(true)}>{en.editionPage.addButtonText}</Button>
        )
      )}

      {/* Find form (inline below when shown). Stays visible after a find was
          queued offline so the "Saved offline..." card is not hidden by the
          reload that adds the pending find to the local data (E2-S7). */}
      {showFindForm && (!myFind || findQueued) && (
        <Card className="flex flex-col gap-4">
          <FindForm
            editionId={edition.id}
            onCreated={handleFindCreated}
            onCancel={() => {
              setShowFindForm(false)
              setFindQueued(false)
            }}
            editionName={displayName}
            onQueued={() => {
              setFindQueued(true)
              setReloadKey((k) => k + 1)
            }}
          />
        </Card>
      )}

      {/* Opt-in Open Food Facts offer after a saved find (E10-S1). */}
      {showOffOffer && online && !editionId.startsWith('local-') && !showFindForm && (
        <Button variant="secondary" onClick={() => setShowOffDialog(true)}>
          {en.offContribution.offerButton}
        </Button>
      )}
      {showOffDialog && (
        <OffContributionDialog
          editionId={edition.id}
          // Only the caller's own photo (their find) is offered; the edition
          // title photo may belong to another member and is never offered.
          photos={myFind?.photoId ? [{ id: myFind.photoId }] : []}
          onClose={() => {
            // Keep the offer visible so the user can retry later.
            setShowOffDialog(false)
          }}
        />
      )}

      {/* Revision history (E3-S2): needs network; show notice offline. */}
      {online ? (
        <RevisionHistory entityType="EDITION" entityId={edition.id} refreshKey={reloadKey} />
      ) : (
        <p role="status" className="m-0 text-sm text-text-muted">
          {en.offline.revisionsOffline}
        </p>
      )}

      {/* Merge history with undo (E3-S4): needs network; show notice offline. */}
      {online ? (
        <MergeHistory
          editionId={edition.id}
          refreshKey={reloadKey}
          onUndone={retry}
          flavourName={edition.flavourName}
        />
      ) : (
        <p role="status" className="m-0 text-sm text-text-muted">
          {en.offline.mergeHistoryOffline}
        </p>
      )}

      {/* Merge dialog (E3-S3) */}
      {showMergeDialog && (
        <MergeDialog
          edition={edition}
          onClose={() => setShowMergeDialog(false)}
          onMerged={(canonicalId: string) => {
            setShowMergeDialog(false)
            navigate(`/editions/${encodeURIComponent(canonicalId)}`)
          }}
        />
      )}
    </div>
  )
}
