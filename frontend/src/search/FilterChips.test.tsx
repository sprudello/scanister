import { fireEvent, render, screen } from '@testing-library/react'
import { en } from '../i18n/en'
import FilterChips from './FilterChips'
import type { SearchFilters } from './SearchEngine'

describe('FilterChips', () => {
  it('renders the filter group with all five chips in order, unpressed initially', () => {
    const onChange = vi.fn()
    render(<FilterChips filters={{}} onChange={onChange} />)

    const group = screen.getByRole('group', { name: en.search.filtersLabel })
    expect(group).toBeInTheDocument()

    const buttons = screen.getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual([
      en.search.filters.have,
      en.search.filters.miss,
      en.search.filters.nobody,
      en.search.filters.rare,
      en.search.filters.discoveredByMe,
    ])

    for (const button of buttons) {
      expect(button).toHaveAttribute('aria-pressed', 'false')
    }
  })

  it.each([
    [en.search.filters.have, 'have'],
    [en.search.filters.miss, 'miss'],
    [en.search.filters.nobody, 'nobody'],
    [en.search.filters.rare, 'rare'],
    [en.search.filters.discoveredByMe, 'discoveredByMe'],
  ] as const)('clicking %s toggles onChange with { %s: true } then false', (label, key) => {
    const onChange = vi.fn()
    const { rerender } = render(<FilterChips filters={{}} onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ [key]: true })

    // Simulate the parent applying the new filters prop, then toggle off.
    rerender(<FilterChips filters={{ [key]: true }} onChange={onChange} />)
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(onChange).toHaveBeenCalledTimes(2)
    expect(onChange).toHaveBeenLastCalledWith({ [key]: false })
  })

  it('preserves existing filters when toggling another chip on', () => {
    const onChange = vi.fn()
    render(<FilterChips filters={{ have: true }} onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: en.search.filters.rare }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ have: true, rare: true })
  })

  it('preserves existing filters when toggling another chip off', () => {
    const onChange = vi.fn()
    render(<FilterChips filters={{ have: true, rare: true }} onChange={onChange} />)

    fireEvent.click(screen.getByRole('button', { name: en.search.filters.rare }))
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({ have: true, rare: false })
  })

  it('reflects multi-select pressed states from props', () => {
    const onChange = vi.fn()
    const filters: SearchFilters = { have: true, rare: true, discoveredByMe: false }
    render(<FilterChips filters={filters} onChange={onChange} />)

    expect(screen.getByRole('button', { name: en.search.filters.have })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: en.search.filters.rare })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    expect(screen.getByRole('button', { name: en.search.filters.discoveredByMe })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByRole('button', { name: en.search.filters.miss })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
    expect(screen.getByRole('button', { name: en.search.filters.nobody })).toHaveAttribute(
      'aria-pressed',
      'false',
    )
  })

  it('styles active chips gold and inactive chips with card background', () => {
    const onChange = vi.fn()
    render(<FilterChips filters={{ have: true }} onChange={onChange} />)

    const active = screen.getByRole('button', { name: en.search.filters.have })
    expect(active).toHaveClass('bg-accent', 'text-[#141C30]')

    const inactive = screen.getByRole('button', { name: en.search.filters.miss })
    expect(inactive).toHaveClass('bg-card', 'border-text/25')
    expect(inactive).not.toHaveClass('bg-accent')
  })
})
