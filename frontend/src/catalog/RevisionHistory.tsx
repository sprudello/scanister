import { useEffect, useState } from 'react'
import { getBrandRevisions, getFlavourRevisions, getEditionRevisions } from '../api/catalog'
import type { ContentRevision, RevisionEntityType } from '../api/catalog'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'

type Props = {
  entityType: RevisionEntityType
  entityId: string
  refreshKey?: number
}

type FetchResult = {
  key: string
  revisions?: ContentRevision[]
  error?: string
}

/**
 * Displays revision history for a brand, flavour, or edition (E3-S2).
 * Fetches and renders the list of content corrections with who/when/old→new.
 * Server returns newest first; we preserve that order. Mobile-first layout.
 */
export default function RevisionHistory({ entityType, entityId, refreshKey }: Props) {
  const [reloadKey, setReloadKey] = useState(0)
  const [result, setResult] = useState<FetchResult | null>(null)

  const requestKey = `${entityType}:${entityId}:${refreshKey ?? 0}:${reloadKey}`
  const loading = result === null || result.key !== requestKey

  useEffect(() => {
    let cancelled = false

    const fetchRevisions = async () => {
      try {
        let data: ContentRevision[]
        if (entityType === 'BRAND') {
          data = await getBrandRevisions(entityId)
        } else if (entityType === 'FLAVOUR') {
          data = await getFlavourRevisions(entityId)
        } else {
          data = await getEditionRevisions(entityId)
        }

        if (!cancelled) {
          setResult({ key: requestKey, revisions: data })
        }
      } catch {
        if (!cancelled) {
          setResult({ key: requestKey, error: en.corrections.historyLoadFailed })
        }
      }
    }

    fetchRevisions()

    return () => {
      cancelled = true
    }
  }, [requestKey, entityType, entityId])

  const retry = () => {
    setResult(null)
    setReloadKey((k) => k + 1)
  }

  return (
    <Card className="flex flex-col gap-2" data-testid="revision-history">
      <h3 className="m-0 text-base font-bold">{en.corrections.historyHeading}</h3>

      {loading && <LoadingState message={en.corrections.historyLoading} />}

      {!loading && result?.error && <ErrorState message={result.error} onRetry={retry} />}

      {!loading && !result?.error && (result?.revisions ?? []).length === 0 && (
        <p className="m-0 text-sm text-text-muted">{en.corrections.historyEmpty}</p>
      )}

      {!loading && !result?.error && (result?.revisions ?? []).length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {(result?.revisions ?? []).map((rev) => (
            <li
              key={rev.id}
              className="flex flex-col gap-1 border-b border-text/10 pb-2 last:border-b-0"
            >
              <div>
                <span className="text-sm font-bold">{rev.changedByName}</span>{' '}
                <span className="text-sm text-text-muted">{formatDate(rev.changedAt)}</span>
              </div>
              <div>
                <span className="text-sm text-text-muted">{en.corrections.historyFieldName}: </span>
                <span className="text-sm">{rev.oldValue}</span> <span aria-hidden="true">→</span>{' '}
                <span className="text-sm">{rev.newValue}</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
