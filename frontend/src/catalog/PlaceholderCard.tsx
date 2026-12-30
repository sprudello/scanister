import { en } from '../i18n/en'

type Props = {
  name: string
  message?: string
  className?: string
}

/** Simple can-outline SVG used when an edition has no title photo. */
function CanOutline() {
  return (
    <svg
      aria-hidden="true"
      width="64"
      height="64"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 3h8v2H8zM6 7c0-1.1.9-2 2-2h8c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H8c-1.1 0-2-.9-2-2V7z" />
      <path d="M9 3v2M15 3v2" />
    </svg>
  )
}

/**
 * Grey placeholder card for known editions without a title photo (E1-S6):
 * can outline icon, bold edition name and a muted message.
 */
export default function PlaceholderCard({ name, message, className }: Props) {
  return (
    <span
      className={['block rounded-lg bg-card p-4 text-text-muted', className]
        .filter(Boolean)
        .join(' ')}
    >
      <span className="flex flex-col items-center gap-3 py-4">
        <CanOutline />
        <span className="block font-bold text-text">{name}</span>
        <span className="block text-sm">{message ?? en.createEdition.notDiscoveredYet}</span>
      </span>
    </span>
  )
}
