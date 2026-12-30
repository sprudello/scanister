import { useEffect, useState } from 'react'
import { getBrand, updateBrandName } from '../api/catalog'
import type { BrandDetail } from '../api/catalog'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { en } from '../i18n/en'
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
  const [brand, setBrand] = useState<BrandDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getBrand(brandId)
      .then((data) => {
        if (!cancelled) setBrand(data)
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
  }, [brandId, reloadKey])

  const handleOpenFlavour = (flavourId: string) => {
    navigate(`/catalog/flavours/${encodeURIComponent(flavourId)}`)
  }

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.catalogBrowse.loadingBrand} />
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
        <NameEditor
          currentName={brand.name}
          inputId="edit-brand-name"
          onSave={async (name: string) => {
            await updateBrandName(brandId, name)
          }}
          onSaved={retry}
        />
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

      {/* Revision history (E3-S2) */}
      <RevisionHistory entityType="BRAND" entityId={brandId} refreshKey={reloadKey} />
    </div>
  )
}
