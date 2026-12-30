import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import KnownBarcodeScreen from './KnownBarcodeScreen'
import type { EanLookup, EanTarget } from '../api/catalog'
import * as catalogModule from '../api/catalog'
import * as routerModule from '../app/router'
import * as localCatalogModule from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'
import { en } from '../i18n/en'

// Mock the future components that don't exist yet (P6/P7 will create them).
vi.mock('../collection/ExtraPhotoForm', () => ({
  default: ({
    editionName,
    onAdded,
    onCancel,
  }: {
    editionId?: string
    editionName: string
    onAdded: () => void
    onCancel: () => void
  }) => (
    <div data-testid="mock-extra-photo-form">
      <span>ExtraPhotoForm: {editionName}</span>
      <button onClick={onAdded}>Add photo</button>
      <button onClick={onCancel}>Cancel</button>
    </div>
  ),
}))

vi.mock('./WrongProductFlow', () => ({
  default: ({
    code,
    targets,
    onCancel,
    onDone,
  }: {
    code: string
    targets: EanTarget[]
    onCancel: () => void
    onDone: () => void
  }) => (
    <div data-testid="mock-wrong-product-flow">
      <span>WrongProductFlow: {code}</span>
      <span data-testid="wrong-product-targets">{targets.length}</span>
      <button onClick={onCancel}>Cancel</button>
      <button onClick={onDone}>Done</button>
    </div>
  ),
}))

vi.mock('../collection/FindForm', () => ({
  default: ({
    onCreated,
    onCancel,
    editionName,
    onQueued,
  }: {
    editionId?: string
    onCreated: (find: unknown) => void
    onCancel: () => void
    editionName?: string
    onQueued?: () => void
  }) => (
    <div data-testid="mock-find-form">
      <span>FindForm: {editionName}</span>
      <button onClick={() => onCreated({ id: 'find-1' })}>Create find</button>
      <button onClick={onCancel}>Cancel</button>
      {onQueued && <button onClick={onQueued}>Queue find</button>}
    </div>
  ),
}))

vi.mock('../app/router', () => ({
  navigate: vi.fn(),
  usePath: vi.fn(() => '/scan'),
}))

vi.mock('../api/catalog')
vi.mock('../offline/localCatalog')
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const targetEdition1: EanTarget = {
  flavourId: 'flavour-1',
  editionId: 'edition-1',
  source: 'OURS',
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  flavour: {
    id: 'flavour-1',
    brandId: 'brand-1',
    brandName: 'Test Brand',
    name: 'Test Flavour',
    normalizedName: 'test flavour',
  },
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

const targetEdition2: EanTarget = {
  flavourId: 'flavour-1',
  editionId: 'edition-2',
  source: 'OURS',
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  flavour: {
    id: 'flavour-1',
    brandId: 'brand-1',
    brandName: 'Test Brand',
    name: 'Test Flavour',
    normalizedName: 'test flavour',
  },
  edition: {
    id: 'edition-2',
    flavourId: 'flavour-1',
    brandId: 'brand-1',
    brandName: 'Test Brand',
    flavourName: 'Test Flavour',
    name: 'Special Edition',
    normalizedName: 'special edition',
  },
}

const lookupWithTwoEditions: EanLookup = {
  code: '4006381333931',
  targets: [targetEdition1, targetEdition2],
  flavourId: 'flavour-1',
  editionId: 'edition-1',
  source: 'OURS',
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  existing: false,
  flavour: targetEdition1.flavour,
  edition: targetEdition1.edition,
}

const localEdition1 = {
  id: 'edition-1',
  flavourId: 'flavour-1',
  name: 'Test Edition',
  normalizedName: 'test edition',
  source: 'OURS' as const,
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  editionType: 'SPECIAL' as const,
  titlePhotoId: null,
  owned: false,
  pending: false,
}

const localEdition2 = {
  id: 'edition-2',
  flavourId: 'flavour-1',
  name: 'Special Edition',
  normalizedName: 'special edition',
  source: 'OURS' as const,
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  editionType: 'SPECIAL' as const,
  titlePhotoId: null,
  owned: true,
  pending: false,
}

const localFlavourDetail = {
  id: 'flavour-1',
  brandId: 'brand-1',
  name: 'Test Flavour',
  normalizedName: 'test flavour',
  source: 'OURS' as const,
  createdBy: 'user-1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  brandName: 'Test Brand',
  editions: [localEdition1, localEdition2],
  ownedEditionCount: 1,
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('KnownBarcodeScreen', () => {
  const onScanAnother = vi.fn()
  const onReload = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(catalogModule.getFlavour).mockResolvedValue(localFlavourDetail)
    vi.mocked(localCatalogModule.readLocalFlavour).mockResolvedValue(null)
    vi.mocked(localCatalogModule.isLocalCatalogueSynced).mockResolvedValue(true)
  })

  it('renders the heading and different-edition button', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(en.knownBarcode.title)).toBeInTheDocument()
    })

    expect(
      screen.getByRole('button', { name: en.knownBarcode.differentEditionButton }),
    ).toBeInTheDocument()
  })

  it('shows loading state while fetching editions', () => {
    vi.mocked(catalogModule.getFlavour).mockImplementation(() => new Promise(() => {}))

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    expect(screen.getByText(en.knownBarcode.loadingEditions)).toBeInTheDocument()
  })

  it('shows error state with retry when getFlavour fails with non-network error', async () => {
    vi.mocked(catalogModule.getFlavour).mockRejectedValue(new Error('Server error'))

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(screen.getByText(en.knownBarcode.editionsLoadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.common.retry })).toBeInTheDocument()
  })

  it('retries when retry button is clicked on error', async () => {
    vi.mocked(catalogModule.getFlavour).mockRejectedValueOnce(new Error('Server error'))

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.common.retry })).toBeInTheDocument()
    })

    vi.mocked(catalogModule.getFlavour).mockResolvedValue(localFlavourDetail)
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))

    await waitFor(() => {
      expect(catalogModule.getFlavour).toHaveBeenCalledTimes(2)
    })
  })

  it('falls back to local catalogue on network error', async () => {
    vi.mocked(catalogModule.getFlavour).mockRejectedValue(new TypeError('Failed to fetch'))
    vi.mocked(localCatalogModule.readLocalFlavour).mockResolvedValue(localFlavourDetail)

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Test Edition')).toBeInTheDocument()
    })
  })

  it('shows offline notice when local flavour missing and catalogue never synced', async () => {
    vi.mocked(catalogModule.getFlavour).mockRejectedValue(new TypeError('Failed to fetch'))
    vi.mocked(localCatalogModule.isLocalCatalogueSynced).mockResolvedValue(false)
    vi.mocked(localCatalogModule.readLocalFlavour).mockResolvedValue(null)

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(en.knownBarcode.offlineEditionsNotSaved)).toBeInTheDocument()
    })
  })

  it('shows error when local flavour missing but catalogue is synced', async () => {
    vi.mocked(catalogModule.getFlavour).mockRejectedValue(new TypeError('Failed to fetch'))
    vi.mocked(localCatalogModule.isLocalCatalogueSynced).mockResolvedValue(true)
    vi.mocked(localCatalogModule.readLocalFlavour).mockResolvedValue(null)

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('orders editions unowned-first, then by display name case-insensitive', async () => {
    const editionA = { ...localEdition1, id: 'edition-a', name: 'Zebra Edition', owned: false }
    const editionB = { ...localEdition2, id: 'edition-b', name: 'Apple Edition', owned: true }
    const editionC = { ...localEdition1, id: 'edition-c', name: 'Mango Edition', owned: false }

    vi.mocked(catalogModule.getFlavour).mockResolvedValue({
      ...localFlavourDetail,
      editions: [editionB, editionA, editionC],
    })

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Apple Edition')).toBeInTheDocument()
    })

    // Unowned first: Mango, Zebra; then owned: Apple.
    const tiles = screen.getAllByRole('button', { name: /Choose|in my collection/ })
    expect(tiles[0]).toHaveAccessibleName(/Mango/)
    expect(tiles[1]).toHaveAccessibleName(/Zebra/)
    expect(tiles[2]).toHaveAccessibleName(/Apple.*in my collection/)
  })

  it('shows owned badge for owned editions', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Special Edition')).toBeInTheDocument()
    })

    expect(screen.getByText(en.knownBarcode.ownedBadge)).toBeInTheDocument()
  })

  it('shows pending badge for pending editions', async () => {
    const pendingEdition = { ...localEdition1, id: 'edition-pending', pending: true }
    vi.mocked(catalogModule.getFlavour).mockResolvedValue({
      ...localFlavourDetail,
      editions: [pendingEdition],
    })

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(en.knownBarcode.pendingBadge)).toBeInTheDocument()
    })
  })

  it('tapping unowned tile opens inline FindForm', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Test Edition')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Choose Test Edition/ }))

    await waitFor(() => {
      expect(screen.getByTestId('mock-find-form')).toBeInTheDocument()
    })
  })

  it('tapping owned tile shows already-own panel without navigation', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Special Edition')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Special Edition.*in my collection/ }))

    await waitFor(() => {
      expect(screen.getByText(en.knownBarcode.alreadyOwnTitle)).toBeInTheDocument()
    })

    expect(routerModule.navigate).not.toHaveBeenCalled()
  })

  it('add-another-photo button renders ExtraPhotoForm', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Special Edition')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Special Edition.*in my collection/ }))

    await waitFor(() => {
      expect(screen.getByText(en.knownBarcode.alreadyOwnTitle)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.knownBarcode.addAnotherPhotoButton }))

    await waitFor(() => {
      expect(screen.getByTestId('mock-extra-photo-form')).toBeInTheDocument()
    })
  })

  it('open edition button navigates to edition page', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Special Edition')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: /Special Edition.*in my collection/ }))

    await waitFor(() => {
      expect(screen.getByText(en.knownBarcode.alreadyOwnTitle)).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.knownBarcode.openEditionButton }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/editions/edition-2')
  })

  it('different edition button navigates to /create with correct params', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: en.knownBarcode.differentEditionButton }),
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.knownBarcode.differentEditionButton }))

    expect(routerModule.navigate).toHaveBeenCalledWith(
      '/create?flavourId=flavour-1&brandName=Test+Brand&flavourName=Test+Flavour&openNew=1' +
        '&ean=4006381333931&returnTo=%2Fscan',
    )
  })

  it('wrong product button renders WrongProductFlow with targets', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: en.knownBarcode.wrongProductButton }),
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.knownBarcode.wrongProductButton }))

    await waitFor(() => {
      expect(screen.getByTestId('mock-wrong-product-flow')).toBeInTheDocument()
    })

    expect(screen.getByTestId('wrong-product-targets')).toHaveTextContent('2')
  })

  it('WrongProductFlow onDone calls onReload', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: en.knownBarcode.wrongProductButton }),
      ).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.knownBarcode.wrongProductButton }))

    await waitFor(() => {
      expect(screen.getByTestId('mock-wrong-product-flow')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Done' }))

    await waitFor(() => {
      expect(onReload).toHaveBeenCalled()
    })
  })

  it('scan another button calls onScanAnother', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanScreen.scanAnother })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.scanScreen.scanAnother }))

    expect(onScanAnother).toHaveBeenCalled()
  })

  it('refreshes on CATALOGUE_UPDATED_EVENT', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Test Edition')).toBeInTheDocument()
    })

    fireEvent(window, new Event(CATALOGUE_UPDATED_EVENT))

    await waitFor(() => {
      expect(catalogModule.getFlavour).toHaveBeenCalledTimes(2)
    })
  })

  it('refreshes on OUTBOX_CHANGED_EVENT', async () => {
    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Test Edition')).toBeInTheDocument()
    })

    fireEvent(window, new Event(OUTBOX_CHANGED_EVENT))

    await waitFor(() => {
      expect(catalogModule.getFlavour).toHaveBeenCalledTimes(2)
    })
  })

  it('shows empty editions message when no editions are linked', async () => {
    vi.mocked(catalogModule.getFlavour).mockResolvedValue({
      ...localFlavourDetail,
      editions: [],
    })

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText(en.knownBarcode.emptyEditions)).toBeInTheDocument()
    })

    // Different-edition button still visible.
    expect(
      screen.getByRole('button', { name: en.knownBarcode.differentEditionButton }),
    ).toBeInTheDocument()
  })

  it('single edition still shows different-edition button', async () => {
    const singleTarget: EanTarget = {
      ...targetEdition1,
      editionId: 'edition-1',
    }
    const lookupSingle: EanLookup = {
      ...lookupWithTwoEditions,
      targets: [singleTarget],
    }

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupSingle}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Test Edition')).toBeInTheDocument()
    })

    expect(
      screen.getByRole('button', { name: en.knownBarcode.differentEditionButton }),
    ).toBeInTheDocument()
  })

  it('all owned still shows different-edition button', async () => {
    const allOwned = { ...localFlavourDetail }
    allOwned.editions = allOwned.editions.map((e) => ({ ...e, owned: true }))

    vi.mocked(catalogModule.getFlavour).mockResolvedValue(allOwned)

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupWithTwoEditions}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getAllByText(en.knownBarcode.ownedBadge)).toHaveLength(2)
    })

    expect(
      screen.getByRole('button', { name: en.knownBarcode.differentEditionButton }),
    ).toBeInTheDocument()
  })

  it('uses local- prefix for offline-only flavours', async () => {
    const localTarget: EanTarget = {
      ...targetEdition1,
      flavourId: 'local-flavour-1',
      edition: { ...targetEdition1.edition!, flavourId: 'local-flavour-1' },
    }
    const lookupLocal: EanLookup = {
      ...lookupWithTwoEditions,
      targets: [localTarget],
    }

    vi.mocked(localCatalogModule.readLocalFlavour).mockResolvedValue(localFlavourDetail)

    render(
      <KnownBarcodeScreen
        code="4006381333931"
        lookup={lookupLocal}
        onScanAnother={onScanAnother}
        onReload={onReload}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('Test Edition')).toBeInTheDocument()
    })

    // getFlavour should NOT be called for local- prefixed flavours.
    expect(catalogModule.getFlavour).not.toHaveBeenCalled()
  })
})
