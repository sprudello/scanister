import { useState } from 'react'
import type { CollectionItem } from '../api/collection'
import { photoUrl } from '../api/photos'
import { en } from '../i18n/en'
import { countryName } from '../lib/countries'
import { formatDate } from '../lib/formatDate'
import { navigate } from '../app/router'
import { editionDisplayName } from '../catalog/editionDisplay'

/** Can outline SVG for placeholder when no photo or image load fails. */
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
 * Reusable collection card (E5-S4): photo/placeholder, brand · flavour,
 * display name, found date, place, and discoverer/pending badges.
 * Tap navigates to the edition page; deleted editions render as a
 * non-tappable card. `pending` marks items still waiting to sync.
 */
export default function CollectionItemCard({
  item,
}: {
  item: CollectionItem & { pending?: boolean }
}) {
  const [imageFailed, setImageFailed] = useState(false)

  const displayName = editionDisplayName(
    {
      name: item.editionName,
      editionType: item.editionType,
      flavourName: item.flavourName,
    },
    item.flavourName,
  )

  if (item.deleted) {
    return (
      <div
        data-testid={`collection-item-${item.editionId}`}
        className="flex flex-col gap-2 rounded-lg bg-card p-3"
      >
        <div className="flex aspect-square items-center justify-center rounded-lg bg-canvas text-text-muted">
          <CanOutline />
        </div>
        <p className="m-0 text-sm font-bold">{displayName}</p>
        <p className="m-0 text-xs text-text-muted">{en.collection.editionRemoved}</p>
      </div>
    )
  }

  const photoId = item.titlePhotoId ?? item.photoId
  const hasImage = photoId !== null && !imageFailed

  return (
    <button
      type="button"
      data-testid={`collection-item-${item.editionId}`}
      onClick={() => navigate(`/editions/${encodeURIComponent(item.editionId)}`)}
      aria-label={en.collection.openEdition(displayName)}
      className="flex min-h-11 w-full flex-col gap-2 rounded-lg bg-card p-3 text-left hover:bg-card/80"
    >
      {hasImage ? (
        <img
          src={photoUrl(photoId, true)}
          alt={displayName}
          loading="lazy"
          onError={() => setImageFailed(true)}
          className="aspect-square w-full rounded-lg object-cover"
        />
      ) : (
        <div className="flex aspect-square items-center justify-center rounded-lg bg-canvas text-text-muted">
          <CanOutline />
        </div>
      )}
      <div className="flex flex-col gap-1">
        <p className="m-0 text-xs text-text-muted">
          {item.brandName} · {item.flavourName}
        </p>
        <p className="m-0 text-sm font-bold">{displayName}</p>
        <p className="m-0 text-xs text-text-muted">{formatDate(item.effectiveFoundAt)}</p>
        {(item.placeText || item.placeCountry) && (
          <p className="m-0 text-xs text-text-muted">
            {item.placeText && item.placeCountry
              ? `${item.placeText} (${countryName(item.placeCountry)})`
              : item.placeText
                ? item.placeText
                : countryName(item.placeCountry)}
          </p>
        )}
        {item.isDiscoverer && (
          <div className="inline-block self-start rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
            {en.collection.discoverer}
          </div>
        )}
        {item.pending === true && (
          <div className="inline-block self-start rounded-full border border-text/25 px-2 py-0.5 text-xs text-text-muted">
            {en.pending.itemWaiting}
          </div>
        )}
      </div>
    </button>
  )
}
