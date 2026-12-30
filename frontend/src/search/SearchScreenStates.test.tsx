import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoredEdition, StoredUser } from '../offline/schema'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { en } from '../i18n/en'
import SearchScreen from './SearchScreen'

const { getCatalogueStoreMock } = vi.hoisted(() => ({ getCatalogueStoreMock: vi.fn() }))
vi.mock('../offline/CatalogueStore', () => ({ getCatalogueStore: getCatalogueStoreMock }))
vi.mock('../app/router', () => ({ navigate: vi.fn() }))

const USERS = [
  { id: 'u1', displayName: 'Alice', role: 'ADMIN', active: true, formerMember: false },
] as StoredUser[]

const ONE_EDITION = {
  id: 'e1',
  flavourId: 'f1',
  name: 'Original 250ml',
  normalizedName: 'original 250ml',
  brandName: 'Red Bull',
  flavourName: 'Original',
  searchText: '',
  source: 'OURS',
  createdBy: 'u1',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  mergedIntoId: null,
  deleted: false,
  deletedAt: null,
  canonicalId: 'e1',
  eans: [],
  ownerCount: 1,
  discovererId: 'u1',
  discovererName: 'Alice',
  titlePhotoId: null,
  places: [],
} as StoredEdition

function makeStore(editions: StoredEdition[] = [ONE_EDITION]) {
  return {
    listEditions: vi.fn(async () => editions),
    listCollection: vi.fn(async () => []),
    listUsers: vi.fn(async () => USERS),
    getMeta: vi.fn(async () => ({
      key: 'sync',
      cursor: 1,
      serverTime: '2026-12-30T12:00:00Z',
      lastSyncedAt: '2026-12-30T12:00:00Z',
      userId: 'u1',
      schemaVersion: 1,
    })),
  }
}

describe('SearchScreen states', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the loading state until the catalogue store resolves', async () => {
    let resolveStore!: (store: ReturnType<typeof makeStore>) => void
    getCatalogueStoreMock.mockReturnValue(
      new Promise((resolve) => {
        resolveStore = resolve
      }),
    )

    render(<SearchScreen />)

    expect(screen.getByText(en.search.loading)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: en.search.title })).toBeInTheDocument()

    await act(async () => {
      resolveStore(makeStore())
    })

    await waitFor(() => {
      expect(screen.getByTestId('search-result-e1')).toBeInTheDocument()
    })
    expect(screen.getByLabelText(en.search.inputLabel)).toBeInTheDocument()
  })

  it('shows an error state with a working Retry button when the store fails', async () => {
    getCatalogueStoreMock.mockRejectedValueOnce(new Error('store failed'))

    render(<SearchScreen />)

    await screen.findByText(en.search.loadFailed)
    expect(screen.getByRole('button', { name: en.common.retry })).toBeInTheDocument()
    expect(screen.queryByLabelText(en.search.inputLabel)).not.toBeInTheDocument()

    getCatalogueStoreMock.mockResolvedValue(makeStore())

    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))

    await waitFor(() => {
      expect(screen.getByTestId('search-result-e1')).toBeInTheDocument()
    })
    expect(screen.queryByText(en.search.loadFailed)).not.toBeInTheDocument()
  })

  it('retries successfully when listEditions rejects once', async () => {
    const store = makeStore()
    store.listEditions.mockRejectedValueOnce(new Error('x')).mockResolvedValue([ONE_EDITION])
    getCatalogueStoreMock.mockResolvedValue(store)

    render(<SearchScreen />)

    await screen.findByText(en.search.loadFailed)
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))

    await waitFor(() => {
      expect(store.listEditions).toHaveBeenCalledTimes(2)
    })
    expect(screen.getByTestId('search-result-e1')).toBeInTheDocument()
    expect(screen.queryByText(en.search.loadFailed)).not.toBeInTheDocument()
  })

  it('shows the empty catalogue message when there are no editions', async () => {
    getCatalogueStoreMock.mockResolvedValue(makeStore([]))

    render(<SearchScreen />)

    await screen.findByText(en.search.emptyCatalogue)
    expect(screen.getByLabelText(en.search.inputLabel)).toBeInTheDocument()
    expect(screen.queryByRole('list', { name: en.search.resultsLabel })).not.toBeInTheDocument()
  })

  it('shows the no results message for a query that matches nothing', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    getCatalogueStoreMock.mockResolvedValue(makeStore())

    render(<SearchScreen />)

    await screen.findByLabelText(en.search.inputLabel)

    const input = screen.getByLabelText(en.search.inputLabel)
    fireEvent.change(input, { target: { value: 'zzzzzz' } })

    act(() => {
      vi.advanceTimersByTime(200)
    })

    expect(screen.getByText(en.search.noResults)).toBeInTheDocument()
    expect(screen.queryAllByRole('button', { name: /^Open edition / })).toHaveLength(0)
  })

  it('shows the offline indicator when the offline prop is set and hides it online', async () => {
    getCatalogueStoreMock.mockResolvedValue(makeStore())

    const { unmount } = render(<SearchScreen offline />)
    await screen.findByText(en.search.offline)

    await waitFor(() => {
      expect(screen.getByTestId('search-result-e1')).toBeInTheDocument()
    })
    expect(screen.getByText(en.search.offline)).toBeInTheDocument()
    unmount()

    render(<SearchScreen />)
    await waitFor(() => {
      expect(screen.getByTestId('search-result-e1')).toBeInTheDocument()
    })
    expect(screen.queryByText(en.search.offline)).not.toBeInTheDocument()
  })

  it('follows browser offline and online events', async () => {
    getCatalogueStoreMock.mockResolvedValue(makeStore())

    render(<SearchScreen />)

    await waitFor(() => {
      expect(screen.getByTestId('search-result-e1')).toBeInTheDocument()
    })
    expect(screen.queryByText(en.search.offline)).not.toBeInTheDocument()

    act(() => {
      fireEvent(window, new Event('offline'))
    })
    expect(screen.getByText(en.search.offline)).toBeInTheDocument()

    act(() => {
      fireEvent(window, new Event('online'))
    })
    expect(screen.queryByText(en.search.offline)).not.toBeInTheDocument()
  })

  it('refreshes results when the catalogue-updated event fires after sync', async () => {
    getCatalogueStoreMock.mockResolvedValue(makeStore([ONE_EDITION]))

    render(<SearchScreen />)

    await waitFor(() => {
      expect(screen.getByTestId('search-result-e1')).toBeInTheDocument()
    })
    expect(screen.getByText('Original 250ml')).toBeInTheDocument()

    const UPDATED_EDITION = {
      ...ONE_EDITION,
      name: 'Original 250ml Updated',
      normalizedName: 'original 250ml updated',
    } as StoredEdition

    getCatalogueStoreMock.mockResolvedValue(makeStore([UPDATED_EDITION]))

    await act(async () => {
      window.dispatchEvent(new Event(CATALOGUE_UPDATED_EVENT))
    })

    await waitFor(() => {
      expect(screen.getByText('Original 250ml Updated')).toBeInTheDocument()
    })
    expect(screen.queryByText(en.search.loading)).not.toBeInTheDocument()
    expect(getCatalogueStoreMock).toHaveBeenCalledTimes(2)
  })
})
