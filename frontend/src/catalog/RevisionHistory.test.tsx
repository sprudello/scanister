import { render, screen, waitFor } from '@testing-library/react'
import RevisionHistory from './RevisionHistory'
import * as catalogApi from '../api/catalog'
import type { ContentRevision } from '../api/catalog'

vi.mock('../api/catalog')

function makeRevision(
  overrides: Partial<ContentRevision> & { id: string; entityId: string },
): ContentRevision {
  return {
    entityType: 'BRAND',
    fieldName: 'name',
    oldValue: 'Old Name',
    newValue: 'New Name',
    changedBy: 'u1',
    changedByName: 'Alice',
    changedAt: '2026-06-01T12:00:00.000Z',
    ...overrides,
  }
}

describe('RevisionHistory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getBrandRevisions).mockReturnValue(new Promise(() => {}))
    render(<RevisionHistory entityType="BRAND" entityId="b1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading revision history…')
  })

  it('calls getBrandRevisions when entityType is BRAND', async () => {
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue([])
    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(catalogApi.getBrandRevisions).toHaveBeenCalledWith('b1')
    })
  })

  it('calls getFlavourRevisions when entityType is FLAVOUR', async () => {
    vi.mocked(catalogApi.getFlavourRevisions).mockResolvedValue([])
    render(<RevisionHistory entityType="FLAVOUR" entityId="f1" />)

    await waitFor(() => {
      expect(catalogApi.getFlavourRevisions).toHaveBeenCalledWith('f1')
    })
  })

  it('calls getEditionRevisions when entityType is EDITION', async () => {
    vi.mocked(catalogApi.getEditionRevisions).mockResolvedValue([])
    render(<RevisionHistory entityType="EDITION" entityId="e1" />)

    await waitFor(() => {
      expect(catalogApi.getEditionRevisions).toHaveBeenCalledWith('e1')
    })
  })

  it('renders revision list with who, when, old and new values', async () => {
    const revisions = [
      makeRevision({ id: 'r1', entityId: 'b1', changedByName: 'Alice' }),
      makeRevision({
        id: 'r2',
        entityId: 'b1',
        oldValue: 'Second Old',
        newValue: 'Second New',
        changedByName: 'Bob',
        changedAt: '2026-07-01T12:00:00.000Z',
      }),
    ]
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue(revisions)

    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    // Check first revision
    expect(screen.getByText('01.06.2026')).toBeInTheDocument()
    expect(screen.getByText('Old Name')).toBeInTheDocument()
    expect(screen.getByText('New Name')).toBeInTheDocument()

    // Check second revision
    expect(screen.getByText('Bob')).toBeInTheDocument()
    expect(screen.getByText('01.07.2026')).toBeInTheDocument()
    expect(screen.getByText('Second Old')).toBeInTheDocument()
    expect(screen.getByText('Second New')).toBeInTheDocument()
  })

  it('preserves server order (newest first)', async () => {
    const revisions = [
      makeRevision({ id: 'r1', entityId: 'b1', newValue: 'Newest' }),
      makeRevision({ id: 'r2', entityId: 'b1', newValue: 'Older' }),
    ]
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue(revisions)

    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Newest')).toBeInTheDocument()
    })

    const listItems = screen.getAllByRole('listitem')
    expect(listItems).toHaveLength(2)
    // First item should contain "Newest" (server order preserved)
    expect(listItems[0]).toHaveTextContent('Newest')
    expect(listItems[1]).toHaveTextContent('Older')
  })

  it('shows empty state when no revisions exist', async () => {
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue([])

    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('No corrections yet.')).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getBrandRevisions).mockRejectedValue(new Error('Network down'))

    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Could not load revision history.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('retry calls API again and shows loading then success', async () => {
    vi.mocked(catalogApi.getBrandRevisions).mockRejectedValueOnce(new Error('Network down'))

    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
    })

    // Click retry
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValueOnce([
      makeRevision({ id: 'r1', entityId: 'b1' }),
    ])

    const retryButton = screen.getByRole('button', { name: 'Retry' })
    retryButton.click()

    // Should show loading again
    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })

    // Then should show the list
    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
  })

  it('refetches when refreshKey changes', async () => {
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue([])

    const { rerender } = render(<RevisionHistory entityType="BRAND" entityId="b1" refreshKey={0} />)

    await waitFor(() => {
      expect(catalogApi.getBrandRevisions).toHaveBeenCalledTimes(1)
    })

    // Change refreshKey to trigger refetch
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue([
      makeRevision({ id: 'r1', entityId: 'b1' }),
    ])

    rerender(<RevisionHistory entityType="BRAND" entityId="b1" refreshKey={1} />)

    await waitFor(() => {
      expect(catalogApi.getBrandRevisions).toHaveBeenCalledTimes(2)
    })
  })

  it('renders the heading "Revision history"', async () => {
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue([])

    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Revision history')).toBeInTheDocument()
    })
  })

  it('displays field name label "Name:" before old and new values', async () => {
    const revisions = [makeRevision({ id: 'r1', entityId: 'b1' })]
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValue(revisions)

    render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Name:')).toBeInTheDocument()
    })
  })

  it('shows loading when entityId changes and displays new data without stale previous', async () => {
    const revisionsB1 = [makeRevision({ id: 'r1', entityId: 'b1', newValue: 'Brand B1 Data' })]
    const revisionsB2 = [makeRevision({ id: 'r2', entityId: 'b2', newValue: 'Brand B2 Data' })]

    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValueOnce(revisionsB1)

    const { rerender } = render(<RevisionHistory entityType="BRAND" entityId="b1" />)

    await waitFor(() => {
      expect(screen.getByText('Brand B1 Data')).toBeInTheDocument()
    })

    // Change entityId to b2; should show loading, then new data (no stale b1)
    vi.mocked(catalogApi.getBrandRevisions).mockResolvedValueOnce(revisionsB2)

    rerender(<RevisionHistory entityType="BRAND" entityId="b2" />)

    // Loading state should appear briefly (old list not shown)
    await waitFor(() => {
      expect(screen.getByRole('status')).toBeInTheDocument()
    })

    // New data appears, old data gone
    await waitFor(() => {
      expect(screen.getByText('Brand B2 Data')).toBeInTheDocument()
    })
    expect(screen.queryByText('Brand B1 Data')).not.toBeInTheDocument()
  })
})
