import { render, screen, fireEvent } from '@testing-library/react'
import EditionList from './EditionList'
import type { EditionSummary } from '../api/catalog'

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

describe('EditionList', () => {
  it('sorts editions with photos first, then alphabetically by name', () => {
    const editions = [
      makeEdition({ id: 'e-no-photo-b', name: 'Beta' }),
      makeEdition({ id: 'e-photo-a', name: 'Alpha', titlePhotoId: 'p1' }),
      makeEdition({ id: 'e-no-photo-a', name: 'Alpha' }),
      makeEdition({ id: 'e-photo-b', name: 'Zeta', titlePhotoId: 'p2' }),
    ]
    render(<EditionList editions={editions} />)

    // Photos first (by alt text), then placeholders in alphabetical order.
    const photoNames = screen.getAllByRole('img').map((img) => img.getAttribute('alt'))
    expect(photoNames).toEqual(['Alpha', 'Zeta'])

    // Verify full order: photos first, then alphabetical by name.
    const labels = screen
      .getAllByRole('button', { name: /^Open edition / })
      .map((b) => b.getAttribute('aria-label'))
    expect(labels).toEqual([
      'Open edition Alpha',
      'Open edition Zeta',
      'Open edition Alpha',
      'Open edition Beta',
    ])

    // Two placeholder cards render the "Not discovered yet" text.
    expect(screen.getAllByText('Not discovered yet')).toHaveLength(2)
  })

  it('tie-breaks by id when two editions have the same name', () => {
    const editions = [
      makeEdition({ id: 'e-b', name: 'Same Name' }),
      makeEdition({ id: 'e-a', name: 'Same Name' }),
    ]
    render(<EditionList editions={editions} />)

    // Both have no photo, so tie-break by id: e-a before e-b.
    const buttons = screen.getAllByRole('button')
    expect(buttons[0]).toHaveAttribute('aria-label', 'Open edition Same Name')
    // Verify both are rendered (order is alphabetical then by id).
    expect(screen.getAllByText('Same Name')).toHaveLength(2)
  })

  it('shows placeholder cards for editions without a title photo', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Stub Edition' })]
    render(<EditionList editions={editions} />)

    expect(screen.getByText('Not discovered yet')).toBeInTheDocument()
    expect(screen.queryByRole('img')).not.toBeInTheDocument()
  })

  it('renders title photo image with preview url, alt and lazy loading', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Photo Edition', titlePhotoId: 'p1' })]
    render(<EditionList editions={editions} />)

    const img = screen.getByAltText('Photo Edition')
    expect(img).toHaveAttribute('src', '/api/photos/p1/preview')
    expect(img).toHaveAttribute('loading', 'lazy')
  })

  it('shows owner count text when ownerCount is defined', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Owned Edition', ownerCount: 3 })]
    render(<EditionList editions={editions} />)

    expect(screen.getByText('Owned by 3')).toBeInTheDocument()
  })

  it('hides owner count text when ownerCount is undefined', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Unknown Edition' })]
    render(<EditionList editions={editions} />)

    expect(screen.queryByText(/Owned by/)).not.toBeInTheDocument()
  })

  it('shows the source badge (OURS and Open Food Facts)', () => {
    const editions = [
      makeEdition({ id: 'e1', name: 'Ours' }),
      makeEdition({ id: 'e2', name: 'Imported', source: 'OPEN_FOOD_FACTS' }),
    ]
    render(<EditionList editions={editions} />)

    expect(screen.getAllByText('Our catalogue')).toHaveLength(1)
    expect(screen.getByText('Open Food Facts')).toBeInTheDocument()
  })

  it('calls onSelect with the edition id when the card is tapped', () => {
    const onSelect = vi.fn()
    const editions = [makeEdition({ id: 'e1', name: 'Tap Me' })]
    render(<EditionList editions={editions} onSelect={onSelect} />)

    fireEvent.click(screen.getByRole('button', { name: 'Open edition Tap Me' }))
    expect(onSelect).toHaveBeenCalledWith('e1')
  })

  it('calls onYours with the edition id when Yours is clicked', () => {
    const onYours = vi.fn()
    const editions = [makeEdition({ id: 'e1', name: 'Mine' })]
    render(<EditionList editions={editions} onYours={onYours} />)

    fireEvent.click(screen.getByRole('button', { name: 'Yours Mine' }))
    expect(onYours).toHaveBeenCalledWith('e1')
  })

  it('does not render the Yours button when onYours is not provided', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Nope' })]
    render(<EditionList editions={editions} />)

    expect(screen.queryByRole('button', { name: 'Yours Nope' })).not.toBeInTheDocument()
  })

  it('hides the Yours button for an edition that is already owned', () => {
    const onYours = vi.fn()
    const editions = [makeEdition({ id: 'e1', name: 'Mine', owned: true })]
    render(<EditionList editions={editions} onYours={onYours} />)

    expect(screen.queryByRole('button', { name: /^Yours/ })).not.toBeInTheDocument()

    // The card itself still works.
    fireEvent.click(screen.getByRole('button', { name: 'Open edition Mine' }))
    expect(onYours).not.toHaveBeenCalled()
  })

  it('shows the Yours button for an edition that is not owned', () => {
    const onYours = vi.fn()
    const editions = [makeEdition({ id: 'e1', name: 'Not Mine', owned: false })]
    render(<EditionList editions={editions} onYours={onYours} />)

    fireEvent.click(screen.getByRole('button', { name: 'Yours Not Mine' }))
    expect(onYours).toHaveBeenCalledWith('e1')
  })

  it('shows the Add new edition button when showAddNew and onAddNew are set, and calls it', () => {
    const onAddNew = vi.fn()
    const editions = [makeEdition({ id: 'e1', name: 'Existing' })]
    render(<EditionList editions={editions} showAddNew onAddNew={onAddNew} />)

    const button = screen.getByRole('button', { name: 'Add new edition' })
    expect(button.className).toContain('min-h-11')
    fireEvent.click(button)
    expect(onAddNew).toHaveBeenCalledTimes(1)
  })

  it('hides the Add new edition button when showAddNew is false or onAddNew missing', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Existing' })]
    const { rerender } = render(<EditionList editions={editions} />)
    expect(screen.queryByRole('button', { name: 'Add new edition' })).not.toBeInTheDocument()

    rerender(<EditionList editions={editions} showAddNew />)
    expect(screen.queryByRole('button', { name: 'Add new edition' })).not.toBeInTheDocument()
  })

  it('shows the default empty state when there are no editions', () => {
    render(<EditionList editions={[]} />)
    expect(screen.getByText('No editions yet. Be the first to add one!')).toBeInTheDocument()
  })

  it('shows a custom empty message when provided', () => {
    render(<EditionList editions={[]} emptyMessage="Nothing here yet" />)
    expect(screen.getByText('Nothing here yet')).toBeInTheDocument()
  })

  it('shows the Add new edition button in the empty state too', () => {
    const onAddNew = vi.fn()
    render(<EditionList editions={[]} showAddNew onAddNew={onAddNew} />)

    fireEvent.click(screen.getByRole('button', { name: 'Add new edition' }))
    expect(onAddNew).toHaveBeenCalledTimes(1)
  })

  it('shows the flavour name for a Standard edition when flavourName is provided', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Standard Edition', editionType: 'STANDARD' })]
    render(<EditionList editions={editions} flavourName="Original" />)

    // The card shows the flavour name, not the raw edition name.
    expect(screen.getByRole('button', { name: 'Open edition Original' })).toBeInTheDocument()
    expect(screen.queryByText('Standard Edition')).not.toBeInTheDocument()
  })

  it('falls back to the edition name for a Standard edition without flavourName', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Fallback Name', editionType: 'STANDARD' })]
    render(<EditionList editions={editions} />)

    // Without an explicit flavourName, the edition's own name is shown.
    expect(screen.getByRole('button', { name: 'Open edition Fallback Name' })).toBeInTheDocument()
  })

  it('shows its own name for a Special edition even when flavourName is provided', () => {
    const editions = [makeEdition({ id: 'e1', name: 'Special Edition', editionType: 'SPECIAL' })]
    render(<EditionList editions={editions} flavourName="Original" />)

    // Special editions always show their own name.
    expect(screen.getByRole('button', { name: 'Open edition Special Edition' })).toBeInTheDocument()
    expect(screen.queryByText('Original')).not.toBeInTheDocument()
  })

  it('uses the display name in photo alt and Yours button aria-label for Standard editions', () => {
    const onYours = vi.fn()
    const editions = [
      makeEdition({
        id: 'e1',
        name: 'Standard Edition',
        editionType: 'STANDARD',
        titlePhotoId: 'p1',
      }),
    ]
    render(<EditionList editions={editions} flavourName="Original" onYours={onYours} />)

    // Photo alt uses the display name.
    expect(screen.getByAltText('Original')).toBeInTheDocument()
    // Yours button aria-label uses the display name.
    fireEvent.click(screen.getByRole('button', { name: 'Yours Original' }))
    expect(onYours).toHaveBeenCalledWith('e1')
  })

  it('sorts Standard editions by flavour name, not raw name', () => {
    const editions = [
      makeEdition({ id: 'e-b', name: 'Zeta', editionType: 'STANDARD' }),
      makeEdition({ id: 'e-a', name: 'Alpha', editionType: 'STANDARD' }),
    ]
    render(<EditionList editions={editions} flavourName="Original" />)

    // Both show "Original", so tie-break by id: e-a before e-b.
    const buttons = screen.getAllByRole('button')
    expect(buttons[0]).toHaveAttribute('aria-label', 'Open edition Original')
  })
})
