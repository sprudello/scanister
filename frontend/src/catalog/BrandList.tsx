import { useEffect, useState } from 'react'
import { listBrands } from '../api/catalog'
import type { BrandWithCounts } from '../api/catalog'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { en } from '../i18n/en'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { isLocalCatalogueSynced, readLocalBrands } from '../offline/localCatalog'
import type { LocalBrandWithCounts } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'
import { brandProgressText, brandSummaryLine } from './catalogueCounts'

/**
 * Brand list for the catalogue tab (E1-S8). Loads all brands with counts,
 * shows a labelled flavour/edition summary and labelled edition progress
 * per brand (E12-S1), and navigates to the flavour list on tap.
 */
export default function BrandList() {
  const online = useOnlineStatus()
  const [brands, setBrands] = useState<BrandWithCounts[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** Set when offline with no local data and the catalogue was never synced. */
  const [offlineNotice, setOfflineNotice] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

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

    const loadLocal = async (): Promise<LocalBrandWithCounts[] | null> => {
      try {
        return await readLocalBrands()
      } catch {
        // A broken local store must not crash the screen; treat as no data.
        return null
      }
    }

    const showOfflineNotice = async () => {
      const synced = await isLocalCatalogueSynced().catch(() => false)
      if (cancelled) return
      setOfflineNotice(synced ? null : en.offline.catalogueNotSaved)
    }

    const run = async () => {
      // Clear any stale offline notice as soon as we know the outcome of this
      // run, so a reconnected device does not keep showing it while refetching.
      if (online) setOfflineNotice(null)

      if (!online) {
        // Offline: skip the API and read the local catalogue.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null && local.length > 0) {
          setBrands(local)
          setError(null)
          setOfflineNotice(null)
        } else {
          setBrands([])
          setError(null)
          await showOfflineNotice()
        }
        if (!cancelled) setLoading(false)
        return
      }

      try {
        const data = await listBrands()
        if (cancelled) return
        // Merge pending local-only brands (created offline, not yet synced).
        // Only rows explicitly marked pending are overlays; a cached row that
        // the server no longer returns was deleted or merged and must not
        // reappear as a ghost.
        const local = await loadLocal()
        if (cancelled) return
        const apiIds = new Set(data.map((b) => b.id))
        const pending = (local ?? []).filter((b) => b.pending === true && !apiIds.has(b.id))
        setBrands([...data, ...pending])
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
        // Network error while online: fall back to the local catalogue. An
        // empty synced catalogue is a real empty state, not an error.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null && (local.length > 0 || (await isLocalCatalogueSynced()))) {
          setBrands(local)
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
  }, [online, reloadKey])

  const handleOpenBrand = (brandId: string) => {
    navigate(`/catalog/brands/${encodeURIComponent(brandId)}`)
  }

  const retry = () => {
    setLoading(true)
    setError(null)
    setOfflineNotice(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.catalogBrowse.loadingBrands} />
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

  if (!brands || brands.length === 0) {
    return <p className="m-0 text-text-muted">{en.catalogBrowse.noBrands}</p>
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-lg font-bold text-text">{en.catalogBrowse.brandsTitle}</h2>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {brands.map((brand) => {
          const summary = brandSummaryLine(brand.flavourCount, brand.editionCount)
          const owned = brand.ownedEditionCount ?? 0
          const total = brand.editionCount
          const progress = total > 0 ? brandProgressText(owned, total) : null
          const percent =
            total > 0 ? Math.min(100, Math.max(0, Math.round((owned / total) * 100))) : 0
          return (
            <li key={brand.id}>
              <button
                type="button"
                onClick={() => handleOpenBrand(brand.id)}
                aria-label={`${en.catalogBrowse.openBrand} ${brand.name}, ${summary}${
                  progress ? `, ${progress}` : ''
                }`}
                className="flex min-h-11 w-full cursor-pointer flex-col items-start gap-1 rounded-lg bg-card p-4 text-left text-text hover:bg-text/5"
              >
                <span className="font-bold">{brand.name}</span>
                <span className="text-sm text-text-muted">{summary}</span>
                {total > 0 &&
                  progress &&
                  (owned >= total ? (
                    <span className="flex items-center gap-1 text-sm text-accent-text">
                      <span aria-hidden="true">✓</span>
                      {progress}
                    </span>
                  ) : (
                    <>
                      <span
                        data-testid="brand-progress-bar"
                        aria-hidden="true"
                        className="h-2 w-full overflow-hidden rounded-full bg-text/25"
                      >
                        <span
                          data-testid="brand-progress-fill"
                          className="block h-full rounded-full bg-accent"
                          style={{ width: `${percent}%` }}
                        />
                      </span>
                      <span className="text-sm text-text-muted">{progress}</span>
                    </>
                  ))}
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
