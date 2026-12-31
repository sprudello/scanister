import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import EditionPage from './EditionPage'
import * as catalogApi from '../api/catalog'
import type { ContentRevision, EditionDetail, MergeRecord } from '../api/catalog'
import { getWishlist, addToWishlist, removeFromWishlist } from '../api/wishlist'
import type { WishlistItem } from '../api/wishlist'
import * as outbox from '../offline/Outbox'
import * as router from '../app/router'
import { en } from '../i18n/en'
import * as offApi from '../api/offContribution'
import useOnlineStatus from '../lib/useOnlineStatus'
import { readLocalEdition, isLocalCatalogueSynced, editionWishState } from '../offline/localCatalog'
import type { LocalEditionDetail } from '../offline/localCatalog'
import type { CompressedPhoto } from '../photos/compressImage'

vi.mock('../api/catalog')
vi.mock('../api/wishlist')
vi.mock('../api/offContribution')
vi.mock('../offline/Outbox', () => ({
  enqueueOutboxMutation: vi.fn(),
  OUTBOX_CHANGED_EVENT: 'scanister:outbox-changed',
}))
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))
vi.mock('../lib/useOnlineStatus', () => ({
  default: vi.fn(() => true),
}))
vi.mock('../offline/SyncManager', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../offline/SyncManager')>()
  return {
    ...actual,
    notifyCatalogueMutation: vi.fn(),
  }
})
vi.mock('../offline/localCatalog', () => ({
  readLocalEdition: vi.fn(() => Promise.resolve(null)),
  isLocalCatalogueSynced: vi.fn(() => Promise.resolve(false)),
  editionWishState: vi.fn(() => Promise.resolve({ wished: false, pending: false })),
}))
// Offline find flow: the real CapturePhoto compresses via canvas APIs that are
// unavailable in jsdom, so mock it like FindForm.test.tsx does.
vi.mock('../photos/CapturePhoto', () => ({
  default: ({ onConfirm }: { onConfirm: (photo: CompressedPhoto) => void }) => (
    <div data-testid="capture-photo">
      <button type="button" onClick={() => onConfirm(makePhoto())}>
        {en.photoCapture.confirm}
      </button>
    </div>
  ),
}))

function makePhoto(): CompressedPhoto {
  return {
    full: new Blob([new Uint8Array(1024)], { type: 'image/jpeg' }),
    preview: new Blob([new Uint8Array(512)], { type: 'image/jpeg' }),
    width: 1024,
    height: 768,
  }
}

const mockEdition: EditionDetail = {
  id: 'e1',
  flavourId: 'f1',
  name: '330ml',
  normalizedName: '330ml',
  source: 'OURS',
  createdBy: 'u1',
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  flavourName: 'Original',
  brandId: 'b1',
  brandName: 'Red Bull',
  titlePhotoId: 'p1',
  discovererId: 'u1',
  discovererName: 'Alice',
  ownerCount: 2,
  owners: [
    { userId: 'u1', displayName: 'Alice', isDiscoverer: true },
    { userId: 'u2', displayName: 'Bob', isDiscoverer: false },
  ],
  places: [
    {
      userId: 'u1',
      displayName: 'Alice',
      placeText: 'Berlin, Germany',
      placeCountry: 'DE',
      foundAt: '2026-01-01T10:00:00.000Z',
    },
  ],
  myFind: null,
}

describe('EditionPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Mock URL.createObjectURL and revokeObjectURL for preview (FindForm renders it).
    window.URL.createObjectURL = vi.fn(() => 'blob:test') as unknown as typeof URL.createObjectURL
    window.URL.revokeObjectURL = vi.fn() as unknown as typeof URL.revokeObjectURL
    // Default: online, no local edition cached.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(readLocalEdition).mockResolvedValue(null)
    vi.mocked(isLocalCatalogueSynced).mockResolvedValue(false)
    // RevisionHistory and MergeHistory render on load; keep their fetches resolved
    // so existing tests stay green.
    vi.mocked(catalogApi.getEditionRevisions).mockResolvedValue([])
    vi.mocked(catalogApi.getMerges).mockResolvedValue([])
    vi.mocked(catalogApi.updateEditionName).mockImplementation(
      async (id: string, name: string) => ({
        ...mockEdition,
        id,
        name,
      }),
    )
    // Wishlist defaults: empty list online, not wished.
    vi.mocked(getWishlist).mockResolvedValue([])
    vi.mocked(editionWishState).mockResolvedValue({ wished: false, pending: false })
    vi.mocked(addToWishlist).mockImplementation(async (editionId: string) => ({
      editionId,
      editionName: '330ml',
      brandId: 'b1',
      brandName: 'Red Bull',
      flavourId: 'f1',
      flavourName: 'Original',
      titlePhotoId: null,
      discovererId: null,
      discovererName: null,
      ownerCount: 0,
      owners: [],
      places: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    }))
    vi.mocked(removeFromWishlist).mockResolvedValue({ editionId: 'e1', removed: true })
  })

  it('shows loading state initially', () => {
    vi.mocked(catalogApi.getEdition).mockReturnValue(new Promise(() => {}))
    render(<EditionPage editionId="e1" />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading edition…')
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getEdition).mockRejectedValue(new Error('Network down'))
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Generic errors are mapped to the friendly i18n message, not the raw one.
    expect(screen.getByText(en.editionPage.errors.loadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('shows "Edition not found" for 404 EDITION_NOT_FOUND', async () => {
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.getEdition).mockRejectedValue(
      new ApiError(404, 'EDITION_NOT_FOUND', 'Edition not found'),
    )
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText('Edition not found.')).toBeInTheDocument()
  })

  it('renders title photo image with correct src and alt', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('img', { hidden: true })).toBeInTheDocument()
    })
    const img = screen.getByAltText('330ml')
    expect(img).toBeInTheDocument()
    expect(img).toHaveAttribute('src', '/api/photos/p1')
  })

  it('renders placeholder when no title photo', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue({ ...mockEdition, titlePhotoId: null })
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Not discovered yet')).toBeInTheDocument()
    })
  })

  it('renders discoverer name', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText(/Discovered by Alice/)).toBeInTheDocument()
    })
  })

  it('renders owners list with discoverer badge', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    // Scope to the owners card: 'Alice' also appears in the places list.
    const heading = await screen.findByRole('heading', { name: en.editionPage.ownersHeading })
    const ownersCard = heading.closest('div')!
    expect(within(ownersCard).getByText('Alice')).toBeInTheDocument()
    expect(within(ownersCard).getByText('Bob')).toBeInTheDocument()
    expect(within(ownersCard).getByText(en.editionPage.discovererBadge)).toBeInTheDocument()
  })

  it('renders owner count text', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Owned by 2 friends')).toBeInTheDocument()
    })
  })

  it('renders edition points chip with rarity, owned-by explanation and discoverer bonus', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue({
      ...mockEdition,
      points: {
        rarity: 4,
        ownerCount: 2,
        activeMembers: 5,
        discovererBonus: 10,
        activeBonus: true,
      },
    })
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Rarity 4')).toBeInTheDocument()
      expect(screen.getByText('+10 discoverer bonus')).toBeInTheDocument()
      expect(screen.getByText('Owned by 2 of 5 friends')).toBeInTheDocument()
    })
  })

  it('renders places visited with country name', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Places visited')).toBeInTheDocument()
    })
    expect(screen.getByText(/Berlin, Germany/)).toBeInTheDocument()
    // Country rendered exactly once, parenthesized.
    expect(screen.getAllByText('(Germany)').length).toBe(1)
  })

  it('renders places visited with finder name and country only', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue({
      ...mockEdition,
      places: [
        {
          userId: 'u2',
          displayName: 'Bob',
          placeText: null,
          placeCountry: 'DE',
          foundAt: '2026-01-01T10:00:00.000Z',
        },
      ],
    })
    render(<EditionPage editionId="e1" />)

    // Scope to the places card: 'Bob' also appears in the owners list.
    const heading = await screen.findByRole('heading', { name: en.editionPage.placesHeading })
    const placesCard = heading.closest('div')!
    // Finder name is shown even without place text.
    expect(within(placesCard).getByText('Bob')).toBeInTheDocument()
    // Country rendered exactly once, parenthesized.
    expect(within(placesCard).getAllByText('(Germany)').length).toBe(1)
  })

  it('renders source badge', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('Our catalogue')).toBeInTheDocument()
    })
  })

  it('renders "I have it" section when myFind is present', async () => {
    const editionWithFind: EditionDetail = {
      ...mockEdition,
      myFind: {
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p1',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: 'Berlin, Germany',
        placeCountry: 'DE',
        discoveryBonus: 10,
        isDiscoverer: true,
        createdAt: '2026-01-01T10:00:01.000Z',
      },
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(editionWithFind)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('I have it')).toBeInTheDocument()
    })
    expect(screen.getByText(/Found on/)).toBeInTheDocument()
    expect(screen.getByText(/Place: Berlin, Germany/)).toBeInTheDocument()
    expect(screen.getByText('+10 discovery bonus')).toBeInTheDocument()
    expect(screen.getByText('You discovered this!')).toBeInTheDocument()
  })

  it('shows the OFF offer from a one-shot marker after navigation, then consumes it', async () => {
    sessionStorage.setItem('scanister:off-offer:e1', 'p1')
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)
    expect(
      await screen.findByRole('button', { name: en.offContribution.offerButton }),
    ).toBeInTheDocument()
    expect(sessionStorage.getItem('scanister:off-offer:e1')).toBeNull()
  })

  it('offers only the caller\u2019s own find photo, never the edition title photo', async () => {
    vi.mocked(offApi.getOffContribution).mockResolvedValue({
      enabled: true,
      eligible: true,
      reason: 'ok',
    })
    vi.mocked(offApi.contributeToOff).mockResolvedValue({ status: 'sent' })
    sessionStorage.setItem('scanister:off-offer:e1', 'p-mine')
    vi.mocked(catalogApi.getEdition).mockResolvedValue({
      ...mockEdition,
      titlePhotoId: 'p-other-member',
      myFind: {
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p-mine',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        placeText: null,
        placeCountry: null,
        discoveryBonus: 0,
        isDiscoverer: false,
        receivedAt: '2026-01-01T10:00:00.000Z',
        createdAt: '2026-01-01T10:00:00.000Z',
      },
    })
    render(<EditionPage editionId="e1" />)
    fireEvent.click(await screen.findByRole('button', { name: en.offContribution.offerButton }))
    await waitFor(() => expect(offApi.getOffContribution).toHaveBeenCalledWith('e1'))
    fireEvent.change(await screen.findByLabelText(en.offContribution.sizeLabel), {
      target: { value: '330ml' },
    })
    fireEvent.click(screen.getByLabelText(en.offContribution.includePhotoLabel))
    const radios = screen.getAllByRole('radio')
    expect(radios).toHaveLength(1)
    fireEvent.click(radios[0])
    fireEvent.click(screen.getByLabelText(en.offContribution.photoConsentLabel))
    fireEvent.click(screen.getByRole('button', { name: en.offContribution.confirmButton }))
    await waitFor(() =>
      expect(offApi.contributeToOff).toHaveBeenCalledWith('e1', {
        size: '330ml',
        includePhoto: true,
        photoId: 'p-mine',
        photoConsent: true,
      }),
    )
  })

  it('keeps the saved state and offer usable after a failed contribution', async () => {
    vi.mocked(offApi.getOffContribution).mockResolvedValue({
      enabled: true,
      eligible: true,
      reason: 'ok',
    })
    vi.mocked(offApi.contributeToOff).mockResolvedValue({ status: 'failed' })
    sessionStorage.setItem('scanister:off-offer:e1', '')
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)
    fireEvent.click(await screen.findByRole('button', { name: en.offContribution.offerButton }))
    fireEvent.change(await screen.findByLabelText(en.offContribution.sizeLabel), {
      target: { value: '330ml' },
    })
    fireEvent.click(screen.getByRole('button', { name: en.offContribution.confirmButton }))
    expect(await screen.findByText(en.offContribution.failedMessage)).toBeInTheDocument()
    // Closing the dialog keeps the offer button so the user can retry later.
    fireEvent.click(screen.getByRole('button', { name: en.offContribution.close }))
    expect(
      await screen.findByRole('button', { name: en.offContribution.offerButton }),
    ).toBeInTheDocument()
  })

  it('hides the OFF offer without a marker or a just-saved find', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)
    await screen.findByRole('heading', { name: en.editionPage.ownersHeading })
    expect(
      screen.queryByRole('button', { name: en.offContribution.offerButton }),
    ).not.toBeInTheDocument()
  })

  it('renders "I have it" place with country only', async () => {
    const editionWithFind: EditionDetail = {
      ...mockEdition,
      myFind: {
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p1',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: null,
        placeCountry: 'DE',
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-01T10:00:01.000Z',
      },
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(editionWithFind)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('I have it')).toBeInTheDocument()
    })
    // Country-only find shows the parenthesized country name.
    expect(screen.getByText(/Place: \(Germany\)/)).toBeInTheDocument()
  })

  it('renders "I have it" place with text and country', async () => {
    const editionWithFind: EditionDetail = {
      ...mockEdition,
      myFind: {
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p1',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: 'Berlin',
        placeCountry: 'DE',
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-01T10:00:01.000Z',
      },
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(editionWithFind)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('I have it')).toBeInTheDocument()
    })
    // Text and country combined in the place label.
    expect(screen.getByText(/Place: Berlin \(Germany\)/)).toBeInTheDocument()
  })

  it('hides "Add to my collection" button when myFind is present', async () => {
    const editionWithFind: EditionDetail = {
      ...mockEdition,
      myFind: {
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p1',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: null,
        placeCountry: null,
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-01T10:00:01.000Z',
      },
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(editionWithFind)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText('I have it')).toBeInTheDocument()
    })
    expect(screen.queryByRole('button', { name: 'Add to my collection' })).not.toBeInTheDocument()
  })

  it('shows "Add to my collection" button when myFind is null', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add to my collection' })).toBeInTheDocument()
    })
  })

  it('calls getEdition with the correct id', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(catalogApi.getEdition).toHaveBeenCalledWith('e1')
    })
  })

  it('renders FindForm immediately when initialShowFindForm is true', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" initialShowFindForm={true} />)

    // The form's step-1 heading should appear without tapping any button.
    await waitFor(() => {
      expect(screen.getByText('Take a photo of your can')).toBeInTheDocument()
    })
    // No "Add to my collection" button when the form is already open.
    expect(screen.queryByRole('button', { name: 'Add to my collection' })).not.toBeInTheDocument()
  })

  it('does not render FindForm when initialShowFindForm is true but myFind exists', async () => {
    const editionWithFind: EditionDetail = {
      ...mockEdition,
      myFind: {
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p1',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: null,
        placeCountry: null,
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-01T10:00:01.000Z',
      },
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(editionWithFind)
    render(<EditionPage editionId="e1" initialShowFindForm={true} />)

    await waitFor(() => {
      expect(screen.getByText('I have it')).toBeInTheDocument()
    })
    // Form must not be shown when myFind already exists.
    expect(screen.queryByText('Take a photo of your can')).not.toBeInTheDocument()
  })

  it('shows the edit name button', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: 'Edit name' })
    expect(button).toBeInTheDocument()
  })

  it('opens an edit form prefilled with the current edition name', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: 'Edit name' })
    button.click()

    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    expect(input.value).toBe('330ml')
  })

  it('saves a trimmed name, reloads the edition and refetches revision history', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await screen.findByRole('button', { name: 'Edit name' })
    expect(catalogApi.getEdition).toHaveBeenCalledTimes(1)

    screen.getByRole('button', { name: 'Edit name' }).click()
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: '  500ml  ' } })
    screen.getByRole('button', { name: 'Save' }).click()

    // Saved with the trimmed value.
    await waitFor(() => {
      expect(catalogApi.updateEditionName).toHaveBeenCalledWith('e1', '500ml')
    })
    // Edition reloaded and revision history refetched (refreshKey bumped).
    await waitFor(() => {
      expect(catalogApi.getEdition).toHaveBeenCalledTimes(2)
      expect(catalogApi.getEditionRevisions).toHaveBeenCalledTimes(2)
    })
  })

  it('shows an error message when saving the name fails', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.updateEditionName).mockRejectedValue(
      new ApiError(400, 'VALIDATION_ERROR', 'Server exploded'),
    )
    render(<EditionPage editionId="e1" />)

    fireEvent.click(await screen.findByRole('button', { name: 'Edit name' }))
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: '500ml' } })
    screen.getByRole('button', { name: 'Save' }).click()

    // The page itself stays usable; the error surfaces in the edit form.
    expect(await screen.findByRole('alert')).toHaveTextContent('Server exploded')
    expect(screen.getByRole('heading', { name: en.editionPage.ownersHeading })).toBeInTheDocument()
  })

  it('renders revision history with revisions', async () => {
    const revisions: ContentRevision[] = [
      {
        id: 'r2',
        entityType: 'EDITION',
        entityId: 'e1',
        fieldName: 'name',
        oldValue: '330ml',
        newValue: '500ml',
        changedBy: 'u2',
        changedByName: 'Bob',
        changedAt: '2026-01-02T00:00:00.000Z',
      },
      {
        id: 'r1',
        entityType: 'EDITION',
        entityId: 'e1',
        fieldName: 'name',
        oldValue: 'Original',
        newValue: '330ml',
        changedBy: 'u1',
        changedByName: 'Alice',
        changedAt: '2026-01-01T00:00:00.000Z',
      },
    ]
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(catalogApi.getEditionRevisions).mockResolvedValue(revisions)
    render(<EditionPage editionId="e1" />)

    expect(await screen.findByRole('heading', { name: 'Revision history' })).toBeInTheDocument()
    // Scope to the history card: 'Bob' also appears in the owners list.
    const history = screen.getByTestId('revision-history')
    await waitFor(() => {
      expect(within(history).getByText('Bob')).toBeInTheDocument()
      // '330ml' appears twice: old value of r2 and new value of r1.
      expect(within(history).getAllByText('330ml')).toHaveLength(2)
      expect(within(history).getByText('500ml')).toBeInTheDocument()
      expect(within(history).getByText('Original')).toBeInTheDocument()
    })
  })

  it('shows Merge edition button for active editions', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: 'Merge edition' })
    expect(button).toBeInTheDocument()
  })

  it('does not show Merge edition button for merged editions', async () => {
    const mergedEdition: EditionDetail = {
      ...mockEdition,
      mergedIntoId: 'e2',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mergedEdition)
    render(<EditionPage editionId="e1" />)

    await screen.findByRole('heading', { name: '330ml' })
    expect(screen.queryByRole('button', { name: 'Merge edition' })).not.toBeInTheDocument()
  })

  it('opens merge dialog when Merge edition button is clicked', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    // Mock getFlavour for the dialog.
    vi.mocked(catalogApi.getFlavour).mockResolvedValue({
      id: 'f1',
      brandId: 'b1',
      name: 'Original',
      normalizedName: 'original',
      source: 'OURS',
      createdBy: 'u1',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      brandName: 'Red Bull',
      editions: [mockEdition],
    })

    render(<EditionPage editionId="e1" />)

    const mergeButton = await screen.findByRole('button', { name: 'Merge edition' })
    fireEvent.click(mergeButton)

    // Dialog should appear.
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument()
    })
  })

  it('renders merge history and reloads edition after undoing a merge', async () => {
    const merges: MergeRecord[] = [
      {
        id: 'm1',
        sourceEditionId: 'e2',
        sourceEditionName: '500ml',
        targetEditionId: 'e1',
        targetEditionName: '330ml',
        canonicalEditionId: 'e1',
        mergedBy: 'u2',
        mergedByName: 'Bob',
        mergedAt: '2026-09-01T12:00:00.000Z',
        undoneAt: null,
        undoable: true,
      },
    ]
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(catalogApi.getMerges).mockResolvedValue(merges)
    vi.mocked(catalogApi.undoMerge).mockResolvedValue({
      ...merges[0],
      undoneAt: '2026-09-02T12:00:00.000Z',
      undoable: false,
    })

    render(<EditionPage editionId="e1" />)

    // Merge history card renders the relevant merge.
    const history = await screen.findByTestId('merge-history')
    await waitFor(() => {
      expect(within(history).getByText('Merged by Bob on 01.09.2026')).toBeInTheDocument()
    })
    expect(catalogApi.getEdition).toHaveBeenCalledTimes(1)

    // Undo -> confirm -> undoMerge called and the edition reloads (retry bumps reloadKey).
    fireEvent.click(within(history).getByRole('button', { name: /^Undo merge: / }))
    const confirmButton = await within(history).findByRole('button', { name: /^Confirm undo: / })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(catalogApi.undoMerge).toHaveBeenCalledWith('m1')
    })
    // The edition detail is refetched after the undo (onUndone -> retry).
    await waitFor(() => {
      expect(catalogApi.getEdition).toHaveBeenCalledTimes(2)
    })
  })

  it('uses canonical edition id for updateEditionName when prop is an alias', async () => {
    const canonicalEdition: EditionDetail = {
      ...mockEdition,
      id: 'canonical-id',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(canonicalEdition)
    render(<EditionPage editionId="alias-id" />)

    await screen.findByRole('button', { name: 'Edit name' })
    screen.getByRole('button', { name: 'Edit name' }).click()
    const input = (await screen.findByLabelText('New name')) as HTMLInputElement
    fireEvent.change(input, { target: { value: '500ml' } })
    screen.getByRole('button', { name: 'Save' }).click()

    // Saved with the canonical id, not the alias prop.
    await waitFor(() => {
      expect(catalogApi.updateEditionName).toHaveBeenCalledWith('canonical-id', '500ml')
    })
    // Revision history fetched with the canonical id too.
    await waitFor(() => {
      expect(catalogApi.getEditionRevisions).toHaveBeenCalledWith('canonical-id')
    })
  })

  it('shows delete button when isAdmin is true', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" isAdmin={true} />)

    const button = await screen.findByRole('button', { name: /Delete edition/ })
    expect(button).toBeInTheDocument()
  })

  it('does not show delete button when isAdmin is false or omitted', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    await screen.findByRole('heading', { name: '330ml' })
    expect(screen.queryByRole('button', { name: /Delete edition/ })).not.toBeInTheDocument()
  })

  it('confirming delete calls deleteEditionAdmin with canonical id and navigates to /catalog', async () => {
    const router = await import('../app/router')
    const canonicalEdition: EditionDetail = {
      ...mockEdition,
      id: 'canonical-id',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(canonicalEdition)
    vi.mocked(catalogApi.deleteEditionAdmin).mockResolvedValue({
      id: 'canonical-id',
      name: '330ml',
      flavourId: 'f1',
      deleted: true,
      deletedAt: '2026-10-01T12:00:00.000Z',
      deletedBy: 'admin1',
    })

    render(<EditionPage editionId="alias-id" isAdmin={true} />)

    const deleteButton = await screen.findByRole('button', { name: /Delete edition/ })
    fireEvent.click(deleteButton)

    const confirmButton = await screen.findByRole('button', { name: 'Confirm delete' })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      // Uses canonical id, not the alias prop.
      expect(catalogApi.deleteEditionAdmin).toHaveBeenCalledWith('canonical-id')
      expect(router.navigate).toHaveBeenCalledWith('/catalog')
    })
  })

  // ---------------------------------------------------------------------------
  // Offline tests (E2-S7)
  // ---------------------------------------------------------------------------

  it('renders local edition when offline', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    const localEdition: LocalEditionDetail = {
      ...mockEdition,
      eans: ['123456'],
      myFindPending: false,
      ownersUnavailable: false,
    }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '330ml' })).toBeInTheDocument()
    })
    // Edit controls hidden offline.
    expect(screen.queryByRole('button', { name: 'Edit name' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Merge edition' })).not.toBeInTheDocument()
    // Offline notice shown.
    expect(screen.getByText(en.offline.needsNetworkForEdits)).toBeInTheDocument()
  })

  it('hides revision history and shows offline notice when offline', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    const localEdition: LocalEditionDetail = { ...mockEdition }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '330ml' })).toBeInTheDocument()
    })
    // Revision history replaced by offline notice.
    expect(screen.queryByTestId('revision-history')).not.toBeInTheDocument()
    expect(screen.getByText(en.offline.revisionsOffline)).toBeInTheDocument()
    // Merge history replaced by offline notice too (E2-S7).
    expect(screen.queryByTestId('merge-history')).not.toBeInTheDocument()
    expect(screen.getByText(en.offline.mergeHistoryOffline)).toBeInTheDocument()
  })

  it('shows ownerNamesNeedNetwork when owners unavailable', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    const localEdition: LocalEditionDetail = {
      ...mockEdition,
      owners: [],
      ownerCount: 3,
      ownersUnavailable: true,
    }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText(en.offline.ownerNamesNeedNetwork)).toBeInTheDocument()
    })
  })

  it('shows photoUnavailable placeholder when title photo fails to load', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    const img = await screen.findByAltText('330ml')
    // Simulate image load error.
    fireEvent.error(img)

    await waitFor(() => {
      expect(screen.getByText(en.offline.photoUnavailable)).toBeInTheDocument()
    })
  })

  it('shows pending badge when myFindPending is true', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    const localEdition: LocalEditionDetail = {
      ...mockEdition,
      myFind: {
        id: 'fnd1',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: 'p1',
        clientFoundAt: '2026-01-01T10:00:00.000Z',
        effectiveFoundAt: '2026-01-01T10:00:00.000Z',
        receivedAt: '2026-01-01T10:00:01.000Z',
        placeText: null,
        placeCountry: null,
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-01T10:00:01.000Z',
      },
      myFindPending: true,
    }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
    })
  })

  it('shows editionNotSaved notice when offline and local null unsynced', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(readLocalEdition).mockResolvedValue(null)
    vi.mocked(isLocalCatalogueSynced).mockResolvedValue(false)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByText(en.offline.editionNotSaved)).toBeInTheDocument()
    })
    // Retry button present.
    expect(screen.getByRole('button', { name: en.common.retry })).toBeInTheDocument()
  })

  it('shows error when offline and local null but synced', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(readLocalEdition).mockResolvedValue(null)
    vi.mocked(isLocalCatalogueSynced).mockResolvedValue(true)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.editionPage.errors.loadFailed)).toBeInTheDocument()
  })

  it('shows error state when readLocalEdition rejects offline', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(readLocalEdition).mockRejectedValue(new Error('IDB failure'))

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.editionPage.errors.loadFailed)).toBeInTheDocument()
  })

  it('clears offline notice and fetches API when transitioning online', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    vi.mocked(readLocalEdition).mockResolvedValue(null)
    vi.mocked(isLocalCatalogueSynced).mockResolvedValue(false)

    const { rerender } = render(<EditionPage editionId="e1" />)

    // Offline notice shown.
    await screen.findByText(en.offline.editionNotSaved)

    // Transition to online: notice clears, API fetch runs.
    vi.mocked(useOnlineStatus).mockReturnValue(true)
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    rerender(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.queryByText(en.offline.editionNotSaved)).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(catalogApi.getEdition).toHaveBeenCalledWith('e1')
    })
  })

  it('passes canonical edition id to FindForm when route prop is a merged alias', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    const localEdition: LocalEditionDetail = { ...mockEdition, id: 'canonical-id' }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(<EditionPage editionId="alias-id" initialShowFindForm={true} />)

    // Step 1 of the find form with the offline hint.
    await screen.findByText(en.findForm.photoStepHeading)

    // Confirm a photo, then submit: the offline path enqueues without network.
    fireEvent.click(await screen.findByRole('button', { name: en.photoCapture.confirm }))
    await screen.findByText(en.findForm.detailsStepHeading)
    fireEvent.click(screen.getByRole('button', { name: en.findForm.saveButton }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })

    // The payload uses the canonical edition id, not the alias route prop.
    const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0]![0]
    expect(call.payload).toMatchObject({ editionId: 'canonical-id' })
  })

  it('keeps the queued status card visible after an offline find is queued', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    // Local edition without a find: queuing adds one and triggers a reload.
    const localEdition: LocalEditionDetail = { ...mockEdition, myFindPending: false }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)
    vi.mocked(outbox.enqueueOutboxMutation).mockResolvedValue({} as never)

    render(<EditionPage editionId="e1" initialShowFindForm={true} />)

    // Step 1 of the find form with the offline hint.
    await screen.findByText(en.findForm.photoStepHeading)
    expect(screen.getByText(en.offline.findOfflineHint)).toBeInTheDocument()

    // Confirm a photo, then submit: the offline path enqueues without network.
    fireEvent.click(await screen.findByRole('button', { name: en.photoCapture.confirm }))
    await screen.findByText(en.findForm.detailsStepHeading)
    fireEvent.click(screen.getByRole('button', { name: en.findForm.saveButton }))

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })

    // The queued status card stays visible even though the reload now returns a
    // local edition with myFind (E2-S7 defect fix).
    await screen.findByText(en.findForm.savedOffline)
    expect(screen.getByRole('button', { name: en.outbox.title })).toBeInTheDocument()

    // Closing hides the card and resets the queued state.
    fireEvent.click(screen.getByRole('button', { name: en.findForm.close }))
    await waitFor(() => {
      expect(screen.queryByText(en.findForm.savedOffline)).not.toBeInTheDocument()
    })
  })

  it('merges pending local myFind over API response when online but not yet flushed', async () => {
    // Online, API returns edition without myFind, but local has a pending find.
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const localEdition: LocalEditionDetail = {
      ...mockEdition,
      myFind: {
        id: 'fnd-pending',
        editionId: 'e1',
        userId: 'u1',
        displayName: 'Alice',
        photoId: null,
        clientFoundAt: '2026-01-08T10:00:00.000Z',
        effectiveFoundAt: '2026-01-08T10:00:00.000Z',
        receivedAt: '2026-01-08T10:00:01.000Z',
        placeText: null,
        placeCountry: null,
        discoveryBonus: 0,
        isDiscoverer: false,
        createdAt: '2026-01-08T10:00:01.000Z',
      },
      myFindPending: true,
    }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    // The pending badge should appear because myFindPending is true.
    await waitFor(() => {
      expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
    })
  })

  it('shows error state when API fails with non-network error and local data exists', async () => {
    // Non-network server error (e.g. 500) should show error, not fall back to local.
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.getEdition).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server error'),
    )
    const localEdition: LocalEditionDetail = { ...mockEdition }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Should show the ApiError message, not the local edition.
    expect(screen.getByText('Server error')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '330ml' })).not.toBeInTheDocument()
  })

  it('falls back to local edition when API returns 404 and local has pending edition', async () => {
    // 404 with a pending local edition (created offline) should show the local edition.
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.getEdition).mockRejectedValue(
      new ApiError(404, 'EDITION_NOT_FOUND', 'Edition not found'),
    )
    const localEdition: LocalEditionDetail = {
      ...mockEdition,
      editionPending: true,
    }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    // Should show the local edition, not an error.
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '330ml' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows error state when API returns 500 and local has pending edition', async () => {
    // A server error (500) must not fall back to the pending local edition;
    // only network errors and 404s do.
    const { ApiError } = await import('../api/client')
    vi.mocked(catalogApi.getEdition).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server error'),
    )
    const localEdition: LocalEditionDetail = {
      ...mockEdition,
      editionPending: true,
    }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    // Should show the ApiError message, not the local pending edition.
    expect(screen.getByText('Server error')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: '330ml' })).not.toBeInTheDocument()
  })

  it('shows flavour name and Standard badge for a Standard edition', async () => {
    const standardEdition: EditionDetail = {
      ...mockEdition,
      name: 'Standard Edition',
      editionType: 'STANDARD',
      flavourName: 'Original',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(standardEdition)
    render(<EditionPage editionId="e1" />)

    // Heading shows the flavour name, not the raw edition name.
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Original' })).toBeInTheDocument()
    })
    expect(screen.queryByRole('heading', { name: 'Standard Edition' })).not.toBeInTheDocument()

    // Standard badge is shown.
    expect(screen.getByText(en.editionPage.standardBadge)).toBeInTheDocument()
  })

  it('hides NameEditor for a Standard edition even when online', async () => {
    const standardEdition: EditionDetail = {
      ...mockEdition,
      name: 'Standard Edition',
      editionType: 'STANDARD',
      flavourName: 'Original',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(standardEdition)
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Original' })).toBeInTheDocument()
    })
    // NameEditor is hidden for Standard editions (backend 409 on rename).
    expect(screen.queryByRole('button', { name: 'Edit name' })).not.toBeInTheDocument()
  })

  it('uses display name in photo alt and Delete control for a Standard edition', async () => {
    const standardEdition: EditionDetail = {
      ...mockEdition,
      name: 'Standard Edition',
      editionType: 'STANDARD',
      flavourName: 'Original',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(standardEdition)
    render(<EditionPage editionId="e1" isAdmin={true} />)

    // Photo alt uses the display name.
    await waitFor(() => {
      expect(screen.getByAltText('Original')).toBeInTheDocument()
    })

    // Delete control aria-label uses the display name.
    const deleteButton = await screen.findByRole('button', { name: /Delete edition/ })
    expect(deleteButton).toHaveAttribute('aria-label', 'Delete edition: Original')
  })

  it('shows own name and NameEditor for a Special edition', async () => {
    const specialEdition: EditionDetail = {
      ...mockEdition,
      name: 'Special Edition',
      editionType: 'SPECIAL',
      flavourName: 'Original',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(specialEdition)
    render(<EditionPage editionId="e1" />)

    // Heading shows the edition's own name.
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Special Edition' })).toBeInTheDocument()
    })

    // NameEditor is shown for Special editions.
    expect(await screen.findByRole('button', { name: 'Edit name' })).toBeInTheDocument()

    // Standard badge is not shown.
    expect(screen.queryByText(en.editionPage.standardBadge)).not.toBeInTheDocument()
  })

  // ---------------------------------------------------------------------------
  // Wish list toggle (E5-S3)
  // ---------------------------------------------------------------------------

  it('shows the wish button with aria-pressed false when not wished', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  it('shows the wishlisted label with aria-pressed true when wished', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: false })
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    expect(button).toHaveAttribute('aria-pressed', 'true')
  })

  it('adds to the wish list with PUT on click and triggers a sync', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const syncManager = await import('../offline/SyncManager')
    render(<EditionPage editionId="e1" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    await waitFor(() => {
      expect(addToWishlist).toHaveBeenCalledWith('e1')
    })
    // The button flips to the wished state and a sync is triggered.
    const updatedButton = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    expect(updatedButton).toHaveAttribute('aria-pressed', 'true')
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalled()
  })

  it('removes from the wish list with DELETE on click when already wished', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: false })
    const syncManager = await import('../offline/SyncManager')
    render(<EditionPage editionId="e1" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    await waitFor(() => {
      expect(removeFromWishlist).toHaveBeenCalledWith('e1')
    })
    const updatedButton = await screen.findByRole('button', { name: en.editionPage.wishButton })
    expect(updatedButton).toHaveAttribute('aria-pressed', 'false')
    expect(syncManager.notifyCatalogueMutation).toHaveBeenCalled()
  })

  it('queues WISHLIST_ADD in the outbox when the PUT hits a network error', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const { NetworkError } = await import('../lib/errors')
    vi.mocked(addToWishlist).mockRejectedValue(new NetworkError())
    render(<EditionPage editionId="e1" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })
    const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0]![0]
    expect(call.type).toBe('WISHLIST_ADD')
    expect(call.payload).toMatchObject({ editionId: 'e1' })
    // Optimistic state: the button shows as wished and pending.
    const updatedButton = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    expect(updatedButton).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
  })

  it('queues WISHLIST_REMOVE in the outbox when the DELETE hits a network error', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: false })
    const { NetworkError } = await import('../lib/errors')
    vi.mocked(removeFromWishlist).mockRejectedValue(new NetworkError())
    render(<EditionPage editionId="e1" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })
    const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0]![0]
    expect(call.type).toBe('WISHLIST_REMOVE')
    expect(call.payload).toMatchObject({ editionId: 'e1' })
    const updatedButton = await screen.findByRole('button', { name: en.editionPage.wishButton })
    expect(updatedButton).toHaveAttribute('aria-pressed', 'false')
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
  })

  it('queues the wish mutation directly when offline', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    const localEdition: LocalEditionDetail = { ...mockEdition }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)
    render(<EditionPage editionId="e1" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledTimes(1)
    })
    const call = vi.mocked(outbox.enqueueOutboxMutation).mock.calls[0]![0]
    expect(call.type).toBe('WISHLIST_ADD')
    expect(call.payload).toMatchObject({ editionId: 'e1' })
    // No network calls were made.
    expect(getWishlist).not.toHaveBeenCalled()
    expect(addToWishlist).not.toHaveBeenCalled()
  })

  it('shows an error and keeps the state when the server rejects the toggle', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const { ApiError } = await import('../api/client')
    vi.mocked(addToWishlist).mockRejectedValue(
      new ApiError(500, 'INTERNAL_ERROR', 'Server exploded'),
    )
    render(<EditionPage editionId="e1" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      en.editionPage.wishErrors.toggleFailed,
    )
    // State unchanged: still not wished, nothing queued.
    const updatedButton = screen.getByRole('button', { name: en.editionPage.wishButton })
    expect(updatedButton).toHaveAttribute('aria-pressed', 'false')
    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()
  })

  it('shows an error when the outbox enqueue fails', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const { NetworkError } = await import('../lib/errors')
    vi.mocked(addToWishlist).mockRejectedValue(new NetworkError())
    vi.mocked(outbox.enqueueOutboxMutation).mockRejectedValue(new Error('Outbox was cleared'))
    render(<EditionPage editionId="e1" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    expect(await screen.findByRole('alert')).toHaveTextContent(
      en.editionPage.wishErrors.toggleFailed,
    )
    // State unchanged: still not wished.
    const updatedButton = screen.getByRole('button', { name: en.editionPage.wishButton })
    expect(updatedButton).toHaveAttribute('aria-pressed', 'false')
  })

  it('sends the canonical edition id when the route prop is a merged alias', async () => {
    const canonicalEdition: EditionDetail = { ...mockEdition, id: 'canonical-id' }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(canonicalEdition)
    render(<EditionPage editionId="alias-id" />)

    // Wait for button to be enabled (wish state loaded) before clicking.
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    await waitFor(() => {
      expect(addToWishlist).toHaveBeenCalledWith('canonical-id')
    })
  })

  it('still renders the page when the wishlist GET fails', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const { NetworkError } = await import('../lib/errors')
    vi.mocked(getWishlist).mockRejectedValue(new NetworkError())
    render(<EditionPage editionId="e1" />)

    // The edition page renders normally; the wish state falls back to local.
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '330ml' })).toBeInTheDocument()
    })
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    expect(button).toHaveAttribute('aria-pressed', 'false')
  })

  it('checks the wish state against the server list when online', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const serverItem: WishlistItem = {
      editionId: 'e1',
      editionName: '330ml',
      brandId: 'b1',
      brandName: 'Red Bull',
      flavourId: 'f1',
      flavourName: 'Original',
      titlePhotoId: null,
      discovererId: null,
      discovererName: null,
      ownerCount: 0,
      owners: [],
      places: [],
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    vi.mocked(getWishlist).mockResolvedValue([serverItem])
    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(editionWishState).toHaveBeenCalledWith('e1', [serverItem])
    })
  })

  it('shows pending badge when editionWishState returns pending true', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: true })
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    // Pending badge should be visible.
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()
  })

  it('queues WISHLIST_REMOVE through outbox when clicking toggle while wishPending is true', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: true })
    render(<EditionPage editionId="e1" />)

    // Wait for the button to appear and be enabled (wish state loaded).
    const button = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })

    // Click the button while wishPending is true; should queue through outbox, not call API directly.
    fireEvent.click(button)

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'WISHLIST_REMOVE',
        payload: { editionId: 'e1' },
        name: '330ml',
      })
    })
    // Should NOT call removeFromWishlist directly.
    expect(removeFromWishlist).not.toHaveBeenCalled()
  })

  it('queues WISHLIST_ADD through outbox when online but pending remove exists', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    // Online with a pending REMOVE: editionWishState returns wished false, pending true.
    vi.mocked(editionWishState).mockResolvedValue({ wished: false, pending: true })
    render(<EditionPage editionId="e1" />)

    // Wait for the button to appear and be enabled (wish state loaded).
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })

    // Wait until the async editionWishState effect has loaded wishPending=true
    // (shown as the pending indicator) before clicking, so the click is handled
    // with the pending state applied.
    await screen.findByText(en.pending.itemWaiting)

    // Click the button while wishPending is true; should queue through outbox, not call API directly.
    fireEvent.click(button)

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'WISHLIST_ADD',
        payload: { editionId: 'e1' },
        name: '330ml',
      })
    })
    // Should NOT call addToWishlist directly.
    expect(addToWishlist).not.toHaveBeenCalled()
  })

  it('queues WISHLIST_ADD through outbox when offline and clicking toggle', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    // Offline: need to mock readLocalEdition so the component shows the edition, not "not saved on this phone".
    vi.mocked(readLocalEdition).mockResolvedValue({
      ...mockEdition,
      eans: [],
      myFindPending: false,
      ownersUnavailable: false,
    } as LocalEditionDetail)
    vi.mocked(editionWishState).mockResolvedValue({ wished: false, pending: false })
    render(<EditionPage editionId="e1" />)

    // Wait for the button to appear and be enabled (wish state loaded).
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })
    fireEvent.click(button)

    await waitFor(() => {
      expect(outbox.enqueueOutboxMutation).toHaveBeenCalledWith({
        type: 'WISHLIST_ADD',
        payload: { editionId: 'e1' },
        name: '330ml',
      })
    })
    // Should NOT call addToWishlist directly when offline.
    expect(addToWishlist).not.toHaveBeenCalled()
  })

  it('reloads wish state and clears pending badge on OUTBOX_CHANGED_EVENT', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    // Start with pending true.
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: true })
    render(<EditionPage editionId="e1" />)

    await screen.findByRole('button', { name: en.editionPage.wishlisted })
    expect(screen.getByText(en.pending.itemWaiting)).toBeInTheDocument()

    // Simulate outbox flush completing; now pending is false.
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: false })

    // Dispatch the event to trigger reload.
    fireEvent(window, new Event(outbox.OUTBOX_CHANGED_EVENT))

    await waitFor(() => {
      expect(screen.queryByText(en.pending.itemWaiting)).not.toBeInTheDocument()
    })
  })

  it('disables wish toggle button while editionWishState is loading', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    // Delay the editionWishState promise so we can check the disabled state.
    let resolveWishState: (value: { wished: boolean; pending: boolean }) => void = () => {}
    const wishStatePromise = new Promise<{ wished: boolean; pending: boolean }>((resolve) => {
      resolveWishState = resolve
    })
    vi.mocked(editionWishState).mockReturnValue(wishStatePromise)

    render(<EditionPage editionId="e1" />)

    // Button should appear but be disabled while wish state is loading.
    const button = await screen.findByRole('button', { name: en.editionPage.wishButton })
    expect(button).toBeDisabled()

    // Clicking a disabled button does nothing.
    fireEvent.click(button)
    expect(addToWishlist).not.toHaveBeenCalled()
    expect(outbox.enqueueOutboxMutation).not.toHaveBeenCalled()

    // Resolve the promise; button should become enabled.
    resolveWishState({ wished: false, pending: false })
    await waitFor(() => {
      expect(button).not.toBeDisabled()
    })

    // Now clicking works.
    fireEvent.click(button)
    await waitFor(() => {
      expect(addToWishlist).toHaveBeenCalledWith('e1')
    })
  })

  it('falls back to local store when online GET wishlist fails with API error', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    const { ApiError } = await import('../api/client')
    // Non-network API error (e.g. 500) should fall back to local store.
    vi.mocked(getWishlist).mockRejectedValue(new ApiError(500, 'INTERNAL_ERROR', 'Server error'))
    // editionWishState with null server items returns local + pending state.
    vi.mocked(editionWishState).mockResolvedValue({ wished: true, pending: false })

    render(<EditionPage editionId="e1" />)

    // The page renders normally; wish state falls back to local (wished=true from mock).
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '330ml' })).toBeInTheDocument()
    })
    const button = await screen.findByRole('button', { name: en.editionPage.wishlisted })
    expect(button).toHaveAttribute('aria-pressed', 'true')
    // editionWishState was called with null (fallback path).
    expect(editionWishState).toHaveBeenCalledWith('e1', null)
  })

  // ---------------------------------------------------------------------------
  // Add edition entry point (E11-S5)
  // ---------------------------------------------------------------------------

  it('shows the Add edition button online and navigates to the prefilled create URL', async () => {
    vi.mocked(catalogApi.getEdition).mockResolvedValue(mockEdition)
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: 'Add edition to 330ml' })
    expect(button).toHaveTextContent(en.createEdition.addEditionButton)
    // Secondary variant with a ≥44px tap target.
    expect(button.className).toContain('min-h-11')

    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith(
      '/create?flavourId=f1&brandName=Red+Bull&flavourName=Original&openNew=1&returnTo=%2Feditions%2Fe1',
    )
  })

  it('shows the Add edition button offline for a local edition and navigates without API calls', async () => {
    vi.mocked(useOnlineStatus).mockReturnValue(false)
    const localEdition: LocalEditionDetail = { ...mockEdition }
    vi.mocked(readLocalEdition).mockResolvedValue(localEdition)

    render(<EditionPage editionId="e1" />)

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '330ml' })).toBeInTheDocument()
    })
    // The button is outside the online-only actions block, so it stays visible.
    const button = screen.getByRole('button', { name: 'Add edition to 330ml' })
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith(
      '/create?flavourId=f1&brandName=Red+Bull&flavourName=Original&openNew=1&returnTo=%2Feditions%2Fe1',
    )
    // Adding must never require the network.
    expect(catalogApi.getEdition).not.toHaveBeenCalled()
  })

  it('uses the flavour display name in the Add edition aria-label for a Standard edition', async () => {
    const standardEdition: EditionDetail = {
      ...mockEdition,
      name: 'Standard Edition',
      editionType: 'STANDARD',
      flavourName: 'Original',
    }
    vi.mocked(catalogApi.getEdition).mockResolvedValue(standardEdition)
    render(<EditionPage editionId="e1" />)

    const button = await screen.findByRole('button', { name: 'Add edition to Original' })
    fireEvent.click(button)
    expect(router.navigate).toHaveBeenCalledWith(
      '/create?flavourId=f1&brandName=Red+Bull&flavourName=Original&openNew=1&returnTo=%2Feditions%2Fe1',
    )
  })
})
