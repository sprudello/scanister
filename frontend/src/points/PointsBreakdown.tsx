import { useEffect, useState } from 'react'
import { getMyPoints } from '../api/points'
import type { MyPoints } from '../api/points'
import { ApiError } from '../api/client'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import { navigate } from '../app/router'
import { editionDisplayName } from '../catalog/editionDisplay'

/** Map error to friendly message. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    return error.message || en.points.loadFailed
  }
  return en.points.loadFailed
}

/**
 * Points breakdown view (E4-S3): shows user's score, rank, rarity sum, bonus sum,
 * discoveries count, explanation, and per-edition breakdown.
 */
export default function PointsBreakdown() {
  const [data, setData] = useState<MyPoints | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    getMyPoints()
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
    return <LoadingState message={en.points.loading} />
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  if (!data) {
    return null
  }

  const scoreText =
    data.score === 1
      ? en.points.breakdownScoreOne
      : en.points.breakdownScore.replace('{points}', String(data.score))

  const rankText =
    data.rank === null
      ? en.points.breakdownUnranked
      : en.points.breakdownRank
          .replace('{rank}', String(data.rank))
          .replace('{activeMembers}', String(data.activeMembers))

  return (
    <Card data-testid="points-breakdown" className="flex flex-col gap-3">
      <h1 className="m-0 text-xl font-bold">{en.points.breakdownTitle}</h1>

      <div className="flex items-center gap-1 text-2xl font-bold text-accent-text">
        <span aria-hidden="true">★</span>
        <span>{scoreText}</span>
      </div>

      <div className="text-sm text-text-muted">{rankText}</div>

      <dl className="grid grid-cols-3 gap-2 text-center">
        <div>
          <dt className="text-xs text-text-muted">{en.points.breakdownRaritySum}</dt>
          <dd data-testid="points-rarity-sum" className="m-0 text-lg font-bold">
            {data.raritySum}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-text-muted">{en.points.breakdownBonusSum}</dt>
          <dd data-testid="points-bonus-sum" className="m-0 text-lg font-bold">
            {data.bonusSum}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-text-muted">{en.points.breakdownDiscoveries}</dt>
          <dd className="m-0 text-lg font-bold">{data.discoveries}</dd>
        </div>
      </dl>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-bold">{en.points.breakdownExplanationHeading}</h3>
        <p className="m-0 text-xs text-text-muted">{en.points.rarityExplanation}</p>
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="m-0 text-sm font-bold">{en.points.breakdownEditionsHeading}</h3>
        {data.breakdown.length === 0 ? (
          <p>{en.points.breakdownEmpty}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {data.breakdown.map((item) => {
              const detailsText = en.points.breakdownEditionDetails
                .replace('{rarity}', String(item.rarity))
                .replace('{owners}', String(item.owners))
                .replace('{activeMembers}', String(item.activeMembers))

              // A Standard edition shows the flavour name; a Special (or missing/unknown
              // type) keeps its own name.
              const displayName = editionDisplayName(
                { name: item.editionName, editionType: item.editionType },
                item.flavourName,
              )

              return (
                <li key={item.editionId}>
                  <button
                    type="button"
                    onClick={() => navigate('/editions/' + encodeURIComponent(item.editionId))}
                    className="flex min-h-11 w-full cursor-pointer flex-col gap-1 rounded-lg bg-canvas p-3 text-left"
                  >
                    <span className="text-sm font-bold">{displayName}</span>
                    <span className="text-xs text-text-muted">
                      {item.brandName} · {item.flavourName}
                    </span>
                    <span className="text-xs text-text-muted">{detailsText}</span>
                    {item.bonus > 0 && (
                      <span className="text-sm font-bold text-accent-text">
                        {en.points.breakdownEditionBonus.replace('{bonus}', String(item.bonus))}
                      </span>
                    )}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </Card>
  )
}
