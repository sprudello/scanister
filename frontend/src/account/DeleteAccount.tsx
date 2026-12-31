import { useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { deleteAccount } from '../api/account'
import { ApiError } from '../api/client'
import { userFacingError } from '../lib/errors'

type Props = {
  displayName: string
  onBack: () => void
  onDeleted: () => void
}

export default function DeleteAccount({ displayName, onBack, onDeleted }: Props) {
  const [confirmation, setConfirmation] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)

  const matches = confirmation === displayName

  const handleDelete = async () => {
    if (!matches || deleting) {
      return
    }
    setDeleting(true)
    setError(null)
    try {
      await deleteAccount(confirmation)
      onDeleted()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'LAST_ADMIN') {
        setError(en.deleteAccount.lastAdminError)
      } else {
        setError(userFacingError(err, en.deleteAccount.error))
      }
      setDeleting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <Button variant="ghost" onClick={onBack} aria-label={en.deleteAccount.back}>
        ← {en.deleteAccount.back}
      </Button>
      <h2 className="text-xl font-bold">{en.deleteAccount.title}</h2>
      <Card>
        <p>{en.deleteAccount.warning}</p>
      </Card>
      <label className="flex flex-col gap-2">
        <span>{en.deleteAccount.confirmLabel}</span>
        <input
          type="text"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
          placeholder={en.deleteAccount.confirmPlaceholder}
          autoComplete="off"
          className="min-h-11 rounded-lg border border-text/25 bg-canvas px-4 py-3 text-base"
        />
      </label>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <Button
        variant="secondary"
        onClick={() => void handleDelete()}
        disabled={!matches}
        loading={deleting}
      >
        {deleting ? en.deleteAccount.deleting : en.deleteAccount.confirmButton}
      </Button>
    </div>
  )
}
