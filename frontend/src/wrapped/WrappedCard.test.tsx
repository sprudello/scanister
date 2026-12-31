import { render, screen, fireEvent } from '@testing-library/react'
import WrappedCard from './WrappedCard'
import type { WrappedSnapshot } from '../api/wrapped'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'

const fullSnapshot: WrappedSnapshot = {
  userId: 'u1',
  year: 2025,
  cansOwned: 12,
  discoveries: 3,
  rarestCan: {
    editionId: 'e1',
    editionName: 'Golden Hour',
    brandId: 'b1',
    brandName: 'Sunbrew',
    flavourId: 'f1',
    flavourName: 'Lemon',
    editionType: 'SPECIAL',
    ownerCount: 1,
    rarity: 5,
    titlePhotoId: 'photo-1',
  },
  favouriteBrand: { brandId: 'b1', brandName: 'Sunbrew', editionCount: 4 },
  bestPlace: { placeText: 'Lake Zurich', placeCountry: 'CH', count: 2 },
  achievementsEarned: [
    {
      code: 'FIRST_CAN',
      name: 'First Can',
      tier: 'BRONZE',
      icon: 'can',
      earnedAt: '2025-03-04T10:00:00Z',
    },
    {
      code: 'COLLECTOR',
      name: 'Collector',
      tier: 'GOLD',
      icon: 'crown',
      earnedAt: '2025-11-20T10:00:00Z',
    },
  ],
  rankInGroup: 2,
  activeMembers: 5,
}

const emptySnapshot: WrappedSnapshot = {
  userId: 'u1',
  year: 2024,
  cansOwned: 0,
  discoveries: 0,
  rarestCan: null,
  favouriteBrand: null,
  bestPlace: null,
  achievementsEarned: [],
  rankInGroup: null,
  activeMembers: 3,
}

describe('WrappedCard', () => {
  it('renders the cans owned card with count and title', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="cansOwned" />)
    const card = screen.getByTestId('wrapped-card')
    expect(card).toHaveAttribute('data-card', 'cansOwned')
    expect(screen.getByText(en.wrapped.cansOwnedTitle)).toBeInTheDocument()
    expect(screen.getByText('12')).toBeInTheDocument()
    expect(screen.getByText(en.wrapped.cansOwnedBody.replace('{count}', '12'))).toBeInTheDocument()
  })

  it('renders the discoveries card', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="discoveries" />)
    expect(screen.getByTestId('wrapped-card')).toHaveAttribute('data-card', 'discoveries')
    expect(screen.getByText(en.wrapped.discoveriesTitle)).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
  })

  it('renders the rarest can card with preview photo, details and rarity', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="rarestCan" />)
    expect(screen.getByText(en.wrapped.rarestCanTitle)).toBeInTheDocument()
    expect(screen.getByText('Golden Hour')).toBeInTheDocument()
    expect(screen.getByText('Sunbrew · Lemon')).toBeInTheDocument()
    expect(
      screen.getByText(
        `${en.wrapped.ownerCountOne} · ${en.wrapped.rarity.replace('{rarity}', '5')}`,
      ),
    ).toBeInTheDocument()
    const img = screen.getByAltText(en.wrapped.photoAlt.replace('{name}', 'Golden Hour'))
    expect(img).toHaveAttribute('src', '/api/photos/photo-1/preview')
    expect(img).toHaveProperty('draggable', false)
    expect(fireEvent.dragStart(img)).toBe(false)
  })

  it('shows a placeholder when the rarest can has no title photo', () => {
    render(
      <WrappedCard
        snapshot={{
          ...fullSnapshot,
          rarestCan: { ...fullSnapshot.rarestCan!, titlePhotoId: null },
        }}
        card="rarestCan"
      />,
    )
    expect(screen.getByTestId('wrapped-card-placeholder')).toHaveTextContent(en.wrapped.noPhoto)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('replaces the photo with a placeholder when the image fails to load', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="rarestCan" />)
    fireEvent.error(screen.getByRole('img'))
    expect(screen.getByTestId('wrapped-card-placeholder')).toHaveTextContent(en.wrapped.noPhoto)
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('shows the no-cans message when rarestCan is null', () => {
    render(<WrappedCard snapshot={emptySnapshot} card="rarestCan" />)
    expect(screen.getByText(en.wrapped.noRarestCan)).toBeInTheDocument()
  })

  it('renders the favourite brand card', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="favouriteBrand" />)
    expect(screen.getByText(en.wrapped.favouriteBrandTitle)).toBeInTheDocument()
    expect(screen.getByText('Sunbrew')).toBeInTheDocument()
    expect(screen.getByText(en.wrapped.editionCount.replace('{count}', '4'))).toBeInTheDocument()
  })

  it('shows the no-favourite-brand message when null', () => {
    render(<WrappedCard snapshot={emptySnapshot} card="favouriteBrand" />)
    expect(screen.getByText(en.wrapped.noFavouriteBrand)).toBeInTheDocument()
  })

  it('renders the best place card with place, country and count', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="bestPlace" />)
    expect(screen.getByText(en.wrapped.bestPlaceTitle)).toBeInTheDocument()
    expect(screen.getByText('Lake Zurich')).toBeInTheDocument()
    expect(screen.getByText('CH')).toBeInTheDocument()
    expect(screen.getByText(en.wrapped.bestPlaceCount.replace('{count}', '2'))).toBeInTheDocument()
  })

  it('falls back to the country when placeText is null', () => {
    render(
      <WrappedCard
        snapshot={{ ...fullSnapshot, bestPlace: { placeText: null, placeCountry: 'DE', count: 1 } }}
        card="bestPlace"
      />,
    )
    expect(screen.getByText('DE')).toBeInTheDocument()
    expect(screen.getByText(en.wrapped.bestPlaceCountOne)).toBeInTheDocument()
  })

  it('shows the no-place message when bestPlace is null', () => {
    render(<WrappedCard snapshot={emptySnapshot} card="bestPlace" />)
    expect(screen.getByText(en.wrapped.noBestPlace)).toBeInTheDocument()
  })

  it('renders achievements with tier labels and earned dates', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="achievementsEarned" />)
    expect(screen.getByText(en.wrapped.achievementsTitle)).toBeInTheDocument()
    expect(screen.getByText('First Can')).toBeInTheDocument()
    expect(screen.getByText('Collector')).toBeInTheDocument()
    expect(screen.getByText(en.wrapped.tierBronze)).toBeInTheDocument()
    expect(screen.getByText(en.wrapped.tierGold)).toBeInTheDocument()
    expect(
      screen.getByText(
        en.wrapped.earnedOn.replace('{date}', () => formatDate('2025-03-04T10:00:00Z')),
      ),
    ).toBeInTheDocument()
  })

  it('shows the empty message when no achievements were earned', () => {
    render(<WrappedCard snapshot={emptySnapshot} card="achievementsEarned" />)
    expect(screen.getByText(en.wrapped.noAchievements)).toBeInTheDocument()
  })

  it('renders the rank card', () => {
    render(<WrappedCard snapshot={fullSnapshot} card="rankInGroup" />)
    expect(screen.getByText(en.wrapped.rankTitle)).toBeInTheDocument()
    expect(screen.getByText('#2')).toBeInTheDocument()
    expect(
      screen.getByText(en.wrapped.rankOf.replace('{rank}', '2').replace('{activeMembers}', '5')),
    ).toBeInTheDocument()
  })

  it('shows the not-ranked message when rankInGroup is null', () => {
    render(<WrappedCard snapshot={emptySnapshot} card="rankInGroup" />)
    expect(screen.getByText(en.wrapped.notRanked)).toBeInTheDocument()
  })

  it('renders prototype-like tier values without throwing or showing prototype text', () => {
    const snapshot: WrappedSnapshot = {
      ...emptySnapshot,
      achievementsEarned: [
        {
          code: 'P1',
          name: 'Proto One',
          tier: '__proto__',
          icon: null,
          earnedAt: '2025-01-01T00:00:00Z',
        },
        {
          code: 'P2',
          name: 'Proto Two',
          tier: 'constructor',
          icon: null,
          earnedAt: '2025-01-02T00:00:00Z',
        },
        {
          code: 'P3',
          name: 'Proto Three',
          tier: 'toString',
          icon: null,
          earnedAt: '2025-01-03T00:00:00Z',
        },
      ],
    }
    render(<WrappedCard snapshot={snapshot} card="achievementsEarned" />)
    expect(screen.getByText('Proto One')).toBeInTheDocument()
    expect(screen.getByText('Proto Two')).toBeInTheDocument()
    expect(screen.getByText('Proto Three')).toBeInTheDocument()
    expect(screen.queryByText(en.wrapped.tierBronze)).not.toBeInTheDocument()
    expect(document.body.textContent).not.toContain('object Object')
    expect(document.body.textContent).not.toContain('[object')
  })

  it('renders $ patterns and placeholder-like text in rarest-can names literally', () => {
    const editionName = 'A $& B $$ {flavour}'
    const brandName = 'Brand $& {flavour}'
    const flavourName = 'Flav $$'
    render(
      <WrappedCard
        snapshot={{
          ...fullSnapshot,
          rarestCan: {
            ...fullSnapshot.rarestCan!,
            editionName,
            brandName,
            flavourName,
          },
        }}
        card="rarestCan"
      />,
    )
    expect(screen.getByText(editionName)).toBeInTheDocument()
    expect(screen.getByText(`${brandName} · ${flavourName}`)).toBeInTheDocument()
    const img = screen.getByAltText(en.wrapped.photoAlt.replace('{name}', () => editionName))
    expect(img).toHaveAttribute('src', '/api/photos/photo-1/preview')
  })
})
