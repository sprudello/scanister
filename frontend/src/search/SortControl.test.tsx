import { fireEvent, render, screen } from '@testing-library/react'
import { en } from '../i18n/en'
import SortControl from './SortControl'

describe('SortControl', () => {
  it('renders the sort label associated with the select and all four options', () => {
    const onChange = vi.fn()
    render(<SortControl value="best" onChange={onChange} />)

    const select = screen.getByLabelText(en.search.sortLabel)
    expect(select).toBeInTheDocument()
    expect(select.tagName).toBe('SELECT')

    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual([
      en.search.sortOptions.best,
      en.search.sortOptions.newest,
      en.search.sortOptions.rarest,
      en.search.sortOptions.name,
    ])
    expect(options.map((o) => o.getAttribute('value'))).toEqual([
      'best',
      'newest',
      'rarest',
      'name',
    ])
  })

  it('respects the current value prop', () => {
    const onChange = vi.fn()
    render(<SortControl value="rarest" onChange={onChange} />)

    expect(screen.getByLabelText(en.search.sortLabel)).toHaveValue('rarest')
  })

  it.each(['newest', 'rarest', 'name', 'best'] as const)(
    'changing the select to %s calls onChange with that exact value',
    (value) => {
      const onChange = vi.fn()
      render(<SortControl value="best" onChange={onChange} />)

      fireEvent.change(screen.getByLabelText(en.search.sortLabel), { target: { value } })
      expect(onChange).toHaveBeenCalledTimes(1)
      expect(onChange).toHaveBeenCalledWith(value)
    },
  )

  it('gives the select a minimum tap-target height', () => {
    const onChange = vi.fn()
    render(<SortControl value="best" onChange={onChange} />)

    expect(screen.getByLabelText(en.search.sortLabel)).toHaveClass('min-h-11')
  })
})
