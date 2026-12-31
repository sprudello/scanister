import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import { describe, it, expect, beforeEach, vi } from 'vitest'
import PendingScansScreen from './PendingScansScreen'
import * as PendingScans from '../offline/PendingScans'
import type { PendingScan, PendingResolution } from '../offline/PendingScans'
import { navigate } from './router'

vi.mock('../offline/PendingScans')
vi.mock('./router', () => ({
  navigate: vi.fn(),
}))

function makeScan(overrides: Partial<PendingScan> = {}): PendingScan {
  return {
    ean: '4006381333931',
    scannedAt: '2026-12-30T12:00:00Z',
    createdAt: '2026-12-30T12:00:00Z',
    updatedAt: '2026-12-30T12:00:00Z',
    ...overrides,
  }
}

function localEditionResolution(): PendingResolution {
  return {
    status: 'local',
    ean: {
      code: '4006381333931',
      targets: [
        {
          flavourId: 'f1',
          editionId: 'e1',
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: null,
          edition: {
            id: 'e1',
            flavourId: 'f1',
            brandId: 'b1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            name: 'Summer Edition 330ml',
            normalizedName: 'summer edition 330ml',
          },
        },
      ],
      flavourId: 'f1',
      editionId: 'e1',
      source: 'OURS',
      createdBy: '',
      createdAt: '2026-12-30T12:00:00Z',
      existing: true,
      flavour: null,
      edition: {
        id: 'e1',
        flavourId: 'f1',
        brandId: 'b1',
        brandName: 'Red Bull',
        flavourName: 'Original',
        name: 'Summer Edition 330ml',
        normalizedName: 'summer edition 330ml',
      },
    },
  }
}

function localStandardEditionResolution(): PendingResolution {
  return {
    status: 'local',
    ean: {
      code: '4006381333931',
      targets: [
        {
          flavourId: 'f1',
          editionId: 'e1',
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: null,
          edition: {
            id: 'e1',
            flavourId: 'f1',
            brandId: 'b1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            name: 'Standard',
            normalizedName: 'standard',
            editionType: 'STANDARD',
          },
        },
      ],
      flavourId: 'f1',
      editionId: 'e1',
      source: 'OURS',
      createdBy: '',
      createdAt: '2026-12-30T12:00:00Z',
      existing: true,
      flavour: null,
      edition: {
        id: 'e1',
        flavourId: 'f1',
        brandId: 'b1',
        brandName: 'Red Bull',
        flavourName: 'Original',
        name: 'Standard',
        normalizedName: 'standard',
        editionType: 'STANDARD',
      },
    },
  }
}

function localFlavourResolution(): PendingResolution {
  return {
    status: 'local',
    ean: {
      code: '4006381333931',
      targets: [
        {
          flavourId: 'f1',
          editionId: null,
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: {
            id: 'f1',
            brandId: 'b1',
            brandName: 'Red Bull',
            name: 'Original',
            normalizedName: 'original',
          },
          edition: null,
        },
      ],
      flavourId: 'f1',
      editionId: null,
      source: 'OURS',
      createdBy: '',
      createdAt: '2026-12-30T12:00:00Z',
      existing: true,
      flavour: {
        id: 'f1',
        brandId: 'b1',
        brandName: 'Red Bull',
        name: 'Original',
        normalizedName: 'original',
      },
      edition: null,
    },
  }
}

function localMultipleTargetsResolution(): PendingResolution {
  return {
    status: 'local',
    ean: {
      code: '4006381333931',
      targets: [
        {
          flavourId: 'f1',
          editionId: null,
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: {
            id: 'f1',
            brandId: 'b1',
            brandName: 'Red Bull',
            name: 'Original',
            normalizedName: 'original',
          },
          edition: null,
        },
        {
          flavourId: 'f1',
          editionId: 'e1',
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: null,
          edition: {
            id: 'e1',
            flavourId: 'f1',
            brandId: 'b1',
            brandName: 'Red Bull',
            flavourName: 'Original',
            name: 'Summer Edition 330ml',
            normalizedName: 'summer edition 330ml',
          },
        },
      ],
      flavourId: 'f1',
      editionId: null,
      source: 'OURS',
      createdBy: '',
      createdAt: '2026-12-30T12:00:00Z',
      existing: true,
      flavour: {
        id: 'f1',
        brandId: 'b1',
        brandName: 'Red Bull',
        name: 'Original',
        normalizedName: 'original',
      },
      edition: null,
    },
  }
}

function localTargetsOnlyResolution(): PendingResolution {
  return {
    status: 'local',
    ean: {
      code: '4006381333931',
      targets: [
        {
          flavourId: 'f2',
          editionId: null,
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: {
            id: 'f2',
            brandId: 'b2',
            brandName: 'Fanta',
            name: 'Tropical',
            normalizedName: 'tropical',
          },
          edition: null,
        },
        {
          flavourId: 'f2',
          editionId: 'e2',
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: null,
          edition: {
            id: 'e2',
            flavourId: 'f2',
            brandId: 'b2',
            brandName: 'Fanta',
            flavourName: 'Tropical',
            name: 'Limited Tropical 330ml',
            normalizedName: 'limited tropical 330ml',
          },
        },
      ],
      flavourId: null,
      editionId: null,
      source: 'OURS',
      createdBy: '',
      createdAt: '2026-12-30T12:00:00Z',
      existing: true,
      flavour: null,
      edition: null,
    },
  }
}

function localDirectEditionTargetResolution(): PendingResolution {
  return {
    status: 'local',
    ean: {
      code: '4006381333931',
      targets: [
        {
          flavourId: null,
          editionId: 'e-direct',
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: null,
          edition: {
            id: 'e-direct',
            flavourId: 'f-direct',
            brandId: 'b-direct',
            brandName: 'Pepsi',
            flavourName: 'Cola',
            name: 'Direct Edition 330ml',
            normalizedName: 'direct edition 330ml',
          },
        },
      ],
      flavourId: null,
      editionId: null,
      source: 'OURS',
      createdBy: '',
      createdAt: '2026-12-30T12:00:00Z',
      existing: true,
      flavour: null,
      edition: null,
    },
  }
}

function localEditionIdOnlyTargetResolution(): PendingResolution {
  return {
    status: 'local',
    ean: {
      code: '4006381333931',
      targets: [
        {
          flavourId: null,
          editionId: 'e-id-only',
          source: 'OURS',
          createdBy: '',
          createdAt: '2026-12-30T12:00:00Z',
          flavour: null,
          edition: null,
        },
      ],
      flavourId: null,
      editionId: null,
      source: 'OURS',
      createdBy: '',
      createdAt: '2026-12-30T12:00:00Z',
      existing: true,
      flavour: null,
      edition: null,
    },
  }
}

function localLegacyEditionResolution(): PendingResolution {
  const resolution = localEditionResolution()
  if (resolution.status !== 'local') throw new Error('expected local resolution')
  return { ...resolution, ean: { ...resolution.ean, targets: [] } }
}

function localLegacyFlavourResolution(): PendingResolution {
  const resolution = localFlavourResolution()
  if (resolution.status !== 'local') throw new Error('expected local resolution')
  return { ...resolution, ean: { ...resolution.ean, targets: [] } }
}

function offResolution(cached = false): PendingResolution {
  return {
    status: 'off',
    product: {
      code: '4006381333931',
      name: 'Test Product',
      brands: ['Brand A', 'Brand B'],
      quantity: '330ml',
      imageUrl: null,
    },
    cached,
  }
}

describe('PendingScansScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Keep the last-used country from leaking between tests.
    localStorage.clear()
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])
    vi.mocked(PendingScans.deletePendingScan).mockResolvedValue(undefined)
    // null matches the contract for a missing record (Promise<PendingScan | null>).
    vi.mocked(PendingScans.updatePendingScanDraft).mockResolvedValue(null)
    vi.mocked(PendingScans.consumePendingScanDraft).mockResolvedValue({
      brandId: 'local-brand',
      flavourId: 'local-flavour',
      editionId: 'local-edition',
      clientMutationIds: ['m1', 'm2', 'm3', 'm4'],
    })
  })

  it('shows loading state initially', () => {
    vi.mocked(PendingScans.listPendingScans).mockImplementation(() => new Promise(() => {}))
    render(<PendingScansScreen />)
    expect(screen.getByText('Loading pending scans…')).toBeInTheDocument()
  })

  it('shows empty state when there are no pending scans', async () => {
    render(<PendingScansScreen />)
    await waitFor(() => {
      expect(screen.getByText('No pending scans.')).toBeInTheDocument()
    })
  })

  it('renders EAN, scanned date and draft summary for each scan', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: { brandName: 'Red Bull', flavourName: 'Original', editionName: 'Summer' },
      }),
    ])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByText('4006381333931')).toBeInTheDocument()
    })
    const scanned = screen.getByText(/Scanned/)
    expect(scanned.textContent).toMatch(/\d{2}\.\d{2}\.\d{4}/)
    expect(screen.getByText('Red Bull · Original · Summer')).toBeInTheDocument()
  })

  it('omits the scanned date when formatDate returns empty', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({ scannedAt: 'not-a-date' }),
    ])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByText('4006381333931')).toBeInTheDocument()
    })
    expect(screen.queryByText(/Scanned/)).not.toBeInTheDocument()
  })

  it.each(['loading', 'error', 'empty', 'list'])(
    'shows the back button in the %s state',
    async (state) => {
      const onBack = vi.fn()
      if (state === 'loading') {
        vi.mocked(PendingScans.listPendingScans).mockImplementation(() => new Promise(() => {}))
      } else if (state === 'error') {
        vi.mocked(PendingScans.listPendingScans).mockRejectedValue(new Error('Load failed'))
      } else if (state === 'empty') {
        vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])
      } else {
        vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
      }

      render(<PendingScansScreen onBack={onBack} />)

      const backButton = await screen.findByRole('button', { name: 'Back' })
      fireEvent.click(backButton)
      expect(onBack).toHaveBeenCalled()
    },
  )

  it('shows error state when loading fails and retries', async () => {
    vi.mocked(PendingScans.listPendingScans).mockRejectedValueOnce(new Error('Load failed'))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Could not load pending scans.')).toBeInTheDocument()
    // Raw error must not leak.
    expect(screen.queryByText('Load failed')).not.toBeInTheDocument()

    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([])
    fireEvent.click(screen.getByRole('button', { name: /retry/i }))

    await waitFor(() => {
      expect(screen.getByText('No pending scans.')).toBeInTheDocument()
    })
  })

  it('shows loading state while retrying after error', async () => {
    let resolveDeferred: (value: never[]) => void = () => {}
    const deferredPromise = new Promise<never[]>((resolve) => {
      resolveDeferred = resolve
    })

    vi.mocked(PendingScans.listPendingScans)
      .mockRejectedValueOnce(new Error('Load failed'))
      .mockImplementationOnce(() => deferredPromise)

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /retry/i }))

    // Assert loading text shown immediately after retry click
    expect(screen.getByText('Loading pending scans…')).toBeInTheDocument()

    resolveDeferred([])

    await waitFor(() => {
      expect(screen.getByText('No pending scans.')).toBeInTheDocument()
    })
  })

  it('confirms deletion, calls deletePendingScan and reloads the list', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.deletePendingScan).mockResolvedValue(undefined)

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Delete / })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /^Delete / }))

    expect(screen.getByText('Delete this pending scan?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
    })
    // List reloaded (mock still returns the scan; verify list was called again).
    await waitFor(() => {
      expect(PendingScans.listPendingScans).toHaveBeenCalledTimes(2)
    })
  })

  it('cancels delete confirmation without calling deletePendingScan', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Delete / })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /^Delete / }))
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    await waitFor(() => {
      expect(screen.queryByText('Delete this pending scan?')).not.toBeInTheDocument()
    })
    expect(PendingScans.deletePendingScan).not.toHaveBeenCalled()
  })

  it('shows an error when delete fails', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.deletePendingScan).mockRejectedValue(new Error('Delete failed'))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /^Delete / })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: /^Delete / }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirm Delete' }))

    await waitFor(() => {
      expect(screen.getByText('Could not delete this pending scan.')).toBeInTheDocument()
    })
  })

  it('saves the draft form via updatePendingScanDraft and reloads', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    const brandInput = screen.getByLabelText('Brand')
    const flavourInput = screen.getByLabelText('Flavour')
    fireEvent.change(brandInput, { target: { value: '  Red Bull  ' } })
    fireEvent.change(flavourInput, { target: { value: 'Original' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionName: undefined,
        find: undefined,
      })
    })
    await waitFor(() => {
      expect(PendingScans.listPendingScans).toHaveBeenCalledTimes(2)
    })
  })

  it('saves the draft form with place and country fields', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    const brandInput = screen.getByLabelText('Brand')
    const flavourInput = screen.getByLabelText('Flavour')
    const placeInput = screen.getByLabelText('Place (optional)')

    fireEvent.change(brandInput, { target: { value: 'Red Bull' } })
    fireEvent.change(flavourInput, { target: { value: 'Original' } })
    fireEvent.change(placeInput, { target: { value: '  Berlin Hauptbahnhof  ' } })

    // Pick Germany via the country picker.
    const countryInput = screen.getByLabelText('Country (optional)')
    fireEvent.change(countryInput, { target: { value: 'DE' } })
    const germanyButton = await screen.findByRole('button', { name: 'Germany (DE)' })
    fireEvent.click(germanyButton)

    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionName: undefined,
        find: {
          placeText: 'Berlin Hauptbahnhof',
          placeCountry: 'DE',
        },
      })
    })
  })

  it('clears place and country when emptied in draft form', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: {
          brandName: 'Red Bull',
          flavourName: 'Original',
          find: {
            placeText: 'Berlin',
            placeCountry: 'DE',
          },
        },
      }),
    ])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    const placeInput = screen.getByLabelText('Place (optional)')

    // Clear the fields
    fireEvent.change(placeInput, { target: { value: '' } })
    // Clear the country via the picker's clear button.
    const clearButton = await screen.findByRole('button', { name: 'Clear country' })
    fireEvent.click(clearButton)

    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionName: undefined,
        find: undefined,
      })
    })
  })

  it('preserves a legacy free-text country value when untouched', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: {
          brandName: 'Red Bull',
          flavourName: 'Original',
          find: { placeCountry: 'Germany' },
        },
      }),
    ])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    // The legacy free-text value is shown raw in the picker's selected chip.
    expect(screen.getByText('Germany', { selector: 'span' })).toBeInTheDocument()
    expect(screen.queryByText('Germany (Germany)')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionName: undefined,
        find: { placeCountry: 'Germany' },
      })
    })
  })

  it('preselects the last used country for a new draft', async () => {
    localStorage.setItem('scanister.countryPicker.lastUsed', 'CH')
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    // Switzerland is preselected: the selected chip shows it and the clear button is visible.
    // Scope to a span so the match does not collide with the same-text suggestion button.
    expect(screen.getByText('Switzerland (CH)', { selector: 'span' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clear country' })).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: undefined,
        flavourName: undefined,
        editionName: undefined,
        find: { placeCountry: 'CH' },
      })
    })
  })

  it('does not inject last-used country into an existing draft without a saved country', async () => {
    localStorage.setItem('scanister.countryPicker.lastUsed', 'CH')
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: {
          brandName: 'Red Bull',
          flavourName: 'Original',
          find: { placeText: 'Berlin' },
        },
      }),
    ])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    // The picker must not show the last-used Switzerland chip.
    expect(screen.queryByText('Switzerland (CH)', { selector: 'span' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Clear country' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionName: undefined,
        find: { placeText: 'Berlin' },
      })
    })
  })

  it('treats a corrupt non-string draft country as empty without crashing', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: {
          brandName: 'Red Bull',
          flavourName: 'Original',
          find: { placeCountry: 42 as unknown as string },
        },
      }),
    ])

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    // No country chip and no clear button for the corrupt value.
    expect(screen.queryByRole('button', { name: 'Clear country' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: 'Red Bull',
        flavourName: 'Original',
        editionName: undefined,
        find: undefined,
      })
    })
  })

  it('updates resolved panel when editing draft of resolved scan', async () => {
    const updatedScan = makeScan({
      draft: { brandName: 'Red Bull', flavourName: 'Original', editionName: 'Summer Edition' },
    })

    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(offResolution())
    vi.mocked(PendingScans.updatePendingScanDraft).mockResolvedValue(updatedScan)

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })

    // Resolve the scan first
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Test Product')).toBeInTheDocument()
    })

    // Now edit the draft
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))

    const editionInput = screen.getByLabelText('Edition')
    fireEvent.change(editionInput, { target: { value: 'Summer Edition' } })

    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(PendingScans.updatePendingScanDraft).toHaveBeenCalledWith('4006381333931', {
        brandName: undefined,
        flavourName: undefined,
        editionName: 'Summer Edition',
        find: undefined,
      })
    })

    // The resolved panel should now show the updated draft summary
    await waitFor(() => {
      expect(screen.getByText('Red Bull · Original · Summer Edition')).toBeInTheDocument()
    })
  })

  it('shows saveDraftFailed when saving the draft fails', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.updatePendingScanDraft).mockRejectedValue(new Error('Save failed'))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add details' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Add details' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }))

    await waitFor(() => {
      expect(screen.getByText('Could not save details.')).toBeInTheDocument()
    })
  })

  it('resolves a local edition candidate and opens the edition with addFind', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localEditionResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Summer Edition 330ml')).toBeInTheDocument()
    })
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open edition' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      expect(navigate).toHaveBeenCalledWith('/editions/e1?addFind=1')
    })
  })

  it('shows the flavour name as headline for a local STANDARD edition candidate', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localStandardEditionResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    // A Standard edition shows its flavour name, never the literal "Standard".
    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.queryByText('Standard')).not.toBeInTheDocument()
    // Brand/flavour subtitle stays unchanged.
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()
  })

  it('navigates even when delete fails on Open edition', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localEditionResolution())
    vi.mocked(PendingScans.deletePendingScan).mockRejectedValue(new Error('Delete failed'))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Summer Edition 330ml')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Open edition' }))

    // Navigation must happen even though delete failed
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('/editions/e1?addFind=1')
    })
  })

  it('resolves a local flavour candidate with Open flavour and Create edition', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localFlavourResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.getByText('Red Bull')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open flavour' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      expect(navigate).toHaveBeenCalledWith('/catalog/flavours/f1')
    })
  })

  it('navigates even when delete fails on Open flavour', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localFlavourResolution())
    vi.mocked(PendingScans.deletePendingScan).mockRejectedValue(new Error('Delete failed'))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Open flavour' }))

    // Navigation must happen even though delete failed
    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('/catalog/flavours/f1')
    })
  })

  it('resolves a local flavour candidate and creates an edition for the EAN', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localFlavourResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create edition' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create edition' }))

    await waitFor(() => {
      // Create edition should NOT delete the pending scan before navigation
      expect(PendingScans.deletePendingScan).not.toHaveBeenCalled()
      expect(navigate).toHaveBeenCalledWith('/create?ean=4006381333931')
    })
  })

  it('renders all local targets and opens each one on tap', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localMultipleTargetsResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    // Both targets are shown, in array order, without auto-navigating.
    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
      expect(screen.getByText('Summer Edition 330ml')).toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Open flavour' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Open edition' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Create edition' })).toBeInTheDocument()
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Open edition' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      expect(navigate).toHaveBeenCalledWith('/editions/e1?addFind=1')
    })

    // Re-resolve to exercise the flavour target of the same lookup.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).not.toBeDisabled()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open flavour' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledTimes(2)
      expect(navigate).toHaveBeenLastCalledWith('/catalog/flavours/f1')
    })
  })

  it('renders local targets when only targets is populated and legacy fields are null', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localTargetsOnlyResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Tropical')).toBeInTheDocument()
      expect(screen.getByText('Limited Tropical 330ml')).toBeInTheDocument()
    })
    expect(screen.getByText('Fanta · Tropical')).toBeInTheDocument()
    expect(navigate).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Open edition' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      expect(navigate).toHaveBeenCalledWith('/editions/e2?addFind=1')
    })

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).not.toBeDisabled()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Tropical')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Open flavour' }))

    await waitFor(() => {
      expect(navigate).toHaveBeenLastCalledWith('/catalog/flavours/f2')
    })
  })

  it('renders a direct edition target with no legacy top-level fields', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(
      localDirectEditionTargetResolution(),
    )

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Direct Edition 330ml')).toBeInTheDocument()
    })
    expect(screen.getByText('Pepsi · Cola')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Open flavour' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open edition' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      expect(navigate).toHaveBeenCalledWith('/editions/e-direct?addFind=1')
    })
  })

  it('falls back to the edition id when an edition target has no summary', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(
      localEditionIdOnlyTargetResolution(),
    )

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('e-id-only')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Open edition' }))

    await waitFor(() => {
      expect(navigate).toHaveBeenCalledWith('/editions/e-id-only?addFind=1')
    })
  })

  it('renders a legacy edition from top-level fields when targets is empty', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localLegacyEditionResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Summer Edition 330ml')).toBeInTheDocument()
    })
    expect(screen.getByText('Red Bull · Original')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open edition' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      expect(navigate).toHaveBeenCalledWith('/editions/e1?addFind=1')
    })
  })

  it('renders a legacy flavour from top-level fields when targets is empty', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localLegacyFlavourResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.getByText('Red Bull')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Open flavour' }))

    await waitFor(() => {
      expect(PendingScans.deletePendingScan).toHaveBeenCalledWith('4006381333931')
      expect(navigate).toHaveBeenCalledWith('/catalog/flavours/f1')
    })
  })

  it('resolves an OFF product candidate and creates an edition with query params', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(offResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Test Product')).toBeInTheDocument()
    })
    expect(screen.getByText('Brand A, Brand B')).toBeInTheDocument()
    expect(screen.getByText('330ml')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Create edition' }))

    await waitFor(() => {
      // Create edition should NOT delete the pending scan before navigation
      expect(PendingScans.deletePendingScan).not.toHaveBeenCalled()
      expect(navigate).toHaveBeenCalledWith(
        '/create?ean=4006381333931&name=Test+Product&brands=Brand+A%2CBrand+B&source=OPEN_FOOD_FACTS',
      )
    })
  })

  it('shows the from-cache note for cached OFF products', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(offResolution(true))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('From cache')).toBeInTheDocument()
    })
  })

  it('resolves a not-found candidate and enters manually', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue({ status: 'not-found' })

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(
        screen.getByText('Still not found in the catalogue or Open Food Facts.'),
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Enter manually' }))

    await waitFor(() => {
      // Enter manually should NOT delete the pending scan before navigation
      expect(PendingScans.deletePendingScan).not.toHaveBeenCalled()
      expect(navigate).toHaveBeenCalledWith('/create?ean=4006381333931')
    })
  })

  it('keeps the scan pending on an offline resolution and shows the offline message', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue({ status: 'offline' })

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(
        screen.getByText('Offline — connect and try again. It is still saved.'),
      ).toBeInTheDocument()
    })
    // The scan stays in the list with its Resolve button.
    expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    expect(PendingScans.deletePendingScan).not.toHaveBeenCalled()
  })

  it('keeps the scan pending on an error resolution and shows the resolve-failed message', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue({ status: 'error' })

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Could not resolve this pending scan.')).toBeInTheDocument()
    })
    expect(PendingScans.deletePendingScan).not.toHaveBeenCalled()
  })

  it('shows the rate-limited message with rounded-up seconds', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue({
      status: 'rate-limited',
      retryAfterMs: 1500,
    })

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(
        screen.getByText('Too many lookups. Wait about 2 seconds and try again.'),
      ).toBeInTheDocument()
    })
    expect(PendingScans.deletePendingScan).not.toHaveBeenCalled()
  })

  it('shows resolveFailed when resolvePendingScan throws, without leaking the raw error', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockRejectedValue(new Error('Raw internal failure'))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Could not resolve this pending scan.')).toBeInTheDocument()
    })
    expect(screen.queryByText('Raw internal failure')).not.toBeInTheDocument()
  })

  it('passes the syncNow callback to resolvePendingScan', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue({ status: 'offline' })
    const syncNow = vi.fn(async () => {})

    render(<PendingScansScreen syncNow={syncNow} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(PendingScans.resolvePendingScan).toHaveBeenCalledWith('4006381333931', {
        sync: syncNow,
      })
    })
  })

  it('offers Create from my details for a complete draft with an OFF resolution', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: { brandName: 'Red Bull', flavourName: 'Original' },
      }),
    ])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(offResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Saved details')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create from my details' }))

    await waitFor(() => {
      const scan = makeScan({
        draft: { brandName: 'Red Bull', flavourName: 'Original' },
      })
      expect(PendingScans.consumePendingScanDraft).toHaveBeenCalledWith(scan)
      expect(navigate).toHaveBeenCalledWith('/outbox')
    })
  })

  it('offers Create from my details for a complete draft with a not-found resolution', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: { brandName: 'Red Bull', flavourName: 'Original' },
      }),
    ])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue({ status: 'not-found' })

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(
        screen.getByText('Still not found in the catalogue or Open Food Facts.'),
      ).toBeInTheDocument()
    })
    // The draft fallback is offered for non-local resolutions, not only OFF.
    expect(screen.getByRole('button', { name: 'Create from my details' })).toBeInTheDocument()
  })

  it('keeps the Create from my details label during an unrelated busy action', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: { brandName: 'Red Bull', flavourName: 'Original' },
      }),
    ])

    let resolveDeferred: (value: PendingResolution) => void = () => {}
    const deferredPromise = new Promise<PendingResolution>((resolve) => {
      resolveDeferred = resolve
    })
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(offResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })

    // First resolve shows the panel with the draft fallback.
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))
    await waitFor(() => {
      expect(screen.getByText('Saved details')).toBeInTheDocument()
    })

    // Re-resolve with a deferred promise so busy stays true.
    vi.mocked(PendingScans.resolvePendingScan).mockImplementationOnce(() => deferredPromise)
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeDisabled()
    })

    // The draft button label must stay "Create from my details" (not "Creating…")
    const draftButton = screen.getByRole('button', { name: 'Create from my details' })
    expect(draftButton).toBeDisabled()

    resolveDeferred(offResolution())
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).not.toBeDisabled()
    })
  })

  it('shows createFailed when consumePendingScanDraft fails', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: { brandName: 'Red Bull', flavourName: 'Original' },
      }),
    ])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(offResolution())
    vi.mocked(PendingScans.consumePendingScanDraft).mockRejectedValue(new Error('Queue failed'))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Saved details')).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Create from my details' }))

    await waitFor(() => {
      expect(screen.getByText('Could not queue your details.')).toBeInTheDocument()
    })
    // Should NOT navigate on error
    expect(navigate).not.toHaveBeenCalled()
  })

  it('does not offer Create from my details for a local resolution', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([
      makeScan({
        draft: { brandName: 'Red Bull', flavourName: 'Original' },
      }),
    ])
    vi.mocked(PendingScans.resolvePendingScan).mockResolvedValue(localEditionResolution())

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByText('Summer Edition 330ml')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Create from my details' })).not.toBeInTheDocument()
  })

  it('disables action buttons while busy', async () => {
    vi.mocked(PendingScans.listPendingScans).mockResolvedValue([makeScan()])
    vi.mocked(PendingScans.resolvePendingScan).mockImplementation(() => new Promise(() => {}))

    render(<PendingScansScreen />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeInTheDocument()
    })
    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Resolve' })).toBeDisabled()
    })
  })
})
