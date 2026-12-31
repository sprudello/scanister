import type { ComponentType, SVGProps } from 'react'
import { en } from '../i18n/en'

export type NavTab = 'scan' | 'catalogue' | 'feed' | 'me'

type Props = {
  active: NavTab
  onNavigate: (tab: NavTab) => void
}

function ScanIcon() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4 8h3l2-3h6l2 3h3v11H4z" />
      <circle cx="12" cy="13" r="3.5" />
    </svg>
  )
}

function CatalogueIcon() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="4" y="4" width="7" height="7" rx="1" />
      <rect x="13" y="4" width="7" height="7" rx="1" />
      <rect x="4" y="13" width="7" height="7" rx="1" />
      <rect x="13" y="13" width="7" height="7" rx="1" />
    </svg>
  )
}

function FeedIcon() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 12h4l3-7 4 14 3-7h4" />
    </svg>
  )
}

function MeIcon() {
  return (
    <svg
      aria-hidden="true"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-3.5 3.6-6 8-6s8 2.5 8 6" />
    </svg>
  )
}

const icons: Record<NavTab, ComponentType<SVGProps<SVGSVGElement>>> = {
  scan: ScanIcon,
  catalogue: CatalogueIcon,
  feed: FeedIcon,
  me: MeIcon,
}

function navClasses(active: boolean): string {
  return `h-full flex min-w-11 flex-col items-center justify-center gap-1 pb-1 text-xs leading-none ${
    active ? 'text-accent-text' : 'text-text-muted'
  }`
}

export default function BottomNav({ active, onNavigate }: Props) {
  const item = (tab: NavTab, className: string) => {
    const Icon = icons[tab]
    return (
      <button
        type="button"
        onClick={() => onNavigate(tab)}
        aria-label={en.nav[tab]}
        aria-current={active === tab ? 'page' : undefined}
        className={[navClasses(active === tab), className].filter(Boolean).join(' ')}
      >
        <Icon />
        <span>{en.nav[tab]}</span>
      </button>
    )
  }

  return (
    <nav
      aria-label={en.nav.catalogue}
      className="fixed bottom-0 left-0 right-0 z-40 border-t border-text/25 bg-card pb-[env(safe-area-inset-bottom)]"
    >
      <div className="mx-auto grid h-16 max-w-[480px] grid-cols-5 items-stretch">
        {item('catalogue', 'col-span-2')}
        <div className="flex items-center justify-center">
          <button
            type="button"
            onClick={() => onNavigate('scan')}
            aria-label={en.nav.scan}
            aria-current={active === 'scan' ? 'page' : undefined}
            className={[
              'flex h-14 w-14 -translate-y-3 items-center justify-center rounded-full bg-accent text-[#141C30] shadow-lg',
              active === 'scan' ? 'ring-2 ring-text/40' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            <ScanIcon />
          </button>
        </div>
        {item('feed', '')}
        {item('me', '')}
      </div>
    </nav>
  )
}
