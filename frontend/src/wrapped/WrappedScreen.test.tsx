import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import WrappedScreen from './WrappedScreen'
import * as wrappedApi from '../api/wrapped'
import type { WrappedSnapshot } from '../api/wrapped'
import { ApiError } from '../api/client'
import { en } from '../i18n/en'

vi.mock('../api/wrapped')

function makeSnapshot(year: number, overrides: Partial<WrappedSnapshot> = {}): WrappedSnapshot {
  return {
    userId: 'u1',
    year,
    cansOwned: 7,
    discoveries: 2,
    rarestCan: null,
    favouriteBrand: { brandId: 'b1', brandName: 'Sunbrew', editionCount: 3 },
    bestPlace: null,
    achievementsEarned: [],
    rankInGroup: 1,
    activeMembers: 4,
    ...overrides,
  }
}

function announcement(): string {
  return screen.getByTestId('wrapped-card-announcement').textContent ?? ''
}

function swipeLeft(deck: HTMLElement) {
  fireEvent.touchStart(deck, { touches: [{ clientX: 200 }] })
  fireEvent.touchEnd(deck, { changedTouches: [{ clientX: 100 }] })
}

function swipeRight(deck: HTMLElement) {
  fireEvent.touchStart(deck, { touches: [{ clientX: 100 }] })
  fireEvent.touchEnd(deck, { changedTouches: [{ clientX: 200 }] })
}

describe('WrappedScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
  })

  it('shows loading, then the newest year by default with all seven cards', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025, 2024])
    vi.mocked(wrappedApi.getWrapped).mockImplementation((year) =>
      Promise.resolve(makeSnapshot(year)),
    )

    render(<WrappedScreen />)
    expect(screen.getByRole('status')).toHaveTextContent(en.wrapped.loading)

    await waitFor(() => {
      expect(screen.getAllByTestId('wrapped-card')).toHaveLength(7)
    })
    expect(wrappedApi.getWrapped).toHaveBeenCalledWith(2025)
    expect(screen.getByRole('button', { name: '2025' })).toHaveAttribute('aria-pressed', 'true')
    expect(announcement()).toBe(
      en.wrapped.cardProgress
        .replace('{current}', '1')
        .replace('{total}', '7')
        .replace('{title}', en.wrapped.cansOwnedTitle),
    )
    expect(screen.getByTestId('wrapped-screen')).not.toHaveAttribute('aria-busy', 'true')
  })

  it('shows an error with retry when years fail, and retry reloads', async () => {
    vi.mocked(wrappedApi.getWrappedYears)
      .mockRejectedValueOnce(new ApiError(500, 'ERROR', 'Years exploded'))
      .mockResolvedValueOnce([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))

    render(<WrappedScreen />)
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Years exploded')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(screen.getAllByTestId('wrapped-card')).toHaveLength(7)
    })
    expect(wrappedApi.getWrappedYears).toHaveBeenCalledTimes(2)
  })

  it('shows the generic error message for non-ApiError failures', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockRejectedValue(new Error('offline'))
    render(<WrappedScreen />)
    await waitFor(() => {
      expect(screen.getByText(en.wrapped.loadFailed)).toBeInTheDocument()
    })
  })

  it('shows the empty state and no deck when there are no years', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([])
    render(<WrappedScreen />)
    await waitFor(() => {
      expect(screen.getByText(en.wrapped.empty)).toBeInTheDocument()
    })
    expect(screen.queryByTestId('wrapped-deck')).not.toBeInTheDocument()
    expect(wrappedApi.getWrapped).not.toHaveBeenCalled()
  })

  it('switches year and fetches the new snapshot', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025, 2024])
    vi.mocked(wrappedApi.getWrapped).mockImplementation((year) =>
      Promise.resolve(makeSnapshot(year, { cansOwned: year === 2024 ? 9 : 7 })),
    )
    render(<WrappedScreen />)
    await waitFor(() => {
      expect(screen.getByText('7')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: '2024' }))
    await waitFor(() => {
      expect(wrappedApi.getWrapped).toHaveBeenLastCalledWith(2024)
    })
    expect(await screen.findByText('9')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: '2024' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('shows a snapshot error with retry', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped)
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Bad year'))
      .mockResolvedValueOnce(makeSnapshot(2025))
    render(<WrappedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Bad year')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(screen.getAllByTestId('wrapped-card')).toHaveLength(7)
    })
  })

  it('navigates with previous/next buttons, disabled at the ends', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    await screen.findAllByTestId('wrapped-card')

    const prev = screen.getByRole('button', { name: en.wrapped.prev })
    const next = screen.getByRole('button', { name: en.wrapped.next })
    expect(prev).toBeDisabled()
    expect(next).not.toBeDisabled()

    fireEvent.click(next)
    expect(announcement()).toContain('2 of 7')
    fireEvent.click(prev)
    expect(announcement()).toContain('1 of 7')
  })

  it('navigates with keyboard arrows when the deck is focused', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')

    fireEvent.keyDown(deck, { key: 'ArrowRight' })
    expect(announcement()).toContain('2 of 7')
    fireEvent.keyDown(deck, { key: 'ArrowRight' })
    expect(announcement()).toContain('3 of 7')
    fireEvent.keyDown(deck, { key: 'ArrowLeft' })
    expect(announcement()).toContain('2 of 7')
  })

  it('navigates with touch swipes past the threshold only', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')

    // Small drag below the threshold does not change the card.
    fireEvent.touchStart(deck, { touches: [{ clientX: 200 }] })
    fireEvent.touchEnd(deck, { changedTouches: [{ clientX: 180 }] })
    expect(announcement()).toContain('1 of 7')

    swipeLeft(deck)
    expect(announcement()).toContain('2 of 7')
    swipeRight(deck)
    expect(announcement()).toContain('1 of 7')
  })

  it('navigates with pointer swipes', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')

    fireEvent.pointerDown(deck, { clientX: 200 })
    fireEvent.pointerUp(deck, { clientX: 100 })
    expect(announcement()).toContain('2 of 7')
  })

  it('navigates via progress dots and updates aria-current', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    await screen.findAllByTestId('wrapped-card')

    const third = screen.getByRole('button', {
      name: en.wrapped.dotLabel
        .replace('{index}', '3')
        .replace('{title}', en.wrapped.rarestCanTitle),
    })
    fireEvent.click(third)
    expect(announcement()).toContain('3 of 7')
    expect(third).toHaveAttribute('aria-current', 'true')
    const first = screen.getByRole('button', {
      name: en.wrapped.dotLabel
        .replace('{index}', '1')
        .replace('{title}', en.wrapped.cansOwnedTitle),
    })
    expect(first).not.toHaveAttribute('aria-current')
  })

  it('re-clicking the selected year keeps the loaded cards without a spinner', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    await screen.findAllByTestId('wrapped-card')

    fireEvent.click(screen.getByRole('button', { name: '2025' }))

    expect(wrappedApi.getWrapped).toHaveBeenCalledTimes(1)
    expect(screen.getAllByTestId('wrapped-card')).toHaveLength(7)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(screen.getByTestId('wrapped-screen')).not.toHaveAttribute('aria-busy', 'true')
  })

  it('disables next on the last card and clamps swipes past the end', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')
    const next = screen.getByRole('button', { name: en.wrapped.next })

    for (let i = 0; i < 6; i += 1) fireEvent.click(next)
    expect(announcement()).toContain('7 of 7')
    expect(next).toBeDisabled()
    swipeLeft(deck)
    expect(announcement()).toContain('7 of 7')
  })

  it('drops a stale snapshot response for a previously selected year', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025, 2024])
    const resolvers = new Map<number, (snapshot: WrappedSnapshot) => void>()
    vi.mocked(wrappedApi.getWrapped).mockImplementation(
      (year) =>
        new Promise<WrappedSnapshot>((resolve) => {
          resolvers.set(year, resolve)
        }),
    )
    render(<WrappedScreen />)
    await waitFor(() => {
      expect(wrappedApi.getWrapped).toHaveBeenCalledWith(2025)
    })

    fireEvent.click(screen.getByRole('button', { name: '2024' }))
    await waitFor(() => {
      expect(wrappedApi.getWrapped).toHaveBeenCalledWith(2024)
    })
    resolvers.get(2024)?.(makeSnapshot(2024, { cansOwned: 9 }))
    expect(await screen.findByText('9')).toBeInTheDocument()

    resolvers.get(2025)?.(makeSnapshot(2025, { cansOwned: 7 }))
    await waitFor(() => {
      expect(screen.getByText('9')).toBeInTheDocument()
    })
    expect(screen.queryByText('7')).not.toBeInTheDocument()
  })

  it('ignores vertical-dominant touch and pointer gestures', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')

    fireEvent.touchStart(deck, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchEnd(deck, { changedTouches: [{ clientX: 100, clientY: 250 }] })
    expect(announcement()).toContain('1 of 7')

    fireEvent.pointerDown(deck, { clientX: 200, clientY: 100 })
    fireEvent.pointerUp(deck, { clientX: 100, clientY: 250 })
    expect(announcement()).toContain('1 of 7')
  })

  it('pointercancel clears the gesture and a later swipe still works', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')

    fireEvent.pointerDown(deck, { clientX: 200, clientY: 100 })
    fireEvent.pointerCancel(deck)
    fireEvent.pointerUp(deck, { clientX: 100, clientY: 100 })
    expect(announcement()).toContain('1 of 7')

    fireEvent.pointerDown(deck, { clientX: 200, clientY: 100 })
    fireEvent.pointerUp(deck, { clientX: 100, clientY: 100 })
    expect(announcement()).toContain('2 of 7')
  })

  it('touchcancel clears the gesture and a later swipe still works', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')

    fireEvent.touchStart(deck, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.touchMove(deck, { touches: [{ clientX: 150, clientY: 100 }] })
    fireEvent.touchCancel(deck)
    fireEvent.touchEnd(deck, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    expect(announcement()).toContain('1 of 7')

    swipeLeft(deck)
    expect(announcement()).toContain('2 of 7')
  })

  it('resets the rarest-can photo error when switching years', async () => {
    const rarestFor = (year: number) => ({
      editionId: `e-${year}`,
      editionName: `Edition ${year}`,
      brandId: 'b1',
      brandName: 'Sunbrew',
      flavourId: 'f1',
      flavourName: 'Lemon',
      editionType: 'SPECIAL',
      ownerCount: 1,
      rarity: 5,
      titlePhotoId: `photo-${year}`,
    })
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025, 2024])
    vi.mocked(wrappedApi.getWrapped).mockImplementation((year) =>
      Promise.resolve(makeSnapshot(year, { rarestCan: rarestFor(year) })),
    )
    render(<WrappedScreen />)
    const firstImg = await screen.findByAltText(
      en.wrapped.photoAlt.replace('{name}', () => 'Edition 2025'),
    )
    expect(firstImg).toHaveAttribute('src', '/api/photos/photo-2025/preview')

    fireEvent.error(firstImg)
    expect(screen.getByTestId('wrapped-card-placeholder')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: '2024' }))
    const nextImg = await screen.findByAltText(
      en.wrapped.photoAlt.replace('{name}', () => 'Edition 2024'),
    )
    expect(nextImg).toHaveAttribute('src', '/api/photos/photo-2024/preview')
    expect(screen.queryByTestId('wrapped-card-placeholder')).not.toBeInTheDocument()
  })

  it('a combined touch and pointer sequence advances exactly one card', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(2025))
    render(<WrappedScreen />)
    const deck = await screen.findByTestId('wrapped-deck')

    fireEvent.touchStart(deck, { touches: [{ clientX: 200, clientY: 100 }] })
    fireEvent.pointerDown(deck, { clientX: 200, clientY: 100 })
    fireEvent.touchEnd(deck, { changedTouches: [{ clientX: 100, clientY: 100 }] })
    fireEvent.pointerUp(deck, { clientX: 100, clientY: 100 })
    expect(announcement()).toContain('2 of 7')
  })

  it('marks the previous calendar year seen when its snapshot loads', async () => {
    const previousYear = new Date().getFullYear() - 1
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([previousYear])
    vi.mocked(wrappedApi.getWrapped).mockResolvedValue(makeSnapshot(previousYear))
    render(<WrappedScreen />)
    await screen.findAllByTestId('wrapped-card')
    expect(window.localStorage.getItem(`scanister.wrapped.seen.${previousYear}`)).toBe('1')
  })
})
