import { useEffect, useState } from 'react'
import { getMyAchievements } from '../api/achievements'
import type { Achievement, MyAchievements } from '../api/achievements'
import { ApiError } from '../api/client'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import AchievementBadge from './AchievementBadge'

/** Map error to friendly message. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.achievements.loadFailed
  }
  return en.achievements.loadFailed
}

/**
 * Earned first sorted by sortOrder ascending (stable, nulls last among
 * earned), then unearned in server array order (stable partition
 * preserving original index). The server array is in definition
 * sortOrder order and locked secrets have a hidden sortOrder, so
 * unearned entries must not be re-sorted by sortOrder — locked secret
 * placeholders keep their definition slot among unearned entries.
 */
function sortAchievements(achievements: Achievement[]): Achievement[] {
  const indexed = achievements.map((achievement, index) => ({ achievement, index }))
  const earned = indexed
    .filter(({ achievement }) => achievement.earned)
    .sort((a, b) => {
      const aOrder = a.achievement.sortOrder ?? Number.POSITIVE_INFINITY
      const bOrder = b.achievement.sortOrder ?? Number.POSITIVE_INFINITY
      if (aOrder !== bOrder) {
        return aOrder - bOrder
      }
      return a.index - b.index
    })
  const unearned = indexed
    .filter(({ achievement }) => !achievement.earned)
    .sort((a, b) => a.index - b.index)
  return [...earned, ...unearned].map(({ achievement }) => achievement)
}

/**
 * Achievements screen (E6-S2): self-fetches the current user's
 * achievements with loading, error+retry and empty states.
 */
export default function AchievementsScreen() {
  const [data, setData] = useState<MyAchievements | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getMyAchievements()
      .then((result) => {
        if (!cancelled) {
          setData(result)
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
    return <LoadingState message={en.achievements.loading} />
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  if (!data) {
    return null
  }

  if (data.achievements.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="m-0 text-xl font-bold">{en.achievements.title}</h2>
        <Card>
          <p className="m-0 text-text-muted">{en.achievements.empty}</p>
        </Card>
      </div>
    )
  }

  const summary = en.achievements.summary
    .replace('{earned}', String(data.earnedCount))
    .replace('{total}', String(data.totalCount))
  const sorted = sortAchievements(data.achievements)

  return (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-xl font-bold">{en.achievements.title}</h2>
      <p data-testid="achievements-summary" className="m-0 text-sm text-text-muted">
        {summary}
      </p>
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {sorted.map((achievement, index) => (
          <li key={achievement.code ?? `secret-${index}`}>
            <AchievementBadge achievement={achievement} />
          </li>
        ))}
      </ul>
    </div>
  )
}
