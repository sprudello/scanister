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
import NameEditor from './NameEditor'
import RevisionHistory from './RevisionHistory'

/** Format "34 of 52" progress text (E1-S8). */
function formatProgress(owned: number, total: number): string {
  return en.catalogBrowse.progress
    .replace('{owned}', String(owned))
    .replace('{total}', String(total))
}

type Props = {
  brandId: string
}

/**
 * Flavour list for a brand (E1-S8). Loads the brand with its flavours, shows
 * progress "X of Y" owned editions per flavour and for the brand as a whole,
 * and navigates to the edition list on tap.
 */
export default function FlavourList({ brandId }: Props) {
  const online = useOnlineStatus()
  const [brand, setBrand] = useState<BrandDetail | null>(null)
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
          if (pending.length > 0) {
            setBrand({ ...data, flavours: [...data.flavours, ...pending] })
          } else {
            setBrand(data)
          }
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

  const totalEditions = brand.flavours.reduce((sum, f) => sum + f.editionCount, 0)
  const ownedEditions = brand.ownedEditionCount ?? 0

  return (
    <div className="flex flex-col gap-4">
      <header>
        <h2 className="m-0 text-xl font-bold text-text">{brand.name}</h2>
        <p className="mt-1 text-sm text-text-muted">
          {formatProgress(ownedEditions, totalEditions)}
        </p>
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
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {brand.flavours.map((flavour) => (
            <li key={flavour.id}>
              <button
                type="button"
                onClick={() => handleOpenFlavour(flavour.id)}
                aria-label={`${en.catalogBrowse.openFlavour} ${flavour.name}`}
                className="flex min-h-11 w-full cursor-pointer flex-col items-start gap-1 rounded-lg bg-card p-4 text-left text-text hover:bg-white/5"
              >
                <span className="font-bold">{flavour.name}</span>
                <span className="text-sm text-text-muted">
                  {formatProgress(flavour.ownedEditionCount ?? 0, flavour.editionCount)}
                </span>
              </button>
            </li>
          ))}
        </ul>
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
