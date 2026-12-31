import { useEffect, useState } from 'react'
import { getFlavour, getEdition, mergeEditions } from '../api/catalog'
import type { EditionDetail, EditionSummary } from '../api/catalog'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { en } from '../i18n/en'
import { notifyCatalogueMutation } from '../offline/SyncManager'
import { editionDisplayName, editionTypeOf } from './editionDisplay'

type Props = {
  edition: EditionDetail
  onClose: () => void
  onMerged: (canonicalEditionId: string) => void
}

type CandidatesResult = {
  key: string
  candidates?: EditionSummary[]
  error?: string
}

type TargetResult = {
  key: string
  detail?: EditionDetail
  error?: string
}

/**
 * Merge dialog for merging one edition into another (E3-S3).
 * Shows a list of candidate editions from the same flavour, lets the user
 * select a target, previews what will move (collectors, photos, EANs, discoverer),
 * and confirms the merge. Mobile-first with ≥44px tap targets.
 */
export default function MergeDialog({ edition, onClose, onMerged }: Props) {
  const [reloadCandidatesKey, setReloadCandidatesKey] = useState(0)
  const [candidatesResult, setCandidatesResult] = useState<CandidatesResult | null>(null)

  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null)
  // Bumped to re-run the target detail fetch (e.g. after a failed load + retry).
  const [reloadTargetKey, setReloadTargetKey] = useState(0)
  const [targetResult, setTargetResult] = useState<TargetResult | null>(null)

  const [merging, setMerging] = useState(false)
  const [mergeError, setMergeError] = useState<string | null>(null)

  const candidatesKey = `${edition.flavourId}:${edition.id}:${reloadCandidatesKey}`
  const candidatesLoading = candidatesResult === null || candidatesResult.key !== candidatesKey
  const currentCandidates = candidatesLoading ? null : candidatesResult
  const candidatesError = currentCandidates?.error ?? null
  const candidates = currentCandidates?.candidates ?? null

  // Fetch candidate editions from the same flavour.
  useEffect(() => {
    let cancelled = false
    getFlavour(edition.flavourId)
      .then((data) => {
        if (!cancelled) {
          // Exclude the current edition from candidates.
          const others = data.editions.filter((e) => e.id !== edition.id)
          // The backend rejects merging a Standard source into a non-Standard
          // target (400 VALIDATION_ERROR), so only offer Standard targets when
          // the source is Standard; Special sources may merge into any target.
          const filtered =
            editionTypeOf(edition) === 'STANDARD'
              ? others.filter((candidate) => editionTypeOf(candidate) === 'STANDARD')
              : others
          setCandidatesResult({ key: candidatesKey, candidates: filtered })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCandidatesResult({ key: candidatesKey, error: en.merge.loadCandidatesFailed })
        }
      })
    return () => {
      cancelled = true
    }
  }, [edition.flavourId, edition.id, reloadCandidatesKey, candidatesKey])

  const retryCandidates = () => {
    setReloadCandidatesKey((k) => k + 1)
  }

  const targetKey = selectedTargetId ? `${selectedTargetId}:${reloadTargetKey}` : null
  const targetLoading =
    selectedTargetId !== null && (targetResult === null || targetResult.key !== targetKey)
  const targetDetail =
    targetResult && targetResult.key === targetKey ? (targetResult.detail ?? null) : null
  const targetError =
    targetResult && targetResult.key === targetKey ? (targetResult.error ?? null) : null

  // Fetch target detail when a candidate is selected or the retry key changes.
  useEffect(() => {
    if (!selectedTargetId || !targetKey) return
    let cancelled = false
    getEdition(selectedTargetId)
      .then((data) => {
        if (!cancelled) {
          setTargetResult({ key: targetKey, detail: data })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setTargetResult({ key: targetKey, error: en.merge.targetDetailFailed })
        }
      })
    return () => {
      cancelled = true
    }
  }, [selectedTargetId, reloadTargetKey, targetKey])

  const handleSelectTarget = (targetId: string) => {
    if (targetId === selectedTargetId && targetError) {
      // Same target clicked after an error: retry the fetch.
      setReloadTargetKey((k) => k + 1)
    } else {
      setSelectedTargetId(targetId)
    }
    setMergeError(null)
  }

  const retryTarget = () => {
    setReloadTargetKey((k) => k + 1)
  }

  const handleConfirm = async () => {
    if (!selectedTargetId) return
    setMerging(true)
    setMergeError(null)
    try {
      const result = await mergeEditions(edition.id, selectedTargetId)
      notifyCatalogueMutation()
      onMerged(result.canonicalEditionId || selectedTargetId)
    } catch (err: unknown) {
      const message = err instanceof Error && err.message ? err.message : en.merge.mergeFailed
      setMergeError(message)
    } finally {
      setMerging(false)
    }
  }

  // Close the dialog on Escape unless a merge is in flight.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !merging) {
        onClose()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [merging, onClose])

  // Compute discoverer preview text.
  const computeDiscovererPreview = (): string | null => {
    if (!targetDetail) return null

    const srcHas = !!edition.discovererName
    const tgtHas = !!targetDetail.discovererName

    if (!srcHas && !tgtHas) {
      return en.merge.discovererNone
    }

    if (srcHas && !tgtHas) {
      // Only source has discoverer; it moves to target.
      return en.merge.discovererBecomes.replace('{name}', edition.discovererName!)
    }

    if (!srcHas && tgtHas) {
      // Only target has discoverer; stays on target.
      return en.merge.discovererStays.replace('{name}', targetDetail.discovererName!)
    }

    // Both have discoverers; compare effective timestamps.
    const srcTime = edition.discovererEffectiveFoundAt
      ? new Date(edition.discovererEffectiveFoundAt).getTime()
      : null
    const tgtTime = targetDetail.discovererEffectiveFoundAt
      ? new Date(targetDetail.discovererEffectiveFoundAt).getTime()
      : null

    // If both missing or equal, prefer target (or source if no target time).
    let winner: 'source' | 'target'
    if (srcTime === null && tgtTime === null) {
      winner = 'target'
    } else if (srcTime === null) {
      winner = 'target'
    } else if (tgtTime === null) {
      winner = 'source'
    } else if (srcTime < tgtTime) {
      winner = 'source'
    } else {
      winner = 'target'
    }

    const srcName = edition.discovererName!
    const tgtName = targetDetail.discovererName!

    if (srcName === tgtName) {
      return en.merge.discovererStays.replace('{name}', srcName)
    }

    if (winner === 'source') {
      return en.merge.discovererChanges.replace('{from}', tgtName).replace('{to}', srcName)
    } else {
      return en.merge.discovererChanges.replace('{from}', srcName).replace('{to}', tgtName)
    }
  }

  const discovererPreview = computeDiscovererPreview()

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="merge-dialog-title"
        className="flex max-h-dvh w-full max-w-lg flex-col gap-3 overflow-y-auto rounded-t-lg bg-canvas p-4 pb-[calc(16px+env(safe-area-inset-bottom))] text-text sm:rounded-lg"
      >
        <div className="flex items-start justify-between gap-2">
          <h2 id="merge-dialog-title" className="m-0 text-xl font-bold">
            {en.merge.dialogTitle}
          </h2>
          <button
            type="button"
            aria-label={en.merge.close}
            onClick={onClose}
            disabled={merging}
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg text-text-muted transition-colors hover:bg-card disabled:cursor-not-allowed disabled:opacity-50"
          >
            <span aria-hidden="true" className="text-xl leading-none">
              ×
            </span>
          </button>
        </div>

        <p className="m-0 text-sm text-text-muted">{en.merge.intro}</p>

        {/* Candidate list */}
        <div className="flex flex-col gap-3">
          <h3 className="m-0 text-base font-bold">{en.merge.chooseTargetHint}</h3>

          {candidatesLoading && <LoadingState message={en.merge.loadingCandidates} />}

          {!candidatesLoading && candidatesError && (
            <ErrorState message={candidatesError} onRetry={retryCandidates} />
          )}

          {!candidatesLoading && !candidatesError && candidates && candidates.length === 0 && (
            <p className="m-0 text-sm text-text-muted">{en.merge.noCandidates}</p>
          )}

          {!candidatesLoading && !candidatesError && candidates && candidates.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {candidates.map((candidate) => (
                <li key={candidate.id}>
                  <button
                    type="button"
                    onClick={() => handleSelectTarget(candidate.id)}
                    disabled={merging}
                    className={[
                      'flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg p-4 text-left transition-colors',
                      selectedTargetId === candidate.id
                        ? 'bg-accent/20 border border-accent'
                        : 'bg-card hover:bg-card/80',
                    ].join(' ')}
                  >
                    <span className="font-bold">
                      {editionDisplayName(candidate, edition.flavourName)}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Target detail preview */}
        {selectedTargetId && targetLoading && (
          <LoadingState message={en.merge.targetDetailLoading} />
        )}

        {selectedTargetId && !targetLoading && targetError && (
          <ErrorState message={targetError} onRetry={retryTarget} />
        )}

        {selectedTargetId && !targetLoading && !targetError && targetDetail && (
          <Card className="flex flex-col gap-2">
            <h3 className="m-0 text-base font-bold">{en.merge.previewHeading}</h3>
            {/* Target edition display name (E11-S3): Standard targets show the
                flavour name, Special targets their own name. */}
            <p className="m-0 font-bold">
              {editionDisplayName(targetDetail, targetDetail.flavourName)}
            </p>
            <p className="m-0 text-sm">
              {en.merge.previewCollectors.replace('{count}', String(edition.ownerCount ?? 0))}
            </p>
            <p className="m-0 text-sm">
              {en.merge.previewPhotos.replace('{count}', String(edition.photoCount ?? 0))}
            </p>
            {(edition.eans ?? []).length === 0 ? (
              <p className="m-0 text-sm">{en.merge.previewEansNone}</p>
            ) : (
              <p className="m-0 text-sm">
                {en.merge.previewEans
                  .replace('{count}', String((edition.eans ?? []).length))
                  .replace('{codes}', (edition.eans ?? []).join(', '))}
              </p>
            )}

            {discovererPreview && (
              <>
                <h4 className="m-0 text-sm font-bold">{en.merge.discovererHeading}</h4>
                <p className="m-0 text-sm text-text-muted">{discovererPreview}</p>
              </>
            )}
          </Card>
        )}

        {/* Merge error */}
        {mergeError && (
          <p role="alert" className="m-0 text-sm text-danger">
            {mergeError}
          </p>
        )}

        {/* Actions */}
        <div className="flex flex-col gap-2">
          <Button
            onClick={handleConfirm}
            disabled={!selectedTargetId || merging || targetLoading || !targetDetail}
            loading={merging}
          >
            {merging ? en.merge.merging : en.merge.confirm}
          </Button>
          <Button variant="ghost" onClick={onClose} disabled={merging}>
            {en.merge.cancel}
          </Button>
        </div>
      </div>
    </div>
  )
}
