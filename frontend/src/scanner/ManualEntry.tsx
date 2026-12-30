import { useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import { isValidEanCode } from './eanCode'

type Props = {
  onSubmit: (code: string) => void
}

/**
 * Manual EAN-8/EAN-13 entry form with inline validation.
 * Validates digits only and length 8, 12 or 13 (EAN-8, UPC-A, EAN-13).
 */
export default function ManualEntry({ onSubmit }: Props) {
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)

  const validate = (value: string): string | null => {
    if (!/^\d+$/.test(value)) {
      return en.manualEntry.errorNonDigits
    }
    if (!isValidEanCode(value)) {
      return en.manualEntry.errorLength
    }
    return null
  }

  const handleSubmit = () => {
    const validationError = validate(code)
    if (validationError) {
      setError(validationError)
      return
    }
    setError(null)
    onSubmit(code)
  }

  const handleChange = (value: string) => {
    setCode(value)
    // Clear error when user starts typing again
    if (error) setError(null)
  }

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        handleSubmit()
      }}
    >
      <label htmlFor="ean-input" className="text-sm font-bold">
        {en.manualEntry.label}
      </label>
      <input
        id="ean-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        value={code}
        onChange={(e) => handleChange(e.target.value)}
        placeholder={en.manualEntry.placeholder}
        aria-invalid={error ? 'true' : undefined}
        aria-describedby={error ? 'ean-error' : undefined}
        className="min-h-11 rounded-lg border border-text/25 bg-canvas px-4 py-3 text-text placeholder:text-text-muted focus:border-accent focus:outline-none"
      />
      {error && (
        <p id="ean-error" role="alert" className="text-sm font-bold text-red-400">
          {error}
        </p>
      )}
      <Button type="submit" disabled={code.length === 0}>
        {en.manualEntry.submitButton}
      </Button>
    </form>
  )
}
