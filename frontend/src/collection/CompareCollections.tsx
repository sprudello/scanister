import { useEffect, useState } from 'react'
import { getMyCollection } from '../api/collection'
import type { CollectionItem } from '../api/collection'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import CollectionItemCard from './CollectionItemCard'
import { compareCollections } from './compareCollections'

const PAGE_SIZE = 20

type TabKey = 'both' | 'onlyMe' | 'onlyThem'

/** Map error to a friendly message, preserving ApiError messages. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.memberCollection.errors.myLoadFailed
  }
  return en.memberCollection.errors.myLoadFailed
}

/**
 * Compare the current user's collection with another member's (E5-S4):
 * summary counts and filter tabs for editions in both, only mine, or
 * only theirs.
 */
export default function CompareCollections({
  theirs,
  onBack,
}: {
  theirs: CollectionItem[]
  onBack: () => void
}) {
  const [mine, setMine] = useState<CollectionItem[] | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [active, setActive] = useState<TabKey>('both')
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  useEffect(() => {
    let cancelled = false

    const run = async () => {
      setLoading(true)
      setError(null)
      setVisibleCount(PAGE_SIZE)
      try {
        const result = await getMyCollection()
        if (cancelled) return
        setMine(result)
        setError(null)
      } catch (err: unknown) {
        if (cancelled) return
        setError(errorMessageFor(err))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    void run()

    return () => {
      cancelled = true
    }
  }, [reloadKey])

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  const selectTab = (key: TabKey) => {
    setActive(key)
    setVisibleCount(PAGE_SIZE)
  }

  const header = (
    <>
      <h2 className="m-0 text-xl font-bold">{en.memberCollection.compareTitle}</h2>
      <Button variant="secondary" onClick={onBack}>
        {en.memberCollection.compareBack}
      </Button>
    </>
  )

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <LoadingState message={en.memberCollection.loading} />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <ErrorState message={error} onRetry={retry} />
      </div>
    )
  }

  if (!mine) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <ErrorState message={en.memberCollection.errors.myLoadFailed} onRetry={retry} />
      </div>
    )
  }

  const comparison = compareCollections(mine, theirs)
  const summary = en.memberCollection.summaryCounts
    .replace('{both}', String(comparison.counts.both))
    .replace('{onlyMe}', String(comparison.counts.onlyMe))
    .replace('{onlyThem}', String(comparison.counts.onlyThem))

  type Tab = {
    key: TabKey
    label: string
    count: number
    items: CollectionItem[]
    emptyText: string
  }
  const tabs: Tab[] = [
    {
      key: 'both',
      label: en.memberCollection.both,
      count: comparison.counts.both,
      items: comparison.both,
      emptyText: en.memberCollection.bothEmpty,
    },
    {
      key: 'onlyMe',
      label: en.memberCollection.onlyMe,
      count: comparison.counts.onlyMe,
      items: comparison.onlyMe,
      emptyText: en.memberCollection.onlyMeEmpty,
    },
    {
      key: 'onlyThem',
      label: en.memberCollection.onlyThem,
      count: comparison.counts.onlyThem,
      items: comparison.onlyThem,
      emptyText: en.memberCollection.onlyThemEmpty,
    },
  ]

  const activeTab = tabs.find((tab) => tab.key === active) ?? tabs[0]
  const visibleItems = activeTab.items.slice(0, visibleCount)
  const hasMore = visibleCount < activeTab.items.length

  return (
    <div className="flex flex-col gap-4">
      {header}
      <p className="m-0 text-text-muted">{summary}</p>
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => (
          <Button
            key={tab.key}
            variant="secondary"
            aria-pressed={active === tab.key}
            onClick={() => selectTab(tab.key)}
          >
            {en.memberCollection.countLabel
              .replace('{label}', tab.label)
              .replace('{count}', String(tab.count))}
          </Button>
        ))}
      </div>
      {activeTab.items.length === 0 ? (
        <p className="m-0 text-text-muted">{activeTab.emptyText}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3">
            {visibleItems.map((item) => (
              <CollectionItemCard key={item.findId} item={item} />
            ))}
          </div>
          {hasMore && (
            <Button variant="secondary" onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}>
              {en.collection.loadMore}
            </Button>
          )}
        </>
      )}
    </div>
  )
}
