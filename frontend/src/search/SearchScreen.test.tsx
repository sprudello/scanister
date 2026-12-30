import { act, fireEvent, render, screen } from '@testing-library/react'
import SearchScreen from './SearchScreen'
import { en } from '../i18n/en'
import { navigate } from '../app/router'
import type { StoredEdition, StoredFind, StoredUser } from '../offline/schema'

const { getCatalogueStoreMock } = vi.hoisted(() => ({ getCatalogueStoreMock: vi.fn() }))
vi.mock('../offline/CatalogueStore', () => ({ getCatalogueStore: getCatalogueStoreMock }))
vi.mock('../app/router', () => ({ navigate: vi.fn() }))

const BASE_TIME = '2026-01-01T00:00:00Z'

const USERS: StoredUser[] = [
  { id: 'u1', displayName: 'Alice', role: 'ADMIN', active: true, formerMember: false },
  { id: 'u2', displayName: 'Bob', role: 'MEMBER', active: true, formerMember: false },
  { id: 'u4', displayName: 'Carol', role: 'MEMBER', active: true, formerMember: false },
  { id: 'u3', displayName: 'Former', role: 'MEMBER', active: false, formerMember: true },
]

function makeEdition(
  overrides: Partial<StoredEdition> & Pick<StoredEdition, 'id' | 'name'>,
): StoredEdition {
  return {
    flavourId: '',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    mergedIntoId: null,
    deleted: false,
    deletedAt: null,
    canonicalId: overrides.id,
    eans: [],
    ownerCount: 0,
    discovererId: null,
    discovererName: null,
    titlePhotoId: null,
    places: [],
    brandName: '',
    flavourName: '',
    searchText: '',
    ...overrides,
  }
}

const EDITIONS = [
  makeEdition({
    id: 'e1',
    name: 'Original 250ml',
    brandName: 'Red Bull',
    flavourName: 'Original',
    flavourId: 'f1',
    eans: ['9002490100070'],
    places: [
      {
        userId: 'u2',
        displayName: 'Bob',
        placeText: 'Zurich',
        placeCountry: 'CH',
        foundAt: '2026-02-10T00:00:00Z',
      },
    ],
    ownerCount: 1,
    discovererId: 'u1',
    discovererName: 'Alice',
    titlePhotoId: 'photo-1',
    createdAt: '2026-01-01T00:00:00Z',
  }),
  makeEdition({
    id: 'e2',
    name: 'Classic',
    brandName: 'Coca-Cola',
    flavourName: 'Classic',
    flavourId: 'f2',
    eans: ['5449000000996'],
    places: [
      {
        userId: 'u2',
        displayName: 'Bob',
        placeText: 'Berlin',
        placeCountry: 'DE',
        foundAt: '2026-03-01T00:00:00Z',
      },
    ],
    ownerCount: 3,
    discovererId: 'u2',
    discovererName: 'Bob',
    createdAt: '2026-01-02T00:00:00Z',
  }),
  makeEdition({
    id: 'e3',
    name: 'Club-Mate',
    brandName: 'Club-Mate',
    flavourName: 'Mate',
    flavourId: 'f3',
    createdAt: '2026-01-03T00:00:00Z',
  }),
  makeEdition({
    id: 'e4',
    name: 'Crème Brûlée',
    brandName: 'Müllers',
    flavourName: 'Dessert',
    flavourId: 'f4',
    ownerCount: 2,
    discovererId: 'u4',
    discovererName: 'Carol',
    createdAt: '2026-01-04T00:00:00Z',
  }),
] as StoredEdition[]

const FINDS = [
  {
    id: 'find-1',
    editionId: 'e1',
    photoId: 'photo-1',
    clientFoundAt: null,
    effectiveFoundAt: '2026-02-15T00:00:00Z',
    receivedAt: '2026-02-15T00:00:00Z',
    placeText: 'Zurich',
    placeCountry: 'CH',
    discoveryBonus: 10,
    isDiscoverer: true,
    createdAt: '2026-02-15T00:00:00Z',
  },
] as StoredFind[]

function makeStore(editions = EDITIONS, finds = FINDS) {
  return {
    listEditions: vi.fn(async () => editions),
    listCollection: vi.fn(async () => finds),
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

/** Ids of the currently rendered result rows, in display order. */
function rowIds(): string[] {
  return screen
    .queryAllByRole('button', { name: /^Open edition/ })
    .map((b) => b.getAttribute('data-testid') ?? '')
}

describe('SearchScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCatalogueStoreMock.mockResolvedValue(makeStore())
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('renders the search screen with newest-first rows, rarity hints and owned badge', async () => {
    render(<SearchScreen />)

    const input = await screen.findByLabelText(en.search.inputLabel)
    expect(input).toHaveAttribute('placeholder', en.search.placeholder)
    expect(input).toHaveAttribute('maxlength', '200')
    expect(screen.getByRole('heading', { level: 1, name: en.search.title })).toBeInTheDocument()
    expect(screen.getByRole('list', { name: en.search.resultsLabel })).toBeInTheDocument()

    // Default sort is newest first: e2 (place 2026-03-01), e1 (find 2026-02-15),
    // e4 (created 2026-01-04), e3 (created 2026-01-03).
    expect(rowIds()).toEqual([
      'search-result-e2',
      'search-result-e1',
      'search-result-e4',
      'search-result-e3',
    ])

    // Brand · flavour subtitle and edition name.
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
    expect(screen.getByText('Original 250ml')).toBeInTheDocument()
    expect(screen.getByText('Coca-Cola · Classic')).toBeInTheDocument()
    expect(screen.getByText('Classic')).toBeInTheDocument()

    // Rarity hints (M=3 active members): e1 owners=1 -> 5, e2 owners=3 -> 1,
    // e4 owners=2 -> 3, e3 owners=0 -> no-owners text.
    expect(screen.getByTestId('search-rarity-e1')).toHaveTextContent('★ Rarity 5')
    expect(screen.getByTestId('search-rarity-e2')).toHaveTextContent('★ Rarity 1')
    expect(screen.getByTestId('search-rarity-e4')).toHaveTextContent('★ Rarity 3')
    expect(screen.getByTestId('search-rarity-e3')).toHaveTextContent(en.search.noOwners)

    // Owned badge only inside the e1 row.
    const e1Row = screen.getByTestId('search-result-e1')
    expect(e1Row).toHaveTextContent(en.search.ownedBadge)
    expect(screen.getAllByText(en.search.ownedBadge)).toHaveLength(1)

    // Title photo preview for e1; placeholders for the others.
    const img = e1Row.querySelector('img')
    expect(img).not.toBeNull()
    expect(img).toHaveAttribute('src', '/api/photos/photo-1/preview')
    expect(screen.getByTestId('search-placeholder-e2')).toBeInTheDocument()
    expect(screen.getByTestId('search-placeholder-e3')).toBeInTheDocument()
    expect(screen.getByTestId('search-placeholder-e4')).toBeInTheDocument()

    // Rows are big tap targets.
    for (const button of screen.getAllByRole('button', { name: /^Open edition/ })) {
      expect(button.className).toContain('min-h-11')
    }

    // Accessible names combine the sr-only "Open edition" prefix with the row content.
    expect(
      screen.getByRole('button', {
        name: /Open edition.*Red Bull · Original.*Original 250ml.*Rarity 5.*In my collection/,
      }),
    ).toBeInTheDocument()
    // The non-owned e3 row's accessible name matches the expected pattern.
    const e3Row = screen.getByTestId('search-result-e3')
    expect(e3Row).toHaveAccessibleName(/Open edition.*Club-Mate · Mate.*No owners yet/)
    expect(e3Row).not.toHaveAccessibleName(/In my collection/)
  })

  it('falls back to the placeholder when a row image fails to load', async () => {
    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    const e1Row = screen.getByTestId('search-result-e1')
    const img = e1Row.querySelector('img')
    expect(img).not.toBeNull()

    fireEvent.error(img!)

    expect(screen.getByTestId('search-placeholder-e1')).toBeInTheDocument()
    expect(e1Row.querySelector('img')).toBeNull()
  })

  it('navigates to the edition page when a row is clicked', async () => {
    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    fireEvent.click(screen.getByTestId('search-result-e1'))

    expect(vi.mocked(navigate)).toHaveBeenCalledWith('/editions/e1')
  })

  it('debounces the query, tolerates typos and accents, and applies only the last keystroke', async () => {
    vi.useFakeTimers()
    render(<SearchScreen />)

    // Flush the async store load so the input renders.
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    const input = screen.getByLabelText(en.search.inputLabel)

    fireEvent.change(input, { target: { value: 'red bul' } })
    expect(rowIds()).toHaveLength(4)

    // Before the debounce elapses nothing changes.
    await act(async () => {
      vi.advanceTimersByTime(199)
    })
    expect(rowIds()).toHaveLength(4)

    // Typo-tolerant match: only e1 (Red Bull · Original).
    await act(async () => {
      vi.advanceTimersByTime(1)
    })
    expect(rowIds()).toEqual(['search-result-e1'])

    // Accent-insensitive match: 'creme' finds Crème Brûlée.
    fireEvent.change(input, { target: { value: 'creme' } })
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(rowIds()).toEqual(['search-result-e4'])

    // Rapid typing within the debounce window: only the last query applies.
    fireEvent.change(input, { target: { value: 'zzz' } })
    fireEvent.change(input, { target: { value: 'club' } })
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(rowIds()).toEqual(['search-result-e3'])
  })

  it('combines filter chips with AND semantics', async () => {
    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    const haveChip = screen.getByRole('button', { name: en.search.filters.have })
    const rareChip = screen.getByRole('button', { name: en.search.filters.rare })
    const missChip = screen.getByRole('button', { name: en.search.filters.miss })
    const nobodyChip = screen.getByRole('button', { name: en.search.filters.nobody })
    const discoveredByMeChip = screen.getByRole('button', {
      name: en.search.filters.discoveredByMe,
    })

    // 'I have it': only the owned e1.
    fireEvent.click(haveChip)
    expect(rowIds()).toEqual(['search-result-e1'])

    // 'Rare' on top: e1 has rarity 5, so it stays; both chips pressed.
    fireEvent.click(rareChip)
    expect(rowIds()).toEqual(['search-result-e1'])
    expect(haveChip).toHaveAttribute('aria-pressed', 'true')
    expect(rareChip).toHaveAttribute('aria-pressed', 'true')

    // 'I miss it' AND 'I have it' is contradictory: no results.
    fireEvent.click(missChip)
    expect(screen.getByText(en.search.noResults)).toBeInTheDocument()

    // Unpress 'I have it': rare + miss remain, but e2 (rarity 1), e4 (rarity 3) and
    // e3 (rarity 0) are not rare, so the AND combination still yields nothing.
    fireEvent.click(haveChip)
    expect(screen.getByText(en.search.noResults)).toBeInTheDocument()

    // rare off: only 'miss' remains -> not-owned editions in newest order
    // (e2 2026-03-01, e4 2026-01-04, e3 2026-01-03).
    fireEvent.click(rareChip)
    expect(rowIds()).toEqual(['search-result-e2', 'search-result-e4', 'search-result-e3'])

    // miss off: nobody on the filters -> all four editions.
    fireEvent.click(missChip)
    expect(rowIds()).toHaveLength(4)

    // nobody on: only e3 has no owners.
    fireEvent.click(nobodyChip)
    expect(rowIds()).toEqual(['search-result-e3'])

    // nobody off, discoveredByMe on: only e1 was discovered by u1 (Alice).
    fireEvent.click(nobodyChip)
    fireEvent.click(discoveredByMeChip)
    expect(rowIds()).toEqual(['search-result-e1'])

    // All filters off again: full list.
    fireEvent.click(discoveredByMeChip)
    expect(rowIds()).toHaveLength(4)
  })

  it('reorders results via the sort control and combines with filters', async () => {
    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    const select = screen.getByLabelText(en.search.sortLabel)

    // Default 'best' behaves as newest.
    expect(rowIds()).toEqual([
      'search-result-e2',
      'search-result-e1',
      'search-result-e4',
      'search-result-e3',
    ])

    fireEvent.change(select, { target: { value: 'rarest' } })
    expect(rowIds()).toEqual([
      'search-result-e1',
      'search-result-e4',
      'search-result-e2',
      'search-result-e3',
    ])

    // Name sort compares brand first: Club-Mate, Coca-Cola, Müllers, Red Bull.
    fireEvent.change(select, { target: { value: 'name' } })
    expect(rowIds()).toEqual([
      'search-result-e3',
      'search-result-e2',
      'search-result-e4',
      'search-result-e1',
    ])

    // Back to 'best': newest order again.
    fireEvent.change(select, { target: { value: 'best' } })
    expect(rowIds()).toEqual([
      'search-result-e2',
      'search-result-e1',
      'search-result-e4',
      'search-result-e3',
    ])

    // Filter + sort combined: rare (rarity >= 4) leaves only e1.
    fireEvent.click(screen.getByRole('button', { name: en.search.filters.rare }))
    fireEvent.change(select, { target: { value: 'name' } })
    expect(rowIds()).toEqual(['search-result-e1'])
  })

  it('orders newest by earliest discoveredAt (earliest of find effectiveFoundAt and place foundAt)', async () => {
    const editions = EDITIONS.map((edition) =>
      edition.id === 'e1'
        ? makeEdition({
            ...edition,
            places: [
              {
                userId: 'u2',
                displayName: 'Bob',
                placeText: 'Zurich',
                placeCountry: 'CH',
                foundAt: '2025-12-01T00:00:00Z',
              },
            ],
          })
        : edition,
    )
    const finds = FINDS.map((find) =>
      find.editionId === 'e1' ? { ...find, effectiveFoundAt: '2026-12-01T00:00:00Z' } : find,
    ) as StoredFind[]
    getCatalogueStoreMock.mockResolvedValue(makeStore(editions, finds))

    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    // e1's discoveredAt is the earliest of its place foundAt (2025-12-01) and its
    // find effectiveFoundAt (2026-12-01), so e1 sorts last.
    expect(rowIds()).toEqual([
      'search-result-e2',
      'search-result-e4',
      'search-result-e3',
      'search-result-e1',
    ])
  })

  it('orders non-empty queries by relevance with default best sort', async () => {
    const editions: StoredEdition[] = [
      makeEdition({
        id: 'e10',
        name: 'Classic',
        brandName: 'BrandA',
        flavourName: 'F',
        createdAt: '2020-01-01T00:00:00Z',
      }),
      makeEdition({
        id: 'e11',
        name: 'Classic Extra',
        brandName: 'BrandA',
        flavourName: 'F',
        createdAt: '2026-01-01T00:00:00Z',
      }),
    ]
    getCatalogueStoreMock.mockResolvedValue(makeStore(editions, []))

    vi.useFakeTimers()
    render(<SearchScreen />)

    // Flush the async store load so the input renders.
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    // Empty query: default newest order (e11 2026, e10 2020).
    expect(rowIds()).toEqual(['search-result-e11', 'search-result-e10'])

    // Default sort stays 'best'; a non-empty query switches to relevance ranking.
    const select = screen.getByLabelText(en.search.sortLabel)
    expect(select).toHaveValue('best')

    // Non-empty query: relevance order (exact name match beats prefix match).
    fireEvent.change(screen.getByLabelText(en.search.inputLabel), { target: { value: 'classic' } })
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(rowIds()).toEqual(['search-result-e10', 'search-result-e11'])
  })

  it('displays a STANDARD stored edition with its flavour name and finds it by flavour/brand', async () => {
    const editions: StoredEdition[] = [
      makeEdition({
        id: 'e-std',
        name: 'Standard',
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionType: 'STANDARD',
        createdAt: '2026-01-01T00:00:00Z',
      }),
    ]
    getCatalogueStoreMock.mockResolvedValue(makeStore(editions, []))

    vi.useFakeTimers({ shouldAdvanceTime: true })
    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    // The row shows the flavour name; the raw 'Standard' never appears.
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.queryByText('Standard')).not.toBeInTheDocument()

    // Found by flavour name.
    fireEvent.change(screen.getByLabelText(en.search.inputLabel), { target: { value: 'original' } })
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(rowIds()).toEqual(['search-result-e-std'])

    // Found by brand name.
    fireEvent.change(screen.getByLabelText(en.search.inputLabel), { target: { value: 'red bull' } })
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(rowIds()).toEqual(['search-result-e-std'])

    // The raw name is not searchable for a STANDARD edition.
    fireEvent.change(screen.getByLabelText(en.search.inputLabel), { target: { value: 'standard' } })
    await act(async () => {
      vi.advanceTimersByTime(200)
    })
    expect(rowIds()).toHaveLength(0)
  })

  it('sorts by name using the display name for STANDARD editions', async () => {
    // Same brand and flavour, different display names: the STANDARD edition shows
    // its flavour name 'Alpha', the SPECIAL keeps its own name 'Beta Edition'.
    // Name sort must use the display names, so 'Alpha' sorts first.
    const editions: StoredEdition[] = [
      makeEdition({
        id: 'e-special',
        name: 'Beta Edition',
        brandName: 'BrandB',
        flavourName: 'Alpha',
        editionType: 'SPECIAL',
        createdAt: '2026-01-02T00:00:00Z',
      }),
      makeEdition({
        id: 'e-standard',
        name: 'Standard',
        brandName: 'BrandB',
        flavourName: 'Alpha',
        editionType: 'STANDARD',
        createdAt: '2026-01-01T00:00:00Z',
      }),
    ]
    getCatalogueStoreMock.mockResolvedValue(makeStore(editions, []))

    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    const select = screen.getByLabelText(en.search.sortLabel)
    fireEvent.change(select, { target: { value: 'name' } })

    // Display name 'Alpha' (STANDARD) sorts before 'Beta Edition' (SPECIAL).
    expect(rowIds()).toEqual(['search-result-e-standard', 'search-result-e-special'])
  })

  it('displays a SPECIAL stored edition with its own name unchanged', async () => {
    const editions: StoredEdition[] = [
      makeEdition({
        id: 'e-special',
        name: 'Summer Edition',
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionType: 'SPECIAL',
        createdAt: '2026-01-01T00:00:00Z',
      }),
    ]
    getCatalogueStoreMock.mockResolvedValue(makeStore(editions, []))

    render(<SearchScreen />)
    await screen.findByLabelText(en.search.inputLabel)

    // SPECIAL keeps its own name; the flavour name is only in the subtitle.
    expect(screen.getByText('Summer Edition')).toBeInTheDocument()
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
  })
})
