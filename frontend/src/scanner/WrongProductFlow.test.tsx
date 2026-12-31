import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import WrongProductFlow from './WrongProductFlow'
import * as catalogApi from '../api/catalog'
import type {
  BrandDetail,
  BrandWithCounts,
  EanLookup,
  EanTarget,
  FlavourDetail,
  FlavourWithCounts,
} from '../api/catalog'
import * as outbox from '../offline/Outbox'
import * as syncManager from '../offline/SyncManager'
import * as pendingScans from '../offline/PendingScans'
import * as localCatalog from '../offline/localCatalog'
import type {
  LocalBrandDetail,
  LocalBrandWithCounts,
  LocalEditionSummary,
  LocalFlavourDetail,
  LocalFlavourSummary,
} from '../offline/localCatalog'
import useOnlineStatus from '../lib/useOnlineStatus'
import { ApiError } from '../api/client'
import { NetworkError } from '../lib/errors'
import { en } from '../i18n/en'

vi.mock('../api/catalog')
vi.mock('../offline/Outbox', () => ({
  enqueueOutboxMutation: vi.fn(),
}))
vi.mock('../offline/PendingScans', () => ({
  deletePendingScan: vi.fn(async () => {}),
}))
vi.mock('../offline/localCatalog', () => ({
  readLocalBrands: vi.fn(async () => []),
  readLocalBrand: vi.fn(async () => null),
  readLocalFlavour: vi.fn(async () => null),
}))
vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))

const CODE = '4006381333931'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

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
    editionCount: 1,
    ...overrides,
  }
}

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
    editionCount: 1,
    ...overrides,
  }
}

function makeFlavourTarget(
  overrides: Partial<EanTarget> & { id: string; brandName: string; name: string },
): EanTarget {
  const { id, brandName, name, ...rest } = overrides
  return {
    flavourId: id,
    editionId: null,
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    flavour: { id, brandId: 'b1', brandName, name, normalizedName: name.toLowerCase() },
    edition: null,
    ...rest,
  }
}

function makeEditionTarget(
  overrides: Partial<EanTarget> & {
    id: string
    flavourId: string
    brandName: string
    flavourName: string
    name: string
  },
): EanTarget {
  const { id, flavourId, brandName, flavourName, name, ...rest } = overrides
  return {
    flavourId,
    editionId: id,
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    flavour: null,
    edition: {
      id,
      flavourId,
      brandId: 'b1',
      brandName,
      flavourName,
      name,
      normalizedName: name.toLowerCase(),
    },
    ...rest,
  }
}

/** Local pending brand row (pending overlay marker required for online merges). */
function makePendingLocalBrand(id: string, name: string): LocalBrandWithCounts {
  return {
    id,
    name,
    normalizedName: name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    flavourCount: 0,
    editionCount: 0,
    ownedEditionCount: 0,
    pending: true,
  }
}

/** Local pending flavour row (pending overlay marker required for online merges). */
function makePendingLocalFlavour(id: string, name: string): LocalFlavourSummary {
  return {
    id,
    brandId: 'b1',
    name,
    normalizedName: name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    editionCount: 0,
    ownedEditionCount: 0,
    pending: true,
  }
}

/** Local pending edition row (pending overlay marker required for online merges). */
function makePendingLocalEdition(id: string, flavourId: string, name: string): LocalEditionSummary {
  return {
    id,
    flavourId,
    name,
    normalizedName: name.toLowerCase(),
    source: 'OURS',
    createdBy: 'u1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    editionType: 'SPECIAL',
    pending: true,
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Render the flow and navigate summary -> brand step (loads brands). */
async function openBrandStep(targets: EanTarget[] = []) {
  render(<WrongProductFlow code={CODE} targets={targets} onCancel={onCancel} onDone={onDone} />)
  fireEvent.click(await screen.findByRole('button', { name: en.wrongProduct.chooseBrandTitle }))
}

/** Navigate summary -> brand -> flavour (loads flavours for the selected brand). */
async function openFlavourStep() {
  await openBrandStep()
  fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))
}

/** Navigate summary -> brand -> flavour -> target (loads editions for the flavour). */
async function openTargetStep() {
  await openFlavourStep()
  fireEvent.click(await screen.findByRole('button', { name: /Original/ }))
}

const onCancel = vi.fn()
const onDone = vi.fn()

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('WrongProductFlow', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // clearAllMocks does not remove implementations: restore the enqueue
    // default so a rejected mock from an earlier test cannot leak into later
    // ones (mockReset on a bare vi.fn() returns it to resolving with undefined).
    vi.mocked(outbox.enqueueOutboxMutation).mockReset()
    // Default online; individual tests override.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    // Cold-offline local fallback defaults: empty store / no local data.
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([])
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue(null)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue(null)
    vi.mocked(catalogApi.listBrands).mockResolvedValue([makeBrand({ id: 'b1', name: 'Red Bull' })])
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makeFlavour({ id: 'f1', name: 'Original' })],
    } satisfies BrandDetail)
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [],
    } satisfies FlavourDetail)
    vi.mocked(catalogApi.reassignEan).mockResolvedValue({
      code: CODE,
      targets: [],
      flavourId: null,
      editionId: null,
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      existing: false,
      flavour: null,
      edition: null,
    })
  })

  // -------------------------------------------------------------------------
  // Summary step
  // -------------------------------------------------------------------------

  it('shows the title, body and current mapping summary from targets', async () => {
    const targets = [
      makeFlavourTarget({ id: 'f1', brandName: 'Red Bull', name: 'Original' }),
      makeEditionTarget({
        id: 'e1',
        flavourId: 'f2',
        brandName: 'Coca-Cola',
        flavourName: 'Classic',
        name: 'Cherry',
      }),
    ]
    render(<WrongProductFlow code={CODE} targets={targets} onCancel={onCancel} onDone={onDone} />)

    expect(screen.getByRole('heading', { name: en.wrongProduct.title })).toBeInTheDocument()
    expect(screen.getByText(en.wrongProduct.body)).toBeInTheDocument()
    expect(
      screen.getByText(
        en.wrongProduct.currentTarget.replace(
          '{target}',
          'Red Bull · Original, Coca-Cola · Classic · Cherry',
        ),
      ),
    ).toBeInTheDocument()
  })

  it('omits the current-target line when there are no targets', async () => {
    render(<WrongProductFlow code={CODE} targets={[]} onCancel={onCancel} onDone={onDone} />)

    expect(screen.getByRole('heading', { name: en.wrongProduct.title })).toBeInTheDocument()
    expect(screen.queryByText(/^Currently linked to/)).not.toBeInTheDocument()
  })

  it('choose brand button opens the brand step', async () => {
    render(<WrongProductFlow code={CODE} targets={[]} onCancel={onCancel} onDone={onDone} />)

    fireEvent.click(screen.getByRole('button', { name: en.wrongProduct.chooseBrandTitle }))

    expect(
      await screen.findByRole('heading', { name: en.wrongProduct.chooseBrandTitle }),
    ).toBeInTheDocument()
    await waitFor(() => {
      expect(catalogApi.listBrands).toHaveBeenCalledTimes(1)
    })
  })

  it('cancel calls onCancel from the summary step', () => {
    render(<WrongProductFlow code={CODE} targets={[]} onCancel={onCancel} onDone={onDone} />)

    fireEvent.click(screen.getByRole('button', { name: en.wrongProduct.cancel }))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  // -------------------------------------------------------------------------
  // Brand step
  // -------------------------------------------------------------------------

  it('loads online brands merged with pending local rows, deduped and sorted by name', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([
      makeBrand({ id: 'b2', name: 'Zebra' }),
      makeBrand({ id: 'b1', name: 'Red Bull' }),
      // Same id as a pending local row: the server row wins, no duplicate.
      makeBrand({ id: 'b3', name: 'Aqua' }),
    ])
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b9', 'Yak'),
      makePendingLocalBrand('b3', 'Stale local copy of Aqua'),
    ])

    await openBrandStep()

    // The merged list renders in a single update: wait for the pending local
    // row so the brand step is fully loaded before reading all rows.
    await screen.findByRole('button', { name: 'Yak' })
    const buttons = await screen.findAllByRole('button')
    const names = buttons
      .map((button) => button.textContent)
      .filter(
        (text): text is string =>
          text !== null && ['Aqua', 'Red Bull', 'Yak', 'Zebra'].includes(text),
      )
    expect(names).toEqual(['Aqua', 'Red Bull', 'Yak', 'Zebra'])
  })

  it('selecting a brand loads its flavours and moves to the flavour step', async () => {
    await openBrandStep()

    fireEvent.click(await screen.findByRole('button', { name: /Red Bull/ }))

    await waitFor(() => {
      expect(catalogApi.getBrand).toHaveBeenCalledWith('b1')
    })
    expect(
      await screen.findByRole('heading', { name: en.wrongProduct.chooseFlavourTitle }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Original/ })).toBeInTheDocument()
  })

  it('online: selecting a pending local brand loads its flavours locally without calling getBrand', async () => {
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('local-brand-1', 'Pending Brand'),
    ])
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'local-brand-1', name: 'Pending Brand' }),
      flavours: [makePendingLocalFlavour('local-f1', 'Pending Flavour')],
    } satisfies LocalBrandDetail)

    await openBrandStep()

    fireEvent.click(await screen.findByRole('button', { name: /Pending Brand/ }))

    expect(
      await screen.findByRole('heading', { name: en.wrongProduct.chooseFlavourTitle }),
    ).toBeInTheDocument()
    expect(await screen.findByRole('button', { name: /Pending Flavour/ })).toBeInTheDocument()
    expect(localCatalog.readLocalBrand).toHaveBeenCalledWith('local-brand-1')
    expect(catalogApi.getBrand).not.toHaveBeenCalled()
  })

  it('shows a loading state while brands load', async () => {
    vi.mocked(catalogApi.listBrands).mockReturnValue(new Promise(() => {}))

    await openBrandStep()

    expect(screen.getByText(en.wrongProduct.loading)).toBeInTheDocument()
  })

  it('shows the friendly message with retry when brands fail to load', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new Error('weird'))

    await openBrandStep()

    // A plain (non-network) error shows the generic i18n fallback.
    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.brandsLoadFailed)
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(catalogApi.listBrands).toHaveBeenCalledTimes(2)
    })
  })

  it('shows the ApiError message when brands fail with one', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new ApiError(500, 'BOOM', 'Server exploded'))

    await openBrandStep()

    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })

  it('falls back to the local catalogue on a network error when local rows exist', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b1', 'Red Bull'),
    ])

    await openBrandStep()

    expect(await screen.findByRole('button', { name: /Red Bull/ })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows offlineNotSaved when the network fails and nothing is saved locally', async () => {
    vi.mocked(catalogApi.listBrands).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([])

    await openBrandStep()

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.offlineNotSaved)
  })

  it('offline: lists local brands without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b2', 'Zebra'),
      makePendingLocalBrand('b1', 'Red Bull'),
    ])

    await openBrandStep()

    // Wait for the list to load (single render) before reading all rows.
    await screen.findByRole('button', { name: 'Zebra' })
    const buttons = await screen.findAllByRole('button')
    const names = buttons
      .map((button) => button.textContent)
      .filter((text): text is string => text !== null && ['Red Bull', 'Zebra'].includes(text))
    expect(names).toEqual(['Red Bull', 'Zebra'])
    expect(catalogApi.listBrands).not.toHaveBeenCalled()
  })

  it('offline with no local rows shows offlineNotSaved without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)

    await openBrandStep()

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.offlineNotSaved)
    expect(catalogApi.listBrands).not.toHaveBeenCalled()
  })

  it('shows noBrands when the online list is empty', async () => {
    vi.mocked(catalogApi.listBrands).mockResolvedValue([])

    await openBrandStep()

    expect(await screen.findByText(en.catalogBrowse.noBrands)).toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Flavour step
  // -------------------------------------------------------------------------

  it('merges online flavours with pending local rows and sorts by name', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [
        makeFlavour({ id: 'f1', name: 'Original' }),
        makeFlavour({ id: 'f2', name: 'Zero' }),
      ],
    } satisfies BrandDetail)
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [
        makePendingLocalFlavour('f9', 'Tropical'),
        // Same id as a server flavour: the server row wins, no duplicate.
        makePendingLocalFlavour('f2', 'Stale local copy of Zero'),
      ],
    } satisfies LocalBrandDetail)

    await openFlavourStep()

    // Wait for the list to load (single render) before reading all rows.
    await screen.findByRole('button', { name: 'Tropical' })
    const buttons = await screen.findAllByRole('button')
    const names = buttons
      .map((button) => button.textContent)
      .filter(
        (text): text is string => text !== null && ['Original', 'Tropical', 'Zero'].includes(text),
      )
    expect(names).toEqual(['Original', 'Tropical', 'Zero'])
  })

  it('selecting a flavour loads editions and moves to the target step', async () => {
    await openFlavourStep()

    fireEvent.click(await screen.findByRole('button', { name: /Original/ }))

    await waitFor(() => {
      expect(catalogApi.getFlavour).toHaveBeenCalledWith('f1')
    })
    expect(
      await screen.findByRole('heading', { name: en.wrongProduct.chooseTargetTitle }),
    ).toBeInTheDocument()
  })

  it('shows the friendly message with retry when flavours fail to load', async () => {
    vi.mocked(catalogApi.getBrand).mockRejectedValue(new Error('weird'))

    await openFlavourStep()

    // A plain (non-network) error shows the generic i18n fallback.
    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.flavoursLoadFailed)
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(catalogApi.getBrand).toHaveBeenCalledTimes(2)
    })
  })

  it('shows the ApiError message when flavours fail with one', async () => {
    vi.mocked(catalogApi.getBrand).mockRejectedValue(new ApiError(500, 'BOOM', 'Server exploded'))

    await openFlavourStep()

    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })

  it('falls back to local flavours on a network error when local rows exist', async () => {
    vi.mocked(catalogApi.getBrand).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makePendingLocalFlavour('f9', 'Tropical')],
    } satisfies LocalBrandDetail)

    await openFlavourStep()

    expect(await screen.findByRole('button', { name: /Tropical/ })).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows offlineNotSaved when the network fails for flavours and nothing is saved locally', async () => {
    vi.mocked(catalogApi.getBrand).mockRejectedValue(new NetworkError())

    await openFlavourStep()

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.offlineNotSaved)
  })

  it('offline: lists local flavours without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    // The brand step needs a locally saved brand to navigate through offline.
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b1', 'Red Bull'),
    ])
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makePendingLocalFlavour('f9', 'Tropical')],
    } satisfies LocalBrandDetail)

    await openFlavourStep()

    expect(await screen.findByRole('button', { name: /Tropical/ })).toBeInTheDocument()
    expect(catalogApi.getBrand).not.toHaveBeenCalled()
  })

  it('offline with no local flavour shows offlineNotSaved without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    // The brand step needs a locally saved brand to navigate through offline.
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b1', 'Red Bull'),
    ])

    await openFlavourStep()

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.offlineNotSaved)
    expect(catalogApi.getBrand).not.toHaveBeenCalled()
  })

  it('shows noFlavours when the online flavour list is empty', async () => {
    vi.mocked(catalogApi.getBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [],
    } satisfies BrandDetail)

    await openFlavourStep()

    expect(await screen.findByText(en.catalogBrowse.noFlavours)).toBeInTheDocument()
  })

  it('back from the flavour step returns to the brand step', async () => {
    await openFlavourStep()
    await screen.findByRole('heading', { name: en.wrongProduct.chooseFlavourTitle })

    fireEvent.click(screen.getByRole('button', { name: `← ${en.wrongProduct.back}` }))

    expect(
      await screen.findByRole('heading', { name: en.wrongProduct.chooseBrandTitle }),
    ).toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Target step
  // -------------------------------------------------------------------------

  it('lists the flavour target and one button per edition with expected labels', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'e-std',
          flavourId: 'f1',
          // Standard edition: displayed with the flavour name.
          name: 'Ignored for STANDARD',
          normalizedName: 'ignored',
          editionType: 'STANDARD',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
        {
          id: 'e-spl',
          flavourId: 'f1',
          name: 'Cherry',
          normalizedName: 'cherry',
          editionType: 'SPECIAL',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    } satisfies FlavourDetail)

    await openTargetStep()

    expect(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Original'),
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Cherry'),
      }),
    ).toBeInTheDocument()
  })

  it('merges online editions with pending local rows', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'e-srv',
          flavourId: 'f1',
          name: 'Server Edition',
          normalizedName: 'server edition',
          editionType: 'SPECIAL',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    } satisfies FlavourDetail)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        makePendingLocalEdition('e-loc', 'f1', 'Local Edition'),
        // Same id as a server edition: the server row wins, no duplicate.
        makePendingLocalEdition('e-srv', 'f1', 'Stale local copy of Server Edition'),
      ],
    } satisfies LocalFlavourDetail)

    await openTargetStep()

    expect(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Server Edition'),
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Local Edition'),
      }),
    ).toBeInTheDocument()
  })

  it('shows the friendly message with retry when editions fail to load', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new Error('weird'))

    await openTargetStep()

    // A plain (non-network) error shows the generic i18n fallback.
    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.editionsLoadFailed)
    fireEvent.click(screen.getByRole('button', { name: en.common.retry }))
    await waitFor(() => {
      expect(catalogApi.getFlavour).toHaveBeenCalledTimes(2)
    })
  })

  it('shows the ApiError message when editions fail with one', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new ApiError(500, 'BOOM', 'Server exploded'))

    await openTargetStep()

    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
  })

  it('falls back to local editions on a network error when local rows exist', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new NetworkError())
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [makePendingLocalEdition('e-loc', 'f1', 'Local Edition')],
    } satisfies LocalFlavourDetail)

    await openTargetStep()

    expect(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Local Edition'),
      }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows offlineNotSaved when the network fails for editions and nothing is saved locally', async () => {
    vi.mocked(catalogApi.getFlavour).mockRejectedValue(new NetworkError())

    await openTargetStep()

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.offlineNotSaved)
  })

  it('offline: lists local editions without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    // Offline navigation needs locally saved brands and flavours to reach the
    // target step.
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b1', 'Red Bull'),
    ])
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makePendingLocalFlavour('f1', 'Original')],
    } satisfies LocalBrandDetail)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [makePendingLocalEdition('e-loc', 'f1', 'Local Edition')],
    } satisfies LocalFlavourDetail)

    await openTargetStep()

    expect(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Local Edition'),
      }),
    ).toBeInTheDocument()
    expect(catalogApi.getFlavour).not.toHaveBeenCalled()
  })

  it('offline with no local editions shows offlineNotSaved without calling the API', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    // Offline navigation needs locally saved brands and flavours to reach the
    // target step.
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b1', 'Red Bull'),
    ])
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makePendingLocalFlavour('f1', 'Original')],
    } satisfies LocalBrandDetail)

    await openTargetStep()

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.offlineNotSaved)
    expect(catalogApi.getFlavour).not.toHaveBeenCalled()
  })

  it('shows noEditions when the online edition list is empty (flavour target still offered)', async () => {
    await openTargetStep()

    expect(await screen.findByText(en.catalogBrowse.noEditions)).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    ).toBeInTheDocument()
  })

  it('back from the target step returns to the flavour step', async () => {
    await openTargetStep()
    await screen.findByRole('heading', { name: en.wrongProduct.chooseTargetTitle })

    fireEvent.click(screen.getByRole('button', { name: `← ${en.wrongProduct.back}` }))

    expect(
      await screen.findByRole('heading', { name: en.wrongProduct.chooseFlavourTitle }),
    ).toBeInTheDocument()
  })

  // -------------------------------------------------------------------------
  // Submit (online)
  // -------------------------------------------------------------------------

  it('online flavour target selection calls reassignEan with only the flavourId, then notifies and finishes', async () => {
    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )

    await waitFor(() => {
      expect(catalogApi.reassignEan).toHaveBeenCalledWith(CODE, { flavourId: 'f1' })
    })
    // No source or editionId is sent for a flavour target.
    const call = vi.mocked(catalogApi.reassignEan).mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ]
    expect(call[1]).not.toHaveProperty('source')
    expect(call[1]).not.toHaveProperty('editionId')
    await waitFor(() => {
      expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith(CODE)
      expect(onDone).toHaveBeenCalledTimes(1)
    })
    // Nothing queued through the outbox on the successful online path.
    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
  })

  it('online success passes the EanLookup resolved by reassignEan to onDone', async () => {
    const updated: EanLookup = {
      code: CODE,
      targets: [],
      flavourId: 'f1',
      editionId: null,
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      existing: true,
      flavour: {
        id: 'f1',
        brandId: 'b1',
        brandName: 'Red Bull',
        name: 'Original',
        normalizedName: 'original',
      },
      edition: null,
    }
    vi.mocked(catalogApi.reassignEan).mockResolvedValue(updated)

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )

    await waitFor(() => {
      expect(catalogApi.reassignEan).toHaveBeenCalledWith(CODE, { flavourId: 'f1' })
    })
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1)
    })
    expect(onDone).toHaveBeenCalledWith(updated)
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
    expect(pendingScans.deletePendingScan).toHaveBeenCalledWith(CODE)
    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
  })

  it('online edition target selection calls reassignEan with only the editionId', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'e-spl',
          flavourId: 'f1',
          name: 'Cherry',
          normalizedName: 'cherry',
          editionType: 'SPECIAL',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    } satisfies FlavourDetail)

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Cherry'),
      }),
    )

    await waitFor(() => {
      expect(catalogApi.reassignEan).toHaveBeenCalledWith(CODE, { editionId: 'e-spl' })
    })
    const call = vi.mocked(catalogApi.reassignEan).mock.calls[0] as unknown as [
      string,
      Record<string, unknown>,
    ]
    expect(call[1]).not.toHaveProperty('source')
    expect(call[1]).not.toHaveProperty('flavourId')
    await waitFor(() => {
      expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith(CODE)
      expect(onDone).toHaveBeenCalledTimes(1)
    })
  })

  it('a non-network ApiError shows the server message, stays on the step and allows retry', async () => {
    vi.mocked(catalogApi.reassignEan).mockRejectedValue(new ApiError(400, 'NOPE', 'Server said no'))

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent('Server said no')
    // Stays on the target step; nothing finished or queued.
    expect(
      screen.getByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    ).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
    expect(syncManager.notifyCatalogueMutation).not.toHaveBeenCalled()

    // Saving was reset: a second click retries.
    fireEvent.click(
      screen.getByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )
    await waitFor(() => {
      expect(catalogApi.reassignEan).toHaveBeenCalledTimes(2)
    })
  })

  it('a non-network error without an ApiError message shows the generic failed message', async () => {
    vi.mocked(catalogApi.reassignEan).mockRejectedValue(new Error('weird'))

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.failed)
  })

  // -------------------------------------------------------------------------
  // Submit (network error -> outbox queue)
  // -------------------------------------------------------------------------

  it('a network error queues REASSIGN_EAN with the flavour payload, name label, notifies and finishes', async () => {
    vi.mocked(catalogApi.reassignEan).mockRejectedValue(new NetworkError())

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )

    const label = en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original')
    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'REASSIGN_EAN',
        payload: { code: CODE, flavourId: 'f1' },
        name: label,
      })
    })
    await waitFor(() => {
      expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith(CODE)
      expect(onDone).toHaveBeenCalledTimes(1)
    })
  })

  it('a network error queues REASSIGN_EAN with the edition payload for an edition target', async () => {
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      editions: [
        {
          id: 'e-spl',
          flavourId: 'f1',
          name: 'Cherry',
          normalizedName: 'cherry',
          editionType: 'SPECIAL',
          source: 'OURS',
          createdBy: 'u1',
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    } satisfies FlavourDetail)
    vi.mocked(catalogApi.reassignEan).mockRejectedValue(new NetworkError())

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToEdition.replace('{name}', 'Cherry'),
      }),
    )

    const label = en.wrongProduct.linkToEdition.replace('{name}', 'Cherry')
    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'REASSIGN_EAN',
        payload: { code: CODE, editionId: 'e-spl' },
        name: label,
      })
    })
    await waitFor(() => {
      expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith(CODE)
      expect(onDone).toHaveBeenCalledTimes(1)
    })
  })

  it('an enqueue failure shows the failed message, stays on the step and does not finish', async () => {
    vi.mocked(catalogApi.reassignEan).mockRejectedValue(new NetworkError())
    vi.mocked(outbox.enqueueOutboxMutation).mockRejectedValue(new Error('outbox full'))

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )

    expect(await screen.findByRole('alert')).toHaveTextContent(en.wrongProduct.failed)
    expect(
      screen.getByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    ).toBeInTheDocument()
    expect(onDone).not.toHaveBeenCalled()
    expect(syncManager.notifyCatalogueMutation).not.toHaveBeenCalled()
    expect(pendingScans.deletePendingScan).not.toHaveBeenCalled()
  })

  // -------------------------------------------------------------------------
  // Submit (online, pending local target -> outbox queue)
  // -------------------------------------------------------------------------

  it('online: selecting a pending local flavour loads editions locally and queues REASSIGN_EAN without calling reassignEan', async () => {
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makePendingLocalFlavour('local-f9', 'Pending Flavour')],
    } satisfies LocalBrandDetail)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'local-f9', name: 'Pending Flavour' }),
      brandName: 'Red Bull',
      editions: [makePendingLocalEdition('local-e1', 'local-f9', 'Pending Edition')],
    } satisfies LocalFlavourDetail)

    await openFlavourStep()

    fireEvent.click(await screen.findByRole('button', { name: /Pending Flavour/ }))

    expect(
      await screen.findByRole('heading', { name: en.wrongProduct.chooseTargetTitle }),
    ).toBeInTheDocument()
    expect(localCatalog.readLocalFlavour).toHaveBeenCalledWith('local-f9')
    expect(catalogApi.getFlavour).not.toHaveBeenCalled()

    const label = en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Pending Flavour')
    fireEvent.click(await screen.findByRole('button', { name: label }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'REASSIGN_EAN',
        payload: { code: CODE, flavourId: 'local-f9' },
        name: label,
      })
    })
    expect(catalogApi.reassignEan).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith(CODE)
      expect(onDone).toHaveBeenCalledTimes(1)
    })
    // Queued completions call onDone with no argument.
    expect(onDone).toHaveBeenCalledWith()
  })

  it('online: selecting a pending local edition queues REASSIGN_EAN without calling reassignEan', async () => {
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makePendingLocalFlavour('local-f9', 'Pending Flavour')],
    } satisfies LocalBrandDetail)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'local-f9', name: 'Pending Flavour' }),
      brandName: 'Red Bull',
      editions: [makePendingLocalEdition('local-e1', 'local-f9', 'Pending Edition')],
    } satisfies LocalFlavourDetail)

    await openFlavourStep()

    fireEvent.click(await screen.findByRole('button', { name: /Pending Flavour/ }))

    const label = en.wrongProduct.linkToEdition.replace('{name}', 'Pending Edition')
    fireEvent.click(await screen.findByRole('button', { name: label }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'REASSIGN_EAN',
        payload: { code: CODE, editionId: 'local-e1' },
        name: label,
      })
    })
    expect(catalogApi.reassignEan).not.toHaveBeenCalled()
    expect(catalogApi.getFlavour).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(onDone).toHaveBeenCalledTimes(1)
    })
    expect(onDone).toHaveBeenCalledWith()
  })

  // -------------------------------------------------------------------------
  // Submit (offline -> outbox queue directly)
  // -------------------------------------------------------------------------

  it('offline never calls reassignEan and queues REASSIGN_EAN directly', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    // Offline navigation needs locally saved brands and flavours to reach the
    // target step.
    vi.mocked(localCatalog.readLocalBrands).mockResolvedValue([
      makePendingLocalBrand('b1', 'Red Bull'),
    ])
    vi.mocked(localCatalog.readLocalBrand).mockResolvedValue({
      ...makeBrand({ id: 'b1', name: 'Red Bull' }),
      flavours: [makePendingLocalFlavour('f1', 'Original')],
    } satisfies LocalBrandDetail)
    vi.mocked(localCatalog.readLocalFlavour).mockResolvedValue({
      ...makeFlavour({ id: 'f1', name: 'Original' }),
      brandName: 'Red Bull',
      // One locally saved edition so the target step renders (an empty local
      // edition list shows offlineNotSaved and hides the flavour button).
      editions: [makePendingLocalEdition('e-loc', 'f1', 'Local Edition')],
    } satisfies LocalFlavourDetail)

    await openTargetStep()

    fireEvent.click(
      await screen.findByRole('button', {
        name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
      }),
    )

    const label = en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original')
    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'REASSIGN_EAN',
        payload: { code: CODE, flavourId: 'f1' },
        name: label,
      })
    })
    expect(catalogApi.reassignEan).not.toHaveBeenCalled()
    await waitFor(() => {
      expect(syncManager.notifyCatalogueMutation).toHaveBeenCalledTimes(1)
      expect(pendingScans.deletePendingScan).toHaveBeenCalledWith(CODE)
      expect(onDone).toHaveBeenCalledTimes(1)
    })
  })

  // -------------------------------------------------------------------------
  // Double-submit guard
  // -------------------------------------------------------------------------

  it('prevents a duplicate click while saving: the submit runs exactly once', async () => {
    let resolveReassign: (() => void) | undefined
    vi.mocked(catalogApi.reassignEan).mockReturnValue(
      new Promise<void>((resolve) => {
        resolveReassign = resolve
      }) as unknown as ReturnType<typeof catalogApi.reassignEan>,
    )

    await openTargetStep()

    const flavourButton = await screen.findByRole('button', {
      name: en.wrongProduct.linkToFlavour.replace('{name}', 'Red Bull · Original'),
    })
    fireEvent.click(flavourButton)

    // While saving: status shown and buttons disabled.
    expect(await screen.findByText(en.wrongProduct.saving)).toBeInTheDocument()
    expect(flavourButton).toBeDisabled()

    // A second rapid click must not start another submit (guard + disabled).
    fireEvent.click(flavourButton)
    resolveReassign?.()

    await waitFor(() => {
      expect(catalogApi.reassignEan).toHaveBeenCalledTimes(1)
      expect(onDone).toHaveBeenCalledTimes(1)
    })
  })
})
