import { useState } from 'react'
import { photoUrl } from '../api/photos'
import { en } from '../i18n/en'

export interface SimilarNamesWarningItem {
  id: string
  name: string
  subtitle?: string
  showPhoto?: boolean
  titlePhotoId?: string | null
  strong: boolean
  exact: boolean
}

type Props = {
  heading: string
  explanation: string
  items: SimilarNamesWarningItem[]
  exactBlockedMessage?: string
  className?: string
}

/**
 * Thumbnail for a similar-name item. Shows the preview photo when available and
 * falls back to a placeholder span when there is no photo or the image fails to
 * load (e.g. offline).
 */
function SimilarItemThumbnail({ item }: { item: SimilarNamesWarningItem }) {
  const [failed, setFailed] = useState(false)

  if (!item.showPhoto) return null

  if (item.titlePhotoId && !failed) {
    return (
      <img
        data-testid={`similar-photo-${item.id}`}
        src={photoUrl(item.titlePhotoId, true)}
        alt=""
        aria-hidden="true"
        loading="lazy"
        onError={() => setFailed(true)}
        className="h-12 w-12 shrink-0 rounded object-cover"
      />
    )
  }

  return (
    <span
      data-testid={`similar-placeholder-${item.id}`}
      aria-hidden="true"
      className="flex h-12 w-12 shrink-0 items-center justify-center rounded bg-canvas text-[10px] leading-tight text-text-muted"
    >
      {en.createEdition.notDiscoveredYet}
    </span>
  )
}

/**
 * Presentational non-blocking warning card for similar names (E3-S1). Shows a
 * list of catalogue entries whose names are similar to user input. Purely advisory;
 * no buttons or links. Mobile-friendly with gold accent styling.
 */
export default function SimilarNamesWarning({
  heading,
  explanation,
  items,
  exactBlockedMessage,
  className,
}: Props) {
  if (items.length === 0) return null

  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="similar-names-warning"
      className={['rounded-lg border border-accent/30 bg-card p-3 text-text', className]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="flex flex-col gap-2">
        <h3 className="font-bold text-accent-text">{heading}</h3>
        <p className="text-sm text-text-muted">{explanation}</p>

        {exactBlockedMessage && <p className="text-sm text-accent-text">{exactBlockedMessage}</p>}

        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {items.map((item) => (
            <li
              key={item.id}
              data-testid={`similar-item-${item.id}`}
              className="flex items-center gap-3"
            >
              <SimilarItemThumbnail item={item} />

              <div className="flex flex-col">
                <span className="font-bold">{item.name}</span>
                {item.subtitle && (
                  <span className="block text-xs text-text-muted">{item.subtitle}</span>
                )}
                <div className="mt-1 flex gap-2">
                  {item.exact && (
                    <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
                      {en.similarity.exactBadge}
                    </span>
                  )}
                  {item.strong && !item.exact && (
                    <span className="rounded-full border border-accent-text/50 px-2 py-0.5 text-xs font-bold text-accent-text">
                      {en.similarity.strongBadge}
                    </span>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
