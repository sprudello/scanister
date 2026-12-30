import { useEffect, useState } from 'react'
import { listBrands } from '../api/catalog'
import type { BrandWithCounts } from '../api/catalog'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { en } from '../i18n/en'

/** Format "34 of 52" progress text (E1-S8). */
function formatProgress(owned: number, total: number): string {
  return en.catalogBrowse.progress
    .replace('{owned}', String(owned))
    .replace('{total}', String(total))
}

/**
 * Brand list for the catalogue tab (E1-S8). Loads all brands with counts,
 * shows progress "X of Y" owned editions per brand, and navigates to the
 * flavour list on tap.
 */
export default function BrandList() {
  const [brands, setBrands] = useState<BrandWithCounts[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    listBrands()
      .then((data) => {
        if (!cancelled) setBrands(data)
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
  }, [reloadKey])

  const handleOpenBrand = (brandId: string) => {
    navigate(`/catalog/brands/${encodeURIComponent(brandId)}`)
  }

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.catalogBrowse.loadingBrands} />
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
        {brands.map((brand) => (
          <li key={brand.id}>
            <button
              type="button"
              onClick={() => handleOpenBrand(brand.id)}
              aria-label={`${en.catalogBrowse.openBrand} ${brand.name}`}
              className="flex min-h-11 w-full cursor-pointer flex-col items-start gap-1 rounded-lg bg-card p-4 text-left text-text hover:bg-white/5"
            >
              <span className="font-bold">{brand.name}</span>
              <span className="text-sm text-text-muted">
                {formatProgress(brand.ownedEditionCount ?? 0, brand.editionCount)}
              </span>
              <span className="text-sm text-text-muted">
                {en.catalogBrowse.flavoursCount.replace('{count}', String(brand.flavourCount))}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
