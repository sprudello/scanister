import type { FeedEvent } from '../api/feed'
import Card from '../components/ui/Card'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'
import { navigate } from '../app/router'

type Props = {
  event: FeedEvent
}

/** Initials from the first letters of up to two whitespace-separated words. */
function actorInitials(name: string): string {
  const words = name.split(/\s+/).filter((word) => word.length > 0)
  if (words.length === 0) return '?'
  return words
    .slice(0, 2)
    .map((word) => Array.from(word)[0].toUpperCase())
    .join('')
}

// Maps (not plain objects) so server-provided keys such as '__proto__',
// 'constructor' or 'toString' cannot resolve Object.prototype members.
const ACTION_TEXT = new Map<FeedEvent['type'], string>([
  ['DISCOVERY', en.feed.actionDiscovery],
  ['FIND', en.feed.actionFind],
  ['ACHIEVEMENT', en.feed.actionAchievement],
  ['FIRST_PLACE_TAKEOVER', en.feed.actionTakeover],
])

const TIER_CLASSES = new Map<string, string>([
  ['BRONZE', 'text-bronze'],
  ['SILVER', 'text-silver'],
  ['GOLD', 'text-gold'],
])

const TIER_LABELS = new Map<string, string>([
  ['BRONZE', en.achievements.tierBronze],
  ['SILVER', en.achievements.tierSilver],
  ['GOLD', en.achievements.tierGold],
])

function SparkleIcon() {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0 text-accent-text"
    >
      <path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6-5.4-3-5.4 3 1.1-6L3.2 9.4l6.1-.8L12 3Z" />
    </svg>
  )
}

function AchievementBadge({ event }: { event: FeedEvent }) {
  const meta: Record<string, unknown> = event.meta ?? {}
  const name = typeof meta.name === 'string' && meta.name.trim() !== '' ? meta.name : null
  const tier = typeof meta.tier === 'string' ? meta.tier : null
  const masked = meta.secret === true || name === null
  const tierClass = !masked && tier ? TIER_CLASSES.get(tier) : undefined
  const tierLabel = !masked && tier ? TIER_LABELS.get(tier) : undefined

  return (
    <span className="flex items-center gap-2" data-testid="feed-achievement-badge">
      <SparkleIcon />
      {tierLabel && tierClass && (
        <span className={`text-xs font-bold uppercase ${tierClass}`}>{tierLabel}</span>
      )}
      <span className="text-sm font-bold">{masked ? en.feed.achievementFallback : name}</span>
    </span>
  )
}

/**
 * One feed event card (E7-S2). Actor and edition are separate ≥44px buttons
 * (never nested); a former member and a deleted edition render as plain text.
 */
export default function FeedCard({ event }: Props) {
  const formattedDate = formatDate(event.createdAt)
  const showEdition = event.editionId !== null
  const editionName = event.editionName ?? en.feed.editionFallback

  return (
    <Card data-testid="feed-card" data-event-type={event.type} className="flex flex-col gap-2">
      <div className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent/20 text-sm font-bold text-accent-text"
        >
          {actorInitials(event.actorName)}
        </span>
        <div className="flex min-w-0 flex-1 flex-col">
          {event.actorUserId !== null ? (
            <button
              type="button"
              onClick={() => navigate(`/members/${encodeURIComponent(event.actorUserId!)}`)}
              className="flex min-h-11 items-center text-left font-bold text-inherit"
            >
              <span className="sr-only">{en.feed.viewMemberLabel(event.actorName)}</span>
              <span className="break-words">{event.actorName}</span>
            </button>
          ) : (
            <span className="flex min-h-11 items-center font-bold">{event.actorName}</span>
          )}
          {formattedDate !== '' && <span className="text-xs text-text-muted">{formattedDate}</span>}
        </div>
      </div>

      <p className="m-0 text-sm">{ACTION_TEXT.get(event.type) ?? ''}</p>

      {showEdition &&
        (event.editionAvailable ? (
          <button
            type="button"
            onClick={() => navigate(`/editions/${encodeURIComponent(event.editionId!)}`)}
            className="flex min-h-11 items-center text-left font-bold text-accent-text"
          >
            <span className="sr-only">{en.feed.viewEditionLabel(editionName)}</span>
            <span className="break-words">{editionName}</span>
          </button>
        ) : (
          <span className="flex min-h-11 flex-col justify-center text-sm text-text-muted">
            {event.editionName !== null && (
              <span className="break-words font-bold">{event.editionName}</span>
            )}
            <span>{en.feed.deletedEdition}</span>
          </span>
        ))}

      {event.type === 'ACHIEVEMENT' && <AchievementBadge event={event} />}
    </Card>
  )
}
