import type { ReactNode } from 'react'
import type { Achievement } from '../api/achievements'
import Card from '../components/ui/Card'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'

type Props = {
  achievement: Achievement
}

const TIER_LABELS: Record<string, string> = {
  BRONZE: en.achievements.tierBronze,
  SILVER: en.achievements.tierSilver,
  GOLD: en.achievements.tierGold,
}

const TIER_CLASSES: Record<string, string> = {
  BRONZE: 'text-bronze',
  SILVER: 'text-silver',
  GOLD: 'text-gold',
}

/** Simple line icons (24x24 viewBox, stroke currentColor). */
const ICON_PATHS: Record<string, ReactNode> = {
  can: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2" />
      <path d="M7 7h10M7 17h10M9 3v2M15 3v2" />
    </>
  ),
  flag: (
    <>
      <path d="M5 21V4" />
      <path d="M5 4h12l-3 4 3 4H5" />
    </>
  ),
  magnifier: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.5 15.5 21 21" />
    </>
  ),
  pencil: (
    <>
      <path d="M4 20l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L8 19l-4 1Z" />
      <path d="M14.5 6.5l3 3" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </>
  ),
  crown: (
    <>
      <path d="M3 8l4 4 5-6 5 6 4-4v9H3V8Z" />
      <path d="M3 20h18" />
    </>
  ),
  diamond: (
    <>
      <path d="M7 3h10l4 6-9 12L3 9l4-6Z" />
      <path d="M3 9h18M7 3l5 6 5-6M12 9v12" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M16.5 14.6c2.6.3 4.5 2.2 4.5 5.4" />
    </>
  ),
  podium: (
    <>
      <path d="M8 21v-7H4v7M12 21V9h4v12M20 21v-5h-4v5" />
      <path d="M3 21h18" />
    </>
  ),
  check: <path d="M4 12.5 9.5 18 20 6.5" />,
  star: <path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8L12 3Z" />,
  barcode: <path d="M4 5v14M8 5v14M11 5v14M14 5v14M17 5v14M20 5v14" />,
  pin: (
    <>
      <path d="M12 21s-7-6.2-7-11a7 7 0 0 1 14 0c0 4.8-7 11-7 11Z" />
      <circle cx="12" cy="10" r="2.5" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="5" width="18" height="16" rx="2" />
      <path d="M3 10h18M8 3v4M16 3v4" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l2-2.5h6L17 8h3a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13.5" r="3.5" />
    </>
  ),
  plane: <path d="M21 3 10 14M21 3l-7 18-4-7-7-4 18-7Z" />,
}

const LOCK_ICON: ReactNode = (
  <>
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" />
    <path d="M12 14.5v2.5" />
  </>
)

function AchievementIcon({
  achievement,
  lockedSecret,
}: {
  achievement: Achievement
  lockedSecret: boolean
}) {
  const visibleTier = lockedSecret ? null : achievement.tier
  const paths = lockedSecret ? LOCK_ICON : (ICON_PATHS[achievement.icon ?? ''] ?? ICON_PATHS.can)
  const tierClass = visibleTier ? TIER_CLASSES[visibleTier] : 'text-text-muted'
  return (
    <svg
      aria-hidden="true"
      width="28"
      height="28"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${lockedSecret ? 'text-text-muted' : tierClass}`}
    >
      {paths}
    </svg>
  )
}

/**
 * Achievement badge (E6-S2): Card-based, full width, not interactive.
 * Locked secret placeholders show only "???" and the lock icon; no
 * hidden fields (code, name, description, ruleType) are rendered.
 */
export default function AchievementBadge({ achievement }: Props) {
  const isLockedSecret = achievement.locked || (achievement.secret && !achievement.earned)
  const visibleTier = isLockedSecret ? null : achievement.tier
  const name = isLockedSecret ? en.achievements.lockedSecretName : (achievement.name ?? '')
  const description = isLockedSecret
    ? en.achievements.lockedSecretDescription
    : achievement.description
  const tierLabel = visibleTier ? TIER_LABELS[visibleTier] : null
  const tierClass = visibleTier ? TIER_CLASSES[visibleTier] : 'text-text-muted'

  return (
    <Card
      data-testid="achievement-badge"
      data-tier={visibleTier ?? ''}
      data-earned={achievement.earned ? 'true' : 'false'}
      data-locked={isLockedSecret ? 'true' : 'false'}
      className="flex w-full items-start gap-3"
    >
      <AchievementIcon achievement={achievement} lockedSecret={isLockedSecret} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          {visibleTier !== null && tierLabel !== null && (
            <span className={`text-xs font-bold uppercase ${tierClass}`}>{tierLabel}</span>
          )}
          {achievement.secret && (
            <span className="rounded-full bg-text/10 px-2 py-0.5 text-xs font-bold">
              {en.achievements.secretLabel}
            </span>
          )}
          {achievement.earned ? (
            <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
              {en.achievements.earnedLabel}
            </span>
          ) : (
            <span className="rounded-full bg-text/10 px-2 py-0.5 text-xs font-bold">
              {en.achievements.lockedLabel}
            </span>
          )}
        </div>
        <p className="m-0 break-words text-base font-bold">{name}</p>
        {description && <p className="m-0 break-words text-sm text-text-muted">{description}</p>}
        {achievement.earned && achievement.earnedAt && (
          <p className="m-0 text-sm text-text-muted">
            {en.achievements.earnedOn.replace('{date}', formatDate(achievement.earnedAt))}
          </p>
        )}
        {!achievement.earned && !isLockedSecret && achievement.progress != null && (
          <p className="m-0 text-sm text-text-muted">
            {en.achievements.progressLabel
              .replace('{current}', String(achievement.progress.current))
              .replace('{target}', String(achievement.progress.target))}
          </p>
        )}
      </div>
    </Card>
  )
}
