import { useEffect, useState } from 'react'
import { getFlavour, updateFlavourName } from '../api/catalog'
import type { FlavourDetail } from '../api/catalog'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { en } from '../i18n/en'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { isLocalCatalogueSynced, readLocalFlavour } from '../offline/localCatalog'
import type { LocalFlavourDetail } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'
import EditionList from './EditionList'
import NameEditor from './NameEditor'
import RevisionHistory from './RevisionHistory'
import { buildCreateNewEditionUrl } from './createEditionLinks'

/** Format "34 of 52" progress text (E1-S8). */
function formatProgress(owned: number, total: number): string {
  return en.catalogBrowse.progress
    .replace('{owned}', String(owned))
    .replace('{total}', String(total))
}

type Props = {
  flavourId: string
}

/**
 * Flavour detail page (E1-S8). Shows brand/flavour name and progress, then
 * the list of known editions. Tapping an edition navigates to /editions/{id};
 * tapping "Yours" navigates to /editions/{id}?addFind=1.
 */
export default function FlavourPage({ flavourId }: Props) {
  const online = useOnlineStatus()
  const [flavour, setFlavour] = useState<FlavourDetail | null>(null)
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

    const loadLocal = async (): Promise<LocalFlavourDetail | null> => {
      try {
        return await readLocalFlavour(flavourId)
      } catch {
        // A broken local store must not crash the screen; treat as no data.
        return null
      }
    }

    const showOfflineNotice = async () => {
      const synced = await isLocalCatalogueSynced().catch(() => false)
      if (cancelled) return
      if (synced) {
        // Catalogue is synced but this flavour is missing: generic error screen.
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
          setFlavour(local)
          setError(null)
          setOfflineNotice(null)
        } else {
          setFlavour(null)
          setError(null)
          await showOfflineNotice()
        }
        if (!cancelled) setLoading(false)
        return
      }

      try {
        const data = await getFlavour(flavourId)
        if (cancelled) return
        // Merge pending local-only editions (created offline, not yet synced).
        // Only rows explicitly marked pending are overlays; a cached row that
        // the server no longer returns was deleted or merged and must not
        // reappear as a ghost.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null) {
          const apiIds = new Set(data.editions.map((e) => e.id))
          const pending = local.editions.filter((e) => e.pending === true && !apiIds.has(e.id))
          if (pending.length > 0) {
            setFlavour({ ...data, editions: [...data.editions, ...pending] })
          } else {
            setFlavour(data)
          }
        } else {
          setFlavour(data)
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
        // Network error while online: fall back to the local flavour. A missing
        // local entity has no empty-state representation, so it stays an error.
        const local = await loadLocal()
        if (cancelled) return
        if (local !== null) {
          setFlavour(local)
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
  }, [flavourId, online, reloadKey])

  const handleOpenEdition = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}`)
  }

  const handleYours = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}?addFind=1`)
  }

  /** Open the create flow prefilled for this flavour (E11-S5). Works offline. */
  const handleAddEdition = () => {
    if (!flavour) return
    navigate(
      buildCreateNewEditionUrl({
        flavourId: flavour.id,
        brandName: flavour.brandName ?? '',
        flavourName: flavour.name,
        returnTo: `/catalog/flavours/${encodeURIComponent(flavour.id)}`,
      }),
    )
  }

  const retry = () => {
    setLoading(true)
    setError(null)
    setOfflineNotice(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.catalogBrowse.loadingFlavour} />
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

  if (!flavour) {
    return null
  }

  const totalEditions = flavour.editions.length
  const ownedEditions = flavour.ownedEditionCount ?? 0

  return (
    <div className="flex flex-col gap-4">
      <header>
        <p className="m-0 text-sm text-text-muted">{flavour.brandName}</p>
        <h2 className="m-0 text-xl font-bold text-text">{flavour.name}</h2>
        <p className="mt-1 text-sm text-text-muted">
          {formatProgress(ownedEditions, totalEditions)}
        </p>
        {online ? (
          <NameEditor
            currentName={flavour.name}
            inputId="edit-flavour-name"
            onSave={async (name: string) => {
              await updateFlavourName(flavourId, name)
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

      <Button
        onClick={handleAddEdition}
        aria-label={en.createEdition.addEditionAria.replace('{name}', flavour.name)}
        className="w-full"
      >
        {en.createEdition.addEditionButton}
      </Button>

      <EditionList
        editions={flavour.editions}
        flavourName={flavour.name}
        onSelect={handleOpenEdition}
        onYours={handleYours}
        emptyMessage={en.catalogBrowse.noEditions}
      />

      {/* Revision history (E3-S2); needs the network, so hide it offline. */}
      {online && (
        <RevisionHistory entityType="FLAVOUR" entityId={flavourId} refreshKey={reloadKey} />
      )}
      {!online && (
        <p role="status" className="m-0 text-sm text-text-muted">
          {en.offline.revisionsOffline}
        </p>
      )}
    </div>
  )
}
