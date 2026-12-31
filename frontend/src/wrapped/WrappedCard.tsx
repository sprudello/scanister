import { useState } from 'react'
import type { WrappedSnapshot } from '../api/wrapped'
import { photoUrl } from '../api/photos'
import Card from '../components/ui/Card'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'

export type WrappedCardType =
  | 'cansOwned'
  | 'discoveries'
  | 'rarestCan'
  | 'favouriteBrand'
  | 'bestPlace'
  | 'achievementsEarned'
  | 'rankInGroup'

/** Fixed deck order for the Wrapped card carousel. */
export const WRAPPED_CARD_TYPES: readonly WrappedCardType[] = [
  'cansOwned',
  'discoveries',
  'rarestCan',
  'favouriteBrand',
  'bestPlace',
  'achievementsEarned',
  'rankInGroup',
]

export function wrappedCardTitle(card: WrappedCardType): string {
  switch (card) {
    case 'cansOwned':
      return en.wrapped.cansOwnedTitle
    case 'discoveries':
      return en.wrapped.discoveriesTitle
    case 'rarestCan':
      return en.wrapped.rarestCanTitle
    case 'favouriteBrand':
      return en.wrapped.favouriteBrandTitle
    case 'bestPlace':
      return en.wrapped.bestPlaceTitle
    case 'achievementsEarned':
      return en.wrapped.achievementsTitle
    case 'rankInGroup':
      return en.wrapped.rankTitle
  }
}

const TIER_LABELS = new Map<string, string>([
  ['BRONZE', en.wrapped.tierBronze],
  ['SILVER', en.wrapped.tierSilver],
  ['GOLD', en.wrapped.tierGold],
])

const TIER_CLASSES = new Map<string, string>([
  ['BRONZE', 'text-bronze'],
  ['SILVER', 'text-silver'],
  ['GOLD', 'text-gold'],
])

type Props = {
  snapshot: WrappedSnapshot
  card: WrappedCardType
}

/**
 * One Wrapped card (E8-S2). Renders the snapshot field for `card` in the
 * navy/gold card style; null/empty fields render a friendly message instead
 * of an empty card. The rarest-can photo is a same-origin preview image
 * (session cookie); a missing or failed photo shows a placeholder.
 */
export default function WrappedCard({ snapshot, card }: Props) {
  const [imageError, setImageError] = useState(false)
  const title = wrappedCardTitle(card)

  let body: React.ReactNode = null

  if (card === 'cansOwned') {
    body = (
      <>
        <p className="m-0 text-5xl font-bold text-accent-text">{snapshot.cansOwned}</p>
        <p className="m-0 text-sm text-text-muted">
          {snapshot.cansOwned === 1
            ? en.wrapped.cansOwnedBodyOne
            : en.wrapped.cansOwnedBody.replace('{count}', String(snapshot.cansOwned))}
        </p>
      </>
    )
  } else if (card === 'discoveries') {
    body = (
      <>
        <p className="m-0 text-5xl font-bold text-accent-text">{snapshot.discoveries}</p>
        <p className="m-0 text-sm text-text-muted">
          {snapshot.discoveries === 1
            ? en.wrapped.discoveriesBodyOne
            : en.wrapped.discoveriesBody.replace('{count}', String(snapshot.discoveries))}
        </p>
      </>
    )
  } else if (card === 'rarestCan') {
    const rarest = snapshot.rarestCan
    if (!rarest) {
      body = <p className="m-0 text-text-muted">{en.wrapped.noRarestCan}</p>
    } else {
      const showPhoto = rarest.titlePhotoId !== null && !imageError
      body = (
        <>
          {showPhoto ? (
            <img
              src={photoUrl(rarest.titlePhotoId as string, true)}
              alt={en.wrapped.photoAlt.replace('{name}', () => rarest.editionName)}
              draggable={false}
              onDragStart={(event) => event.preventDefault()}
              onError={() => setImageError(true)}
              className="h-40 w-full rounded-lg object-cover"
            />
          ) : (
            <div
              data-testid="wrapped-card-placeholder"
              className="flex h-40 w-full items-center justify-center rounded-lg bg-text/10 text-sm text-text-muted"
            >
              {en.wrapped.noPhoto}
            </div>
          )}
          <p className="m-0 text-xl font-bold">{rarest.editionName}</p>
          <p className="m-0 text-sm text-text-muted">
            {en.wrapped.rarestCanDetails.replace(/\{brand\}|\{flavour\}/g, (match) =>
              match === '{brand}' ? rarest.brandName : rarest.flavourName,
            )}
          </p>
          <p className="m-0 text-sm text-text-muted">
            {rarest.ownerCount === 1
              ? en.wrapped.ownerCountOne
              : en.wrapped.ownerCount.replace('{count}', String(rarest.ownerCount))}
            {' · '}
            {en.wrapped.rarity.replace('{rarity}', String(rarest.rarity))}
          </p>
        </>
      )
    }
  } else if (card === 'favouriteBrand') {
    const favourite = snapshot.favouriteBrand
    if (!favourite) {
      body = <p className="m-0 text-text-muted">{en.wrapped.noFavouriteBrand}</p>
    } else {
      body = (
        <>
          <p className="m-0 text-3xl font-bold">{favourite.brandName}</p>
          <p className="m-0 text-sm text-text-muted">
            {favourite.editionCount === 1
              ? en.wrapped.editionCountOne
              : en.wrapped.editionCount.replace('{count}', String(favourite.editionCount))}
          </p>
        </>
      )
    }
  } else if (card === 'bestPlace') {
    const place = snapshot.bestPlace
    if (!place) {
      body = <p className="m-0 text-text-muted">{en.wrapped.noBestPlace}</p>
    } else {
      const primary = place.placeText ?? place.placeCountry ?? ''
      body = (
        <>
          <p className="m-0 text-3xl font-bold">{primary}</p>
          {place.placeText && place.placeCountry && (
            <p className="m-0 text-sm text-text-muted">{place.placeCountry}</p>
          )}
          <p className="m-0 text-sm text-text-muted">
            {place.count === 1
              ? en.wrapped.bestPlaceCountOne
              : en.wrapped.bestPlaceCount.replace('{count}', String(place.count))}
          </p>
        </>
      )
    }
  } else if (card === 'achievementsEarned') {
    if (snapshot.achievementsEarned.length === 0) {
      body = <p className="m-0 text-text-muted">{en.wrapped.noAchievements}</p>
    } else {
      body = (
        <>
          <p className="m-0 text-sm text-text-muted">
            {snapshot.achievementsEarned.length === 1
              ? en.wrapped.achievementsCountOne
              : en.wrapped.achievementsCount.replace(
                  '{count}',
                  String(snapshot.achievementsEarned.length),
                )}
          </p>
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {snapshot.achievementsEarned.map((achievement) => {
              const tierLabel = TIER_LABELS.get(achievement.tier)
              return (
                <li key={achievement.code} className="flex flex-wrap items-center gap-2">
                  {tierLabel && (
                    <span
                      className={`text-xs font-bold uppercase ${TIER_CLASSES.get(achievement.tier) ?? 'text-text-muted'}`}
                    >
                      {tierLabel}
                    </span>
                  )}
                  <span className="font-bold">{achievement.name}</span>
                  {achievement.earnedAt && (
                    <span className="text-sm text-text-muted">
                      {en.wrapped.earnedOn.replace('{date}', () =>
                        formatDate(achievement.earnedAt),
                      )}
                    </span>
                  )}
                </li>
              )
            })}
          </ul>
        </>
      )
    }
  } else if (card === 'rankInGroup') {
    if (snapshot.rankInGroup === null) {
      body = <p className="m-0 text-text-muted">{en.wrapped.notRanked}</p>
    } else {
      body = (
        <>
          <p className="m-0 text-5xl font-bold text-accent-text">
            {en.wrapped.rankLabel.replace('{rank}', String(snapshot.rankInGroup))}
          </p>
          <p className="m-0 text-sm text-text-muted">
            {en.wrapped.rankOf
              .replace('{rank}', String(snapshot.rankInGroup))
              .replace('{activeMembers}', String(snapshot.activeMembers))}
          </p>
        </>
      )
    }
  }

  return (
    <Card data-testid="wrapped-card" data-card={card} className="flex min-h-72 flex-col gap-3">
      <h3 className="m-0 text-lg font-bold text-accent-text">{title}</h3>
      {body}
    </Card>
  )
}
