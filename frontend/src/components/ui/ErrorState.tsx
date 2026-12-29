import { en } from '../../i18n/en'
import Button from './Button'

type Props = {
  message: string
  onRetry?: () => void
}

export default function ErrorState({ message, onRetry }: Props) {
  return (
    <div role="alert" className="flex flex-col items-start gap-3 py-4">
      <p className="font-bold text-red-400">{en.common.errorTitle}</p>
      <p>{message}</p>
      {onRetry && (
        <Button variant="secondary" onClick={onRetry}>
          {en.common.retry}
        </Button>
      )}
    </div>
  )
}
