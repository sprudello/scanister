import { useEffect, useMemo, useState } from 'react'
import { getCatalogueStore } from '../offline/CatalogueStore'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import type { StoredEdition, StoredFind, StoredUser } from '../offline/schema'
import { searchEditions } from './SearchEngine'
import type { SearchEdition, SearchFilters, SearchResult } from './SearchEngine'
import { navigate } from '../app/router'
import { photoUrl } from '../api/photos'
import FilterChips from './FilterChips'
import SortControl from './SortControl'
import type { SearchSortChoice } from './SortControl'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import { en } from '../i18n/en'
import { MAX_QUERY_LENGTH } from './normalization'
import { editionDisplayName } from '../catalog/editionDisplay'

export const SEARCH_DEBOUNCE_MS = 200

/** Can outline SVG for placeholder when no photo or image load fails. */
function CanOutline() {
  return (
    <svg
      aria-hidden="true"
      width="36"
      height="36"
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

/** Map stored editions to search editions with ownership and discovery info. */
function mapStoredEditions(
  editions: StoredEdition[],
  collection: StoredFind[],
  users: StoredUser[],
  metaUserId: string | null,
): { catalogue: SearchEdition[]; currentUserId: string | null; activeMembers: number } {
  const ownedSet = new Set(collection.map((f) => f.editionId))
  const findByEdition = new Map<string, StoredFind>()
  for (const find of collection) {
    if (!findByEdition.has(find.editionId)) {
      findByEdition.set(find.editionId, find)
    }
  }

  const activeMembers = users.filter((u) => u.active === true).length
  const currentUserId = metaUserId

  const catalogue: SearchEdition[] = editions.map((edition) => {
    const find = findByEdition.get(edition.id)
    // Earliest place foundAt (lexicographic ISO sort, filter non-empty).
    const earliestPlaceFoundAt =
      edition.places
        ?.map((p) => p.foundAt)
        .filter((t) => t !== '')
        .sort()
        .at(0) ?? null

    // Earliest known date across the find's effective time and place foundAt.
    const knownDates = [find?.effectiveFoundAt, earliestPlaceFoundAt]
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .sort()
    const discoveredAt = knownDates[0] ?? null

    return {
      id: edition.id,
      // Discreet Standard display (E11-S3): a STANDARD edition is searched and
      // displayed with its flavour name; SPECIAL (and legacy rows without an
      // editionType) keep their own name. The raw 'Standard' name never reaches
      // the list or the sort tie-breaks.
      name: editionDisplayName(
        {
          name: edition.name,
          editionType: edition.editionType,
          flavourName: edition.flavourName,
        },
        edition.flavourName,
      ),
      brandName: edition.brandName,
      flavourName: edition.flavourName,
      flavourId: edition.flavourId,
      eans: edition.eans,
      places: (edition.places ?? []).map((p) => ({
        placeText: p.placeText,
        placeCountry: p.placeCountry,
      })),
      ownerCount: edition.ownerCount,
      discovererId: edition.discovererId,
      owned: ownedSet.has(edition.id),
      createdAt: edition.createdAt,
      discoveredAt,
      titlePhotoId: edition.titlePhotoId,
    }
  })

  return { catalogue, currentUserId, activeMembers }
}

type Props = {
  offline?: boolean
}

/**
 * Search screen (E5-S2): offline-first search over the saved catalogue with
 * debounced query input, multi-select filter chips, sort control, and results list.
 */
export default function SearchScreen({ offline = false }: Props) {
  const [browserOffline, setBrowserOffline] = useState(
    typeof navigator !== 'undefined' && navigator.onLine === false,
  )

  useEffect(() => {
    const handleOffline = () => setBrowserOffline(true)
    const handleOnline = () => setBrowserOffline(false)

    window.addEventListener('offline', handleOffline)
    window.addEventListener('online', handleOnline)

    return () => {
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener('online', handleOnline)
    }
  }, [])

  const isOffline = offline || browserOffline

  const [catalogue, setCatalogue] = useState<SearchEdition[] | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  const [activeMembers, setActiveMembers] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [failedImageIds, setFailedImageIds] = useState<Set<string>>(new Set())

  useEffect(() => {
    const handleUpdated = () => setReloadKey((k) => k + 1)
    window.addEventListener(CATALOGUE_UPDATED_EVENT, handleUpdated)
    return () => {
      window.removeEventListener(CATALOGUE_UPDATED_EVENT, handleUpdated)
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    getCatalogueStore()
      .then(async (store) => {
        const [editions, collection, users, meta] = await Promise.all([
          store.listEditions(),
          store.listCollection(),
          store.listUsers(),
          store.getMeta(),
        ])

        if (cancelled) return

        const mapped = mapStoredEditions(editions, collection, users, meta.userId)
        setCatalogue(mapped.catalogue)
        setCurrentUserId(mapped.currentUserId)
        setActiveMembers(mapped.activeMembers)
        setError(null)
        setFailedImageIds(new Set())
      })
      .catch(() => {
        if (!cancelled) {
          setError(en.search.loadFailed)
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

  const [query, setQuery] = useState('')
  const [debouncedQuery, setDebouncedQuery] = useState('')

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [query])

  const [filters, setFilters] = useState<SearchFilters>({})
  const [sortChoice, setSortChoice] = useState<SearchSortChoice>('best')

  const results: SearchResult[] = useMemo(() => {
    if (!catalogue) return []
    return searchEditions(catalogue, {
      query: debouncedQuery,
      filters,
      sort: sortChoice === 'best' ? undefined : sortChoice,
      currentUserId,
      activeMembers,
    })
  }, [catalogue, debouncedQuery, filters, sortChoice, currentUserId, activeMembers])

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  return (
    <div className="flex flex-col gap-4" data-testid="search-screen">
      <h1 className="m-0 text-xl font-bold">{en.search.title}</h1>

      {isOffline && (
        <p
          role="status"
          className="m-0 rounded-lg border border-yellow-500/30 bg-yellow-500/10 p-3 text-sm text-warning-text"
        >
          {en.search.offline}
        </p>
      )}

      {loading && <LoadingState message={en.search.loading} />}

      {error && <ErrorState message={error} onRetry={retry} />}

      {!loading && !error && (
        <>
          <div>
            <label htmlFor="search-query" className="mb-1 block text-sm font-bold text-text">
              {en.search.inputLabel}
            </label>
            <input
              id="search-query"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={en.search.placeholder}
              maxLength={MAX_QUERY_LENGTH}
              autoComplete="off"
              className="min-h-11 w-full rounded-lg border border-text/25 bg-card px-4 py-3 text-base text-text placeholder:text-text-muted"
            />
          </div>

          <FilterChips filters={filters} onChange={setFilters} />

          <SortControl value={sortChoice} onChange={setSortChoice} />

          {results.length === 0 ? (
            <p className="m-0 text-text-muted">
              {catalogue && catalogue.length === 0 ? en.search.emptyCatalogue : en.search.noResults}
            </p>
          ) : (
            <ul
              aria-label={en.search.resultsLabel}
              className="m-0 flex list-none flex-col gap-3 p-0"
            >
              {results.map((result) => {
                const edition = result.edition
                const hasImage = edition.titlePhotoId && !failedImageIds.has(edition.id)

                return (
                  <li key={edition.id}>
                    <button
                      type="button"
                      onClick={() => navigate(`/editions/${encodeURIComponent(edition.id)}`)}
                      data-testid={`search-result-${edition.id}`}
                      className="flex min-h-11 w-full items-center gap-3 rounded-lg bg-card p-3 text-left text-text hover:bg-text/5"
                    >
                      <span className="sr-only">{en.search.openEdition}</span>{' '}
                      {hasImage ? (
                        <img
                          src={photoUrl(edition.titlePhotoId!, true)}
                          alt=""
                          aria-hidden="true"
                          loading="lazy"
                          onError={() => setFailedImageIds((prev) => new Set(prev).add(edition.id))}
                          className="h-16 w-16 shrink-0 rounded-lg object-cover"
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          data-testid={`search-placeholder-${edition.id}`}
                          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg bg-canvas text-text-muted"
                        >
                          <CanOutline />
                        </div>
                      )}
                      <div className="flex flex-col gap-1">
                        <p className="m-0 truncate text-xs text-text-muted">
                          {edition.brandName} · {edition.flavourName}
                        </p>
                        <p className="m-0 font-bold">{edition.name}</p>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            data-testid={`search-rarity-${edition.id}`}
                            className={
                              result.rarity > 0
                                ? 'text-xs font-bold text-accent-text'
                                : 'text-xs text-text-muted'
                            }
                          >
                            {result.rarity > 0
                              ? en.search.rarityHint.replace('{rarity}', String(result.rarity))
                              : en.search.noOwners}
                          </span>
                          {result.owned && (
                            <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
                              {en.search.ownedBadge}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
