import { useState } from 'react'
import { en } from '../i18n/en'
import {
  countryName,
  getRecentCountries,
  isKnownCountryCode,
  rememberLastUsedCountry,
  searchCountries,
} from '../lib/countries'

export type CountryPickerProps = {
  id: string
  label: string
  value: string
  onChange: (code: string) => void
}

export default function CountryPicker({ id, label, value, onChange }: CountryPickerProps) {
  const [query, setQuery] = useState('')
  const [recentCodes, setRecentCodes] = useState(() => getRecentCountries())

  const results = searchCountries(query, recentCodes)

  // Guard against non-string values from tampered stored drafts.
  const safeValue = typeof value === 'string' ? value : ''

  function select(code: string) {
    rememberLastUsedCountry(code)
    setRecentCodes(getRecentCountries())
    onChange(code)
    setQuery('')
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      // Check IME composition first; during composition, leave Enter alone to allow commit.
      const composing = Boolean(
        event.nativeEvent && 'isComposing' in event.nativeEvent && event.nativeEvent.isComposing,
      )
      if (composing) return

      event.preventDefault()
      if (query.trim() !== '' && results.length > 0) {
        select(results[0].code)
      }
    }
  }

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-sm font-medium text-text">
        {label}
      </label>

      <input
        id={id}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={en.countryPicker.searchPlaceholder}
        maxLength={200}
        autoComplete="off"
        className="min-h-11 w-full rounded-lg border border-text/25 bg-canvas px-4 py-3 text-text placeholder:text-text-muted text-base"
      />

      {safeValue && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-text/25 bg-card px-4 py-3">
          <span className="text-sm text-text">
            {isKnownCountryCode(safeValue)
              ? `${countryName(safeValue.toUpperCase())} (${safeValue.toUpperCase()})`
              : safeValue}
          </span>
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label={en.countryPicker.clearButton}
            className="flex min-h-11 min-w-11 items-center justify-center rounded-lg text-text-muted hover:text-text"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}

      {results.length === 0 ? (
        <p role="status" className="text-sm text-text-muted">
          {en.countryPicker.noResults}
        </p>
      ) : (
        <ul
          aria-label={en.countryPicker.resultsLabel}
          className="flex max-h-[45vh] flex-col gap-1 overflow-y-auto"
        >
          {results.map((country) => (
            <li key={country.code}>
              <button
                type="button"
                onClick={() => select(country.code)}
                aria-pressed={safeValue.toUpperCase() === country.code}
                className="min-h-11 w-full rounded-lg border border-text/25 bg-canvas px-4 py-3 text-left text-sm text-text hover:bg-card"
              >
                {country.name} ({country.code})
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
