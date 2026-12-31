import { useEffect, useState } from 'react'
import { getUserCollection } from '../api/collection'
import type { MemberCollection as MemberCollectionData } from '../api/collection'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import CollectionItemCard from './CollectionItemCard'
import CompareCollections from './CompareCollections'

const PAGE_SIZE = 20

/** Map error to a friendly message, preserving ApiError messages. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.memberCollection.errors.loadFailed
  }
  return en.memberCollection.errors.loadFailed
}

/**
 * Another member's collection (E5-S4): heading, grid of collection cards
 * with pagination, and an entry to compare with the current user's own
 * collection. Former members show only a note.
 */
export default function MemberCollection({
  userId,
  currentUserId,
}: {
  userId: string
  currentUserId?: string
}) {
  const [data, setData] = useState<MemberCollectionData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)
  const [reloadKey, setReloadKey] = useState(0)
  const [view, setView] = useState<'collection' | 'compare'>('collection')

  useEffect(() => {
    let cancelled = false

    const run = async () => {
      setLoading(true)
      setError(null)
      setVisibleCount(PAGE_SIZE)
      setView('collection')
      try {
        const result = await getUserCollection(userId)
        if (cancelled) return
        setData(result)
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
  }, [userId, reloadKey])

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.memberCollection.loading} />
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  if (!data) {
    return <ErrorState message={en.memberCollection.errors.loadFailed} onRetry={retry} />
  }

  const heading = data.user.formerMember
    ? en.memberCollection.formerMember
    : en.memberCollection.titleNamed.replace('{name}', () => data.user.displayName)

  if (data.user.formerMember) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="m-0 text-xl font-bold">{heading}</h2>
        <p className="m-0 text-text-muted">{en.memberCollection.formerMemberNote}</p>
      </div>
    )
  }

  if (view === 'compare') {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="m-0 text-xl font-bold">{heading}</h2>
        <CompareCollections theirs={data.items} onBack={() => setView('collection')} />
      </div>
    )
  }

  const showCompare = currentUserId !== userId
  const visibleItems = data.items.slice(0, visibleCount)
  const hasMore = visibleCount < data.items.length

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">{heading}</h2>
      {showCompare && (
        <Button variant="secondary" onClick={() => setView('compare')}>
          {en.memberCollection.compareButton}
        </Button>
      )}
      {data.items.length === 0 ? (
        <p className="m-0 text-text-muted">{en.memberCollection.empty}</p>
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
