/**
 * Known-barcode choice screen (E11-S5): shown after a local/server catalogue
 * hit. Derives distinct linked flavours from lookup.targets, loads editions for
 * each flavour (online + pending-local merge), and lets the user choose which
 * edition they have — or create a different one, or report a wrong product.
 *
 * Never auto-navigates on mount. All copy comes from en.knownBarcode.*.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { EanLookup, EanTarget, FlavourDetail } from '../api/catalog'
import { getFlavour } from '../api/catalog'
import { photoUrl } from '../api/photos'
import { navigate } from '../app/router'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import PlaceholderCard from '../catalog/PlaceholderCard'
import { buildCreateNewEditionUrl } from '../catalog/createEditionLinks'
import { editionDisplayName } from '../catalog/editionDisplay'
import FindForm from '../collection/FindForm'
import ExtraPhotoForm from '../collection/ExtraPhotoForm'
import WrongProductFlow from './WrongProductFlow'
import { en } from '../i18n/en'
import { isNetworkError } from '../lib/errors'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isLocalCatalogueSynced, readLocalFlavour } from '../offline/localCatalog'
import type { LocalEditionSummary } from '../offline/localCatalog'
import { CATALOGUE_UPDATED_EVENT } from '../offline/SyncManager'
import { OUTBOX_CHANGED_EVENT } from '../offline/Outbox'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Props = {
  code: string
  lookup: EanLookup
  onScanAnother: () => void
  /** Re-run the parent's lookup (e.g. after a wrong-product reassignment). */
  onReload?: (updated?: EanLookup) => void | Promise<void>
}

/** A flavour group derived from the lookup targets. */
type FlavourGroup = {
  flavourId: string
  brandName: string
  flavourName: string
}

/** An edition entry with its resolved display name. */
type EditionEntry = LocalEditionSummary & {
  displayName: string
}

/** Loading state for one flavour group. */
type GroupState =
  | { status: 'loading' }
  | { status: 'ready'; editions: EditionEntry[] }
  | { status: 'error'; message: string }
  | { status: 'offlineNotSaved' }

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Derive distinct flavour groups from the lookup targets.
 * Uses only `targets` (never legacy top-level fields). Deduplicates by
 * flavourId and sorts deterministically by brandName then flavourName then id.
 */
function deriveFlavourGroups(targets: EanTarget[]): FlavourGroup[] {
  const seen = new Map<string, FlavourGroup>()

  for (const target of targets) {
    // Prefer the explicit flavourId; fall back to edition.flavourId.
    const flavourId = target.flavourId ?? target.edition?.flavourId ?? null
    if (!flavourId) continue

    // Derive brand/flavour names from the nested summaries.
    let brandName = ''
    let flavourName = ''

    if (target.flavour) {
      brandName = target.flavour.brandName
      flavourName = target.flavour.name
    } else if (target.edition) {
      brandName = target.edition.brandName
      flavourName = target.edition.flavourName
    }

    if (!seen.has(flavourId)) {
      seen.set(flavourId, { flavourId, brandName, flavourName })
    }
  }

  return Array.from(seen.values()).sort((a, b) => {
    const brandCmp = a.brandName.localeCompare(b.brandName)
    if (brandCmp !== 0) return brandCmp
    const flavourCmp = a.flavourName.localeCompare(b.flavourName)
    if (flavourCmp !== 0) return flavourCmp
    return a.flavourId.localeCompare(b.flavourId)
  })
}

/**
 * Sort editions within a group: unowned first, owned last; then by display name
 * (case-insensitive), then by id for determinism.
 */
function sortEditions(editions: EditionEntry[]): EditionEntry[] {
  return [...editions].sort((a, b) => {
    // Unowned (false/undefined) before owned (true).
    const aOwned = a.owned ? 1 : 0
    const bOwned = b.owned ? 1 : 0
    if (aOwned !== bOwned) return aOwned - bOwned
    // Case-insensitive display name, then id.
    const nameCmp = a.displayName.toLowerCase().localeCompare(b.displayName.toLowerCase())
    if (nameCmp !== 0) return nameCmp
    return a.id.localeCompare(b.id)
  })
}

/**
 * Merge server editions with pending local-only overlays (FlavourPage pattern).
 * Only rows explicitly marked `pending` and absent from the server list are
 * added; a cached row the server no longer returns was deleted/merged and must
 * not reappear as a ghost.
 *
 * For server editions that also exist locally, overlay only the pending
 * local state (`owned` / `pending`); server fields remain authoritative for
 * names, photos, and everything else. Inputs are never mutated.
 */
function mergeEditions(
  serverEdits: FlavourDetail['editions'],
  localEdits: LocalEditionSummary[] | null,
): LocalEditionSummary[] {
  if (localEdits === null) return serverEdits
  const localById = new Map(localEdits.map((e) => [e.id, e]))
  const apiIds = new Set(serverEdits.map((e) => e.id))
  const overlaid = serverEdits.map((server) => {
    const local = localById.get(server.id)
    if (!local) return server
    return {
      ...server,
      owned: local.owned === true ? true : server.owned,
      pending: local.pending === true,
    }
  })
  const pending = localEdits.filter((e) => e.pending === true && !apiIds.has(e.id))
  return [...overlaid, ...pending]
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function KnownBarcodeScreen({ code, lookup, onScanAnother, onReload }: Props) {
  const online = useOnlineStatus()

  // Derived flavour groups (stable across renders as long as lookup doesn't change).
  const flavourGroups = useMemo(() => deriveFlavourGroups(lookup.targets), [lookup.targets])

  // Per-group loading state keyed by flavourId.
  const [groupStates, setGroupStates] = useState<Record<string, GroupState>>({})
  // Reload key: bump to re-fetch all groups (on events, retry, after find).
  const [reloadKey, setReloadKey] = useState(0)

  // Inline panel state.
  const [findFormEditionId, setFindFormEditionId] = useState<string | null>(null)
  const [ownedPanelEditionId, setOwnedPanelEditionId] = useState<string | null>(null)
  const [showWrongProduct, setShowWrongProduct] = useState(false)
  // Confirmation notice shown after a find is created or queued (the inline
  // FindForm unmounts immediately, so the confirmation lives here instead).
  const [findNotice, setFindNotice] = useState<'added' | 'queued' | null>(null)

  // Monotonic epoch guard: only the latest load run may write state, so a
  // stale in-flight load cannot overwrite a newer one.
  const loadEpochRef = useRef(0)

  /** Load editions for one flavour group. */
  const loadGroup = useCallback(
    async (group: FlavourGroup, isCurrent: () => boolean): Promise<void> => {
      setGroupStates((prev) => ({ ...prev, [group.flavourId]: { status: 'loading' } }))

      if (!online || group.flavourId.startsWith('local-')) {
        // Offline or local-only flavour: read local catalogue only.
        let local: Awaited<ReturnType<typeof readLocalFlavour>> = null
        try {
          local = await readLocalFlavour(group.flavourId)
        } catch {
          // Broken store: treat as no data.
        }
        if (!isCurrent()) return

        if (local !== null) {
          const entries = sortEditions(
            local.editions.map((e) => ({
              ...e,
              displayName: editionDisplayName(e, group.flavourName),
            })),
          )
          setGroupStates((prev) => ({
            ...prev,
            [group.flavourId]: { status: 'ready', editions: entries },
          }))
        } else {
          // Local flavour missing: check if catalogue was ever synced.
          const synced = await isLocalCatalogueSynced().catch(() => false)
          if (!isCurrent()) return
          if (synced) {
            setGroupStates((prev) => ({
              ...prev,
              [group.flavourId]: { status: 'error', message: en.knownBarcode.editionsLoadFailed },
            }))
          } else {
            setGroupStates((prev) => ({
              ...prev,
              [group.flavourId]: { status: 'offlineNotSaved' },
            }))
          }
        }
        return
      }

      // Online: try the API, merge pending local overlays.
      try {
        const data = await getFlavour(group.flavourId)
        if (!isCurrent()) return

        let local: Awaited<ReturnType<typeof readLocalFlavour>> = null
        try {
          local = await readLocalFlavour(group.flavourId)
        } catch {
          // Broken store: proceed without overlay.
        }
        if (!isCurrent()) return

        const merged = mergeEditions(data.editions, local?.editions ?? null)
        const entries = sortEditions(
          merged.map((e) => ({
            ...e,
            displayName: editionDisplayName(e, group.flavourName),
          })),
        )
        setGroupStates((prev) => ({
          ...prev,
          [group.flavourId]: { status: 'ready', editions: entries },
        }))
      } catch (err: unknown) {
        if (!isCurrent()) return

        if (!isNetworkError(err)) {
          // Non-network API error: show error with retry.
          setGroupStates((prev) => ({
            ...prev,
            [group.flavourId]: { status: 'error', message: en.knownBarcode.editionsLoadFailed },
          }))
          return
        }

        // Network error while online: fall back to local catalogue.
        let local: Awaited<ReturnType<typeof readLocalFlavour>> = null
        try {
          local = await readLocalFlavour(group.flavourId)
        } catch {
          // Broken store: treat as no data.
        }
        if (!isCurrent()) return

        if (local !== null) {
          const entries = sortEditions(
            local.editions.map((e) => ({
              ...e,
              displayName: editionDisplayName(e, group.flavourName),
            })),
          )
          setGroupStates((prev) => ({
            ...prev,
            [group.flavourId]: { status: 'ready', editions: entries },
          }))
        } else {
          const synced = await isLocalCatalogueSynced().catch(() => false)
          if (!isCurrent()) return
          if (synced) {
            setGroupStates((prev) => ({
              ...prev,
              [group.flavourId]: { status: 'error', message: en.knownBarcode.editionsLoadFailed },
            }))
          } else {
            setGroupStates((prev) => ({
              ...prev,
              [group.flavourId]: { status: 'offlineNotSaved' },
            }))
          }
        }
      }
    },
    [online],
  )

  // Load all groups on mount and when reloadKey or online changes.
  useEffect(() => {
    const epoch = ++loadEpochRef.current
    const isCurrent = () => loadEpochRef.current === epoch

    for (const group of flavourGroups) {
      void loadGroup(group, isCurrent)
    }

    return () => {
      loadEpochRef.current += 1
    }
  }, [flavourGroups, online, reloadKey, loadGroup])

  // Silent refresh on catalogue/outbox changes.
  useEffect(() => {
    const handleUpdated = () => setReloadKey((k) => k + 1)
    window.addEventListener(CATALOGUE_UPDATED_EVENT, handleUpdated)
    window.addEventListener(OUTBOX_CHANGED_EVENT, handleUpdated)
    return () => {
      window.removeEventListener(CATALOGUE_UPDATED_EVENT, handleUpdated)
      window.removeEventListener(OUTBOX_CHANGED_EVENT, handleUpdated)
    }
  }, [])

  /** Retry all groups. */
  const retry = useCallback(() => {
    setReloadKey((k) => k + 1)
  }, [])

  /** Called after a find is created: close the form, show notice, refresh. */
  const handleFindCreated = useCallback(() => {
    setFindFormEditionId(null)
    setFindNotice('added')
    retry()
  }, [retry])

  /** Called after a find is queued offline: close the form, show notice, refresh. */
  const handleFindQueued = useCallback(() => {
    setFindFormEditionId(null)
    setFindNotice('queued')
    retry()
  }, [retry])

  /** Called after ExtraPhotoForm adds a photo: refresh and return to tiles. */
  const handlePhotoAdded = useCallback(() => {
    setOwnedPanelEditionId(null)
    setFindNotice(null)
    retry()
  }, [retry])

  /** Called after WrongProductFlow completes: re-run the parent lookup. */
  const handleWrongProductDone = useCallback(
    (updated?: EanLookup) => {
      setShowWrongProduct(false)
      setFindNotice(null)
      if (onReload) void onReload(updated)
    },
    [onReload],
  )

  // ---------------------------------------------------------------------------
  // Render helpers
  // ---------------------------------------------------------------------------

  /** Render the inline FindForm for an edition. */
  function renderFindForm(editionId: string, editionName: string) {
    return (
      <Card className="flex flex-col gap-4">
        <FindForm
          editionId={editionId}
          onCreated={handleFindCreated}
          onCancel={() => setFindFormEditionId(null)}
          editionName={editionName}
          onQueued={handleFindQueued}
        />
      </Card>
    )
  }

  /** Render the owned panel for an edition. */
  function renderOwnedPanel(editionId: string) {
    return (
      <Card className="flex flex-col gap-3">
        <p className="m-0 text-lg font-bold">{en.knownBarcode.alreadyOwnTitle}</p>
        <p className="m-0 text-sm text-text-muted">{en.knownBarcode.alreadyOwnBody}</p>
        <Button onClick={() => setOwnedPanelEditionId(`photo:${editionId}`)}>
          {en.knownBarcode.addAnotherPhotoButton}
        </Button>
        <Button
          variant="secondary"
          onClick={() => navigate(`/editions/${encodeURIComponent(editionId)}`)}
        >
          {en.knownBarcode.openEditionButton}
        </Button>
        <Button variant="ghost" onClick={() => setOwnedPanelEditionId(null)}>
          {en.knownBarcode.back}
        </Button>
      </Card>
    )
  }

  /** Render the ExtraPhotoForm for an edition. */
  function renderExtraPhotoForm(editionId: string, displayName: string) {
    return (
      <Card className="flex flex-col gap-4">
        <ExtraPhotoForm
          editionId={editionId}
          editionName={displayName}
          onAdded={handlePhotoAdded}
          onCancel={() => setOwnedPanelEditionId(null)}
        />
      </Card>
    )
  }

  /** Render one edition tile. */
  function renderEditionTile(edition: EditionEntry) {
    const isOwned = Boolean(edition.owned)
    const isPending = Boolean(edition.pending)
    const accessibleName = isOwned
      ? en.knownBarcode.ownedChoiceLabel.replace('{name}', edition.displayName)
      : en.knownBarcode.chooseEditionLabel.replace('{name}', edition.displayName)

    return (
      <li key={edition.id}>
        <button
          type="button"
          aria-label={accessibleName}
          onClick={() => {
            setFindNotice(null)
            if (isOwned) {
              setOwnedPanelEditionId(edition.id)
              setFindFormEditionId(null)
            } else {
              setFindFormEditionId(edition.id)
              setOwnedPanelEditionId(null)
            }
          }}
          className="flex min-h-11 w-full cursor-pointer flex-col items-stretch gap-2 rounded-lg border-none bg-card p-4 text-left text-text"
        >
          {edition.titlePhotoId ? (
            <img
              src={photoUrl(edition.titlePhotoId, true)}
              alt=""
              loading="lazy"
              className="h-32 w-full rounded-lg object-cover"
            />
          ) : (
            <PlaceholderCard name={edition.displayName} />
          )}
          <span className="flex flex-col gap-1">
            {edition.titlePhotoId && <span className="font-bold">{edition.displayName}</span>}
            {isOwned && (
              <span className="inline-block self-start rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]">
                {en.knownBarcode.ownedBadge}
              </span>
            )}
            {isPending && (
              <span className="inline-block self-start rounded-full border border-text/25 px-3 py-1 text-sm text-text-muted">
                {en.knownBarcode.pendingBadge}
              </span>
            )}
          </span>
        </button>
      </li>
    )
  }

  /** Render one flavour group section. */
  function renderGroup(group: FlavourGroup) {
    const state = groupStates[group.flavourId] ?? { status: 'loading' as const }

    return (
      <section key={group.flavourId} className="flex flex-col gap-3">
        {/* Brand · flavour heading */}
        <h2 className="m-0 text-base font-bold text-text-muted">
          {group.brandName} · {group.flavourName}
        </h2>

        {state.status === 'loading' && <LoadingState message={en.knownBarcode.loadingEditions} />}

        {state.status === 'error' && <ErrorState message={state.message} onRetry={retry} />}

        {state.status === 'offlineNotSaved' && (
          <div role="status" className="flex flex-col items-start gap-3 py-4">
            <p>{en.knownBarcode.offlineEditionsNotSaved}</p>
            <Button variant="secondary" onClick={retry}>
              {en.common.retry}
            </Button>
          </div>
        )}

        {state.status === 'ready' && (
          <>
            {state.editions.length === 0 ? (
              <p className="m-0 text-text-muted">{en.knownBarcode.emptyEditions}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {state.editions.map((edition) => {
                  // Show inline FindForm when this edition's form is open.
                  if (findFormEditionId === edition.id) {
                    return (
                      <li key={edition.id}>{renderFindForm(edition.id, edition.displayName)}</li>
                    )
                  }
                  // Show owned panel or ExtraPhotoForm when this edition is selected.
                  if (ownedPanelEditionId === edition.id) {
                    return <li key={edition.id}>{renderOwnedPanel(edition.id)}</li>
                  }
                  if (ownedPanelEditionId === `photo:${edition.id}`) {
                    return (
                      <li key={edition.id}>
                        {renderExtraPhotoForm(edition.id, edition.displayName)}
                      </li>
                    )
                  }
                  return renderEditionTile(edition)
                })}
              </ul>
            )}
          </>
        )}
      </section>
    )
  }

  // ---------------------------------------------------------------------------
  // Main render
  // ---------------------------------------------------------------------------

  return (
    <div className="flex flex-col gap-4 p-4">
      {/* Heading */}
      <h1 className="m-0 text-xl font-bold">{en.knownBarcode.title}</h1>

      {/* Wrong product flow (full-screen overlay within the scan panel) */}
      {showWrongProduct && (
        <WrongProductFlow
          code={code}
          targets={lookup.targets}
          onCancel={() => setShowWrongProduct(false)}
          onDone={handleWrongProductDone}
        />
      )}

      {/* Flavour groups */}
      {!showWrongProduct && (
        <>
          {findNotice !== null && (
            <p
              role="status"
              className="m-0 rounded-lg border border-accent/40 bg-card px-4 py-3 text-sm text-text"
            >
              {findNotice === 'added'
                ? en.knownBarcode.findAdded
                : en.knownBarcode.findSavedOffline}
            </p>
          )}

          {flavourGroups.map((group) => renderGroup(group))}

          {/* Different-edition buttons: one per flavour group */}
          {flavourGroups.length > 0 && (
            <div className="flex flex-col gap-2">
              {flavourGroups.map((group) => (
                <Button
                  key={group.flavourId}
                  aria-label={
                    flavourGroups.length > 1
                      ? `${en.knownBarcode.differentEditionButton} — ${group.brandName} ${group.flavourName}`
                      : en.knownBarcode.differentEditionButton
                  }
                  onClick={() =>
                    navigate(
                      buildCreateNewEditionUrl({
                        flavourId: group.flavourId,
                        brandName: group.brandName,
                        flavourName: group.flavourName,
                        ean: code,
                        returnTo: '/scan',
                      }),
                    )
                  }
                >
                  {en.knownBarcode.differentEditionButton}
                </Button>
              ))}
            </div>
          )}

          {/* Secondary actions */}
          <div className="flex flex-col gap-2">
            <Button variant="secondary" onClick={() => setShowWrongProduct(true)}>
              {en.knownBarcode.wrongProductButton}
            </Button>
            <Button variant="ghost" onClick={onScanAnother}>
              {en.scanScreen.scanAnother}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
