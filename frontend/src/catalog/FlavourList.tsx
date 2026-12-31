import { useEffect, useState } from 'react'
import { getBrand, updateBrandName } from '../api/catalog'
import type { BrandDetail } from '../api/catalog'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { en } from '../i18n/en'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { isLocalCatalogueSynced, readLocalBrand } from '../offline/localCatalog'
import type { LocalBrandDetail } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'
import EditionList from './EditionList'
import NameEditor from './NameEditor'
import RevisionHistory from './RevisionHistory'
import { brandProgressText, brandSummaryLine, editionProgressShort } from './catalogueCounts'

/** Effective edition total: merged `editions` when present, else the count. */
function effectiveEditionTotal(flavour: { editions?: unknown[]; editionCount: number }): number {
  return flavour.editions ? flavour.editions.length : flavour.editionCount
}

type Props = {
  brandId: string
}

/**
 * Brand page (E1-S8, E12-S1). Loads the brand with its flavours, shows a
 * labelled summary and edition progress for the brand as a whole, then each
 * flavour as a section heading with its editions below it.
 */
export default function FlavourList({ brandId }: Props) {
  const online = useOnlineStatus()
  const [brand, setBrand] = useState<BrandDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** Set when offline with no local data and the catalogue was never synced. */
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [infoOpen, setInfoOpen] = useState(false)

  // Silent refresh on sync/outbox changes (E2-S7): bump reloadKey without
  // flipping loading so the current data stays visible during the refetch.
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

    const loadLocal = async (): Promise<LocalBrandDetail | null> => {
      try {
        return await readLocalBrand(brandId)
      } catch {
        // A broken local store must not crash the screen; treat as no data.
        return null
      }
    }

    const showOfflineNotice = async () => {
      const synced = await isLocalCatalogueSynced().catch(() => false)
      if (cancelled) return
      if (synced) {
        // Catalogue is synced but this brand is missing: generic error screen.
        setError(en.catalogBrowse.loadFailed)
        setOfflineNotice(null)
      } else {
        setOfflineNotice(en.offline.catalogueNotSaved)
        setError(null)
      }
    }

    const run = async () => {
      // Clear any stale offline notice as soon as we know the outcome of this
      // run, so a reconnected device does not keep showing it while refetching.
      if (online) setOfflineNotice(null)

      if (!online) {
        // Offline: skip the API and read the local catalogue.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null) {
          setBrand(local)
          setError(null)
          setOfflineNotice(null)
        } else {
          setBrand(null)
          setError(null)
          await showOfflineNotice()
        }
        if (!cancelled) setLoading(false)
        return
      }

      try {
        const data = await getBrand(brandId)
        if (cancelled) return
        // Merge pending local-only flavours (created offline, not yet synced).
        // Only rows explicitly marked pending are overlays; a cached row that
        // the server no longer returns was deleted or merged and must not
        // reappear as a ghost.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null) {
          const apiIds = new Set(data.flavours.map((f) => f.id))
          const pending = local.flavours.filter((f) => f.pending === true && !apiIds.has(f.id))
          // Merge pending local-only editions into matching API flavours.
          // Only rows explicitly marked pending are overlays; a cached row
          // that the server no longer returns must not reappear as a ghost.
          let addedPendingOwned = 0
          const mergedFlavours = data.flavours.map((apiFlavour) => {
            const localFlavour = local.flavours.find((f) => f.id === apiFlavour.id)
            if (!localFlavour?.editions) return apiFlavour
            const apiEditionIds = new Set((apiFlavour.editions ?? []).map((e) => e.id))
            const pendingEditions = localFlavour.editions.filter(
              (e) => e.pending === true && !apiEditionIds.has(e.id),
            )
            if (pendingEditions.length === 0) return apiFlavour
            const pendingOwned = pendingEditions.filter((e) => e.owned === true).length
            addedPendingOwned += pendingOwned
            return {
              ...apiFlavour,
              editions: [...(apiFlavour.editions ?? []), ...pendingEditions],
              ownedEditionCount: (apiFlavour.ownedEditionCount ?? 0) + pendingOwned,
            }
          })
          addedPendingOwned += pending.reduce((sum, f) => sum + (f.ownedEditionCount ?? 0), 0)
          setBrand({
            ...data,
            flavours: [...mergedFlavours, ...pending],
            ownedEditionCount: (data.ownedEditionCount ?? 0) + addedPendingOwned,
          })
        } else {
          setBrand(data)
        }
        setError(null)
        setOfflineNotice(null)
      } catch (err: unknown) {
        if (!isNetworkError(err)) {
          // HTTP/API error while online: show the normal error screen; the
          // local catalogue is not a valid fallback for server responses.
          if (cancelled) return
          setError(en.catalogBrowse.loadFailed)
          return
        }
        // Network error while online: fall back to the local brand. A missing
        // local entity has no empty-state representation, so it stays an error.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null) {
          setBrand(local)
          setError(null)
          setOfflineNotice(null)
        } else {
          setError(en.catalogBrowse.loadFailed)
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [brandId, online, reloadKey])

  const handleOpenFlavour = (flavourId: string) => {
    navigate(`/catalog/flavours/${encodeURIComponent(flavourId)}`)
  }

  const handleOpenEdition = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}`)
  }

  const handleYours = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}?addFind=1`)
  }

  const retry = () => {
    setLoading(true)
    setError(null)
    setOfflineNotice(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.catalogBrowse.loadingBrand} />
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

  if (!brand) {
    return null
  }

  const totalEditions = brand.flavours.reduce((sum, f) => sum + effectiveEditionTotal(f), 0)
  const ownedEditions = brand.ownedEditionCount ?? 0
  const progressPercent =
    totalEditions > 0
      ? Math.min(100, Math.max(0, Math.round((ownedEditions / totalEditions) * 100)))
      : 0

  return (
    <div className="flex flex-col gap-4">
      <header>
        <div className="flex items-start gap-2">
          <h2 className="m-0 flex-1 text-xl font-bold text-text">{brand.name}</h2>
          <button
            type="button"
            onClick={() => setInfoOpen((open) => !open)}
            aria-label={en.catalogBrowse.infoButtonLabel}
            aria-expanded={infoOpen}
            aria-controls="catalogue-info-explanation"
            className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-text/25 bg-card text-accent-text"
          >
            <span aria-hidden="true">ⓘ</span>
          </button>
        </div>
        <p className="mt-1 text-sm text-text-muted">
          {brandSummaryLine(brand.flavours.length, totalEditions)}
        </p>
        {totalEditions > 0 &&
          (ownedEditions >= totalEditions ? (
            <p className="mt-1 flex items-center gap-1 text-sm text-accent-text">
              <span aria-hidden="true">✓</span>
              {brandProgressText(ownedEditions, totalEditions)}
            </p>
          ) : (
            <>
              <span
                data-testid="brand-page-progress-bar"
                aria-hidden="true"
                className="mt-2 block h-2 w-full overflow-hidden rounded-full bg-text/25"
              >
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${progressPercent}%` }}
                />
              </span>
              <p className="mt-1 text-sm text-text-muted">
                {brandProgressText(ownedEditions, totalEditions)}
              </p>
            </>
          ))}
        {infoOpen && (
          <p id="catalogue-info-explanation" className="mt-2 text-sm text-text-muted">
            {en.catalogBrowse.infoExplanation}
          </p>
        )}
        {online ? (
          <NameEditor
            currentName={brand.name}
            inputId="edit-brand-name"
            onSave={async (name: string) => {
              await updateBrandName(brandId, name)
            }}
            onSaved={retry}
          />
        ) : (
          // Offline: editing needs the network; say so before any input.
          <p role="status" className="m-0 text-sm text-text-muted">
            {en.offline.needsNetworkForEdits}
          </p>
        )}
      </header>

      {brand.flavours.length === 0 ? (
        <p className="m-0 text-text-muted">{en.catalogBrowse.noFlavours}</p>
      ) : (
        <div className="flex flex-col gap-6">
          {brand.flavours.map((flavour) => {
            const editions = flavour.editions ?? []
            const total = effectiveEditionTotal(flavour)
            const owned = flavour.ownedEditionCount ?? 0
            const headingText = `${flavour.name} · ${editionProgressShort(owned, total)}`
            return (
              <section key={flavour.id} className="flex flex-col gap-3">
                <h3 className="m-0">
                  <button
                    type="button"
                    onClick={() => handleOpenFlavour(flavour.id)}
                    aria-label={`${en.catalogBrowse.openFlavour} ${flavour.name}, ${headingText}`}
                    className="flex min-h-11 w-full cursor-pointer items-center rounded-lg bg-card p-4 text-left font-bold text-text hover:bg-text/5"
                  >
                    {headingText}
                  </button>
                </h3>
                <EditionList
                  editions={editions}
                  flavourName={flavour.name}
                  onSelect={handleOpenEdition}
                  onYours={handleYours}
                  emptyMessage={en.catalogBrowse.noEditions}
                />
              </section>
            )
          })}
        </div>
      )}

      {/* Revision history (E3-S2); needs the network, so hide it offline. */}
      {online && <RevisionHistory entityType="BRAND" entityId={brandId} refreshKey={reloadKey} />}
      {!online && (
        <p role="status" className="m-0 text-sm text-text-muted">
          {en.offline.revisionsOffline}
        </p>
      )}
    </div>
  )
}
