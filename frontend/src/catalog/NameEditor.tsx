import { useState } from 'react'
import Button from '../components/ui/Button'
import { ApiError } from '../api/client'
import { en } from '../i18n/en'
import { notifyCatalogueMutation } from '../offline/SyncManager'

type Props = {
  currentName: string
  onSave: (newName: string) => Promise<void>
  onSaved: () => void
  inputId: string
}

/**
 * Inline name editor for brand/flavour/edition corrections (E3-S2).
 * Shows a secondary "Edit name" button that opens a form with validation,
 * loading state, and error handling. Mobile-first with ≥44px tap targets.
 */
export default function NameEditor({ currentName, onSave, onSaved, inputId }: Props) {
  const [editing, setEditing] = useState(false)
  const [nameInput, setNameInput] = useState(currentName)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const startEdit = () => {
    setEditing(true)
    setNameInput(currentName)
    setError(null)
  }

  const cancel = () => {
    setEditing(false)
    setError(null)
    setNameInput(currentName)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = nameInput.trim()

    if (!trimmed) {
      setError(en.corrections.nameRequired)
      return
    }

    if (Array.from(trimmed).length > 120) {
      setError(en.corrections.nameTooLong)
      return
    }

    setSaving(true)
    setError(null)

    try {
      await onSave(trimmed)
      notifyCatalogueMutation()
      setEditing(false)
      onSaved()
    } catch (err) {
      if (err instanceof ApiError && err.message) {
        setError(err.message)
      } else {
        setError(en.corrections.saveFailed)
      }
    } finally {
      setSaving(false)
    }
  }

  if (!editing) {
    return (
      <Button variant="secondary" onClick={startEdit}>
        {en.corrections.editName}
      </Button>
    )
  }

  return (
    <form onSubmit={handleSubmit} className="flex flex-col gap-2">
      <label htmlFor={inputId}>{en.corrections.newNameLabel}</label>
      <input
        id={inputId}
        type="text"
        value={nameInput}
        onChange={(e) => {
          setNameInput(e.target.value)
          setError(null)
        }}
        placeholder={currentName}
        className="min-h-11 w-full rounded-lg border border-text/25 bg-canvas px-3 py-2 text-base text-text"
      />

      <div className="flex gap-2">
        <Button type="submit" loading={saving}>
          {saving ? en.corrections.saving : en.corrections.save}
        </Button>
        <Button type="button" variant="secondary" disabled={saving} onClick={cancel}>
          {en.corrections.cancel}
        </Button>
      </div>

      {error && (
        <p role="alert" className="m-0 text-sm text-danger">
          {error}
        </p>
      )}
    </form>
  )
}
