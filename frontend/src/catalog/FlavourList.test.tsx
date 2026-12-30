import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import FlavourList from './FlavourList'
import * as catalogApi from '../api/catalog'
import * as router from '../app/router'
import type { BrandDetail, ContentRevision, FlavourWithCounts } from '../api/catalog'

vi.mock('../api/catalog')
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))

function makeFlavour(
  overrides: Partial<FlavourWithCounts> & { id: string; name: string },
): FlavourWithCounts {
  return {
    brandId: 'b1',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    editionCount: 2,
    ownedEditionCount: 0,
    ...overrides,
  }
}

function makeBrand(overrides: Partial<BrandDetail> & { id: string; name: string }): BrandDetail {
  return {
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    flavours: [],
    ownedEditionCount: 0,
    ...overrides,
  }
}

describe('FlavourList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // RevisionHistory renders on load; keep its fetch resolved so existing tests stay green.
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue([])
    vi.mocked(catalogApi.updateBrandName).mockImplementation(async (id: string, name: string) => ({
      id,
      name,
      normalizedName: name.toLowerCase(),
      source: 'OURS' as const,
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    }))
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getBrand).mockReturnValue(new Promise(() => {}))
    render(<FlavourList brandId="b1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading brand…')
  })

  it('renders flavour list with progress text', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 3,
        flavours: [
          makeFlavour({ id: 'f1', name: 'Original', editionCount: 5, ownedEditionCount: 2 }),
          makeFlavour({ id: 'f2', name: 'Zero', editionCount: 3, ownedEditionCount: 1 }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    // Brand progress = sum of edition counts (8), owned = 3
    expect(screen.getByText('3 of 8')).toBeInTheDocument()
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.getByText('2 of 5')).toBeInTheDocument()
    expect(screen.getByText('Zero')).toBeInTheDocument()
    expect(screen.getByText('1 of 3')).toBeInTheDocument()
  })

  it('shows empty state when brand has no flavours', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Empty Brand', flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('No flavours for this brand yet.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getBrand).mockRejectedValue(new Error('Network down'))
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Failed to load the catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('calls navigate with encoded flavour id when a flavour is tapped', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavours: [makeFlavour({ id: 'f-1', name: 'Original' })],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open flavour Original' }))
    expect(router.navigate).toHaveBeenCalledWith('/catalog/flavours/f-1')
  })

  it('encodes special characters in flavour id when navigating', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        flavours: [makeFlavour({ id: 'f with spaces', name: 'Test Flavour' })],
      }),
    )
    render(<FlavourList brandId="b1" />)

    const button = await screen.findByRole('button', { name: 'Open flavour Test Flavour' })
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith('/catalog/flavours/f%20with%20spaces')
  })

  it('updates progress when component remounts with updated API response (after find created)', async () => {
    // First render: brand owned = 0, flavour f1 owned = 0 of 2, f2 owned = 0 of 3.
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 0,
        flavours: [
          makeFlavour({ id: 'f1', name: 'Original', editionCount: 2, ownedEditionCount: 0 }),
          makeFlavour({ id: 'f2', name: 'Zero', editionCount: 3, ownedEditionCount: 0 }),
        ],
      }),
    )
    const { unmount } = render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    // Brand aggregate progress is distinct from each flavour's progress.
    expect(screen.getByText('0 of 5')).toBeInTheDocument()
    expect(screen.getByText('0 of 2')).toBeInTheDocument()
    expect(screen.getByText('0 of 3')).toBeInTheDocument()

    unmount()

    // Second render: brand owned = 1, flavour f1 owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({
        id: 'b1',
        name: 'Red Bull',
        ownedEditionCount: 1,
        flavours: [
          makeFlavour({ id: 'f1', name: 'Original', editionCount: 2, ownedEditionCount: 1 }),
          makeFlavour({ id: 'f2', name: 'Zero', editionCount: 3, ownedEditionCount: 0 }),
        ],
      }),
    )
    render(<FlavourList brandId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('1 of 5')).toBeInTheDocument()
    expect(screen.getByText('1 of 2')).toBeInTheDocument()
    expect(screen.getByText('0 of 3')).toBeInTheDocument()
  })

  it('saves a trimmed name, reloads the brand and refetches revision history', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    render(<FlavourList brandId="b1" />)

    await screen.findByRole('button', { name: 'Edit name' })
    expect(catalogApi.getBrand).toHaveBeenCalledTimes(1)

    screen.getByRole('button', { name: 'Edit name' }).click()
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: '  Monster  ' } })
    screen.getByRole('button', { name: 'Save' }).click()

    await waitFor(() => {
      expect(catalogApi.updateBrandName).toHaveBeenCalledWith('b1', 'Monster')
    })
    // Brand reloaded and revision history refetched (refreshKey bumped).
    await waitFor(() => {
      expect(catalogApi.getBrand).toHaveBeenCalledTimes(2)
      expect(catalogApi.getBrandRevisions).toHaveBeenCalledTimes(2)
    })
  })

  it('shows an error message when saving the name fails', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.updateBrandName).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Server exploded'),
    )
    render(<FlavourList brandId="b1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Edit name' }))
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Monster' } })
    screen.getByRole('button', { name: 'Save' }).click()

    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })

  it('renders revision history with revisions', async () => {
    const revisions: ContentRevision[] = [
      {
        id: 'r1',
        entityType: 'BRAND',
        entityId: 'b1',
        fieldName: 'name',
        oldValue: 'Red Bull',
        newValue: 'Monster',
        changedBy: 'u2',
        changedByName: 'Bob',
        changedAt: '2026-01-02T00:00:00.000Z',
      },
    ]
    vi.mocked(catalogApi.getBrand).mockResolvedValue(
      makeBrand({ id: 'b1', name: 'Red Bull', flavours: [] }),
    )
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue(revisions)
    render(<FlavourList brandId="b1" />)

    expect(await screen.findByRole('heading', { name: 'Revision history' })).toBeInTheDocument()
    // Scope to the history card so old/new values cannot match elsewhere.
    const history = screen.getByTestId('revision-history')
    await waitFor(() => {
      expect(within(history).getByText('Bob')).toBeInTheDocument()
      expect(within(history).getByText('Red Bull')).toBeInTheDocument()
      expect(within(history).getByText('Monster')).toBeInTheDocument()
    })
  })
})
