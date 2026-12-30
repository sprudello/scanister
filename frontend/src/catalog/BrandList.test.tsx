import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import BrandList from './BrandList'
import * as catalogApi from '../api/catalog'
import * as router from '../app/router'
import type { BrandWithCounts } from '../api/catalog'

vi.mock('../api/catalog')
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))

function makeBrand(
  overrides: Partial<BrandWithCounts> & { id: string; name: string },
): BrandWithCounts {
  return {
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    flavourCount: 1,
    editionCount: 2,
    ownedEditionCount: 0,
    ...overrides,
  }
}

describe('BrandList', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.listBrands).mockReturnValue(new Promise(() => {}))
    render(<BrandList />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading brands…')
  })

  it('renders brand list with progress text and flavour count', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 3, editionCount: 5 }),
      makeBrand({ id: 'b2', name: 'Coca-Cola', ownedEditionCount: 0, editionCount: 10 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('3 of 5')).toBeInTheDocument()
    expect(screen.getByText('Coca-Cola')).toBeInTheDocument()
    expect(screen.getByText('0 of 10')).toBeInTheDocument()
    expect(screen.getAllByText(/flavours/)).toHaveLength(2)
  })

  it('shows empty state when no brands exist', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('No brands in the catalogue yet.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new Error('Network down'))
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Failed to load the catalogue.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('calls navigate with encoded brand id when a brand is tapped', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b-1', name: 'Red Bull' })])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open brand Red Bull' }))
    expect(router.navigate).toHaveBeenCalledWith('/catalog/brands/b-1')
  })

  it('encodes special characters in brand id when navigating', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b with spaces', name: 'Test Brand' }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Test Brand')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open brand Test Brand' }))
    expect(router.navigate).toHaveBeenCalledWith('/catalog/brands/b%20with%20spaces')
  })

  it('updates progress when component remounts with updated API response (after find created)', async () => {
    // First render: owned = 0
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 0, editionCount: 5 }),
    ])
    const { unmount } = render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('0 of 5')).toBeInTheDocument()

    unmount()

    // Second render: owned = 1 (simulating a find was created)
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b1', name: 'Red Bull', ownedEditionCount: 1, editionCount: 5 }),
    ])
    render(<BrandList />)

    await waitFor(() => {
      expect(screen.getByText('Red Bull')).toBeInTheDocument()
    })
    expect(screen.getByText('1 of 5')).toBeInTheDocument()
  })
})
