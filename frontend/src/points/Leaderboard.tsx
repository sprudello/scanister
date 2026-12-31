import { useEffect, useState } from 'react'
import { getRanking } from '../api/points'
import type { RankingEntry } from '../api/points'
import { ApiError } from '../api/client'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import { navigate } from '../app/router'

/** Map error to friendly message. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.points.leaderboardLoadFailed
  }
  return en.points.leaderboardLoadFailed
}

/**
 * Leaderboard view (E4-S3): shows member ranking with points, owned count, discoveries.
 */
export default function Leaderboard() {
  const [entries, setEntries] = useState<RankingEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getRanking()
      .then((result) => {
        if (!cancelled) {
          setEntries(result)
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(errorMessageFor(err))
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

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  if (loading) {
    return <LoadingState message={en.points.leaderboardLoading} />
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">{en.points.leaderboardTitle}</h2>

      {entries.length === 0 ? (
        <Card>
          <p className="m-0 text-text-muted">{en.points.leaderboardEmpty}</p>
        </Card>
      ) : (
        <ol className="m-0 flex list-none flex-col gap-2 p-0">
          {entries.map((entry) => {
            const rankLabel = en.points.leaderboardRankLabel.replace('{rank}', String(entry.rank))
            const rankAriaLabel = en.points.leaderboardRank.replace('{rank}', String(entry.rank))

            const pointsText =
              entry.points === 1
                ? en.points.leaderboardPointsOne
                : en.points.leaderboardPoints.replace('{points}', String(entry.points))

            const statsText = en.points.leaderboardStats
              .replace('{owned}', String(entry.ownedCount))
              .replace('{discoveries}', String(entry.discoveries))

            return (
              <li key={entry.userId}>
                <Card
                  data-testid={`leaderboard-entry-${entry.userId}`}
                  data-current-user={entry.isCurrentUser ? 'true' : 'false'}
                  className={
                    entry.isCurrentUser
                      ? 'flex items-center gap-3 border border-accent bg-accent/10'
                      : 'flex items-center gap-3'
                  }
                >
                  <button
                    type="button"
                    onClick={() => navigate(`/members/${encodeURIComponent(entry.userId)}`)}
                    className="flex min-h-11 w-full items-center gap-3 text-left text-inherit"
                  >
                    <span className="sr-only">
                      {en.memberCollection.openMemberCollection(entry.displayName)}
                    </span>
                    <span className="w-8 text-center text-sm font-bold">
                      <span className="sr-only">{rankAriaLabel}</span>
                      <span aria-hidden="true">{rankLabel}</span>
                    </span>

                    <span className="flex flex-1 flex-col gap-1">
                      <span className="flex items-center gap-2">
                        <span className="text-sm font-bold">{entry.displayName}</span>
                        {entry.isCurrentUser && (
                          <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
                            {en.points.leaderboardYou}
                          </span>
                        )}
                      </span>
                      <span className="text-xs text-text-muted">{statsText}</span>
                    </span>

                    <span className="flex items-center gap-1 text-sm font-bold text-accent-text">
                      <span aria-hidden="true">★</span>
                      <span>{pointsText}</span>
                    </span>
                  </button>
                </Card>
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
