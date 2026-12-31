/**
 * Pending scans screen (E2-S5): lists scans saved offline that are not yet in
 * the catalogue, and lets the user resolve them against the synced catalogue
 * or Open Food Facts, add details, or delete them.
 */

import { useState, useEffect } from 'react'
import type { FormEvent } from 'react'
import {
  listPendingScans,
  resolvePendingScan,
  updatePendingScanDraft,
  deletePendingScan,
  consumePendingScanDraft,
} from '../offline/PendingScans'
import type { PendingScan, PendingResolution, PendingScanDraft } from '../offline/PendingScans'
import { navigate } from './router'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { formatDate } from '../lib/formatDate'
import { editionDisplayName } from '../catalog/editionDisplay'
import CountryPicker from '../components/CountryPicker'
import { getLastUsedCountry } from '../lib/countries'
import { en } from '../i18n/en'
import type { EanLookup, EanTarget } from '../api/catalog'

type Props = {
  onBack?: () => void
  syncNow?: () => Promise<void>
}

/** A resolution shown for one scan (one at a time). */
type ResolvedScan = {
  scan: PendingScan
  resolution: PendingResolution
}

/** True when the draft has a non-blank brand AND flavour name. */
function hasCompleteDraft(scan: PendingScan): boolean {
  const brandName = scan.draft?.brandName?.trim() ?? ''
  const flavourName = scan.draft?.flavourName?.trim() ?? ''
  return brandName.length > 0 && flavourName.length > 0
}

/** Join the non-empty draft fields with the i18n separator. */
function draftSummary(scan: PendingScan): string | null {
  const parts = [scan.draft?.brandName, scan.draft?.flavourName, scan.draft?.editionName]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(en.pendingScans.draftSeparator) : null
}

/** Back button shown in all states (standalone iOS PWA has no browser back). */
function BackHeader({ onBack }: { onBack?: () => void }) {
  if (!onBack) return null
  return (
    <Button variant="ghost" onClick={onBack} aria-label={en.pendingScans.back}>
      ← {en.pendingScans.back}
    </Button>
  )
}

/** Inline draft edit form for one pending scan. */
function DraftForm({
  scan,
  busy,
  onSave,
  onCancel,
}: {
  scan: PendingScan
  busy: boolean
  onSave: (values: PendingScanDraft) => void
  onCancel: () => void
}) {
  const [brandName, setBrandName] = useState(scan.draft?.brandName ?? '')
  const [flavourName, setFlavourName] = useState(scan.draft?.flavourName ?? '')
  const [editionName, setEditionName] = useState(scan.draft?.editionName ?? '')
  const [placeText, setPlaceText] = useState(scan.draft?.find?.placeText ?? '')
  // A genuinely new draft (no saved draft at all) preselects the last country
  // used; an existing draft keeps its own value ('' when none was saved), so a
  // missing or corrupt stored value is never silently replaced by last-used.
  const existingCountry = scan.draft?.find?.placeCountry
  const initialCountry = typeof existingCountry === 'string' ? existingCountry : ''
  const [placeCountry, setPlaceCountry] = useState(
    scan.draft ? initialCountry : getLastUsedCountry(),
  )

  function handleSubmit(event: FormEvent) {
    event.preventDefault()

    // Build find object from existing find plus trimmed inputs
    const find: Record<string, string> = { ...scan.draft?.find }

    const trimmedPlaceText = placeText.trim()
    const trimmedPlaceCountry = placeCountry.trim()

    if (trimmedPlaceText.length > 0) {
      find.placeText = trimmedPlaceText
    } else {
      delete find.placeText
    }

    if (trimmedPlaceCountry.length > 0) {
      find.placeCountry = trimmedPlaceCountry
    } else {
      delete find.placeCountry
    }

    // Omit find if object has no keys
    const finalFind = Object.keys(find).length > 0 ? (find as PendingScanDraft['find']) : undefined

    onSave({
      brandName: brandName.trim() || undefined,
      flavourName: flavourName.trim() || undefined,
      editionName: editionName.trim() || undefined,
      find: finalFind,
    })
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="flex flex-col gap-2"
      aria-label={en.pendingScans.editDetails}
    >
      <label className="flex flex-col gap-1 text-sm">
        {en.pendingScans.draftBrand}
        <input
          type="text"
          value={brandName}
          maxLength={120}
          onChange={(event) => setBrandName(event.target.value)}
          className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 text-text text-base"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {en.pendingScans.draftFlavour}
        <input
          type="text"
          value={flavourName}
          maxLength={120}
          onChange={(event) => setFlavourName(event.target.value)}
          className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 text-text text-base"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {en.pendingScans.draftEdition}
        <input
          type="text"
          value={editionName}
          maxLength={120}
          onChange={(event) => setEditionName(event.target.value)}
          className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 text-text text-base"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        {en.pendingScans.draftPlace}
        <input
          type="text"
          value={placeText}
          maxLength={200}
          onChange={(event) => setPlaceText(event.target.value)}
          className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 text-text text-base"
        />
      </label>
      <CountryPicker
        id="pending-scan-country"
        label={en.pendingScans.draftCountry}
        value={placeCountry}
        onChange={setPlaceCountry}
      />
      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy} loading={busy}>
          {en.pendingScans.saveDetails}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          {en.pendingScans.cancel}
        </Button>
      </div>
    </form>
  )
}

/**
 * Synthesize candidate targets from the legacy single-target fields of an
 * {@link EanLookup} (used only when `targets` is missing or empty, e.g. old
 * fixtures / legacy responses). A present edition summary and a present
 * flavour summary each become a target; an id-only legacy field becomes a
 * target only when no summary of that kind is present, preserving the old
 * edition-over-flavour precedence for id-only responses.
 */
function legacyTargets(ean: EanLookup): EanTarget[] {
  const targets: EanTarget[] = []
  if (ean.edition) {
    targets.push({
      flavourId: ean.edition.flavourId ?? ean.flavourId ?? null,
      editionId: ean.edition.id ?? ean.editionId ?? null,
      source: ean.source,
      createdBy: ean.createdBy,
      createdAt: ean.createdAt,
      flavour: null,
      edition: ean.edition,
    })
  } else if (ean.editionId) {
    targets.push({
      flavourId: ean.flavourId ?? null,
      editionId: ean.editionId,
      source: ean.source,
      createdBy: ean.createdBy,
      createdAt: ean.createdAt,
      flavour: null,
      edition: null,
    })
  }
  if (ean.flavour) {
    targets.push({
      flavourId: ean.flavour.id ?? ean.flavourId ?? null,
      editionId: null,
      source: ean.source,
      createdBy: ean.createdBy,
      createdAt: ean.createdAt,
      flavour: ean.flavour,
      edition: null,
    })
  } else if (ean.flavourId && !ean.edition && !ean.editionId) {
    targets.push({
      flavourId: ean.flavourId,
      editionId: null,
      source: ean.source,
      createdBy: ean.createdBy,
      createdAt: ean.createdAt,
      flavour: null,
      edition: null,
    })
  }
  return targets
}

/** Drop only exact duplicate targets, keeping the first occurrence and order. */
function dedupeTargets(targets: EanTarget[]): EanTarget[] {
  const seen = new Set<string>()
  return targets.filter((target) => {
    const key = JSON.stringify([
      target.editionId,
      target.flavourId,
      target.edition?.id ?? null,
      target.edition?.name ?? null,
      target.flavour?.id ?? null,
      target.flavour?.name ?? null,
    ])
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** Candidate panel for one resolved scan (shown below the list, one at a time). */
function ResolvedPanel({
  resolved,
  busy,
  creating,
  onOpenEdition,
  onOpenFlavour,
  onCreateEdition,
  onEnterManually,
  onCreateFromDraft,
}: {
  resolved: ResolvedScan
  busy: boolean
  /** True only while "Create from my details" itself is running. */
  creating: boolean
  onOpenEdition: (scan: PendingScan, editionId: string) => void
  onOpenFlavour: (scan: PendingScan, flavourId: string) => void
  onCreateEdition: (scan: PendingScan) => void
  onEnterManually: (scan: PendingScan) => void
  onCreateFromDraft: (scan: PendingScan) => void
}) {
  const { scan, resolution } = resolved

  const localTargets =
    resolution.status === 'local'
      ? dedupeTargets(
          Array.isArray(resolution.ean.targets) && resolution.ean.targets.length > 0
            ? resolution.ean.targets
            : legacyTargets(resolution.ean),
        )
      : []

  return (
    <Card className="flex flex-col gap-2" aria-label={en.pendingScans.candidateHeading}>
      <p className="font-bold">{en.pendingScans.candidateHeading}</p>

      {resolution.status === 'local' &&
        localTargets.map((target, index) => {
          const editionId = target.editionId ?? target.edition?.id ?? null
          const flavourId = target.flavourId ?? target.flavour?.id ?? null
          // An edition target wins over a flavour target when both are set
          // (an edition target also carries its parent flavourId).
          const isEdition = Boolean(editionId || target.edition)

          if (isEdition) {
            if (!editionId) return null
            return (
              <div key={`edition-${editionId}-${index}`} className="flex flex-col gap-2">
                <p>
                  {target.edition
                    ? editionDisplayName(target.edition, target.edition.flavourName)
                    : editionId}
                </p>
                {target.edition && (target.edition.brandName || target.edition.flavourName) && (
                  <p className="text-sm text-text-muted">
                    {[target.edition.brandName, target.edition.flavourName]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                )}
                <Button
                  variant="primary"
                  onClick={() => onOpenEdition(scan, editionId)}
                  disabled={busy}
                >
                  {en.pendingScans.openEdition}
                </Button>
              </div>
            )
          }

          if (!flavourId) return null
          return (
            <div key={`flavour-${flavourId}-${index}`} className="flex flex-col gap-2">
              <p>{target.flavour ? target.flavour.name : flavourId}</p>
              {target.flavour?.brandName && (
                <p className="text-sm text-text-muted">{target.flavour.brandName}</p>
              )}
              <div className="flex flex-col gap-2">
                <Button
                  variant="primary"
                  onClick={() => onOpenFlavour(scan, flavourId)}
                  disabled={busy}
                >
                  {en.pendingScans.openFlavour}
                </Button>
                <Button variant="secondary" onClick={() => onCreateEdition(scan)} disabled={busy}>
                  {en.pendingScans.createEdition}
                </Button>
              </div>
            </div>
          )
        })}

      {resolution.status === 'off' && (
        <>
          <p>{resolution.product.name}</p>
          {resolution.product.brands.length > 0 && (
            <p className="text-sm text-text-muted">{resolution.product.brands.join(', ')}</p>
          )}
          {resolution.product.quantity && (
            <p className="text-sm text-text-muted">{resolution.product.quantity}</p>
          )}
          {resolution.cached && (
            <p className="text-sm text-text-muted">{en.pendingScans.fromCache}</p>
          )}
          <Button variant="primary" onClick={() => onCreateEdition(scan)} disabled={busy}>
            {en.pendingScans.createEdition}
          </Button>
        </>
      )}

      {resolution.status === 'not-found' && (
        <>
          <p className="text-text-muted">{en.pendingScans.stillNotFound}</p>
          <Button variant="secondary" onClick={() => onEnterManually(scan)} disabled={busy}>
            {en.pendingScans.enterManually}
          </Button>
        </>
      )}

      {resolution.status === 'offline' && (
        <p className="text-text-muted">{en.pendingScans.offline}</p>
      )}

      {resolution.status === 'rate-limited' && (
        <p className="text-text-muted">
          {en.pendingScans.rateLimited.replace(
            '{seconds}',
            String(Math.ceil(resolution.retryAfterMs / 1000)),
          )}
        </p>
      )}

      {resolution.status === 'error' && (
        <p className="text-text-muted">{en.pendingScans.resolveFailed}</p>
      )}

      {/* Draft fallback: non-local resolution with complete saved details. */}
      {resolution.status !== 'local' && hasCompleteDraft(scan) && (
        <>
          <div className="flex flex-col gap-1 border-t border-text/15 pt-2">
            <p className="text-sm font-bold">{en.pendingScans.draftHeading}</p>
            <p className="text-sm text-text-muted">{draftSummary(scan)}</p>
          </div>
          <Button variant="secondary" onClick={() => onCreateFromDraft(scan)} disabled={busy}>
            {creating ? en.pendingScans.creating : en.pendingScans.createFromDraft}
          </Button>
        </>
      )}
    </Card>
  )
}

export default function PendingScansScreen({ onBack, syncNow }: Props) {
  const [scans, setScans] = useState<PendingScan[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // True only while "Create from my details" is running; keeps the draft
  // button label stable during unrelated busy actions (Resolve/Save/Delete).
  const [creatingDraft, setCreatingDraft] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const [confirmingDeleteEan, setConfirmingDeleteEan] = useState<string | null>(null)
  const [editingEan, setEditingEan] = useState<string | null>(null)
  const [resolved, setResolved] = useState<ResolvedScan | null>(null)

  /** Load pending scans via promise callbacks (no synchronous setState in effect). */
  useEffect(() => {
    let cancelled = false
    listPendingScans()
      .then((list) => {
        if (!cancelled) setScans(list)
      })
      .catch(() => {
        if (!cancelled) setError(en.pendingScans.loadFailed)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadKey])

  /** Reload the list after a delete/save action (called from event handlers). */
  async function reload() {
    try {
      const list = await listPendingScans()
      setScans(list)
    } catch {
      setError(en.pendingScans.loadFailed)
    }
  }

  /** Resolve one scan against sync + catalogue + Open Food Facts. */
  async function handleResolve(scan: PendingScan) {
    try {
      setBusy(true)
      setActionError(null)
      const resolution = await resolvePendingScan(scan.ean, { sync: syncNow })
      setResolved({ scan, resolution })
    } catch (err: unknown) {
      setActionError(en.pendingScans.resolveFailed)
      console.error('Failed to resolve pending scan:', err)
    } finally {
      setBusy(false)
    }
  }

  /** Save the inline draft form for one scan. */
  async function handleSaveDraft(scan: PendingScan, values: PendingScanDraft) {
    try {
      setBusy(true)
      setActionError(null)
      const updated = await updatePendingScanDraft(scan.ean, values)

      // Update resolved state when the same EAN is being edited
      if (updated !== null) {
        setResolved((current) =>
          current?.scan.ean === scan.ean ? { ...current, scan: updated } : current,
        )
      } else {
        // Clear resolved if record was deleted
        setResolved((current) => (current?.scan.ean === scan.ean ? null : current))
      }

      setEditingEan(null)
      await reload()
    } catch (err: unknown) {
      setActionError(en.pendingScans.saveDraftFailed)
      console.error('Failed to save pending scan draft:', err)
    } finally {
      setBusy(false)
    }
  }

  /** Delete one pending scan after confirmation. */
  async function handleDelete(scan: PendingScan) {
    try {
      setBusy(true)
      setActionError(null)
      await deletePendingScan(scan.ean)
      setResolved((current) => (current?.scan.ean === scan.ean ? null : current))
      await reload()
    } catch (err: unknown) {
      setActionError(en.pendingScans.deleteFailed)
      console.error('Failed to delete pending scan:', err)
    } finally {
      setBusy(false)
      setConfirmingDeleteEan(null)
    }
  }

  /** Delete the pending scan, then navigate (used by candidate actions). */
  async function handleHandledNavigate(scan: PendingScan, path: string) {
    try {
      setBusy(true)
      setActionError(null)
      await deletePendingScan(scan.ean)
      setResolved(null)
      navigate(path)
    } catch (err: unknown) {
      // Deletion failure must NOT block navigation and must not show an error blocking navigation
      console.error('Failed to open resolved pending scan:', err)
      setResolved(null)
      navigate(path)
    } finally {
      setBusy(false)
    }
  }

  /** Build the /create URL for an OFF resolution, with encoded query params. */
  function offCreatePath(scan: PendingScan): string {
    const product = resolved?.resolution.status === 'off' ? resolved.resolution.product : null
    const search = new URLSearchParams()
    search.set('ean', scan.ean)
    if (product) {
      if (product.name) search.set('name', product.name)
      if (product.brands.length > 0) search.set('brands', product.brands.join(','))
      search.set('source', 'OPEN_FOOD_FACTS')
    }
    return `/create?${search.toString()}`
  }

  /** Queue the saved draft details into the outbox and go to /outbox. */
  async function handleCreateFromDraft(scan: PendingScan) {
    try {
      setBusy(true)
      setCreatingDraft(true)
      setActionError(null)
      await consumePendingScanDraft(scan)
      navigate('/outbox')
    } catch (err: unknown) {
      setActionError(en.pendingScans.createFailed)
      console.error('Failed to queue pending scan draft:', err)
    } finally {
      setBusy(false)
      setCreatingDraft(false)
    }
  }

  if (loading) {
    return (
      <div className="flex flex-col gap-4">
        <BackHeader onBack={onBack} />
        <LoadingState message={en.pendingScans.loading} />
      </div>
    )
  }

  if (error) {
    return (
      <div className="flex flex-col gap-4">
        <BackHeader onBack={onBack} />
        <ErrorState
          message={error}
          onRetry={() => {
            setLoading(true)
            setError(null)
            setReloadKey((k) => k + 1)
          }}
        />
      </div>
    )
  }

  if (scans.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <BackHeader onBack={onBack} />
        <p className="text-text-muted">{en.pendingScans.empty}</p>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <BackHeader onBack={onBack} />

      <h2 className="m-0 text-xl font-bold">{en.pendingScans.title}</h2>

      {actionError && (
        <div role="alert" className="rounded-lg border border-red-400/40 p-3">
          <p className="text-sm text-danger">{actionError}</p>
        </div>
      )}

      <div className="flex flex-col gap-3">
        {scans.map((scan) => (
          <Card key={scan.ean} className="flex flex-col gap-2">
            <p className="font-bold">{scan.ean}</p>

            {(() => {
              const formatted = formatDate(scan.scannedAt)
              if (!formatted) return null
              return (
                <p className="text-sm text-text-muted">
                  {en.pendingScans.scannedOn.replace('{date}', formatted)}
                </p>
              )
            })()}

            {draftSummary(scan) && <p className="text-sm text-text-muted">{draftSummary(scan)}</p>}

            {editingEan === scan.ean ? (
              <DraftForm
                scan={scan}
                busy={busy}
                onSave={(values) => void handleSaveDraft(scan, values)}
                onCancel={() => setEditingEan(null)}
              />
            ) : (
              <>
                <Button
                  variant="primary"
                  onClick={() => void handleResolve(scan)}
                  disabled={busy}
                  loading={busy}
                >
                  {en.pendingScans.resolve}
                </Button>

                <Button variant="secondary" onClick={() => setEditingEan(scan.ean)} disabled={busy}>
                  {en.pendingScans.editDetails}
                </Button>

                {!busy && confirmingDeleteEan !== scan.ean && (
                  <Button
                    variant="ghost"
                    onClick={() => setConfirmingDeleteEan(scan.ean)}
                    aria-label={`${en.pendingScans.delete} ${scan.ean}`}
                  >
                    {en.pendingScans.delete}
                  </Button>
                )}

                {confirmingDeleteEan === scan.ean && (
                  <>
                    <p className="text-sm text-text-muted">{en.pendingScans.deleteConfirm}</p>
                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => void handleDelete(scan)}
                        disabled={busy}
                        loading={busy}
                      >
                        {en.pendingScans.confirmDelete}
                      </Button>
                      <Button
                        variant="ghost"
                        onClick={() => setConfirmingDeleteEan(null)}
                        disabled={busy}
                      >
                        {en.pendingScans.cancelDelete}
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}
          </Card>
        ))}
      </div>

      {resolved && (
        <ResolvedPanel
          resolved={resolved}
          busy={busy}
          creating={creatingDraft}
          onOpenEdition={(scan, editionId) =>
            void handleHandledNavigate(scan, `/editions/${encodeURIComponent(editionId)}?addFind=1`)
          }
          onOpenFlavour={(scan, flavourId) =>
            void handleHandledNavigate(scan, `/catalog/flavours/${encodeURIComponent(flavourId)}`)
          }
          onCreateEdition={(scan) =>
            navigate(
              resolved?.resolution.status === 'off'
                ? offCreatePath(scan)
                : `/create?ean=${encodeURIComponent(scan.ean)}`,
            )
          }
          onEnterManually={(scan) => navigate(`/create?ean=${encodeURIComponent(scan.ean)}`)}
          onCreateFromDraft={(scan) => void handleCreateFromDraft(scan)}
        />
      )}
    </div>
  )
}
