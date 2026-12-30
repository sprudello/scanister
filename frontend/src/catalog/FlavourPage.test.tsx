import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import FlavourPage from './FlavourPage'
import * as catalogApi from '../api/catalog'
import * as router from '../app/router'
import type { FlavourDetail, EditionSummary } from '../api/catalog'

vi.mock('../api/catalog')
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))

function makeEdition(
  overrides: Partial<EditionSummary> & { id: string; name: string },
): EditionSummary {
  return {
    flavourId: 'f1',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeFlavour(
  overrides: Partial<FlavourDetail> & { id: string; name: string },
): FlavourDetail {
  return {
    brandId: 'b1',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    brandName: 'Red Bull',
    editions: [],
    ownedEditionCount: 0,
    ...overrides,
  }
}

describe('FlavourPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getFlavour).mockReturnValue(new Promise(() => {}))
    render(<FlavourPage flavourId="f1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading flavour…')
  })

  it('renders header with brand name, flavour name and progress', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        brandName: 'Red Bull',
        ownedEditionCount: 2,
        editions: [
          makeEdition({ id: 'e1', name: '330ml' }),
          makeEdition({ id: 'e2', name: '500ml' }),
        ],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('Original')).toBeInTheDocument()
    expect(screen.getByText('2 of 2')).toBeInTheDocument()
  })

  it('renders editions with photos first and placeholders', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [
          makeEdition({ id: 'e-no-photo', name: 'Beta' }),
          makeEdition({ id: 'e-photo', name: 'Alpha', titlePhotoId: 'p1' }),
        ],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Alpha')).toBeInTheDocument()
    })
    // Photos first: Alpha has a photo, Beta does not.
    const names = screen.getAllByRole('img').map((img) => img.getAttribute('alt'))
    expect(names).toEqual(['Alpha'])
    expect(screen.getByText('Not discovered yet')).toBeInTheDocument()
  })

  it('calls navigate with encoded edition id when an edition is tapped', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [makeEdition({ id: 'e-1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    const button = await screen.findByRole('button', { name: 'Open edition 330ml' })
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith('/editions/e-1')
  })

  it('calls navigate with addFind=1 when Yours is clicked', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [makeEdition({ id: 'e-1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    const yoursButton = await screen.findByRole('button', { name: 'Yours 330ml' })
    fireEvent.click(yoursButton)
    expect(router.navigate).toHaveBeenCalledWith('/editions/e-1?addFind=1')
  })

  it('shows empty state when flavour has no editions', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [] }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('No editions yet for this flavour.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new Error('Network down'))
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Failed to load the catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('updates progress when component remounts with updated API response (after find created)', async () => {
    // First render: owned = 0
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 0,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    const { unmount } = render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.getByText('0 of 1')).toBeInTheDocument()

    unmount()

    // Second render: owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        ownedEditionCount: 1,
        editions: [makeEdition({ id: 'e1', name: '330ml' })],
      }),
    )
    render(<FlavourPage flavourId="f1" />)

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.getByText('1 of 1')).toBeInTheDocument()
  })
})
