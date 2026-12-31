import { StrictMode } from 'react'
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react'
import FeedScreen from './FeedScreen'
import * as feedApi from '../api/feed'
import type { FeedEvent, FeedPage } from '../api/feed'
import { ApiError } from '../api/client'
import { en } from '../i18n/en'

vi.mock('../api/feed')
vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return { ...actual, navigate: vi.fn() }
})

function makeEvent(id: string, overrides: Partial<FeedEvent> = {}): FeedEvent {
  return {
    id,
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

const firstPage: FeedPage = { events: [makeEvent('e1')], nextCursor: 'cursor-1' }
const secondPage: FeedPage = { events: [makeEvent('e2', { actorName: 'Bob' })], nextCursor: null }
const carolPage: FeedPage = {
  events: [makeEvent('e9', { actorName: 'Carol' })],
  nextCursor: null,
}

function setScrollY(value: number) {
  Object.defineProperty(window, 'scrollY', { value, configurable: true, writable: true })
}

type Deferred<T> = {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (error: unknown) => void
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function dispatchNativeTouchMove(container: HTMLElement, clientY: number): boolean {
  const event = new Event('touchmove', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'touches', { value: [{ clientY }] })
  act(() => {
    container.dispatchEvent(event)
  })
  return event.defaultPrevented
}

describe('FeedScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setScrollY(0)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows loading state initially', () => {
    vi.mocked(feedApi.getFeed).mockReturnValue(new Promise(() => {}))
    render(<FeedScreen />)
    expect(screen.getByRole('status')).toHaveTextContent(en.feed.loading)
    expect(screen.getByTestId('feed-screen')).toHaveAttribute('aria-busy', 'true')
  })

  it('shows error with retry and retries successfully', async () => {
    vi.mocked(feedApi.getFeed)
      .mockRejectedValueOnce(new ApiError(500, 'ERROR', 'Custom error'))
      .mockResolvedValueOnce(firstPage)
    render(<FeedScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Custom error')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(screen.getAllByTestId('feed-card')).toHaveLength(1)
    })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(2)
  })

  it('shows the generic error message for non-ApiError failures', async () => {
    vi.mocked(feedApi.getFeed).mockRejectedValue(new Error('boom'))
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText(en.feed.loadFailed)).toBeInTheDocument()
    })
  })

  it('shows the empty state when there are no events', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValue({ events: [], nextCursor: null })
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText(en.feed.empty)).toBeInTheDocument()
    })
    expect(screen.queryByTestId('feed-card')).not.toBeInTheDocument()
  })

  it('renders events and load more appends the next page, then shows no-more', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValueOnce(firstPage).mockResolvedValueOnce(secondPage)
    render(<FeedScreen />)

    await waitFor(() => {
      expect(screen.getAllByTestId('feed-card')).toHaveLength(1)
    })
    fireEvent.click(screen.getByRole('button', { name: en.feed.loadMore }))

    await waitFor(() => {
      expect(screen.getAllByTestId('feed-card')).toHaveLength(2)
    })
    expect(feedApi.getFeed).toHaveBeenLastCalledWith({ before: 'cursor-1' })
    expect(screen.getByText(en.feed.noMore)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.feed.loadMore })).not.toBeInTheDocument()
  })

  it('keeps existing events when load more fails and retries', async () => {
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce(firstPage)
      .mockRejectedValueOnce(new ApiError(500, 'ERROR', 'More failed'))
      .mockResolvedValueOnce(secondPage)
    render(<FeedScreen />)

    await waitFor(() => {
      expect(screen.getAllByTestId('feed-card')).toHaveLength(1)
    })
    fireEvent.click(screen.getByRole('button', { name: en.feed.loadMore }))

    await waitFor(() => {
      expect(screen.getByText('More failed')).toBeInTheDocument()
    })
    expect(screen.getAllByTestId('feed-card')).toHaveLength(1)

    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(screen.getAllByTestId('feed-card')).toHaveLength(2)
    })
  })

  it('refresh replaces the list with the first page', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValueOnce(firstPage).mockResolvedValueOnce(carolPage)
    render(<FeedScreen />)

    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.feed.refresh }))

    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })
    expect(screen.queryByText('Alice')).not.toBeInTheDocument()
    expect(feedApi.getFeed).toHaveBeenLastCalledWith()
  })

  it('does not poll: advancing fake timers does not fetch again', async () => {
    vi.useFakeTimers()
    vi.mocked(feedApi.getFeed).mockResolvedValue(firstPage)
    render(<FeedScreen />)
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(screen.getAllByTestId('feed-card')).toHaveLength(1)
    expect(feedApi.getFeed).toHaveBeenCalledTimes(1)

    act(() => {
      vi.advanceTimersByTime(120_000)
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(1)
  })

  it('pull-to-refresh at the top triggers a refresh', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValueOnce(firstPage).mockResolvedValueOnce(carolPage)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    const container = screen.getByTestId('feed-screen')
    fireEvent.touchStart(container, { touches: [{ clientY: 0 }] })
    fireEvent.touchMove(container, { touches: [{ clientY: 80 }] })
    expect(screen.getByText(en.feed.pullRefreshHint)).toBeInTheDocument()
    fireEvent.touchEnd(container, { changedTouches: [{ clientY: 80 }] })

    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(2)
  })

  it('pull-to-refresh treats a negative scrollY as the top', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValueOnce(firstPage).mockResolvedValueOnce(carolPage)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
    setScrollY(-5)
    const container = screen.getByTestId('feed-screen')
    fireEvent.touchStart(container, { touches: [{ clientY: 0 }] })
    fireEvent.touchMove(container, { touches: [{ clientY: 80 }] })
    fireEvent.touchEnd(container, { changedTouches: [{ clientY: 80 }] })

    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(2)
  })

  it('does not refresh on a short pull, on touch cancel, or when scrolled', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValue(firstPage)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
    const container = screen.getByTestId('feed-screen')

    fireEvent.touchStart(container, { touches: [{ clientY: 0 }] })
    fireEvent.touchMove(container, { touches: [{ clientY: 30 }] })
    fireEvent.touchEnd(container, { changedTouches: [{ clientY: 30 }] })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(1)

    fireEvent.touchStart(container, { touches: [{ clientY: 0 }] })
    fireEvent.touchMove(container, { touches: [{ clientY: 90 }] })
    fireEvent.touchCancel(container)
    expect(feedApi.getFeed).toHaveBeenCalledTimes(1)

    setScrollY(10)
    fireEvent.touchStart(container, { touches: [{ clientY: 0 }] })
    fireEvent.touchMove(container, { touches: [{ clientY: 90 }] })
    fireEvent.touchEnd(container, { changedTouches: [{ clientY: 90 }] })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(1)
  })

  it('prevents native touchmove only while pulling down at the top and cleans up', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValue(firstPage)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
    const container = screen.getByTestId('feed-screen')
    expect(container).toHaveClass('overscroll-y-contain')

    fireEvent.touchStart(container, { touches: [{ clientY: 0 }] })
    expect(dispatchNativeTouchMove(container, 80)).toBe(true)
    expect(dispatchNativeTouchMove(container, -10)).toBe(false)
    fireEvent.touchCancel(container)
    expect(dispatchNativeTouchMove(container, 80)).toBe(false)
    expect(feedApi.getFeed).toHaveBeenCalledTimes(1)
  })

  it('renders a secret-masked achievement with the fallback text', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValue({
      events: [
        makeEvent('e1', {
          type: 'ACHIEVEMENT',
          editionId: null,
          editionName: null,
          meta: { secret: true },
        }),
      ],
      nextCursor: null,
    })
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText(en.feed.achievementFallback)).toBeInTheDocument()
    })
  })

  it('renders special characters in actor names', async () => {
    vi.mocked(feedApi.getFeed).mockResolvedValue({
      events: [makeEvent('e1', { actorName: 'Émile Zola' })],
      nextCursor: null,
    })
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Émile Zola')).toBeInTheDocument()
    })
    expect(screen.getByText('ÉZ')).toBeInTheDocument()
  })

  it('refresh supersedes a pending load-more and drops its stale response', async () => {
    const more = deferred<FeedPage>()
    const refresh = deferred<FeedPage>()
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce(firstPage)
      .mockImplementationOnce(() => more.promise)
      .mockImplementationOnce(() => refresh.promise)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.feed.loadMore }))
    await waitFor(() => {
      expect(screen.getByText(en.feed.loadingMore)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.feed.refresh }))
    await waitFor(() => {
      expect(screen.getByText(en.feed.refreshing)).toBeInTheDocument()
    })
    expect(screen.queryByText(en.feed.loadingMore)).not.toBeInTheDocument()

    await act(async () => {
      refresh.resolve(carolPage)
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })

    await act(async () => {
      more.resolve(secondPage)
      await Promise.resolve()
    })
    expect(screen.queryByText('Bob')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('feed-card')).toHaveLength(1)
    expect(screen.queryByText(en.feed.loadingMore)).not.toBeInTheDocument()
    expect(screen.queryByText(en.feed.refreshing)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.feed.refresh })).not.toBeDisabled()
    expect(screen.getByText(en.feed.noMore)).toBeInTheDocument()
    expect(screen.getByTestId('feed-screen')).not.toHaveAttribute('aria-busy')
  })

  it('drops a stale load-more that resolves before a newer refresh', async () => {
    const more = deferred<FeedPage>()
    const refresh = deferred<FeedPage>()
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce(firstPage)
      .mockImplementationOnce(() => more.promise)
      .mockImplementationOnce(() => refresh.promise)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.feed.loadMore }))
    await waitFor(() => {
      expect(screen.getByText(en.feed.loadingMore)).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.feed.refresh }))

    await act(async () => {
      more.resolve(secondPage)
      await Promise.resolve()
    })
    expect(screen.queryByText('Bob')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('feed-card')).toHaveLength(1)

    await act(async () => {
      refresh.resolve(carolPage)
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })
    expect(screen.queryByText('Bob')).not.toBeInTheDocument()
    expect(screen.queryByText(en.feed.loadingMore)).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.feed.refresh })).not.toBeDisabled()
  })

  it('disables load more while refreshing and a click during refresh does not fetch', async () => {
    const refresh = deferred<FeedPage>()
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce(firstPage)
      .mockImplementationOnce(() => refresh.promise)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.feed.refresh }))
    await waitFor(() => {
      expect(screen.getByText(en.feed.refreshing)).toBeInTheDocument()
    })
    const loadMoreButton = screen.getByRole('button', { name: en.feed.loadMore })
    expect(loadMoreButton).toBeDisabled()
    fireEvent.click(loadMoreButton)
    expect(feedApi.getFeed).toHaveBeenCalledTimes(2)

    await act(async () => {
      refresh.resolve({ events: [makeEvent('e9', { actorName: 'Carol' })], nextCursor: 'cursor-2' })
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: en.feed.loadMore })).not.toBeDisabled()
  })

  it('does not pull-to-refresh while a load-more is pending', async () => {
    const more = deferred<FeedPage>()
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce(firstPage)
      .mockImplementationOnce(() => more.promise)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: en.feed.loadMore }))
    await waitFor(() => {
      expect(screen.getByText(en.feed.loadingMore)).toBeInTheDocument()
    })

    const container = screen.getByTestId('feed-screen')
    fireEvent.touchStart(container, { touches: [{ clientY: 0 }] })
    fireEvent.touchMove(container, { touches: [{ clientY: 90 }] })
    fireEvent.touchEnd(container, { changedTouches: [{ clientY: 90 }] })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(2)

    await act(async () => {
      more.resolve(secondPage)
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getAllByTestId('feed-card')).toHaveLength(2)
    })
  })

  it('guards a rapid double refresh tap and allows refreshing again afterwards', async () => {
    const firstRefresh = deferred<FeedPage>()
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce(firstPage)
      .mockImplementationOnce(() => firstRefresh.promise)
      .mockResolvedValueOnce({
        events: [makeEvent('e10', { actorName: 'Dave' })],
        nextCursor: null,
      })
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    const refreshButton = screen.getByRole('button', { name: en.feed.refresh })
    fireEvent.click(refreshButton)
    fireEvent.click(refreshButton)
    expect(feedApi.getFeed).toHaveBeenCalledTimes(2)

    await act(async () => {
      firstRefresh.resolve(carolPage)
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.feed.refresh }))
    await waitFor(() => {
      expect(screen.getByText('Dave')).toBeInTheDocument()
    })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(3)
    expect(screen.getByRole('button', { name: en.feed.refresh })).not.toBeDisabled()
  })

  it('shows a refresh error on a non-empty feed and retry refreshes, not load-more', async () => {
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce(firstPage)
      .mockRejectedValueOnce(new ApiError(500, 'ERROR', 'Refresh failed'))
      .mockResolvedValueOnce(carolPage)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.feed.refresh }))
    await waitFor(() => {
      expect(screen.getByText('Refresh failed')).toBeInTheDocument()
    })
    expect(screen.getByText('Alice')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.feed.loadMore })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(3)
    expect(feedApi.getFeed).toHaveBeenLastCalledWith()
  })

  it('does not clear loading when a superseded initial request settles while the current one is pending', async () => {
    const first = deferred<FeedPage>()
    const second = deferred<FeedPage>()
    vi.mocked(feedApi.getFeed)
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
    // StrictMode double-mounts effects in development: the first effect's
    // request is superseded by the second effect's request.
    render(
      <StrictMode>
        <FeedScreen />
      </StrictMode>,
    )
    expect(feedApi.getFeed).toHaveBeenCalledTimes(2)
    expect(screen.getByTestId('feed-screen')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: en.feed.refresh })).toBeDisabled()
    expect(screen.getByText(en.feed.loading)).toBeInTheDocument()

    await act(async () => {
      first.resolve(firstPage)
      await Promise.resolve()
    })
    // Superseded request must not clear loading/aria-busy, reopen the
    // refresh guard, or render its (stale) page.
    expect(screen.getByTestId('feed-screen')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByRole('button', { name: en.feed.refresh })).toBeDisabled()
    expect(screen.getByText(en.feed.loading)).toBeInTheDocument()
    expect(screen.queryByText('Alice')).not.toBeInTheDocument()

    await act(async () => {
      second.resolve(carolPage)
      await Promise.resolve()
    })
    await waitFor(() => {
      expect(screen.getByText('Carol')).toBeInTheDocument()
    })
    expect(screen.queryByText('Alice')).not.toBeInTheDocument()
    expect(screen.getByTestId('feed-screen')).not.toHaveAttribute('aria-busy')
    expect(screen.getByRole('button', { name: en.feed.refresh })).not.toBeDisabled()
  })

  it('shows a refresh error on an empty feed and retry refreshes', async () => {
    vi.mocked(feedApi.getFeed)
      .mockResolvedValueOnce({ events: [], nextCursor: null })
      .mockRejectedValueOnce(new ApiError(500, 'ERROR', 'Refresh failed'))
      .mockResolvedValueOnce(firstPage)
    render(<FeedScreen />)
    await waitFor(() => {
      expect(screen.getByText(en.feed.empty)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.feed.refresh }))
    await waitFor(() => {
      expect(screen.getByText('Refresh failed')).toBeInTheDocument()
    })
    expect(screen.getByText(en.feed.empty)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
    expect(feedApi.getFeed).toHaveBeenCalledTimes(3)
    expect(feedApi.getFeed).toHaveBeenLastCalledWith()
  })
})
