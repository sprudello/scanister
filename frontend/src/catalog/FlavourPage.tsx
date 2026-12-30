import { useEffect, useState } from 'react'
import { getFlavour, updateFlavourName } from '../api/catalog'
import type { FlavourDetail } from '../api/catalog'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { en } from '../i18n/en'
import EditionList from './EditionList'
import NameEditor from './NameEditor'
import RevisionHistory from './RevisionHistory'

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
  const [flavour, setFlavour] = useState<FlavourDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getFlavour(flavourId)
      .then((data) => {
        if (!cancelled) setFlavour(data)
      })
      .catch(() => {
        if (!cancelled) setError(en.catalogBrowse.loadFailed)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [flavourId, reloadKey])

  const handleOpenEdition = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}`)
  }

  const handleYours = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}?addFind=1`)
  }

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.catalogBrowse.loadingFlavour} />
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
        <NameEditor
          currentName={flavour.name}
          inputId="edit-flavour-name"
          onSave={async (name: string) => {
            await updateFlavourName(flavourId, name)
          }}
          onSaved={retry}
        />
      </header>

      <EditionList
        editions={flavour.editions}
        onSelect={handleOpenEdition}
        onYours={handleYours}
        emptyMessage={en.catalogBrowse.noEditions}
      />

      {/* Revision history (E3-S2) */}
      <RevisionHistory entityType="FLAVOUR" entityId={flavourId} refreshKey={reloadKey} />
    </div>
  )
}
