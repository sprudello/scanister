import { en } from '../i18n/en'
import { photoUrl } from '../api/photos'
import type { EditionSummary, Source } from '../api/catalog'
import Button from '../components/ui/Button'
import PlaceholderCard from './PlaceholderCard'

type Props = {
  editions: EditionSummary[]
  onSelect?: (editionId: string) => void
  onYours?: (editionId: string) => void
  onAddNew?: () => void
  showAddNew?: boolean
  emptyMessage?: string
}

function sourceLabel(source: Source): string {
  return source === 'OURS' ? en.createEdition.sourceOurs : en.createEdition.sourceOff
}

/**
 * List of known editions for a flavour (E1-S6, existing-editions-first).
 * Editions with a title photo come first, then alphabetical by name.
 */
export default function EditionList({
  editions,
  onSelect,
  onYours,
  onAddNew,
  showAddNew,
  emptyMessage,
}: Props) {
  const sorted = [...editions].sort((a, b) => {
    // Photos first.
    const aPhoto = a.titlePhotoId ? 1 : 0
    const bPhoto = b.titlePhotoId ? 1 : 0
    if (aPhoto !== bPhoto) return bPhoto - aPhoto
    // Then alphabetical by name, tie-break id.
    const cmp = a.name.localeCompare(b.name)
    if (cmp !== 0) return cmp
    return a.id.localeCompare(b.id)
  })

  if (sorted.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <p className="m-0 text-text-muted">{emptyMessage ?? en.createEdition.noEditions}</p>
        {showAddNew && onAddNew && (
          <Button onClick={onAddNew} className="w-full">
            {en.createEdition.addNewButton}
          </Button>
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <ul className="m-0 flex list-none flex-col gap-3 p-0">
        {sorted.map((edition) => (
          <li key={edition.id}>
            <article className="flex flex-col gap-3 rounded-lg bg-card p-4">
              <button
                type="button"
                onClick={() => onSelect?.(edition.id)}
                aria-label={`${en.createEdition.openEdition} ${edition.name}`}
                className="flex min-h-11 cursor-pointer flex-col items-stretch gap-2 border-none bg-transparent p-0 text-left text-text"
              >
                {edition.titlePhotoId ? (
                  <img
                    src={photoUrl(edition.titlePhotoId, true)}
                    alt={edition.name}
                    loading="lazy"
                    className="h-32 w-full rounded-lg object-cover"
                  />
                ) : (
                  <PlaceholderCard name={edition.name} />
                )}
                <span className="flex flex-col gap-1">
                  {edition.titlePhotoId && <span className="font-bold">{edition.name}</span>}
                  {typeof edition.ownerCount === 'number' && (
                    <span className="text-sm text-text-muted">
                      {en.createEdition.ownedByCount.replace('{count}', String(edition.ownerCount))}
                    </span>
                  )}
                  <span className="inline-block self-start rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]">
                    {sourceLabel(edition.source)}
                  </span>
                </span>
              </button>
              {onYours && !edition.owned && (
                <Button
                  variant="secondary"
                  onClick={() => onYours(edition.id)}
                  aria-label={`${en.createEdition.yoursButton} ${edition.name}`}
                >
                  {en.createEdition.yoursButton}
                </Button>
              )}
            </article>
          </li>
        ))}
      </ul>

      {showAddNew && onAddNew && (
        <Button onClick={onAddNew} className="w-full">
          {en.createEdition.addNewButton}
        </Button>
      )}
    </div>
  )
}
