import { en } from '../../i18n/en'

type Props = {
  message?: string
}

export default function LoadingState({ message = en.auth.loading }: Props) {
  return (
    <div role="status" className="flex items-center justify-center gap-3 py-6">
      <span
        aria-hidden="true"
        className="inline-block h-5 w-5 animate-spin rounded-full border-2 border-text-muted border-t-accent"
      />
      <span>{message}</span>
    </div>
  )
}
