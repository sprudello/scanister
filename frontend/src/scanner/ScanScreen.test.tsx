import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import ScanScreen from './ScanScreen'
import * as eanLookupModule from './EanLookup'
import type { EanLookupOutcome } from './EanLookup'
import type { EanLookup } from '../api/catalog'
import * as routerModule from '../app/router'
import * as pendingScansModule from '../offline/PendingScans'
import { en } from '../i18n/en'

vi.mock('./Scanner', () => ({
  default: ({ onDetected, active }: { onDetected?: (code: string) => void; active?: boolean }) => (
    <div data-testid="mock-scanner">
      <button onClick={() => onDetected?.('4006381333931')}>Detect</button>
      <span data-testid="scanner-active">{String(active)}</span>
    </div>
  ),
}))

/**
 * Trigger a camera detection and confirm the code (click "Look up") so the
 * lookup starts. Most tests care about the post-lookup flow, not the new
 * confirmation step; dedicated confirmation tests exercise it directly.
 */
function detectAndConfirm() {
  fireEvent.click(screen.getByText('Detect'))
  const continueButton = screen.getByRole('button', { name: en.scanScreen.continueButton })
  fireEvent.click(continueButton)
}

vi.mock('./EanLookup')
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
  usePath: vi.fn(() => '/scan'),
}))

// Mock KnownBarcodeScreen to render a simple testid with the code.
vi.mock('./KnownBarcodeScreen', () => {
  const updatedLookup: EanLookup = {
    code: '4006381333931',
    targets: [],
    flavourId: null,
    editionId: 'edition-updated',
    source: 'OURS',
    createdBy: 'user-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    existing: false,
    flavour: null,
    edition: {
      id: 'edition-updated',
      flavourId: 'flavour-1',
      brandId: 'brand-1',
      brandName: 'Test Brand',
      flavourName: 'Test Flavour',
      name: 'Updated Edition',
      normalizedName: 'updated edition',
    },
  }
  return {
    default: ({
      code,
      lookup,
      onScanAnother,
      onReload,
    }: {
      code: string
      lookup: EanLookup
      onScanAnother: () => void
      onClose?: () => void
      onReload?: (updated?: EanLookup) => void | Promise<void>
    }) => (
      <div data-testid="mock-known-barcode-screen">
        <span data-testid="known-barcode-code">{code}</span>
        <span data-testid="known-barcode-target">
          {lookup.edition?.name ?? lookup.flavour?.name ?? ''}
        </span>
        <button onClick={onScanAnother}>{en.scanScreen.scanAnother}</button>
        <button onClick={() => void onReload?.(updatedLookup)}>Reload updated</button>
        <button onClick={() => void onReload?.()}>Reload plain</button>
      </div>
    ),
  }
})

// Mock CatalogueStore with a lookupEan function that returns null by default.
const mockLookupEan = vi.fn(async (): Promise<EanLookup | null> => null)
vi.mock('../offline/CatalogueStore', () => ({
  getCatalogueStore: vi.fn(async () => ({ lookupEan: mockLookupEan })),
}))

vi.mock('../offline/PendingScans', () => ({
  savePendingScan: vi.fn(async (input: { ean: string; scannedAt?: string }) => ({
    ean: input.ean,
    scannedAt: input.scannedAt ?? '',
    createdAt: '',
    updatedAt: '',
  })),
  deletePendingScan: vi.fn(async () => {}),
}))

/** Deferred resolveEan promise for stale-response tests. */
type Deferred = {
  promise: Promise<EanLookupOutcome>
  resolve: (outcome: EanLookupOutcome) => void
}

function createDeferred(): Deferred {
  let resolve!: (outcome: EanLookupOutcome) => void
  const promise = new Promise<EanLookupOutcome>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

const localEditionResult = {
  code: '4006381333931',
  targets: [
    {
      flavourId: null,
      editionId: 'edition-1',
      source: 'OURS' as const,
      createdBy: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      flavour: null,
      edition: {
        id: 'edition-1',
        flavourId: 'flavour-1',
        brandId: 'brand-1',
        brandName: 'Test Brand',
        flavourName: 'Test Flavour',
        name: 'Test Edition',
        normalizedName: 'test edition',
      },
    },
  ],
  flavourId: null,
  editionId: 'edition-1',
  source: 'OURS' as const,
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  existing: false,
  flavour: null,
  edition: {
    id: 'edition-1',
    flavourId: 'flavour-1',
    brandId: 'brand-1',
    brandName: 'Test Brand',
    flavourName: 'Test Flavour',
    name: 'Test Edition',
    normalizedName: 'test edition',
  },
}

const localFlavourResult = {
  code: '4006381333931',
  targets: [
    {
      flavourId: 'flavour-1',
      editionId: null,
      source: 'OPEN_FOOD_FACTS' as const,
      createdBy: 'user-1',
      createdAt: '2026-01-01T00:00:00.000Z',
      flavour: {
        id: 'flavour-1',
        brandId: 'brand-1',
        brandName: 'Test Brand',
        name: 'Test Flavour',
        normalizedName: 'test flavour',
      },
      edition: null,
    },
  ],
  flavourId: 'flavour-1',
  editionId: null,
  source: 'OPEN_FOOD_FACTS' as const,
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  existing: false,
  flavour: {
    id: 'flavour-1',
    brandId: 'brand-1',
    brandName: 'Test Brand',
    name: 'Test Flavour',
    normalizedName: 'test flavour',
  },
  edition: null,
}

const offProduct = {
  code: '4006381333931',
  name: 'Off Product',
  brands: ['Off Brand', 'Second Brand'],
  quantity: '330 ml',
  imageUrl: 'https://images.openfoodfacts.org/product.jpg',
}

describe('ScanScreen', () => {
  const onClose = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(eanLookupModule.resolveEan).mockReset()
    // Default: local catalogue store returns null (no match), so resolveEan is called.
    mockLookupEan.mockResolvedValue(null)
  })

  it('renders camera and manual entry tabs', () => {
    render(<ScanScreen onClose={onClose} />)

    expect(screen.getByTestId('mock-scanner')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: en.scanScreen.cameraTab })).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: en.scanScreen.manualTab })).toBeInTheDocument()
  })

  it('shows camera notice', () => {
    render(<ScanScreen onClose={onClose} />)

    expect(screen.getByText(en.scanScreen.cameraNotice)).toBeInTheDocument()
  })

  it('switches to manual entry tab', async () => {
    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.manualTab }))

    await waitFor(() => {
      expect(screen.getByLabelText(en.manualEntry.label)).toBeInTheDocument()
    })
  })

  it('calls resolveEan when camera detects a barcode and Continue is clicked', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    // Detection alone shows the confirmation panel; no lookup happens yet.
    fireEvent.click(screen.getByText('Detect'))

    await waitFor(() => {
      expect(screen.getByTestId('confirm-code')).toHaveTextContent('4006381333931')
    })
    expect(eanLookupModule.resolveEan).not.toHaveBeenCalled()

    // Confirming performs the lookup.
    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.continueButton }))

    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledWith(
        '4006381333931',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      )
    })

    // KnownBarcodeScreen is rendered for local results.
    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
  })

  it('renders KnownBarcodeScreen with the code for a local edition result', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })

    expect(screen.getByTestId('known-barcode-code')).toHaveTextContent('4006381333931')
  })

  it('renders KnownBarcodeScreen with the code for a local flavour result', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localFlavourResult,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })

    expect(screen.getByTestId('known-barcode-code')).toHaveTextContent('4006381333931')

    // Local catalogue hit clears any stale pending scan for the code.
    await waitFor(() => {
      expect(pendingScansModule.deletePendingScan).toHaveBeenCalledWith('4006381333931')
    })
    expect(pendingScansModule.savePendingScan).not.toHaveBeenCalled()
  })

  it('restarts camera when Scan another is clicked from KnownBarcodeScreen', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.scanAnother })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.scanAnother }))

    await waitFor(() => {
      expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')
    })
  })

  it('onReload with an updated lookup renders it directly without re-running the lookup', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
    expect(screen.getByTestId('known-barcode-target')).toHaveTextContent('Test Edition')
    expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(1)

    vi.mocked(pendingScansModule.deletePendingScan).mockClear()
    fireEvent.click(screen.getByRole('button', { name: 'Reload updated' }))

    await waitFor(() => {
      expect(screen.getByTestId('known-barcode-target')).toHaveTextContent('Updated Edition')
    })
    // The returned lookup is applied directly: no fresh lookup or local-store
    // read, and the stale pending scan for the code is cleared.
    expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(1)
    expect(mockLookupEan).toHaveBeenCalledTimes(1)
    expect(pendingScansModule.deletePendingScan).toHaveBeenCalledWith('4006381333931')
  })

  it('onReload without an updated lookup re-runs the lookup for the last code', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
    expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Reload plain' }))

    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(2)
    })
    expect(eanLookupModule.resolveEan).toHaveBeenLastCalledWith(
      '4006381333931',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
  })

  it('shows unknown EAN fallback on not-found', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'not-found' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByText(en.scanScreen.unknownEanTitle)).toBeInTheDocument()
    })

    expect(screen.getByRole('button', { name: en.scanScreen.enterManually })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.scanScreen.searchCatalogue })).toBeInTheDocument()
  })

  it('navigates to create page when Enter manually is clicked on unknown EAN', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'not-found' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.enterManually })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.enterManually }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/create?ean=4006381333931')
  })

  it('navigates to search when Search catalogue is clicked on unknown EAN', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'not-found' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: en.scanScreen.searchCatalogue }),
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.searchCatalogue }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/search')
  })

  it('shows error state with retry on lookup failure', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'error' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(screen.getByText(en.scanScreen.lookupFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.scanner.tryAgain })).toBeInTheDocument()
  })

  it('retries the lookup with the last code when Try again is clicked on error', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'error' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.tryAgain })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanner.tryAgain }))

    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(2)
    })
    expect(eanLookupModule.resolveEan).toHaveBeenLastCalledWith(
      '4006381333931',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
  })

  it('shows offline message when the lookup is offline', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'offline' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByText(en.scanScreen.offlineMessage)).toBeInTheDocument()
    })

    expect(screen.getByRole('button', { name: en.scanner.tryAgain })).toBeInTheDocument()
  })

  it('saves pending scan and shows saved indicator on offline outcome', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'offline' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(pendingScansModule.savePendingScan).toHaveBeenCalledWith({
        ean: '4006381333931',
        scannedAt: expect.any(String),
      })
    })

    await waitFor(() => {
      expect(screen.getByText(en.scanScreen.offlineMessage)).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent(en.scanScreen.savedAsPending)
    })

    const pendingButton = screen.getByRole('button', { name: en.scanScreen.openPendingScans })
    expect(pendingButton).toBeInTheDocument()

    fireEvent.click(pendingButton)
    expect(routerModule.navigate).toHaveBeenCalledWith('/pending-scans')

    // Offline outcome saves a pending scan; no stale pending scan is cleared.
    expect(pendingScansModule.deletePendingScan).not.toHaveBeenCalled()
  })

  it('saves pending scan and shows saved indicator on not-found outcome', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'not-found' })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(pendingScansModule.savePendingScan).toHaveBeenCalledWith({
        ean: '4006381333931',
        scannedAt: expect.any(String),
      })
    })

    await waitFor(() => {
      expect(screen.getByText(en.scanScreen.unknownEanTitle)).toBeInTheDocument()
      expect(screen.getByRole('status')).toHaveTextContent(en.scanScreen.savedAsPending)
    })

    const pendingButton = screen.getByRole('button', { name: en.scanScreen.openPendingScans })
    expect(pendingButton).toBeInTheDocument()

    fireEvent.click(pendingButton)
    expect(routerModule.navigate).toHaveBeenCalledWith('/pending-scans')

    // Not-found outcome saves a pending scan; no stale pending scan is cleared.
    expect(pendingScansModule.deletePendingScan).not.toHaveBeenCalled()
  })

  it('shows offline message without saved indicator when savePendingScan fails', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({ status: 'offline' })
    vi.mocked(pendingScansModule.savePendingScan).mockRejectedValue(new Error('Save failed'))

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByText(en.scanScreen.offlineMessage)).toBeInTheDocument()
    })

    // Saved indicator should not be shown when save fails.
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: en.scanScreen.openPendingScans }),
    ).not.toBeInTheDocument()
  })

  it('shows rate-limited message with seconds hint and Try again / Enter manually buttons', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'rate-limited',
      retryAfterMs: 30_000,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(
        screen.getByText(en.scanScreen.rateLimitedMessage.replace('{seconds}', '30')),
      ).toBeInTheDocument()
    })

    expect(screen.getByRole('button', { name: en.scanner.tryAgain })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.scanScreen.enterManually })).toBeInTheDocument()
  })

  it('retries the lookup when Try again is clicked on rate-limited', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'rate-limited',
      retryAfterMs: 30_000,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.tryAgain })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanner.tryAgain }))

    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(2)
    })
    expect(eanLookupModule.resolveEan).toHaveBeenLastCalledWith(
      '4006381333931',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    )
  })

  it('navigates to create with the code when Enter manually is clicked on rate-limited', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'rate-limited',
      retryAfterMs: 30_000,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.enterManually })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.enterManually }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/create?ean=4006381333931')
  })

  it('calls resolveEan when manual entry is submitted', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.manualTab }))

    const input = await screen.findByLabelText(en.manualEntry.label)
    fireEvent.change(input, { target: { value: '12345678' } })
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledWith(
        '12345678',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      )
    })
  })

  it('shows the OFF product panel with source badge, image and attribution', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'off',
      product: offProduct,
      cached: false,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByText('Off Product')).toBeInTheDocument()
    })

    expect(screen.getByText(en.scanScreen.sourceOff)).toBeInTheDocument()
    expect(screen.getByText('Off Brand, Second Brand')).toBeInTheDocument()
    expect(screen.getByText('330 ml')).toBeInTheDocument()

    const image = screen.getByRole('img', { name: 'Off Product' })
    expect(image).toHaveAttribute('src', 'https://images.openfoodfacts.org/product.jpg')
    expect(image).toHaveAttribute('referrerpolicy', 'no-referrer')

    expect(screen.getByText(en.scanScreen.offAttribution)).toBeInTheDocument()

    // OFF hit clears any stale pending scan for the code.
    await waitFor(() => {
      expect(pendingScansModule.deletePendingScan).toHaveBeenCalledWith('4006381333931')
    })
    expect(pendingScansModule.savePendingScan).not.toHaveBeenCalled()
  })

  it('does not render an image when the OFF product has no image', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'off',
      product: { ...offProduct, imageUrl: null },
      cached: false,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByText('Off Product')).toBeInTheDocument()
    })

    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('navigates to /create with encoded OFF params when Add to catalogue is clicked', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'off',
      product: offProduct,
      cached: false,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.addToCatalogue })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.addToCatalogue }))

    expect(routerModule.navigate).toHaveBeenCalledWith(
      '/create?ean=4006381333931' +
        `&name=${encodeURIComponent('Off Product')}` +
        `&brands=${encodeURIComponent('Off Brand,Second Brand')}` +
        '&source=OPEN_FOOD_FACTS',
    )
  })

  it('shows the cached note when the OFF product came from cache', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'off',
      product: offProduct,
      cached: true,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByText(en.scanScreen.fromCache)).toBeInTheDocument()
    })
  })

  it('navigates to /about from the OFF panel attribution link', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'off',
      product: offProduct,
      cached: false,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.aboutLink })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.aboutLink }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/about')
  })

  it('navigates to /about from the About & attribution link on the base panel', () => {
    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.aboutLink }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/about')
  })

  it('stops camera when a result panel is shown', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    // Camera should be active initially
    expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })

    // Camera should be inactive when the result is shown
    expect(screen.getByTestId('scanner-active')).toHaveTextContent('false')
  })

  it('stops camera for OFF, not-found, rate-limited, error and offline outcomes', async () => {
    const outcomes = [
      { status: 'off' as const, product: offProduct, cached: false },
      { status: 'not-found' as const },
      { status: 'rate-limited' as const, retryAfterMs: 30_000 },
      { status: 'error' as const },
      { status: 'offline' as const },
    ]

    for (const outcome of outcomes) {
      vi.mocked(eanLookupModule.resolveEan).mockResolvedValue(outcome)
      const { unmount } = render(<ScanScreen onClose={onClose} />)

      detectAndConfirm()

      await waitFor(() => {
        expect(screen.getByTestId('scanner-active')).toHaveTextContent('false')
      })

      unmount()
    }
  })

  it('restarts camera when Scan another is clicked', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.scanAnother })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.scanAnother }))

    await waitFor(() => {
      expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')
    })
  })

  it('restarts camera when Scan another is clicked on the OFF panel', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'off',
      product: offProduct,
      cached: false,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.scanAnother })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.scanAnother }))

    await waitFor(() => {
      expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')
    })
  })

  it('calls onClose when Close button is clicked', () => {
    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.closeLabel }))

    expect(onClose).toHaveBeenCalled()
  })

  it('navigates to search when search fallback link is clicked', () => {
    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.searchFallback }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/search')
  })

  it('stops camera when switching to manual tab', async () => {
    render(<ScanScreen onClose={onClose} />)

    // Camera should be active initially
    expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')

    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.manualTab }))

    await waitFor(() => {
      expect(screen.getByLabelText(en.manualEntry.label)).toBeInTheDocument()
    })

    // Camera should be inactive when manual tab is selected
    expect(screen.getByTestId('scanner-active')).toHaveTextContent('false')
  })

  it('restarts camera when switching back to camera tab', async () => {
    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.manualTab }))

    await waitFor(() => {
      expect(screen.getByTestId('scanner-active')).toHaveTextContent('false')
    })

    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.cameraTab }))

    await waitFor(() => {
      expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')
    })
  })

  it('ignores onDetected when manual tab is active', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    // Switch to manual tab
    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.manualTab }))

    await waitFor(() => {
      expect(screen.getByLabelText(en.manualEntry.label)).toBeInTheDocument()
    })

    // Try to trigger detection (should be ignored because mode !== 'camera').
    // No confirmation panel appears, so click Detect directly.
    fireEvent.click(screen.getByText('Detect'))

    // Flush microtasks; handleDetected returns synchronously in manual mode
    await act(async () => {
      await Promise.resolve()
    })

    expect(eanLookupModule.resolveEan).not.toHaveBeenCalled()
    expect(screen.queryByTestId('confirm-code')).not.toBeInTheDocument()
  })

  it('tabs have aria-controls and selected state', () => {
    render(<ScanScreen onClose={onClose} />)

    const cameraTab = screen.getByRole('tab', { name: en.scanScreen.cameraTab })
    const manualTab = screen.getByRole('tab', { name: en.scanScreen.manualTab })

    expect(cameraTab).toHaveAttribute('aria-controls', 'scan-mode-panel')
    expect(manualTab).toHaveAttribute('aria-controls', 'scan-mode-panel')
    expect(cameraTab).toHaveAttribute('aria-selected', 'true')
    expect(manualTab).toHaveAttribute('aria-selected', 'false')

    fireEvent.click(manualTab)

    expect(cameraTab).toHaveAttribute('aria-selected', 'false')
    expect(manualTab).toHaveAttribute('aria-selected', 'true')
  })

  it('arrow keys switch modes and move focus between tabs', async () => {
    render(<ScanScreen onClose={onClose} />)

    const cameraTab = screen.getByRole('tab', { name: en.scanScreen.cameraTab })
    const manualTab = screen.getByRole('tab', { name: en.scanScreen.manualTab })

    // ArrowRight from camera selects manual and focuses it
    fireEvent.keyDown(cameraTab, { key: 'ArrowRight' })

    await waitFor(() => {
      expect(screen.getByLabelText(en.manualEntry.label)).toBeInTheDocument()
    })

    expect(manualTab).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => {
      expect(document.activeElement).toBe(manualTab)
    })

    // ArrowLeft from manual selects camera and focuses it
    fireEvent.keyDown(manualTab, { key: 'ArrowLeft' })

    await waitFor(() => {
      expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')
    })

    expect(cameraTab).toHaveAttribute('aria-selected', 'true')
    await waitFor(() => {
      expect(document.activeElement).toBe(cameraTab)
    })
  })

  it('stops the scanner and shows loading while a lookup is in flight', async () => {
    const deferred = createDeferred()
    vi.mocked(eanLookupModule.resolveEan).mockReturnValue(deferred.promise)

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    // Scanner stops as soon as the lookup starts (battery saving).
    await waitFor(() => {
      expect(screen.getByTestId('scanner-active')).toHaveTextContent('false')
    })

    // The loading indicator is shown while waiting.
    expect(screen.getByText(en.scanScreen.loadingLookup)).toBeInTheDocument()

    deferred.resolve({ status: 'local', ean: localEditionResult })
    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
  })

  it('keeps the Close button clickable while loading', async () => {
    const deferred = createDeferred()
    vi.mocked(eanLookupModule.resolveEan).mockReturnValue(deferred.promise)

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(screen.getByText(en.scanScreen.loadingLookup)).toBeInTheDocument()
    })

    // The overlay must not trap the user: Close still works during loading.
    const closeButton = screen.getByRole('button', { name: en.scanScreen.closeLabel })
    fireEvent.click(closeButton)

    expect(onClose).toHaveBeenCalled()

    deferred.resolve({ status: 'local', ean: localEditionResult })
  })

  it('aborts the previous lookup when a new one starts and ignores stale results', async () => {
    const first = createDeferred()
    const second = createDeferred()
    const resolveEanMock = vi.mocked(eanLookupModule.resolveEan)
    resolveEanMock.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)

    render(<ScanScreen onClose={onClose} />)

    // First lookup via camera detection.
    detectAndConfirm()
    await waitFor(() => {
      expect(resolveEanMock).toHaveBeenCalledTimes(1)
    })
    const firstCall = resolveEanMock.mock.calls[0] as unknown as [string, { signal?: AbortSignal }]
    expect(firstCall[1].signal?.aborted).toBe(false)

    // Start a second lookup (manual entry) while the first is in flight.
    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.manualTab }))
    const input = await screen.findByLabelText(en.manualEntry.label)
    fireEvent.change(input, { target: { value: '1111111111111' } })
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    await waitFor(() => {
      expect(resolveEanMock).toHaveBeenCalledTimes(2)
    })
    // The first request was aborted when the second started.
    expect(firstCall[1].signal?.aborted).toBe(true)

    // Resolve the second lookup first, then the stale first one.
    second.resolve({ status: 'local', ean: localFlavourResult })
    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })

    first.resolve({ status: 'local', ean: localEditionResult })
    await act(async () => {
      await Promise.resolve()
    })

    // The stale first outcome is ignored; the second result stays visible.
    expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
  })

  it('triggers only one lookup when Detect fires twice during an in-flight lookup', async () => {
    const deferred = createDeferred()
    vi.mocked(eanLookupModule.resolveEan).mockReturnValue(deferred.promise)

    render(<ScanScreen onClose={onClose} />)

    // First detection: confirm and start the lookup (in flight, deferred).
    detectAndConfirm()

    // Second detection while the lookup is in flight: handleDetected ignores it
    // (lookupInFlightRef guard), so no confirmation panel appears.
    fireEvent.click(screen.getByText('Detect'))

    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(1)
    })

    deferred.resolve({ status: 'local', ean: localEditionResult })
    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
  })

  it('aborts the in-flight lookup on unmount', async () => {
    const deferred = createDeferred()
    vi.mocked(eanLookupModule.resolveEan).mockReturnValue(deferred.promise)

    const { unmount } = render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()
    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(1)
    })
    const call = vi.mocked(eanLookupModule.resolveEan).mock.calls[0] as unknown as [
      string,
      { signal?: AbortSignal },
    ]

    unmount()

    expect(call[1].signal?.aborted).toBe(true)
    deferred.resolve({ status: 'local', ean: localEditionResult })
  })

  it('does not save a pending scan when an in-flight lookup resolves offline after unmount', async () => {
    const deferred = createDeferred()
    vi.mocked(eanLookupModule.resolveEan).mockReturnValue(deferred.promise)

    const { unmount } = render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()
    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(1)
    })

    // Unmount while the lookup is still in flight.
    unmount()

    // Resolve after unmount: the mounted guard must prevent any save.
    deferred.resolve({ status: 'offline' })
    await act(async () => {
      await Promise.resolve()
    })

    expect(pendingScansModule.savePendingScan).not.toHaveBeenCalled()
  })

  it('does not save a pending scan when Close is clicked during an in-flight lookup', async () => {
    const deferred = createDeferred()
    vi.mocked(eanLookupModule.resolveEan).mockReturnValue(deferred.promise)

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()
    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledTimes(1)
    })

    // Close during the in-flight lookup; the request id is bumped so the
    // late result cannot save a pending scan.
    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.closeLabel }))
    expect(onClose).toHaveBeenCalled()

    deferred.resolve({ status: 'offline' })
    await act(async () => {
      await Promise.resolve()
    })

    expect(pendingScansModule.savePendingScan).not.toHaveBeenCalled()
  })

  it('uses local catalogue store lookup before resolveEan when store has match', async () => {
    mockLookupEan.mockResolvedValue(localEditionResult)

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(mockLookupEan).toHaveBeenCalledWith('4006381333931')
    })

    // resolveEan should NOT be called when local store has a match.
    expect(eanLookupModule.resolveEan).not.toHaveBeenCalled()
    expect(pendingScansModule.savePendingScan).not.toHaveBeenCalled()

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })

    // Local catalogue hit clears any stale pending scan for the code.
    await waitFor(() => {
      expect(pendingScansModule.deletePendingScan).toHaveBeenCalledWith('4006381333931')
    })
  })

  it('falls back to resolveEan when local catalogue store lookup fails', async () => {
    mockLookupEan.mockRejectedValue(new Error('Store error'))

    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    detectAndConfirm()

    await waitFor(() => {
      expect(mockLookupEan).toHaveBeenCalledWith('4006381333931')
    })

    // resolveEan should be called when local store lookup fails.
    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledWith(
        '4006381333931',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      )
    })

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
  })

  it('shows confirmation panel with large code, Continue and Scan again after camera detection', async () => {
    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByText('Detect'))

    // Confirmation panel appears with the detected code shown large.
    await waitFor(() => {
      expect(screen.getByTestId('confirm-code')).toHaveTextContent('4006381333931')
    })
    expect(screen.getByText(en.scanScreen.confirmCodeTitle)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.scanScreen.continueButton })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.scanner.scanAgain })).toBeInTheDocument()

    // Camera is paused while the confirmation panel is shown.
    expect(screen.getByTestId('scanner-active')).toHaveTextContent('false')

    // Nothing is looked up or saved before confirmation.
    expect(eanLookupModule.resolveEan).not.toHaveBeenCalled()
    expect(pendingScansModule.savePendingScan).not.toHaveBeenCalled()

    // Mode tabs are hidden while the panel is shown.
    expect(screen.queryByRole('tab', { name: en.scanScreen.cameraTab })).not.toBeInTheDocument()
  })

  it('Scan again hides the confirmation panel, restarts camera and does not look up', async () => {
    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByText('Detect'))

    await waitFor(() => {
      expect(screen.getByTestId('confirm-code')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanner.scanAgain }))

    // Panel is gone and the camera is live again.
    await waitFor(() => {
      expect(screen.queryByTestId('confirm-code')).not.toBeInTheDocument()
    })
    expect(screen.getByTestId('scanner-active')).toHaveTextContent('true')

    // No lookup or save happened.
    expect(eanLookupModule.resolveEan).not.toHaveBeenCalled()
    expect(pendingScansModule.savePendingScan).not.toHaveBeenCalled()

    // Mode tabs are visible again.
    expect(screen.getByRole('tab', { name: en.scanScreen.cameraTab })).toBeInTheDocument()
  })

  it('Continue performs the lookup for the confirmed code and clears the panel', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByText('Detect'))

    await waitFor(() => {
      expect(screen.getByTestId('confirm-code')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.continueButton }))

    // Panel is cleared and the lookup runs for the confirmed code.
    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledWith(
        '4006381333931',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      )
    })
    await waitFor(() => {
      expect(screen.queryByTestId('confirm-code')).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
  })

  it('manual entry still performs a direct lookup without confirmation', async () => {
    vi.mocked(eanLookupModule.resolveEan).mockResolvedValue({
      status: 'local',
      ean: localEditionResult,
    })

    render(<ScanScreen onClose={onClose} />)

    fireEvent.click(screen.getByRole('tab', { name: en.scanScreen.manualTab }))

    const input = await screen.findByLabelText(en.manualEntry.label)
    fireEvent.change(input, { target: { value: '12345678' } })
    fireEvent.click(screen.getByRole('button', { name: en.manualEntry.submitButton }))

    // Direct lookup: no confirmation panel appears.
    await waitFor(() => {
      expect(eanLookupModule.resolveEan).toHaveBeenCalledWith(
        '12345678',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      )
    })
    expect(screen.queryByTestId('confirm-code')).not.toBeInTheDocument()

    await waitFor(() => {
      expect(screen.getByTestId('mock-known-barcode-screen')).toBeInTheDocument()
    })
  })
})
