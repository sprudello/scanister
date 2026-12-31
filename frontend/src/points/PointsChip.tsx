import { en } from '../i18n/en'

export type EditionPoints = {
  rarity: number
  ownerCount: number
  activeMembers: number
  discovererBonus: number
  activeBonus: boolean
}

type Props = {
  points?: EditionPoints | null
}

/**
 * Points chip for an edition (E4-S3): shows rarity, discoverer bonus, and ownership.
 */
export default function PointsChip({ points }: Props) {
  if (!points) return null

  const hasRarity = points.ownerCount > 0 && points.rarity > 0
  const rarityText = hasRarity
    ? en.points.chipRarity.replace('{rarity}', String(points.rarity))
    : en.points.chipNoOwners

  const ownershipText =
    points.activeMembers === 1
      ? en.points.ownedBySingleFriend
          .replace('{owners}', String(points.ownerCount))
          .replace('{activeMembers}', '1')
      : en.points.ownedByFriends
          .replace('{owners}', String(points.ownerCount))
          .replace('{activeMembers}', String(points.activeMembers))

  return (
    <div data-testid="points-chip" className="flex flex-col gap-2">
      <div className="inline-flex min-h-11 items-center gap-2 self-start rounded-full bg-card px-3 py-1.5">
        <span className={hasRarity ? 'text-accent-text' : 'text-text-muted'} aria-hidden="true">
          ★
        </span>
        <span className={hasRarity ? 'text-accent-text font-bold' : 'text-text-muted font-bold'}>
          {rarityText}
        </span>
        {points.discovererBonus > 0 && (
          <span
            className={
              points.activeBonus ? 'text-sm font-bold text-accent-text' : 'text-sm text-text-muted'
            }
          >
            {(points.activeBonus
              ? en.points.chipDiscovererBonus
              : en.points.chipDiscovererBonusInactive
            ).replace('{points}', String(points.discovererBonus))}
          </span>
        )}
      </div>
      <p className="m-0 text-sm text-text-muted">{ownershipText}</p>
    </div>
  )
}
