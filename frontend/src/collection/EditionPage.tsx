import { useEffect, useState } from 'react'
import { getEdition, updateEditionName } from '../api/catalog'
import type { EditionDetail } from '../api/catalog'
import { photoUrl } from '../api/photos'
import { ApiError } from '../api/client'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import MergeDialog from '../catalog/MergeDialog'
import MergeHistory from '../catalog/MergeHistory'
import NameEditor from '../catalog/NameEditor'
import RevisionHistory from '../catalog/RevisionHistory'
import { DeleteEditionControl } from '../admin/AdminCatalogControls'
import { navigate } from '../app/router'
import PointsChip from '../points/PointsChip'
import { en } from '../i18n/en'
import { countryName } from '../lib/countries'
import { formatDate } from '../lib/formatDate'
import FindForm from './FindForm'

type Props = {
  editionId: string
  /** When true (e.g. `?addFind=1`), the add-find form is open on first render. */
  initialShowFindForm?: boolean
  /** When true, shows admin controls like soft-delete (E3-S5). */
  isAdmin?: boolean
}

/** Can outline SVG for placeholder when no title photo exists. */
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

/** Map error codes to friendly messages. */
function errorMessageFor(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404 && error.code === 'EDITION_NOT_FOUND') {
      return en.editionPage.errors.notFound
    }
    return error.message || en.editionPage.errors.loadFailed
  }
  return en.editionPage.errors.loadFailed
}

/**
 * Edition detail page (E1-S7): shows title photo or placeholder, discoverer,
 * owners, places visited, source badge, and "I have it" status with add button.
 */
export default function EditionPage({ editionId, initialShowFindForm, isAdmin }: Props) {
  const [edition, setEdition] = useState<EditionDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [showFindForm, setShowFindForm] = useState<boolean>(initialShowFindForm ?? false)
  const [showMergeDialog, setShowMergeDialog] = useState(false)

  useEffect(() => {
    let cancelled = false
    getEdition(editionId)
      .then((data) => {
        if (!cancelled) setEdition(data)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessageFor(err))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [editionId, reloadKey])

  const retry = () => {
    setLoading(true)
    setError(null)
    setReloadKey((k) => k + 1)
  }

  const handleFindCreated = () => {
    setShowFindForm(false)
    retry()
  }

  if (loading) {
    return <LoadingState message={en.editionPage.loading} />
  }

  if (error) {
    return <ErrorState message={error} onRetry={retry} />
  }

  if (!edition) {
    return null
  }

  const sourceLabel =
    edition.source === 'OURS' ? en.editionPage.sourceOurs : en.editionPage.sourceOff
  const ownerCount = edition.ownerCount ?? 0
  const places = edition.places ?? []
  const owners = edition.owners ?? []
  const myFind = edition.myFind

  return (
    <div className="flex flex-col gap-4">
      {/* Source badge */}
      <div
        role="status"
        className="inline-block self-start rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]"
      >
        {sourceLabel}
      </div>

      {/* Breadcrumb: brand · flavour */}
      <p className="m-0 text-sm text-text-muted">
        {edition.brandName} · {edition.flavourName}
      </p>

      {/* Edition name */}
      <h1 className="m-0 text-2xl font-bold">{edition.name}</h1>

      {/* Actions: edit name, merge */}
      <div className="flex flex-wrap gap-2">
        {/* Edit name (E3-S2) */}
        <NameEditor
          currentName={edition.name}
          inputId="edit-edition-name"
          onSave={async (name: string) => {
            await updateEditionName(edition.id, name)
          }}
          onSaved={retry}
        />

        {/* Merge edition (E3-S3): only for active editions. */}
        {!edition.mergedIntoId && (
          <Button variant="secondary" onClick={() => setShowMergeDialog(true)}>
            {en.merge.action}
          </Button>
        )}

        {/* Admin soft-delete (E3-S5) */}
        {isAdmin === true && (
          <DeleteEditionControl
            editionId={edition.id}
            editionName={edition.name}
            onDeleted={() => navigate('/catalog')}
          />
        )}
      </div>

      {/* Title photo or placeholder */}
      {edition.titlePhotoId ? (
        <img
          src={photoUrl(edition.titlePhotoId)}
          alt={edition.name}
          className="w-full rounded-lg"
        />
      ) : (
        <Card className="flex flex-col items-center justify-center gap-3 py-12 text-text-muted">
          <div role="img" aria-label={en.editionPage.placeholderAlt}>
            <CanOutline />
          </div>
          <p className="m-0 text-sm">{en.editionPage.notDiscoveredYet}</p>
        </Card>
      )}

      {/* Discoverer */}
      {edition.discovererName ? (
        <p className="m-0 text-text-muted">
          {en.editionPage.discovererLabel.replace('{name}', edition.discovererName)}
        </p>
      ) : (
        <p className="m-0 text-text-muted">{en.editionPage.notDiscoveredYet}</p>
      )}

      {/* Points chip (E4-S3) */}
      {edition.points && <PointsChip points={edition.points} />}

      {/* Owners */}
      {owners.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="m-0 text-base font-bold">{en.editionPage.ownersHeading}</h2>
          {ownerCount === 1 && (
            <p className="m-0 text-sm text-text-muted">{en.editionPage.ownerCountOne}</p>
          )}
          {ownerCount > 1 && (
            <p className="m-0 text-sm text-text-muted">
              {en.editionPage.ownerCountOther.replace('{count}', String(ownerCount))}
            </p>
          )}
          {ownerCount === 0 && (
            <p className="m-0 text-sm text-text-muted">{en.editionPage.ownerCountZero}</p>
          )}
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {owners.map((owner) => (
              <li key={owner.userId} className="flex items-center gap-2">
                <span>{owner.displayName}</span>
                {owner.isDiscoverer && (
                  <span className="rounded-full bg-accent px-2 py-0.5 text-xs font-bold text-[#141C30]">
                    {en.editionPage.discovererBadge}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* Places visited */}
      {places.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="m-0 text-base font-bold">{en.editionPage.placesHeading}</h2>
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {places.map((place, idx) => (
              <li key={`${place.userId}-${idx}`} className="text-sm">
                <span className="font-bold">{place.displayName}</span>
                {place.placeText && (
                  <>
                    {' '}
                    — <span>{place.placeText}</span>
                  </>
                )}
                {place.placeCountry && (
                  <span className="text-text-muted"> ({countryName(place.placeCountry)})</span>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}

      {/* I have it section */}
      {myFind ? (
        <Card className="flex flex-col gap-2">
          <h2 className="m-0 text-base font-bold">{en.editionPage.iHaveItHeading}</h2>
          <p className="m-0 text-sm">
            {en.editionPage.foundOnLabel.replace('{date}', formatDate(myFind.effectiveFoundAt))}
          </p>
          {(() => {
            const placeDisplay = [
              myFind.placeText,
              myFind.placeCountry ? `(${countryName(myFind.placeCountry)})` : null,
            ]
              .filter(Boolean)
              .join(' ')
            return placeDisplay ? (
              <p className="m-0 text-sm text-text-muted">
                {en.editionPage.placeLabel.replace('{place}', placeDisplay)}
              </p>
            ) : null
          })()}
          {myFind.discoveryBonus > 0 && (
            <div className="inline-block self-start rounded-full bg-accent px-2 py-1 text-xs font-bold text-[#141C30]">
              {en.editionPage.discoveryBonusBadge.replace(
                '{points}',
                String(myFind.discoveryBonus),
              )}
            </div>
          )}
          {myFind.isDiscoverer && (
            <p className="m-0 text-sm font-bold text-accent">{en.editionPage.youDiscoveredThis}</p>
          )}
        </Card>
      ) : (
        !showFindForm && (
          <Button onClick={() => setShowFindForm(true)}>{en.editionPage.addButtonText}</Button>
        )
      )}

      {/* Find form (inline below when shown) */}
      {showFindForm && !myFind && (
        <Card className="flex flex-col gap-4">
          <FindForm
            editionId={editionId}
            onCreated={handleFindCreated}
            onCancel={() => setShowFindForm(false)}
            editionName={edition.name}
          />
        </Card>
      )}

      {/* Revision history (E3-S2) */}
      <RevisionHistory entityType="EDITION" entityId={edition.id} refreshKey={reloadKey} />

      {/* Merge history with undo (E3-S4) */}
      <MergeHistory editionId={edition.id} refreshKey={reloadKey} onUndone={retry} />

      {/* Merge dialog (E3-S3) */}
      {showMergeDialog && (
        <MergeDialog
          edition={edition}
          onClose={() => setShowMergeDialog(false)}
          onMerged={(canonicalId: string) => {
            setShowMergeDialog(false)
            navigate(`/editions/${encodeURIComponent(canonicalId)}`)
          }}
        />
      )}
    </div>
  )
}
