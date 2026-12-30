import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import MergeDialog from './MergeDialog'
import * as catalogApi from '../api/catalog'
import type { EditionDetail, FlavourDetail, EditionSummary, MergeRecord } from '../api/catalog'
import { notifyCatalogueMutation } from '../offline/SyncManager'

vi.mock('../api/catalog')
vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))

function makeEdition(
  overrides: Partial<EditionDetail> & { id: string; name: string },
): EditionDetail {
  return {
    flavourId: 'f1',
    normalizedName: overrides.name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    flavourName: 'Original',
    brandId: 'b1',
    brandName: 'Red Bull',
    ...overrides,
  }
}

function makeCandidate(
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
    ...overrides,
  }
}

describe('MergeDialog', () => {
  const mockEdition = makeEdition({ id: 'e1', name: '330ml' })
  const onClose = vi.fn()
  const onMerged = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getFlavour).mockReturnValue(new Promise(() => {}))
    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading editions…')
  })

  it('shows candidate list excluding current edition', async () => {
    const candidates = [
      makeCandidate({ id: 'e2', name: '500ml' }),
      makeCandidate({ id: 'e3', name: '1L' }),
    ]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )
    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
      expect(screen.getByText('1L')).toBeInTheDocument()
    })
    // Current edition should not appear.
    expect(screen.queryByText('330ml')).not.toBeInTheDocument()
  })

  it('shows the flavour name for a Standard candidate edition', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml', editionType: 'STANDARD' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )
    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      // Standard candidate shows the flavour name instead of its own name.
      expect(screen.getByText('Original')).toBeInTheDocument()
      expect(screen.queryByText('500ml')).not.toBeInTheDocument()
    })
  })

  it('shows its own name for a Special candidate edition', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml', editionType: 'SPECIAL' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )
    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })
  })

  it('filters out Special candidates when source is Standard', async () => {
    const standardCandidate = makeCandidate({ id: 'e2', name: '500ml', editionType: 'STANDARD' })
    const specialCandidate = makeCandidate({ id: 'e3', name: '1L', editionType: 'SPECIAL' })
    const sourceStandard = makeEdition({ id: 'e1', name: '330ml', editionType: 'STANDARD' })

    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [sourceStandard, standardCandidate, specialCandidate],
      }),
    )
    render(<MergeDialog edition={sourceStandard} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      // The Standard candidate shows the flavour name, not its own name.
      expect(screen.getByText('Original')).toBeInTheDocument()
      expect(screen.queryByText('500ml')).not.toBeInTheDocument()
    })
    // Special candidate should not appear.
    expect(screen.queryByText('1L')).not.toBeInTheDocument()
  })

  it('shows noCandidates when source is Standard and only Special candidates exist', async () => {
    const specialCandidate = makeCandidate({ id: 'e2', name: '500ml', editionType: 'SPECIAL' })
    const sourceStandard = makeEdition({ id: 'e1', name: '330ml', editionType: 'STANDARD' })

    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [sourceStandard, specialCandidate],
      }),
    )
    render(<MergeDialog edition={sourceStandard} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(
        screen.getByText('There are no other editions of this flavour to merge into.'),
      ).toBeInTheDocument()
    })
  })

  it('shows both Standard and Special candidates when source is Special', async () => {
    const standardCandidate = makeCandidate({ id: 'e2', name: '500ml', editionType: 'STANDARD' })
    const specialCandidate = makeCandidate({ id: 'e3', name: '1L', editionType: 'SPECIAL' })
    const sourceSpecial = makeEdition({ id: 'e1', name: '330ml', editionType: 'SPECIAL' })

    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({
        id: 'f1',
        name: 'Original',
        editions: [sourceSpecial, standardCandidate, specialCandidate],
      }),
    )
    render(<MergeDialog edition={sourceSpecial} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      // Standard candidate shows the flavour name; Special candidate its own name.
      expect(screen.getByText('Original')).toBeInTheDocument()
      expect(screen.getByText('1L')).toBeInTheDocument()
      expect(screen.queryByText('500ml')).not.toBeInTheDocument()
    })
  })

  it('shows the flavour name in the target preview for a Standard target', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const targetDetail = makeEdition({
      id: 'e2',
      name: '500ml',
      editionType: 'STANDARD',
      discovererName: null,
    })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('500ml'))

    // Preview heading appears; the Standard target is named by its flavour.
    await waitFor(() => {
      expect(screen.getByText('What will move')).toBeInTheDocument()
    })
    const previewCard = screen.getByText('What will move').closest('div')!
    expect(previewCard).toHaveTextContent('Original')
  })

  it('shows its own name in the target preview for a Special target', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const targetDetail = makeEdition({
      id: 'e2',
      name: '500ml',
      editionType: 'SPECIAL',
      discovererName: null,
    })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByText('What will move')).toBeInTheDocument()
    })
    const previewCard = screen.getByText('What will move').closest('div')!
    expect(previewCard).toHaveTextContent('500ml')
  })

  it('shows empty state when no candidates', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition] }),
    )
    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(
        screen.getByText('There are no other editions of this flavour to merge into.'),
      ).toBeInTheDocument()
    })
  })

  it('shows error and retry when candidate load fails', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new Error('Network down'))
    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Could not load editions for this flavour.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('selects target and fetches detail, shows preview with counts/EANs/discoverer none', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const targetDetail = makeEdition({
      id: 'e2',
      name: '500ml',
      discovererName: null,
      ownerCount: 3,
    })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(catalogApi.getEdition).toHaveBeenCalledWith('e2')
    })

    // Preview should show.
    await waitFor(() => {
      expect(screen.getByText('What will move')).toBeInTheDocument()
    })

    // Collectors count from source edition.
    expect(screen.getByText(/0 collector\(s\) from this edition will move/)).toBeInTheDocument()
    // Photos count.
    expect(screen.getByText(/0 photo\(s\) will move/)).toBeInTheDocument()
    // EANs none.
    expect(screen.getByText('No barcodes are attached to this edition.')).toBeInTheDocument()
    // Discoverer none (both have no discoverer).
    expect(screen.getByText(/No discoverer yet/)).toBeInTheDocument()
  })

  it('shows preview with EANs when present', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const sourceWithEans = makeEdition({
      id: 'e1',
      name: '330ml',
      eans: ['12345678', '87654321'],
    })
    const targetDetail = makeEdition({ id: 'e2', name: '500ml' })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    render(<MergeDialog edition={sourceWithEans} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByText(/2 barcode\(s\) will move: 12345678, 87654321/)).toBeInTheDocument()
    })
  })

  it('shows discoverer becomes when only source has discoverer', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const sourceWithDiscoverer = makeEdition({
      id: 'e1',
      name: '330ml',
      discovererName: 'Alice',
    })
    const targetDetail = makeEdition({ id: 'e2', name: '500ml', discovererName: null })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    render(<MergeDialog edition={sourceWithDiscoverer} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByText(/Discoverer will be Alice/)).toBeInTheDocument()
    })
  })

  it('shows discoverer stays when only target has discoverer', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const sourceNoDiscoverer = makeEdition({ id: 'e1', name: '330ml', discovererName: null })
    const targetDetail = makeEdition({ id: 'e2', name: '500ml', discovererName: 'Bob' })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    render(<MergeDialog edition={sourceNoDiscoverer} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByText(/Discoverer stays Bob/)).toBeInTheDocument()
    })
  })

  it('shows discoverer changes when both have different discoverers (source earlier)', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const sourceEarly = makeEdition({
      id: 'e1',
      name: '330ml',
      discovererName: 'Alice',
      discovererEffectiveFoundAt: '2026-01-01T10:00:00.000Z',
    })
    const targetLate = makeEdition({
      id: 'e2',
      name: '500ml',
      discovererName: 'Bob',
      discovererEffectiveFoundAt: '2026-01-02T10:00:00.000Z',
    })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetLate)

    render(<MergeDialog edition={sourceEarly} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByText(/Discoverer will change from Bob to Alice/)).toBeInTheDocument()
    })
  })

  it('shows discoverer changes when both have different discoverers (target earlier)', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const sourceLate = makeEdition({
      id: 'e1',
      name: '330ml',
      discovererName: 'Alice',
      discovererEffectiveFoundAt: '2026-01-02T10:00:00.000Z',
    })
    const targetEarly = makeEdition({
      id: 'e2',
      name: '500ml',
      discovererName: 'Bob',
      discovererEffectiveFoundAt: '2026-01-01T10:00:00.000Z',
    })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetEarly)

    render(<MergeDialog edition={sourceLate} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByText(/Discoverer will change from Alice to Bob/)).toBeInTheDocument()
    })
  })

  it('confirms merge and calls onMerged with canonical id', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const targetDetail = makeEdition({ id: 'e2', name: '500ml' })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    const mergeRecord = {
      id: 'm1',
      sourceEditionId: 'e1',
      sourceEditionName: '330ml',
      targetEditionId: 'e2',
      targetEditionName: '500ml',
      canonicalEditionId: 'e2',
      mergedBy: 'u1',
      mergedByName: 'Alice',
      mergedAt: '2026-09-01T12:00:00.000Z',
      undoneAt: null,
    }
    vi.mocked(catalogApi.mergeEditions).mockResolvedValue(mergeRecord)

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Merge into this edition' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Merge into this edition' }))

    await waitFor(() => {
      expect(catalogApi.mergeEditions).toHaveBeenCalledWith('e1', 'e2')
      expect(onMerged).toHaveBeenCalledWith('e2')
    })
    // Successful merge triggers a catalogue sync.
    expect(notifyCatalogueMutation).toHaveBeenCalledTimes(1)
  })

  it('shows error when merge fails', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const targetDetail = makeEdition({ id: 'e2', name: '500ml' })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    vi.mocked(catalogApi.mergeEditions).mockRejectedValue(new Error('Server exploded'))

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Merge into this edition' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Merge into this edition' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Server exploded')
    })
    // Failed merge must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('shows fallback error when merge fails with generic error', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const targetDetail = makeEdition({ id: 'e2', name: '500ml' })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    vi.mocked(catalogApi.mergeEditions).mockRejectedValue(new Error(''))

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Merge into this edition' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Merge into this edition' }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not merge the edition. Please try again.',
      )
    })
    // Failed merge must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('cancel button calls onClose', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    expect(onClose).toHaveBeenCalled()
  })

  it('close button calls onClose', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition] }),
    )

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))

    expect(onClose).toHaveBeenCalled()
  })

  it('Escape key calls onClose when not merging', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition] }),
    )

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    fireEvent.keyDown(window, { key: 'Escape' })

    expect(onClose).toHaveBeenCalled()
  })

  it('disables close and cancel while merging and ignores Escape', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    const targetDetail = makeEdition({ id: 'e2', name: '500ml' })
    vi.mocked(catalogApi.getEdition).mockResolvedValue(targetDetail)

    const pendingMerge: MergeRecord = {
      id: 'm1',
      sourceEditionId: 'e1',
      sourceEditionName: '330ml',
      targetEditionId: 'e2',
      targetEditionName: '500ml',
      canonicalEditionId: 'e2',
      mergedBy: 'u1',
      mergedByName: 'Alice',
      mergedAt: '2026-09-01T12:00:00.000Z',
      undoneAt: null,
    }
    let resolveMerge!: (value: MergeRecord) => void
    const mergePromise = new Promise<MergeRecord>((resolve) => {
      resolveMerge = resolve
    })
    vi.mocked(catalogApi.mergeEditions).mockReturnValue(mergePromise)

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Merge into this edition' })).toBeEnabled()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Merge into this edition' }))

    // While the merge is pending, close and cancel are disabled.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled()
    })
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled()

    // Escape must not close while merging.
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).not.toHaveBeenCalled()

    // Resolve the merge so the test finishes cleanly.
    resolveMerge(pendingMerge)
    await waitFor(() => {
      expect(onMerged).toHaveBeenCalledWith('e2')
    })
  })

  it('retries target detail fetch on error and shows preview after retry succeeds', async () => {
    const candidates = [makeCandidate({ id: 'e2', name: '500ml' })]
    vi.mocked(catalogApi.getFlavour).mockResolvedValue(
      makeFlavour({ id: 'f1', name: 'Original', editions: [mockEdition, ...candidates] }),
    )

    // First call rejects, second resolves.
    const targetDetail = makeEdition({ id: 'e2', name: '500ml' })
    vi.mocked(catalogApi.getEdition)
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce(targetDetail)

    render(<MergeDialog edition={mockEdition} onClose={onClose} onMerged={onMerged} />)

    await waitFor(() => {
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByText('500ml'))

    // Should show error state.
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Could not load the target edition preview.',
      )
    })

    // Click retry.
    const retryButton = screen.getByRole('button', { name: 'Retry' })
    fireEvent.click(retryButton)

    // Should show preview after successful retry.
    await waitFor(() => {
      expect(screen.getByText('What will move')).toBeInTheDocument()
    })

    // Verify getEdition was called twice (initial + retry).
    expect(catalogApi.getEdition).toHaveBeenCalledTimes(2)
  })
})
