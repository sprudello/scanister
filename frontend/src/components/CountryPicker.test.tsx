import { createEvent, fireEvent, render, screen } from '@testing-library/react'
import CountryPicker from './CountryPicker'
import { en } from '../i18n/en'
import { getRecentCountries, getLastUsedCountry, rememberLastUsedCountry } from '../lib/countries'

describe('CountryPicker', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('renders the label and search input', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    expect(screen.getByLabelText('Country (optional)')).toBeInTheDocument()
    expect(screen.getByPlaceholderText(en.countryPicker.searchPlaceholder)).toBeInTheDocument()
  })

  it('renders all countries in the results list', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const list = screen.getByRole('list', { name: en.countryPicker.resultsLabel })
    expect(list).toBeInTheDocument()

    const buttons = screen.getAllByRole('button')
    // At least 240 country buttons.
    expect(buttons.length).toBeGreaterThanOrEqual(240)
  })

  it('searches by code', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'CH' } })

    const buttons = screen.getAllByRole('button')
    expect(buttons[0]).toHaveTextContent('Switzerland (CH)')
  })

  it('searches by English name', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'Switzerland' } })

    const buttons = screen.getAllByRole('button')
    expect(buttons[0]).toHaveTextContent('Switzerland (CH)')
  })

  it('searches by alias Schweiz', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'Schweiz' } })

    const buttons = screen.getAllByRole('button')
    expect(buttons[0]).toHaveTextContent('Switzerland (CH)')
  })

  it('searches by alias Deutschland', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'Deutschland' } })

    const buttons = screen.getAllByRole('button')
    expect(buttons[0]).toHaveTextContent('Germany (DE)')
  })

  it('handles typos with fuzzy matching', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'Swizerland' } })

    const buttons = screen.getAllByRole('button')
    // First result should be Switzerland (CH).
    expect(buttons[0]).toHaveTextContent('Switzerland (CH)')
  })

  it('is case-insensitive', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'switzerland' } })

    const buttons = screen.getAllByRole('button')
    expect(buttons[0]).toHaveTextContent('Switzerland (CH)')
  })

  it('calls onChange and remembers the country when selecting', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'CH' } })

    const button = screen.getByRole('button', { name: /Switzerland \(CH\)/ })
    fireEvent.click(button)

    expect(onChange).toHaveBeenCalledWith('CH')
    expect(getLastUsedCountry()).toBe('CH')
    expect(getRecentCountries()).toContain('CH')
  })

  it('resets the query after selecting a country', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'CH' } })

    const button = screen.getByRole('button', { name: /Switzerland \(CH\)/ })
    fireEvent.click(button)

    expect(input.value).toBe('')
  })

  it('shows the selected country row when value is non-empty', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="CH" onChange={onChange} />)

    expect(screen.getByText('Switzerland (CH)', { selector: 'span' })).toBeInTheDocument()
  })

  it('shows legacy free-text country without parentheses', () => {
    const onChange = vi.fn()
    render(
      <CountryPicker id="country" label="Country (optional)" value="Germany" onChange={onChange} />,
    )

    expect(screen.getByText('Germany', { selector: 'span' })).toBeInTheDocument()
    expect(screen.queryByText('Germany (Germany)')).not.toBeInTheDocument()
  })

  it('normalizes lowercase country code to uppercase in display', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="de" onChange={onChange} />)

    expect(screen.getByText('Germany (DE)', { selector: 'span' })).toBeInTheDocument()

    // The Germany button should be marked as pressed.
    const germanyButton = screen.getByRole('button', { name: /Germany \(DE\)/ })
    expect(germanyButton).toHaveAttribute('aria-pressed', 'true')
  })

  it('calls onChange with empty string when clicking clear button', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="CH" onChange={onChange} />)

    const clearButton = screen.getByRole('button', { name: en.countryPicker.clearButton })
    fireEvent.click(clearButton)

    expect(onChange).toHaveBeenCalledWith('')
  })

  it('shows no results message when search has no matches', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'xyz123' } })

    expect(screen.getByRole('status')).toHaveTextContent(en.countryPicker.noResults)
  })

  it('orders recents first after a selection', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    // Select Switzerland.
    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'CH' } })
    fireEvent.click(screen.getByRole('button', { name: /Switzerland \(CH\)/ }))

    // Clear and select Germany.
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.change(input, { target: { value: 'DE' } })
    fireEvent.click(screen.getByRole('button', { name: /Germany \(DE\)/ }))

    // Now recents should be [DE, CH], so they appear first.
    const list = screen.getByRole('list', { name: en.countryPicker.resultsLabel })
    const buttons = Array.from(list.querySelectorAll('button'))
    expect(buttons[0]).toHaveTextContent('Germany (DE)')
    expect(buttons[1]).toHaveTextContent('Switzerland (CH)')
  })

  it('does not throw when localStorage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('Storage unavailable')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage unavailable')
    })

    const onChange = vi.fn()
    expect(() =>
      render(
        <CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />,
      ),
    ).not.toThrow()
  })

  it('renders country rows with min-h-11 class', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    const buttons = screen.getAllByRole('button')
    // Check first few buttons have the min-h-11 class.
    for (let i = 0; i < Math.min(5, buttons.length); i++) {
      expect(buttons[i]).toHaveClass('min-h-11')
    }
  })

  it('clear button has min-h-11 and min-w-11 classes', () => {
    const onChange = vi.fn()
    render(<CountryPicker id="country" label="Country (optional)" value="CH" onChange={onChange} />)

    const clearButton = screen.getByRole('button', { name: en.countryPicker.clearButton })
    expect(clearButton).toHaveClass('min-h-11')
    expect(clearButton).toHaveClass('min-w-11')
  })

  it('pressing Enter in search selects first result and does not submit form', () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn((e) => e.preventDefault())

    render(
      <form onSubmit={onSubmit}>
        <CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />
      </form>,
    )

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'CH' } })

    const event = createEvent.keyDown(input, { key: 'Enter' })
    fireEvent(input, event)

    expect(onChange).toHaveBeenCalledWith('CH')
    expect(onSubmit).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(true)
  })

  it('pressing Enter with empty query does not submit form or call onChange', () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn((e) => e.preventDefault())

    render(
      <form onSubmit={onSubmit}>
        <CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />
      </form>,
    )

    const input = screen.getByLabelText('Country (optional)')

    const event = createEvent.keyDown(input, { key: 'Enter' })
    fireEvent(input, event)

    expect(event.defaultPrevented).toBe(true)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
  })

  it('pressing Enter during IME composition does not select or submit', () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn((e) => e.preventDefault())

    render(
      <form onSubmit={onSubmit}>
        <CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />
      </form>,
    )

    const input = screen.getByLabelText('Country (optional)') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'CH' } })

    const event = createEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent(input, event)

    // During IME composition, Enter should NOT be prevented (allows composition commit).
    expect(event.defaultPrevented).toBe(false)
    expect(onSubmit).not.toHaveBeenCalled()
    expect(onChange).not.toHaveBeenCalled()
    // Query should still be 'CH' (no selection happened).
    expect(input.value).toBe('CH')
  })

  it('pressing Enter with no results does not submit form or call onChange', () => {
    const onChange = vi.fn()
    const onSubmit = vi.fn((e) => e.preventDefault())

    render(
      <form onSubmit={onSubmit}>
        <CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />
      </form>,
    )

    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'xyz123' } })

    const event = createEvent.keyDown(input, { key: 'Enter' })
    fireEvent(input, event)

    expect(onChange).not.toHaveBeenCalled()
    expect(onSubmit).not.toHaveBeenCalled()
    expect(event.defaultPrevented).toBe(true)
  })

  it('write-only storage failure keeps recents in memory', () => {
    const onChange = vi.fn()

    // Make only setItem throw (getItem works).
    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('Storage full')
    })

    render(<CountryPicker id="country" label="Country (optional)" value="" onChange={onChange} />)

    // Select Switzerland.
    const input = screen.getByLabelText('Country (optional)')
    fireEvent.change(input, { target: { value: 'CH' } })
    fireEvent.click(screen.getByRole('button', { name: /Switzerland \(CH\)/ }))

    // Select Germany.
    fireEvent.change(input, { target: { value: '' } })
    fireEvent.change(input, { target: { value: 'DE' } })
    fireEvent.click(screen.getByRole('button', { name: /Germany \(DE\)/ }))

    // Clear query and check recents order.
    fireEvent.change(input, { target: { value: '' } })

    const list = screen.getByRole('list', { name: en.countryPicker.resultsLabel })
    const buttons = Array.from(list.querySelectorAll('button'))
    expect(buttons[0]).toHaveTextContent('Germany (DE)')
    expect(buttons[1]).toHaveTextContent('Switzerland (CH)')

    // Verify memory state.
    expect(getLastUsedCountry()).toBe('DE')
    expect(getRecentCountries()).toEqual(['DE', 'CH'])

    setItemSpy.mockRestore()

    // Reset dirty state for next tests.
    rememberLastUsedCountry('AT')
    localStorage.clear()
  })
})
