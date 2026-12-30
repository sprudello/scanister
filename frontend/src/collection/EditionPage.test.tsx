import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import EditionPage from './EditionPage'
import * as catalogApi from '../api/catalog'
import type { ContentRevision, EditionDetail, MergeRecord } from '../api/catalog'
import { en } from '../i18n/en'

vi.mock('../api/catalog')
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))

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
})
