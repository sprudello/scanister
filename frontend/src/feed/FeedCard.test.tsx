import { render, screen, fireEvent } from '@testing-library/react'
import FeedCard from './FeedCard'
import type { FeedEvent } from '../api/feed'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'
import * as router from '../app/router'

vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return { ...actual, navigate: vi.fn() }
})

function makeEvent(overrides: Partial<FeedEvent> = {}): FeedEvent {
  return {
    id: 'e1',
    type: 'FIND',
    actorUserId: 'u1',
    actorName: 'Alice',
    editionId: 'ed1',
    editionName: 'Original',
    editionAvailable: true,
    meta: {},
    createdAt: '2026-12-30T12:00:00Z',
    ...overrides,
  }
}

describe('FeedCard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders a FIND event with actor link, edition link and date', () => {
    render(<FeedCard event={makeEvent()} />)
    const card = screen.getByTestId('feed-card')
    expect(card).toHaveAttribute('data-event-type', 'FIND')
    expect(screen.getByText('A')).toBeInTheDocument()
    expect(screen.getByText(en.feed.actionFind)).toBeInTheDocument()
    expect(screen.getByText(formatDate('2026-12-30T12:00:00Z'))).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: new RegExp(en.feed.viewMemberLabel('Alice')) }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: new RegExp(en.feed.viewEditionLabel('Original')) }),
    ).toBeInTheDocument()
  })

  it('renders DISCOVERY, ACHIEVEMENT and FIRST_PLACE_TAKEOVER action texts', () => {
    const { rerender } = render(<FeedCard event={makeEvent({ type: 'DISCOVERY' })} />)
    expect(screen.getByTestId('feed-card')).toHaveAttribute('data-event-type', 'DISCOVERY')
    expect(screen.getByText(en.feed.actionDiscovery)).toBeInTheDocument()

    rerender(
      <FeedCard
        event={makeEvent({
          type: 'ACHIEVEMENT',
          editionId: null,
          editionName: null,
          meta: { code: 'first', name: 'First Discovery', tier: 'GOLD', icon: 'star' },
        })}
      />,
    )
    expect(screen.getByText(en.feed.actionAchievement)).toBeInTheDocument()
    expect(screen.getByText('First Discovery')).toBeInTheDocument()
    expect(screen.getByText(en.achievements.tierGold)).toBeInTheDocument()

    rerender(
      <FeedCard
        event={makeEvent({
          type: 'FIRST_PLACE_TAKEOVER',
          editionId: null,
          editionName: null,
          meta: { points: 42 },
        })}
      />,
    )
    expect(screen.getByText(en.feed.actionTakeover)).toBeInTheDocument()
  })

  it('navigates to the member collection and edition page, URL-encoding ids', () => {
    render(<FeedCard event={makeEvent({ actorUserId: 'u/1', editionId: 'ed/2' })} />)
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(en.feed.viewMemberLabel('Alice')) }),
    )
    expect(router.navigate).toHaveBeenCalledWith('/members/u%2F1')
    fireEvent.click(
      screen.getByRole('button', { name: new RegExp(en.feed.viewEditionLabel('Original')) }),
    )
    expect(router.navigate).toHaveBeenCalledWith('/editions/ed%2F2')
  })

  it('renders a former member as plain text with FM initials and no actor link', () => {
    render(<FeedCard event={makeEvent({ actorUserId: null, actorName: 'Former member' })} />)
    expect(screen.getByText('FM')).toBeInTheDocument()
    expect(screen.getByText('Former member')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', {
        name: new RegExp(en.feed.viewMemberLabel('Former member')),
      }),
    ).not.toBeInTheDocument()
  })

  it('renders a deleted edition as a non-clickable placeholder', () => {
    render(<FeedCard event={makeEvent({ editionAvailable: false })} />)
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.getByText(en.feed.deletedEdition)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: new RegExp(en.feed.viewEditionLabel('Original')) }),
    ).not.toBeInTheDocument()
  })

  it('shows the fallback achievement text for secret-masked meta', () => {
    render(
      <FeedCard
        event={makeEvent({
          type: 'ACHIEVEMENT',
          editionId: null,
          editionName: null,
          meta: { secret: true },
        })}
      />,
    )
    expect(screen.getByText(en.feed.achievementFallback)).toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierGold)).not.toBeInTheDocument()
  })

  it('does not leak secret meta fields when secret is set alongside name, tier, code and icon', () => {
    const { container } = render(
      <FeedCard
        event={makeEvent({
          type: 'ACHIEVEMENT',
          editionId: null,
          editionName: null,
          meta: { secret: true, code: 'SECRET', name: 'Leaked Name', tier: 'GOLD', icon: 'star' },
        })}
      />,
    )
    expect(screen.getByText(en.feed.achievementFallback)).toBeInTheDocument()
    expect(screen.queryByText('Leaked Name')).not.toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierGold)).not.toBeInTheDocument()
    for (const leaked of ['Leaked Name', 'GOLD', 'SECRET', 'star']) {
      expect(container.innerHTML).not.toContain(leaked)
      expect(container.textContent ?? '').not.toContain(leaked)
    }
    expect(container.innerHTML).not.toContain('aria-label="star"')
  })

  it('renders without prototype values for prototype-chain tier values', () => {
    const { container, rerender } = render(
      <FeedCard
        event={makeEvent({
          type: 'ACHIEVEMENT',
          editionId: null,
          editionName: null,
          meta: { name: 'First Discovery', tier: '__proto__' },
        })}
      />,
    )
    expect(screen.getByText('First Discovery')).toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierBronze)).not.toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierSilver)).not.toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierGold)).not.toBeInTheDocument()
    expect(container.innerHTML).not.toContain('__proto__')
    expect(container.innerHTML).not.toContain('function')
    expect(container.textContent ?? '').not.toContain('function')

    for (const tier of ['constructor', 'toString']) {
      rerender(
        <FeedCard
          event={makeEvent({
            type: 'ACHIEVEMENT',
            editionId: null,
            editionName: null,
            meta: { name: 'First Discovery', tier },
          })}
        />,
      )
      expect(screen.getByText('First Discovery')).toBeInTheDocument()
      expect(screen.queryByText(en.achievements.tierBronze)).not.toBeInTheDocument()
      expect(screen.queryByText(en.achievements.tierSilver)).not.toBeInTheDocument()
      expect(screen.queryByText(en.achievements.tierGold)).not.toBeInTheDocument()
      expect(container.innerHTML).not.toContain(tier)
      expect(container.innerHTML).not.toContain('function')
      expect(container.innerHTML).not.toContain('[object')
      expect(container.textContent ?? '').not.toContain('function')
    }
  })

  it('renders without prototype values for a prototype-chain event type', () => {
    const { container } = render(
      <FeedCard event={{ ...makeEvent(), type: '__proto__' } as unknown as FeedEvent} />,
    )
    expect(screen.getByTestId('feed-card')).toHaveAttribute('data-event-type', '__proto__')
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(container.innerHTML).not.toContain('function')
    expect(container.innerHTML).not.toContain('[object')
    expect(container.textContent ?? '').not.toContain('function')
    expect(container.textContent ?? '').not.toContain('[object')
  })

  it('shows the fallback achievement text when meta fields are missing or non-string', () => {
    const { rerender } = render(
      <FeedCard
        event={makeEvent({
          type: 'ACHIEVEMENT',
          editionId: null,
          editionName: null,
          meta: {},
        })}
      />,
    )
    expect(screen.getByText(en.feed.achievementFallback)).toBeInTheDocument()

    rerender(
      <FeedCard
        event={makeEvent({
          type: 'ACHIEVEMENT',
          editionId: null,
          editionName: null,
          meta: { name: 42, tier: 'GOLD' },
        })}
      />,
    )
    expect(screen.getByText(en.feed.achievementFallback)).toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierGold)).not.toBeInTheDocument()
  })

  it('derives initials from special characters, single words and empty names', () => {
    const { rerender } = render(<FeedCard event={makeEvent({ actorName: 'Émile Zola' })} />)
    expect(screen.getByText('ÉZ')).toBeInTheDocument()

    rerender(<FeedCard event={makeEvent({ actorName: 'Madonna' })} />)
    expect(screen.getByText('M')).toBeInTheDocument()

    rerender(<FeedCard event={makeEvent({ actorName: '  alice   bob  ' })} />)
    expect(screen.getByText('AB')).toBeInTheDocument()

    rerender(<FeedCard event={makeEvent({ actorName: '' })} />)
    expect(screen.getByText('?')).toBeInTheDocument()
  })

  it('derives initials code-point safely for emoji and astral characters', () => {
    const { rerender } = render(<FeedCard event={makeEvent({ actorName: '😀 Alice' })} />)
    expect(screen.getByText('😀A')).toBeInTheDocument()

    rerender(<FeedCard event={makeEvent({ actorName: '🎉Bob' })} />)
    expect(screen.getByText('🎉')).toBeInTheDocument()
  })

  it('uses the edition fallback text when editionName is null but available', () => {
    render(<FeedCard event={makeEvent({ editionName: null })} />)
    expect(
      screen.getByRole('button', {
        name: new RegExp(en.feed.viewEditionLabel(en.feed.editionFallback)),
      }),
    ).toBeInTheDocument()
  })
})
