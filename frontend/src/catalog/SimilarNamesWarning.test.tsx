import { render, screen, fireEvent } from '@testing-library/react'
import SimilarNamesWarning from './SimilarNamesWarning'

describe('SimilarNamesWarning', () => {
  it('renders nothing when items is empty', () => {
    const { container } = render(
      <SimilarNamesWarning heading="Test heading" explanation="Test explanation" items={[]} />,
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders heading and explanation', () => {
    render(
      <SimilarNamesWarning
        heading="Similar existing brands"
        explanation="Check before creating a new one."
        items={[{ id: 'b1', name: 'Red Bull', strong: false, exact: false }]}
      />,
    )
    expect(screen.getByText('Similar existing brands')).toBeInTheDocument()
    expect(screen.getByText('Check before creating a new one.')).toBeInTheDocument()
  })

  it('renders item names and subtitles', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[
          { id: 'b1', name: 'Red Bull', subtitle: 'Energy drink', strong: false, exact: false },
          { id: 'b2', name: 'Monster', strong: false, exact: false },
        ]}
      />,
    )
    expect(screen.getByText('Red Bull')).toBeInTheDocument()
    expect(screen.getByText('Energy drink')).toBeInTheDocument()
    expect(screen.getByText('Monster')).toBeInTheDocument()
  })

  it('renders photo when showPhoto and titlePhotoId are present', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[
          {
            id: 'e1',
            name: 'Summer Edition',
            strong: false,
            exact: false,
            showPhoto: true,
            titlePhotoId: 'p1',
          },
        ]}
      />,
    )
    const img = screen.getByTestId('similar-photo-e1')
    expect(img).toBeInTheDocument()
    expect(img.tagName).toBe('IMG')
    expect((img as HTMLImageElement).src).toContain('/api/photos/p1/preview')
    expect((img as HTMLImageElement).alt).toBe('')
    expect(img).toHaveAttribute('aria-hidden', 'true')
  })

  it('switches to placeholder when photo fails to load', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[
          {
            id: 'e1',
            name: 'Summer Edition',
            strong: false,
            exact: false,
            showPhoto: true,
            titlePhotoId: 'p1',
          },
        ]}
      />,
    )
    const img = screen.getByTestId('similar-photo-e1')
    expect(img).toBeInTheDocument()

    fireEvent.error(img)

    expect(screen.queryByTestId('similar-photo-e1')).not.toBeInTheDocument()
    const placeholder = screen.getByTestId('similar-placeholder-e1')
    expect(placeholder).toBeInTheDocument()
  })

  it('renders placeholder when showPhoto is true but titlePhotoId is null', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[
          {
            id: 'e1',
            name: 'Summer Edition',
            strong: false,
            exact: false,
            showPhoto: true,
            titlePhotoId: null,
          },
        ]}
      />,
    )
    const placeholder = screen.getByTestId('similar-placeholder-e1')
    expect(placeholder).toBeInTheDocument()
  })

  it('does not render photo or placeholder when showPhoto is false', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: false, exact: false }]}
      />,
    )
    expect(screen.queryByAltText('Red Bull')).not.toBeInTheDocument()
    expect(screen.queryByTestId('similar-placeholder-b1')).not.toBeInTheDocument()
  })

  it('renders exact badge when item.exact is true', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: false, exact: true }]}
      />,
    )
    expect(screen.getByText('Already exists')).toBeInTheDocument()
  })

  it('renders strong badge when item.strong is true and not exact', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: true, exact: false }]}
      />,
    )
    expect(screen.getByText('Very similar')).toBeInTheDocument()
  })

  it('does not render strong badge when item is exact', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: true, exact: true }]}
      />,
    )
    expect(screen.getByText('Already exists')).toBeInTheDocument()
    expect(screen.queryByText('Very similar')).not.toBeInTheDocument()
  })

  it('renders exactBlockedMessage when the prop is provided', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: false, exact: true }]}
        exactBlockedMessage="A brand with this name already exists."
      />,
    )
    expect(screen.getByText('A brand with this name already exists.')).toBeInTheDocument()
  })

  it('renders exactBlockedMessage even when no displayed item is exact', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: true, exact: false }]}
        exactBlockedMessage="A brand with this name already exists."
      />,
    )
    expect(screen.getByText('A brand with this name already exists.')).toBeInTheDocument()
  })

  it('does not render exactBlockedMessage when the prop is omitted', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: true, exact: false }]}
      />,
    )
    expect(screen.queryByText('A brand with this name already exists.')).not.toBeInTheDocument()
  })

  it('has role status and aria-live polite for accessibility', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: false, exact: false }]}
      />,
    )
    const container = screen.getByTestId('similar-names-warning')
    expect(container).toHaveAttribute('role', 'status')
    expect(container).toHaveAttribute('aria-live', 'polite')
  })

  it('applies custom className', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[{ id: 'b1', name: 'Red Bull', strong: false, exact: false }]}
        className="mt-4"
      />,
    )
    const container = screen.getByTestId('similar-names-warning')
    expect(container.className).toContain('mt-4')
  })

  it('renders multiple items with correct test ids', () => {
    render(
      <SimilarNamesWarning
        heading="Heading"
        explanation="Explanation"
        items={[
          { id: 'b1', name: 'Red Bull', strong: false, exact: false },
          { id: 'b2', name: 'Monster', strong: true, exact: false },
        ]}
      />,
    )
    expect(screen.getByTestId('similar-item-b1')).toBeInTheDocument()
    expect(screen.getByTestId('similar-item-b2')).toBeInTheDocument()
  })
})
