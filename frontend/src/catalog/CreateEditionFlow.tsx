import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { ApiError } from '../api/client'

/**
 * Monotonic request guard for stale-async race conditions. Holds a mutable
 * counter in closure state (via useState) so it never triggers the
 * react-hooks/refs lint rule that fires on refs accessed inside handlers
 * called from JSX callbacks.
 */
function createRequestGuard() {
  let current = 0
  return {
    next: () => ++current,
    isCurrent: (id: number) => id === current,
    invalidate: () => {
      current += 1
    },
  }
}

import {
  createBrand,
  createEan,
  createEdition,
  createFlavour,
  getBrand,
  getFlavour,
  listBrands,
} from '../api/catalog'
import type {
  BrandDetail,
  BrandWithCounts,
  EditionSummary,
  EditionType,
  FlavourDetail,
  Source,
} from '../api/catalog'
import CapturePhoto from '../photos/CapturePhoto'
import type { CompressedPhoto } from '../photos/compressImage'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import CountryPicker from '../components/CountryPicker'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import OffContributionDialog from '../off/OffContributionDialog'
import { submitSyncMutation } from '../api/sync'
import { getLastUsedCountry } from '../lib/countries'
import { isSafeReturnTo } from './createEditionLinks'
import {
  blobToBase64,
  enqueueOutboxMutation,
  resolveLocalId,
  createClientMutationId,
} from '../offline/Outbox'
import { notifyCatalogueMutation } from '../offline/SyncManager'
import { deletePendingScan } from '../offline/PendingScans'
import { readLocalBrands, readLocalBrand, readLocalFlavour } from '../offline/localCatalog'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { en } from '../i18n/en'
import { normalizeName } from '../lib/normalizeName'
import EditionList from './EditionList'
import SimilarNamesWarning from './SimilarNamesWarning'
import { editionDisplayName, editionTypeOf } from './editionDisplay'
import {
  detectSimilarBrands,
  detectSimilarFlavours,
  detectSimilarEditions,
  hasExactLocalDuplicate,
} from './SimilarityDetector'
import type { DetectedBrand, DetectedFlavour, DetectedEdition } from './SimilarityDetector'

/** Debounce for local similar-name detection while typing (no network calls). */
const SIMILARITY_DEBOUNCE_MS = 200

type Props = {
  ean?: string
  prefilledName?: string
  prefilledBrand?: string
  source?: Source
  /** Direct targeted mode (E11-S5): skip brand/flavour steps for this flavour. */
  prefilledFlavourId?: string
  /** Read-only header context for direct mode (brand name from the link). */
  prefilledBrandName?: string
  /** Read-only header context for direct mode (flavour name from the link). */
  prefilledFlavourName?: string
  /** Direct mode: auto-open the new-edition form once the flavour resolves. */
  openNewEdition?: boolean
  /** Safe relative path Back returns to; falls back to /scan when unsafe. */
  returnTo?: string
}

/** Selected brand: either an existing catalogue entry or a newly created one. */
type BrandSelection =
  { kind: 'existing'; id: string; name: string } | { kind: 'new'; id: string; name: string }

type Step = 'brand' | 'flavour' | 'edition'

/** Barcode question shown when a scanned EAN meets a flavour with Standard(s). */
type BarcodePrompt = {
  flavourId: string
  flavourName: string
  standards: EditionSummary[]
}

/** Map errors to friendly messages, falling back to a story-specific message. */
function errorMessageFor(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) {
    return error.message
  }
  return fallback
}

/** True when the flavour detail already contains a Standard edition (E11-S3). */
/** Nested find photo id from a sync mutation result (`result.find.photoId`). */
function nestedFindPhotoId(result: Record<string, unknown>): string | null {
  const find = result.find
  if (find && typeof find === 'object' && 'photoId' in find) {
    const photoId = (find as { photoId?: unknown }).photoId
    return typeof photoId === 'string' && photoId !== '' ? photoId : null
  }
  return null
}

/** One-shot marker so EditionPage can offer the OFF opt-in after navigation. */
function markOffOffer(editionId: string, photoId: string | null) {
  try {
    sessionStorage.setItem(`scanister:off-offer:${editionId}`, photoId ?? '')
  } catch {
    // Storage unavailable: the offer simply does not follow navigation.
  }
}

function hasStandardIn(detail: FlavourDetail): boolean {
  return detail.editions.some((e) => editionTypeOf(e) === 'STANDARD')
}

/**
 * Create-edition flow (E1-S6), route /create. Existing editions first:
 * brand -> flavour -> edition steps; an existing flavour shows its known
 * editions before offering the new-edition form. Creating an edition never
 * creates a find (stub without owning); the user adds a find on the edition
 * page later. E11-S3 adds Standard/Special edition types and the barcode
 * question for scanned EANs meeting flavours that already have a Standard.
 * E11-S5 adds direct targeted mode: with `prefilledFlavourId` the brand and
 * flavour steps are skipped, the barcode question never runs, and
 * `openNewEdition` auto-opens the new-edition form once the flavour resolves.
 */
export default function CreateEditionFlow({
  ean,
  prefilledName,
  prefilledBrand,
  source,
  prefilledFlavourId,
  prefilledBrandName,
  prefilledFlavourName,
  openNewEdition,
  returnTo,
}: Props) {
  const effectiveSource: Source = source ?? 'OURS'
  const online = useOnlineStatus()

  // Direct targeted mode (E11-S5): the flavour is known from the link; the
  // brand/flavour steps are skipped and the barcode question never runs.
  const directMode = prefilledFlavourId !== undefined && prefilledFlavourId !== ''
  /** Safe returnTo for Back; unsafe/missing values fall back to /scan. */
  const safeReturnTo = isSafeReturnTo(returnTo) ? returnTo : '/scan'

  const [step, setStep] = useState<Step>(directMode ? 'edition' : 'brand')
  const [notice, setNotice] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  // Brand step state. Direct mode (E11-S5) never fetches the brand list, so it
  // starts without a spinner (the wizard flow starts with one).
  const [brands, setBrands] = useState<BrandWithCounts[] | null>(null)
  const [brandsLoading, setBrandsLoading] = useState(!directMode)
  const [brandsError, setBrandsError] = useState<string | null>(null)
  const [reloadBrandsKey, setReloadBrandsKey] = useState(0)
  const [brandNameInput, setBrandNameInput] = useState((prefilledBrand ?? '').slice(0, 120))
  const [creatingBrand, setCreatingBrand] = useState(false)
  const [brandFormError, setBrandFormError] = useState<string | null>(null)

  // Flavour step state.
  const [brandSelection, setBrandSelection] = useState<BrandSelection | null>(null)
  const [brandDetail, setBrandDetail] = useState<BrandDetail | null>(null)
  const [flavoursLoading, setFlavoursLoading] = useState(false)
  const [flavoursError, setFlavoursError] = useState<string | null>(null)
  const [flavourNameInput, setFlavourNameInput] = useState((prefilledName ?? '').slice(0, 120))
  const [creatingFlavour, setCreatingFlavour] = useState(false)
  const [flavourFormError, setFlavourFormError] = useState<string | null>(null)

  // Edition step state. In direct mode the target flavour comes from the link;
  // the header names fall back to the prefilled display values.
  const [targetFlavourId, setTargetFlavourId] = useState<string | null>(
    directMode ? prefilledFlavourId : null,
  )
  const [targetBrandName, setTargetBrandName] = useState<string | null>(
    directMode ? (prefilledBrandName ?? null) : null,
  )
  const [targetFlavourName, setTargetFlavourName] = useState<string | null>(
    directMode ? (prefilledFlavourName ?? null) : null,
  )
  const [flavourDetail, setFlavourDetail] = useState<FlavourDetail | null>(null)
  // Direct mode starts in the loading state so the first render already shows
  // the loader (loadDirectFlavour sets it again when it runs).
  const [editionsLoading, setEditionsLoading] = useState(directMode)
  const [editionsError, setEditionsError] = useState<string | null>(null)
  const [showNewEditionForm, setShowNewEditionForm] = useState(false)
  const [editionTypeInput, setEditionTypeInput] = useState<EditionType>('SPECIAL')
  const [editionNameInput, setEditionNameInput] = useState('')
  const [photo, setPhoto] = useState<CompressedPhoto | null>(null)
  const [placeText, setPlaceText] = useState('')
  // Preselect the last country used anywhere in the app (validated by the helper).
  const [countryCode, setCountryCode] = useState(() => getLastUsedCountry())
  const [creatingEdition, setCreatingEdition] = useState(false)
  const [editionFormError, setEditionFormError] = useState<string | null>(null)
  const [createdEditionId, setCreatedEditionId] = useState<string | null>(null)
  // Opt-in OFF contribution dialog after a saved edition (E10-S1).
  const [showOffDialog, setShowOffDialog] = useState(false)
  // Own photo id returned by the server for the just-created find, if any.
  const [createdPhotoId, setCreatedPhotoId] = useState<string | null>(null)

  // Barcode question (E11-S3): shown when a scanned EAN meets an existing
  // flavour that already has Standard edition(s). While active it replaces the
  // new-edition form and the "Add new edition" button.
  const [barcodePrompt, setBarcodePrompt] = useState<BarcodePrompt | null>(null)
  const [attachingBarcode, setAttachingBarcode] = useState(false)
  /** True when a special edition is being created from the barcode prompt. */
  const [attachEanToCreatedEdition, setAttachEanToCreatedEdition] = useState(
    // Direct mode with a scanned EAN: attach it to the created edition (the
    // barcode question never runs in direct mode).
    directMode && typeof ean === 'string' && ean !== '',
  )

  // Remember which target the EAN was already attached to (attach once). Keys
  // are namespaced: `flavour:<id>` for flavour-level attaches, `edition:<id>`
  // for edition-level attaches.
  const [eanAttachedFor] = useState(() => new Set<string>())

  // Monotonic request guards for stale-async race conditions.
  const [flavoursGuard] = useState(createRequestGuard)
  const [editionsGuard] = useState(createRequestGuard)

  /**
   * Open the new-edition form with the E11-S3 preselection rule: Special when
   * the flavour already has a Standard, otherwise Standard. Resets stale form
   * state first (same as handleStartNewEdition).
   */
  const openNewEditionForm = useCallback((hasStandard: boolean) => {
    setEditionFormError(null)
    setCreatedEditionId(null)
    setCreatedPhotoId(null)
    setShowOffDialog(false)
    setEditionTypeInput(hasStandard ? 'SPECIAL' : 'STANDARD')
    setShowNewEditionForm(true)
  }, [])

  /**
   * Direct-mode entry (E11-S5): load the prefilled flavour detail without the
   * brand/flavour steps and without the E11-S3 barcode question. Local-... ids
   * (queued offline) and offline mode read the local catalogue only; a server
   * id falls back to the local store on network errors like the wizard flow.
   * When `openNewEdition` is set, the new-edition form opens automatically once
   * the detail resolves.
   */
  const loadDirectFlavour = useCallback(async () => {
    if (!directMode || prefilledFlavourId === undefined) return
    const flavourId = prefilledFlavourId
    const requestId = editionsGuard.next()
    setEditionsLoading(true)
    setEditionsError(null)

    // Local-... ids have no server counterpart: never call the API for them.
    if (flavourId.startsWith('local-') || !online) {
      try {
        const local = await readLocalFlavour(flavourId)
        if (!editionsGuard.isCurrent(requestId)) return
        if (local !== null) {
          setFlavourDetail(local)
          // Header names from the link win; fall back to the local detail.
          setTargetBrandName((prev) => prev ?? local.brandName)
          setTargetFlavourName((prev) => prev ?? local.name)
          if (openNewEdition) openNewEditionForm(hasStandardIn(local))
          return
        }
      } catch {
        // Local read failed: fall through to the error message below.
      }
      if (editionsGuard.isCurrent(requestId)) {
        setEditionsError(en.createEdition.editionsLoadFailed)
      }
      return
    }

    try {
      const data = await getFlavour(flavourId)
      if (!editionsGuard.isCurrent(requestId)) return
      setFlavourDetail(data)
      // Header names from the link win; fall back to the server detail.
      setTargetBrandName((prev) => prev ?? data.brandName)
      setTargetFlavourName((prev) => prev ?? data.name)
      if (openNewEdition) openNewEditionForm(hasStandardIn(data))
    } catch (err: unknown) {
      if (!editionsGuard.isCurrent(requestId)) return
      // Cold-offline fallback: try the local catalogue store on network errors.
      if (isNetworkError(err)) {
        try {
          const local = await readLocalFlavour(flavourId)
          if (!editionsGuard.isCurrent(requestId)) return
          if (local !== null) {
            setFlavourDetail(local)
            setTargetBrandName((prev) => prev ?? local.brandName)
            setTargetFlavourName((prev) => prev ?? local.name)
            if (openNewEdition) openNewEditionForm(hasStandardIn(local))
            return
          }
        } catch {
          // Local fallback failed: fall through to the error message.
        }
      }
      if (editionsGuard.isCurrent(requestId)) {
        setEditionsError(errorMessageFor(err, en.createEdition.editionsLoadFailed))
      }
    } finally {
      if (editionsGuard.isCurrent(requestId)) setEditionsLoading(false)
    }
  }, [directMode, prefilledFlavourId, online, openNewEdition, editionsGuard, openNewEditionForm])

  // Direct mode loads the prefilled flavour once on mount. Retry uses the same
  // loader through the error state's retry button. setState never runs
  // synchronously in the effect body (react-hooks lint): the loader sets
  // editionsLoading immediately, so it is scheduled via a 0 ms timeout instead.
  useEffect(() => {
    if (!directMode) return
    const timer = window.setTimeout(() => {
      void loadDirectFlavour()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [directMode, loadDirectFlavour])

  // Local similar-name detection (E3-S1): debounced, catalogue-only, non-blocking.
  const [brandSimilar, setBrandSimilar] = useState<DetectedBrand[]>([])
  const [flavourSimilar, setFlavourSimilar] = useState<DetectedFlavour[]>([])
  const [editionSimilar, setEditionSimilar] = useState<DetectedEdition[]>([])
  // Exact duplicate under the target flavour found by the debounced scope-aware
  // check (independent of the display top-8 limit).
  const [editionScopedExact, setEditionScopedExact] = useState(false)

  // Debounced similar-brand detection while typing on the brand step. Each effect
  // cancels its timer and invalidates stale async results on change/unmount; the
  // detect functions read the local catalogue store only (no network calls).
  // setState never runs synchronously in the effect body (react-hooks lint):
  // an inactive state clears via a 0 ms timeout instead.
  useEffect(() => {
    const active = step === 'brand' && brandNameInput.trim() !== ''
    let cancelled = false
    const timer = window.setTimeout(
      () => {
        if (!active) {
          setBrandSimilar([])
          return
        }
        void detectSimilarBrands(brandNameInput.trim())
          .then((matches) => {
            if (!cancelled) setBrandSimilar(matches)
          })
          .catch((err: unknown) => {
            console.warn('Similar-name detection failed:', err)
            if (!cancelled) setBrandSimilar([])
          })
      },
      active ? SIMILARITY_DEBOUNCE_MS : 0,
    )
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [step, brandNameInput])

  // Debounced similar-flavour detection while typing on the flavour step. The
  // brand id is resolved asynchronously (a local-... brand may already have a
  // reconciled server alias) so warnings use the server scope when available.
  useEffect(() => {
    const active = step === 'flavour' && flavourNameInput.trim() !== '' && brandSelection !== null
    const brandId = brandSelection?.id
    let cancelled = false
    const timer = window.setTimeout(
      () => {
        if (!active || brandId === undefined) {
          setFlavourSimilar([])
          return
        }
        void (async () => {
          try {
            const resolvedBrandId = await resolveLocalId(brandId)
            if (cancelled) return
            const matches = await detectSimilarFlavours(flavourNameInput.trim(), {
              brandId: resolvedBrandId,
            })
            if (!cancelled) setFlavourSimilar(matches)
          } catch (err: unknown) {
            console.warn('Similar-name detection failed:', err)
            if (!cancelled) setFlavourSimilar([])
          }
        })()
      },
      active ? SIMILARITY_DEBOUNCE_MS : 0,
    )
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [step, flavourNameInput, brandSelection])

  // Debounced similar-edition detection while typing on the edition step. Only
  // Special editions warn (E11-S3): Standard editions have no typed name and
  // never produce a warning. The scope is the target flavour only; an exact
  // match under a different flavour does not block creation.
  useEffect(() => {
    const active =
      step === 'edition' && editionTypeInput === 'SPECIAL' && editionNameInput.trim() !== ''
    let cancelled = false
    const timer = window.setTimeout(
      () => {
        if (!active || targetFlavourId === null) {
          setEditionSimilar([])
          setEditionScopedExact(false)
          return
        }
        void Promise.all([
          detectSimilarEditions(editionNameInput.trim(), { flavourId: targetFlavourId }),
          hasExactLocalDuplicate(editionNameInput.trim(), {
            kind: 'edition',
            flavourId: targetFlavourId,
          }),
        ])
          .then(([matches, exact]) => {
            if (cancelled) return
            setEditionSimilar(matches)
            setEditionScopedExact(!!exact)
          })
          .catch((err: unknown) => {
            console.warn('Similar-name detection failed:', err)
            if (!cancelled) {
              setEditionSimilar([])
              setEditionScopedExact(false)
            }
          })
      },
      active ? SIMILARITY_DEBOUNCE_MS : 0,
    )
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [step, editionTypeInput, editionNameInput, targetFlavourId])

  // Exact normalized duplicates block only at their own scope; near matches are
  // advisory and never disable creation.
  const brandExactDuplicate = brandSimilar.some((m) => m.similarity.exact)
  const flavourExactDuplicate = flavourSimilar.some((m) => m.similarity.exact)
  const editionExactDuplicate =
    editionScopedExact ||
    editionSimilar.some((m) => m.similarity.exact && m.flavourId === targetFlavourId)

  // Fetch the brand list. Runs only from the effect (initial load and retries);
  // state is set inside promise callbacks so no setState happens synchronously in the effect.
  // Direct mode (E11-S5) never shows the brand step, so it returns early without fetching.
  useEffect(() => {
    if (directMode) return
    let cancelled = false
    listBrands()
      .then((data) => {
        if (!cancelled) setBrands(data)
      })
      .catch(async (err: unknown) => {
        if (cancelled) return
        // Cold-offline fallback: try the local catalogue store on network errors.
        if (isNetworkError(err)) {
          try {
            const local = await readLocalBrands()
            if (!cancelled && local.length > 0) {
              setBrands(local)
              return
            }
          } catch {
            // Local fallback failed: fall through to the error message.
          }
        }
        if (!cancelled) setBrandsError(errorMessageFor(err, en.createEdition.brandsLoadFailed))
      })
      .finally(() => {
        if (!cancelled) setBrandsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadBrandsKey, directMode])

  /** Reload the brand list from an event handler (retry button, duplicate fallback). */
  const reloadBrands = useCallback(() => {
    setBrandsLoading(true)
    setBrandsError(null)
    setReloadBrandsKey((k) => k + 1)
  }, [])

  const loadFlavours = useCallback(
    async (brandId: string) => {
      const requestId = flavoursGuard.next()
      setFlavoursLoading(true)
      setFlavoursError(null)
      try {
        const data = await getBrand(brandId)
        if (!flavoursGuard.isCurrent(requestId)) return
        setBrandDetail(data)
      } catch (err: unknown) {
        if (!flavoursGuard.isCurrent(requestId)) return
        // Cold-offline fallback: try the local catalogue store on network errors.
        if (isNetworkError(err)) {
          try {
            const local = await readLocalBrand(brandId)
            if (local !== null && flavoursGuard.isCurrent(requestId)) {
              setBrandDetail(local)
              return
            }
          } catch {
            // Local fallback failed: fall through to the error message.
          }
        }
        if (flavoursGuard.isCurrent(requestId)) {
          setFlavoursError(errorMessageFor(err, en.createEdition.flavoursLoadFailed))
        }
      } finally {
        if (flavoursGuard.isCurrent(requestId)) setFlavoursLoading(false)
      }
    },
    [flavoursGuard],
  )

  /**
   * Attach the scanned EAN to a target (flavour or edition). Failures are
   * non-blocking warnings; network errors queue an ATTACH_EAN outbox record.
   * Dedupe key is namespaced (`flavour:<id>` / `edition:<id>`) so one target
   * type does not suppress the other. Multi-target EANs (E11-S5): a response
   * naming a different target is not a conflict; existing:true for this exact
   * target is a no-op success.
   *
   * Returns true when the EAN was attached or queued successfully, false
   * otherwise (no EAN in the flow, already attached for this target, or a
   * non-recoverable failure). Callers that navigate after attaching use the
   * result to stay on the created edition and keep the warning visible instead.
   */
  const attachEanToTarget = useCallback(
    async (target: { kind: 'flavour' | 'edition'; id: string }): Promise<boolean> => {
      if (!ean) return false
      const dedupeKey = `${target.kind}:${target.id}`
      if (eanAttachedFor.has(dedupeKey)) return false
      eanAttachedFor.add(dedupeKey)
      try {
        await createEan(
          target.kind === 'flavour'
            ? { code: ean, flavourId: target.id, source: effectiveSource }
            : { code: ean, editionId: target.id, source: effectiveSource },
        )
        // Multi-target EANs (E11-S5): the server adds the new target and
        // returns existing:false; existing:true only means this exact target
        // was already linked (a no-op success). A different target in the
        // response is NOT a conflict — one code can link to several entries.
        // EAN attached online: clear any stale pending scan for this code.
        void deletePendingScan(ean).catch(() => {})
        notifyCatalogueMutation()
        setWarning(null)
        return true
      } catch (err: unknown) {
        // Network unavailable: queue the EAN attach so it syncs later. Keep the
        // eanAttachedFor entry so it is not queued twice for this target.
        if (isNetworkError(err)) {
          try {
            await enqueueOutboxMutation({
              type: 'ATTACH_EAN',
              payload: {
                code: ean,
                ...(target.kind === 'flavour' ? { flavourId: target.id } : {}),
                ...(target.kind === 'edition' ? { editionId: target.id } : {}),
                source: effectiveSource,
              },
              name: ean,
            })
            // Queued offline: the pending scan is resolved by the sync flow,
            // so clear it here too (best-effort).
            void deletePendingScan(ean).catch(() => {})
            setWarning(null)
            return true
          } catch {
            // Enqueue failed: fall through to the normal warning below.
          }
        }
        // Remove from set so a later retry for the same target is allowed.
        eanAttachedFor.delete(dedupeKey)
        setWarning(
          en.createEdition.eanAttachWarning.replace(
            '{message}',
            err instanceof ApiError && err.message ? err.message : en.common.errorTitle,
          ),
        )
        return false
      }
    },
    [ean, effectiveSource, eanAttachedFor],
  )

  /** Attach the scanned EAN to a flavour; failures are non-blocking warnings. */
  const attachEan = useCallback(
    async (flavourId: string): Promise<boolean> => {
      return await attachEanToTarget({ kind: 'flavour', id: flavourId })
    },
    [attachEanToTarget],
  )

  /**
   * Apply the barcode-question / flavour-level-attach decision for a resolved
   * flavour detail (E11-S3). Shared by the happy path and the cold-offline
   * local fallback so both behave identically. When a scanned EAN is present
   * and the flavour already has Standard edition(s), ask whether the barcode
   * belongs to the existing Standard instead of attaching it at flavour level;
   * otherwise keep the previous flavour-level attach behaviour.
   */
  const applyBarcodeDecision = useCallback(
    (flavourId: string, data: FlavourDetail) => {
      if (!ean) return
      const standards = data.editions.filter((e) => editionTypeOf(e) === 'STANDARD')
      if (standards.length > 0) {
        setBarcodePrompt({ flavourId, flavourName: data.name, standards })
      } else {
        void attachEan(flavourId)
      }
    },
    [ean, attachEan],
  )

  const loadEditions = useCallback(
    async (flavourId: string) => {
      const requestId = editionsGuard.next()
      setEditionsLoading(true)
      setEditionsError(null)
      try {
        const data = await getFlavour(flavourId)
        if (!editionsGuard.isCurrent(requestId)) return
        setFlavourDetail(data)
        applyBarcodeDecision(flavourId, data)
      } catch (err: unknown) {
        if (!editionsGuard.isCurrent(requestId)) return
        // Cold-offline fallback: try the local catalogue store on network errors.
        if (isNetworkError(err)) {
          try {
            const local = await readLocalFlavour(flavourId)
            // Re-check after the async local read: a newer flavour selection may
            // have invalidated this request while it was in flight.
            if (!editionsGuard.isCurrent(requestId)) return
            if (local !== null) {
              setFlavourDetail(local)
              applyBarcodeDecision(flavourId, local)
              return
            }
          } catch {
            // Local fallback failed: fall through to the error message.
          }
        }
        // Never silently drop the scanned EAN: if a barcode question cannot be
        // answered from local data, still attempt the flavour-level attach so it
        // is queued (offline) or warned about, then surface the load error. The
        // guard check keeps a stale request from attaching/queueing an EAN for a
        // previous flavour.
        if (!editionsGuard.isCurrent(requestId)) return
        if (ean) void attachEan(flavourId)
        setEditionsError(errorMessageFor(err, en.createEdition.editionsLoadFailed))
      } finally {
        if (editionsGuard.isCurrent(requestId)) setEditionsLoading(false)
      }
    },
    [editionsGuard, ean, attachEan, applyBarcodeDecision],
  )

  // ---------------------------------------------------------------------------
  // Brand step handlers
  // ---------------------------------------------------------------------------

  const handleSelectExistingBrand = (brand: BrandWithCounts) => {
    setNotice(null)
    setWarning(null)
    setBrandFormError(null)
    // Clear stale similar-name warnings on step transition.
    setBrandSimilar([])
    setFlavourSimilar([])
    setEditionSimilar([])
    setBrandSelection({ kind: 'existing', id: brand.id, name: brand.name })
    setTargetBrandName(brand.name)
    // Invalidate any in-flight flavours request for a previous brand.
    flavoursGuard.invalidate()
    setStep('flavour')
    void loadFlavours(brand.id)
  }

  const handleCreateBrand = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Double-submit guard: a second rapid submit must not start while the first
    // is still running its exact duplicate check.
    if (creatingBrand) return
    const name = brandNameInput.trim()
    if (!name) {
      setBrandFormError(en.createEdition.brandNameRequired)
      return
    }

    setCreatingBrand(true)
    setBrandFormError(null)
    try {
      // Submit-time exact duplicate check (not relying on debounced state).
      let exact: boolean
      try {
        exact = await hasExactLocalDuplicate(name, { kind: 'brand' })
      } catch (err) {
        console.warn('Similar-name check failed:', err)
        setBrandFormError(en.similarity.similarityCheckFailed)
        return
      }
      if (exact) {
        setBrandFormError(en.similarity.exactBrandBlocked)
        return
      }

      const brand = await createBrand({ name, source: effectiveSource })
      notifyCatalogueMutation()
      // New brand created here; the flavour step only shows the create form.
      setBrandSimilar([])
      setBrandSelection({ kind: 'new', id: brand.id, name })
      setTargetBrandName(brand.name)
      setBrandDetail(null)
      setStep('flavour')
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_BRAND') {
        // Try to select the existing brand with the same normalized name.
        const match = brands?.find((b) => normalizeName(b.name) === normalizeName(name))
        if (match) {
          // Select first, then set the notice: handleSelectExistingBrand clears
          // it, and both updates are batched so the notice survives.
          handleSelectExistingBrand(match)
          setNotice(en.createEdition.duplicateBrandFallback)
          return
        }
      }
      // Network unavailable: queue the brand with a local id and advance to the
      // flavour step. The outbox reconciliation rewrites the local id when the
      // server result arrives. No API brand lookup is attempted offline.
      if (isNetworkError(err)) {
        try {
          const localId = `local-${createClientMutationId()}`
          await enqueueOutboxMutation({
            type: 'CREATE_BRAND',
            payload: { localId, name, source: effectiveSource },
            name,
          })
          setBrandSimilar([])
          setBrandSelection({ kind: 'new', id: localId, name })
          setTargetBrandName(name)
          setBrandDetail(null)
          setStep('flavour')
          setNotice(en.createEdition.savedOffline)
          return
        } catch {
          // Enqueue failed: fall through to the normal error below.
        }
      }
      setBrandFormError(errorMessageFor(err, en.createEdition.brandsLoadFailed))
    } finally {
      setCreatingBrand(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Flavour step handlers
  // ---------------------------------------------------------------------------

  const handleSelectExistingFlavour = (flavourId: string, flavourName: string) => {
    setNotice(null)
    setWarning(null)
    setFlavourFormError(null)
    // Clear stale similar-name warnings on step transition.
    setFlavourSimilar([])
    setEditionSimilar([])
    // Reset edition form state when switching flavours.
    setEditionTypeInput('SPECIAL')
    setEditionNameInput('')
    setPhoto(null)
    setPlaceText('')
    // Reset country to the last-used default, not blank (E11-S4).
    setCountryCode(getLastUsedCountry())
    setEditionFormError(null)
    setCreatedEditionId(null)
    setCreatedPhotoId(null)
    setShowOffDialog(false)
    setEditionScopedExact(false)
    // Cancel any active barcode prompt when switching flavours.
    setBarcodePrompt(null)
    setAttachEanToCreatedEdition(false)
    setTargetFlavourId(flavourId)
    setTargetFlavourName(flavourName)
    setShowNewEditionForm(false)
    // Invalidate any in-flight editions request for a previous flavour.
    editionsGuard.invalidate()
    setStep('edition')
    // loadEditions decides between the barcode question and the flavour-level
    // EAN attach once the flavour detail resolves (E11-S3).
    void loadEditions(flavourId)
  }

  const handleCreateFlavour = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Double-submit guard: a second rapid submit must not start while the first
    // is still running its exact duplicate check.
    if (creatingFlavour) return
    const name = flavourNameInput.trim()
    if (!name) {
      setFlavourFormError(en.createEdition.flavourNameRequired)
      return
    }
    if (!brandSelection) {
      // Defensive: no brand context.
      setFlavourFormError(en.createEdition.flavoursLoadFailed)
      return
    }

    setCreatingFlavour(true)
    setFlavourFormError(null)
    let effectiveBrandId = brandSelection.id
    try {
      // Resolve local brand id to server id if available (analogous to the
      // edition step's flavour resolution). When the brand is still pending
      // locally with no alias yet, this stays a local-... id and the offline
      // fallback below queues it for outbox reconciliation.
      effectiveBrandId = await resolveLocalId(brandSelection.id)

      // Submit-time exact duplicate check (not relying on debounced state).
      let exact: boolean
      try {
        exact = await hasExactLocalDuplicate(name, { kind: 'flavour', brandId: effectiveBrandId })
      } catch (err) {
        console.warn('Similar-name check failed:', err)
        setFlavourFormError(en.similarity.similarityCheckFailed)
        return
      }
      if (exact) {
        setFlavourFormError(en.similarity.exactFlavourBlocked)
        return
      }

      // Both 'existing' and 'new' brand selections carry the id; use it directly (no createBrand call).
      const flavour = await createFlavour({
        brandId: effectiveBrandId,
        name,
        source: effectiveSource,
      })
      notifyCatalogueMutation()
      // Clear stale editions state before entering the edition step.
      setFlavourDetail(null)
      setEditionsError(null)
      setEditionsLoading(false)
      editionsGuard.invalidate()
      // Reset edition form state for the new flavour. Brand-new flavour: the
      // first edition is preselected as Standard (E11-S3).
      setEditionTypeInput('STANDARD')
      setEditionNameInput('')
      setPhoto(null)
      setPlaceText('')
      // Reset country to the last-used default, not blank (E11-S4).
      setCountryCode(getLastUsedCountry())
      setEditionFormError(null)
      setCreatedEditionId(null)
      setCreatedPhotoId(null)
      setShowOffDialog(false)
      setEditionScopedExact(false)
      setFlavourSimilar([])
      setEditionSimilar([])
      setBarcodePrompt(null)
      setAttachEanToCreatedEdition(false)
      setTargetFlavourId(flavour.id)
      setTargetFlavourName(flavour.name)
      setShowNewEditionForm(true)
      setStep('edition')
      // Attach the scanned EAN to the new flavour (non-blocking).
      void attachEan(flavour.id)
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'DUPLICATE_FLAVOUR') {
        setFlavourFormError(en.createEdition.duplicateFlavour)
      } else if (err instanceof ApiError && err.code === 'DUPLICATE_BRAND') {
        // The new brand already exists; go back to the brands step.
        setBrandFormError(en.createEdition.duplicateBrandFallback)
        setStep('brand')
        reloadBrands()
      } else if (isNetworkError(err)) {
        // Network unavailable: queue the flavour with a local id under the
        // selected brand. The brand id may itself be a local id; use the
        // resolved id when an alias exists so the outbox submits the server id.
        try {
          const localId = `local-${createClientMutationId()}`
          await enqueueOutboxMutation({
            type: 'CREATE_FLAVOUR',
            payload: { localId, brandId: effectiveBrandId, name, source: effectiveSource },
            name,
          })
          // Clear stale editions state before entering the edition step.
          setFlavourDetail(null)
          setEditionsError(null)
          setEditionsLoading(false)
          editionsGuard.invalidate()
          // Reset edition form state for the new flavour. Brand-new flavour:
          // the first edition is preselected as Standard (E11-S3).
          setEditionTypeInput('STANDARD')
          setEditionNameInput('')
          setPhoto(null)
          setPlaceText('')
          // Reset country to the last-used default, not blank (E11-S4).
          setCountryCode(getLastUsedCountry())
          setEditionFormError(null)
          setCreatedEditionId(null)
          setCreatedPhotoId(null)
          setShowOffDialog(false)
          setEditionScopedExact(false)
          setFlavourSimilar([])
          setEditionSimilar([])
          setBarcodePrompt(null)
          setAttachEanToCreatedEdition(false)
          setTargetFlavourId(localId)
          setTargetFlavourName(name)
          setShowNewEditionForm(true)
          setStep('edition')
          setNotice(en.createEdition.savedOffline)
          // Attach the scanned EAN to the new flavour (non-blocking; queues offline).
          void attachEan(localId)
          return
        } catch {
          // Enqueue failed: fall through to the normal error below.
        }
        setFlavourFormError(errorMessageFor(err, en.createEdition.flavoursLoadFailed))
      } else {
        setFlavourFormError(errorMessageFor(err, en.createEdition.flavoursLoadFailed))
      }
    } finally {
      setCreatingFlavour(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Edition step handlers
  // ---------------------------------------------------------------------------

  const handleOpenEdition = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}`)
  }

  const handleYours = (editionId: string) => {
    navigate(`/editions/${encodeURIComponent(editionId)}?addFind=1`)
  }

  /** Standard editions of the target flavour (E11-S3). */
  const existingStandards = (flavourDetail?.editions ?? []).filter(
    (e) => editionTypeOf(e) === 'STANDARD',
  )
  const hasExistingStandard = existingStandards.length > 0

  const handleStartNewEdition = () => {
    setEditionFormError(null)
    setCreatedEditionId(null)
    setCreatedPhotoId(null)
    setShowOffDialog(false)
    // First edition of a flavour is preselected as Standard; once a Standard
    // exists the form is Special-only (E11-S3).
    setEditionTypeInput(hasExistingStandard ? 'SPECIAL' : 'STANDARD')
    setShowNewEditionForm(true)
  }

  const handlePhotoConfirmed = (captured: CompressedPhoto) => {
    setPhoto(captured)
  }

  /** Build the payload for CREATE_EDITION_FIND mutations. */
  const buildCreateEditionFindPayload = (
    localId: string,
    flavourId: string,
    name: string | undefined,
    editionType: EditionType,
    source: Source,
  ): Record<string, unknown> => {
    const trimmedPlace = placeText.trim()
    return {
      localId,
      flavourId,
      ...(name !== undefined ? { name } : {}),
      editionType,
      source,
      clientFoundAt: new Date().toISOString(),
      ...(trimmedPlace ? { placeText: trimmedPlace } : {}),
      ...(countryCode ? { placeCountry: countryCode } : {}),
    }
  }

  /**
   * Queue an ATTACH_EAN outbox record for an edition (E11-S3). Used by the
   * offline fallbacks after a queued CREATE_EDITION/CREATE_EDITION_FIND so the
   * outbox reconciliation rewrites the local edition id once the create syncs.
   */
  const queueAttachEanForEdition = async (editionId: string) => {
    if (!ean) return
    await enqueueOutboxMutation({
      type: 'ATTACH_EAN',
      payload: { code: ean, editionId, source: effectiveSource },
      name: ean,
    })
    // Queued successfully: the pending scan is resolved by the sync flow, so
    // clear it here too (best-effort). Only after a successful enqueue; callers
    // keep their wrap/catch for enqueue failure.
    void deletePendingScan(ean).catch(() => {})
  }

  /**
   * Link the scanned EAN to an existing Standard edition from the barcode
   * question (E11-S3). Online: attach directly and navigate. Network error or
   * offline: queue ATTACH_EAN with the edition id and navigate. Other errors:
   * friendly warning, prompt stays so the user can retry.
   */
  const handleLinkBarcode = async (standard: EditionSummary) => {
    if (!ean || attachingBarcode) return
    setAttachingBarcode(true)
    try {
      if (online) {
        try {
          await createEan({
            code: ean,
            editionId: standard.id,
            source: effectiveSource,
          })
          // Multi-target EANs (E11-S5): the server adds this target and returns
          // existing:false; existing:true only means this exact edition was
          // already linked (a no-op success). A different target in the response
          // is NOT a conflict — one code can link to several entries.
          notifyCatalogueMutation()
          void deletePendingScan(ean).catch(() => {})
          setWarning(null)
          setBarcodePrompt(null)
          navigate(`/editions/${encodeURIComponent(standard.id)}`)
          return
        } catch (err: unknown) {
          if (!isNetworkError(err)) {
            // Non-network error: friendly warning, keep the prompt.
            setWarning(en.createEdition.barcodeLinkFailed)
            return
          }
          // Network error falls through to the offline queue below.
        }
      }
      // Offline or network error: queue ATTACH_EAN for this edition.
      try {
        await queueAttachEanForEdition(standard.id)
        void deletePendingScan(ean).catch(() => {})
        setWarning(null)
        setBarcodePrompt(null)
        navigate(`/editions/${encodeURIComponent(standard.id)}`)
      } catch {
        // Enqueue failed: friendly warning, keep the prompt.
        setWarning(en.createEdition.barcodeLinkFailed)
      }
    } finally {
      setAttachingBarcode(false)
    }
  }

  /** Barcode question: start creating a Special edition instead (E11-S3). */
  const handleCreateSpecialFromPrompt = () => {
    setBarcodePrompt(null)
    setEditionNameInput('')
    setPhoto(null)
    setPlaceText('')
    // Reset country to the last-used default, not blank (E11-S4).
    setCountryCode(getLastUsedCountry())
    setEditionFormError(null)
    setCreatedEditionId(null)
    setCreatedPhotoId(null)
    setShowOffDialog(false)
    setEditionScopedExact(false)
    setEditionSimilar([])
    setEditionTypeInput('SPECIAL')
    setAttachEanToCreatedEdition(true)
    setShowNewEditionForm(true)
  }

  /** Barcode question: cancel; the EAN stays unattached for now (E11-S3). */
  const handleCancelBarcodePrompt = () => {
    setBarcodePrompt(null)
    setAttachEanToCreatedEdition(false)
    setShowNewEditionForm(false)
  }

  const handleCreateEdition = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Double-submit guard: a second rapid submit must not start while the first
    // is still running its exact duplicate check.
    if (creatingEdition) return
    if (!targetFlavourId) return

    const isStandard = editionTypeInput === 'STANDARD'
    const name = editionNameInput.trim()

    // Standard editions have no typed name and skip the name/duplicate checks
    // entirely (E11-S3).
    if (!isStandard) {
      if (!name) {
        setEditionFormError(en.createEdition.editionNameRequired)
        return
      }
      // "Standard" is a reserved edition type, not a valid Special name.
      if (normalizeName(name) === 'standard') {
        setEditionFormError(en.createEdition.standardNameReserved)
        return
      }
    }

    setCreatingEdition(true)
    setEditionFormError(null)
    try {
      // Resolve local flavour id to server id if available.
      const effectiveFlavourId = await resolveLocalId(targetFlavourId)

      // Submit-time exact duplicate check (not relying on debounced state).
      // Only Special editions can collide by name (E11-S3).
      if (!isStandard) {
        let exact: boolean
        try {
          exact = await hasExactLocalDuplicate(name, {
            kind: 'edition',
            flavourId: effectiveFlavourId,
          })
        } catch (err) {
          console.warn('Similar-name check failed:', err)
          setEditionFormError(en.similarity.similarityCheckFailed)
          return
        }
        if (exact) {
          setEditionFormError(en.similarity.exactEditionBlocked)
          return
        }
      }

      // Without photo: keep existing flow (stub creation without owning).
      if (!photo) {
        // Case C: targetFlavourId starts with local- (new brand/flavour queued offline).
        // Cannot server-create edition with local flavour id; queue directly.
        if (effectiveFlavourId.startsWith('local-')) {
          const localId = `local-${createClientMutationId()}`
          await enqueueOutboxMutation({
            type: 'CREATE_EDITION',
            payload: isStandard
              ? {
                  localId,
                  flavourId: effectiveFlavourId,
                  editionType: 'STANDARD',
                  source: effectiveSource,
                }
              : {
                  localId,
                  flavourId: effectiveFlavourId,
                  editionType: 'SPECIAL',
                  name,
                  source: effectiveSource,
                },
            // Pending overlay shows a name; Standard editions display the
            // generic "Standard" label (E11-S3).
            name: isStandard ? en.createEdition.standardOption : name,
          })
          setCreatedEditionId(localId)
          setNotice(en.createEdition.savedOffline)
          if (attachEanToCreatedEdition && ean) {
            try {
              await queueAttachEanForEdition(localId)
            } catch {
              // Best-effort: the edition is queued; warn about the attach.
              setWarning(
                en.createEdition.eanAttachWarning.replace('{message}', en.common.errorTitle),
              )
            }
          }
          return
        }

        // Server flavour id: try direct create.
        try {
          const created = await createEdition(
            isStandard
              ? { flavourId: effectiveFlavourId, editionType: 'STANDARD', source: effectiveSource }
              : {
                  flavourId: effectiveFlavourId,
                  editionType: 'SPECIAL',
                  name,
                  source: effectiveSource,
                },
          )
          notifyCatalogueMutation()
          // Special edition started from the barcode question: attach the EAN
          // to the created edition. When the attach does not succeed (conflict
          // or failure), stay on the created-edition state so the warning and
          // the "Continue to edition" button remain visible instead of
          // navigating away from it.
          if (attachEanToCreatedEdition && ean) {
            const attached = await attachEanToTarget({ kind: 'edition', id: created.id })
            if (!attached) {
              setCreatedEditionId(created.id)
              return
            }
          }
          markOffOffer(String(created.id), null)
          navigate(`/editions/${encodeURIComponent(created.id)}`)
          return
        } catch (err: unknown) {
          // ApiError 409 DUPLICATE_EDITION / STANDARD_EDITION_EXISTS: redirect to existing edition.
          if (
            err instanceof ApiError &&
            (err.code === 'DUPLICATE_EDITION' || err.code === 'STANDARD_EDITION_EXISTS') &&
            typeof err.details?.existingEditionId === 'string'
          ) {
            navigate(`/editions/${encodeURIComponent(err.details.existingEditionId)}`)
            return
          }
          // Network error: queue the edition with a local id.
          if (isNetworkError(err)) {
            try {
              const localId = `local-${createClientMutationId()}`
              await enqueueOutboxMutation({
                type: 'CREATE_EDITION',
                payload: isStandard
                  ? {
                      localId,
                      flavourId: effectiveFlavourId,
                      editionType: 'STANDARD',
                      source: effectiveSource,
                    }
                  : {
                      localId,
                      flavourId: effectiveFlavourId,
                      editionType: 'SPECIAL',
                      name,
                      source: effectiveSource,
                    },
                name: isStandard ? en.createEdition.standardOption : name,
              })
              setCreatedEditionId(localId)
              setNotice(en.createEdition.savedOffline)
              if (attachEanToCreatedEdition && ean) {
                try {
                  await queueAttachEanForEdition(localId)
                } catch {
                  // Best-effort: the edition is queued; warn about the attach.
                  setWarning(
                    en.createEdition.eanAttachWarning.replace('{message}', en.common.errorTitle),
                  )
                }
              }
              return
            } catch {
              // Enqueue failed: fall through to the normal error below.
            }
          }
          // Non-network error (400/404/409 other): show field/form error.
          throw err
        }
      }

      // With photo: atomic CREATE_EDITION_FIND flow.
      const clientMutationId = createClientMutationId()
      const localEditionId = `local-${createClientMutationId()}`
      const payload = buildCreateEditionFindPayload(
        localEditionId,
        effectiveFlavourId,
        isStandard ? undefined : name,
        isStandard ? 'STANDARD' : 'SPECIAL',
        effectiveSource,
      )
      // Pending overlay display name (E11-S3).
      const outboxName = isStandard ? en.createEdition.standardOption : name

      // Case C: targetFlavourId starts with local- (new brand/flavour queued offline).
      // Cannot server-create composite with local flavour id; queue single CREATE_EDITION_FIND.
      if (effectiveFlavourId.startsWith('local-')) {
        await enqueueOutboxMutation({
          clientMutationId,
          type: 'CREATE_EDITION_FIND',
          payload,
          name: outboxName,
          scanTime: new Date().toISOString(),
          fullBlob: photo.full,
          previewBlob: photo.preview,
        })
        setCreatedEditionId(localEditionId)
        setNotice(en.createEdition.savedOffline)
        if (attachEanToCreatedEdition && ean) {
          try {
            await queueAttachEanForEdition(localEditionId)
          } catch {
            // Best-effort: the edition is queued; warn about the attach.
            setWarning(en.createEdition.eanAttachWarning.replace('{message}', en.common.errorTitle))
          }
        }
        return
      }

      // Case A/B: server flavour id. Try direct submit when online.
      if (online) {
        try {
          // Convert photo blobs to base64 for direct submit.
          const fullBase64 = await blobToBase64(photo.full)
          const previewBase64 = await blobToBase64(photo.preview)

          const response = await submitSyncMutation({
            clientMutationId,
            type: 'CREATE_EDITION_FIND',
            payload,
            photo: { fullBase64, previewBase64 },
          })
          notifyCatalogueMutation()
          // Special edition started from the barcode question: attach the EAN
          // to the created edition. The pending scan is cleared by
          // attachEanToTarget only after the attach succeeds or queues; when
          // the attach does not succeed (conflict or failure), stay on the
          // created-edition state so the warning and the "Continue to edition"
          // button remain visible instead of navigating away from it. When
          // there is no attach target the EAN was already attached/cleared
          // earlier, so nothing premature runs here.
          if (attachEanToCreatedEdition && ean) {
            const attached = await attachEanToTarget({
              kind: 'edition',
              id: String(response.result.id),
            })
            if (!attached) {
              setCreatedEditionId(String(response.result.id))
              setCreatedPhotoId(nestedFindPhotoId(response.result))
              return
            }
          }
          markOffOffer(String(response.result.id), nestedFindPhotoId(response.result))
          navigate(`/editions/${encodeURIComponent(String(response.result.id))}`)
          return
        } catch (err: unknown) {
          // ApiError 409 DUPLICATE_EDITION / STANDARD_EDITION_EXISTS: redirect to existing edition.
          if (
            err instanceof ApiError &&
            (err.code === 'DUPLICATE_EDITION' || err.code === 'STANDARD_EDITION_EXISTS') &&
            typeof err.details?.existingEditionId === 'string'
          ) {
            navigate(`/editions/${encodeURIComponent(err.details.existingEditionId)}`)
            return
          }
          // Network error: queue the same mutation in outbox.
          if (isNetworkError(err)) {
            await enqueueOutboxMutation({
              clientMutationId,
              type: 'CREATE_EDITION_FIND',
              payload,
              name: outboxName,
              scanTime: new Date().toISOString(),
              fullBlob: photo.full,
              previewBlob: photo.preview,
            })
            setCreatedEditionId(localEditionId)
            setNotice(en.createEdition.savedOffline)
            if (attachEanToCreatedEdition && ean) {
              try {
                await queueAttachEanForEdition(localEditionId)
              } catch {
                // Best-effort: the edition is queued; warn about the attach.
                setWarning(
                  en.createEdition.eanAttachWarning.replace('{message}', en.common.errorTitle),
                )
              }
            }
            return
          }
          // Non-network error (400/404/409 other): show field/form error.
          throw err
        }
      } else {
        // Case B: offline with server flavour id; queue single CREATE_EDITION_FIND.
        await enqueueOutboxMutation({
          clientMutationId,
          type: 'CREATE_EDITION_FIND',
          payload,
          name: outboxName,
          scanTime: new Date().toISOString(),
          fullBlob: photo.full,
          previewBlob: photo.preview,
        })
        setCreatedEditionId(localEditionId)
        setNotice(en.createEdition.savedOffline)
        if (attachEanToCreatedEdition && ean) {
          try {
            await queueAttachEanForEdition(localEditionId)
          } catch {
            // Best-effort: the edition is queued; warn about the attach.
            setWarning(en.createEdition.eanAttachWarning.replace('{message}', en.common.errorTitle))
          }
        }
        return
      }
    } catch (err: unknown) {
      if (
        err instanceof ApiError &&
        (err.code === 'DUPLICATE_EDITION' || err.code === 'STANDARD_EDITION_EXISTS') &&
        typeof err.details?.existingEditionId === 'string'
      ) {
        // Exact duplicate / second Standard: redirect to the existing edition.
        navigate(`/editions/${encodeURIComponent(err.details.existingEditionId)}`)
        return
      }
      setEditionFormError(errorMessageFor(err, en.createEdition.editionsLoadFailed))
    } finally {
      setCreatingEdition(false)
    }
  }

  // ---------------------------------------------------------------------------
  // Navigation between steps
  // ---------------------------------------------------------------------------

  const goBack = () => {
    if (step === 'flavour') {
      setStep('brand')
      setBrandSelection(null)
      setBrandDetail(null)
      setFlavoursError(null)
      setFlavourFormError(null)
      // Clear stale similar-name warnings on step transition.
      setFlavourSimilar([])
      setEditionSimilar([])
      // Invalidate any in-flight flavours request.
      flavoursGuard.invalidate()
      return
    }
    if (step === 'edition') {
      // Direct mode (E11-S5): there is no flavour step to return to; Back
      // leaves the flow via the safe returnTo (default /scan).
      if (directMode) {
        navigate(safeReturnTo)
        return
      }
      // Reset edition form state on back.
      setEditionTypeInput('SPECIAL')
      setEditionNameInput('')
      setPhoto(null)
      setPlaceText('')
      // Reset country to the last-used default, not blank (E11-S4).
      setCountryCode(getLastUsedCountry())
      setEditionFormError(null)
      setCreatedEditionId(null)
      setCreatedPhotoId(null)
      setShowOffDialog(false)
      setEditionScopedExact(false)
      // Clear stale similar-name warnings on step transition.
      setEditionSimilar([])
      // Cancel any active barcode prompt on back.
      setBarcodePrompt(null)
      setAttachEanToCreatedEdition(false)

      if (showNewEditionForm && flavourDetail) {
        // Existing flavour: only close the form, stay on edition step.
        setShowNewEditionForm(false)
        return
      }
      if (showNewEditionForm && !flavourDetail) {
        // New flavour: go back to flavour step.
        setShowNewEditionForm(false)
        setStep('flavour')
        return
      }
      // Viewing editions list: go to flavour step.
      setStep('flavour')
      setShowNewEditionForm(false)
      // Invalidate any in-flight editions request.
      editionsGuard.invalidate()
      return
    }
    navigate(safeReturnTo)
  }

  const sourceBadge =
    effectiveSource === 'OURS' ? en.createEdition.sourceOurs : en.createEdition.sourceOff

  // ---------------------------------------------------------------------------
  // Render helpers per step
  // ---------------------------------------------------------------------------

  const renderBrandStep = () => (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-lg font-bold">{en.createEdition.brandStepTitle}</h2>

      {brandsLoading && <LoadingState message={en.createEdition.brandsLoading} />}

      {!brandsLoading && brandsError && <ErrorState message={brandsError} onRetry={reloadBrands} />}

      {!brandsLoading && !brandsError && brands && brands.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {brands.map((brand) => (
            <li key={brand.id}>
              <button
                type="button"
                onClick={() => handleSelectExistingBrand(brand)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-card p-4 text-left text-text hover:bg-card/80"
              >
                <span className="font-bold">{brand.name}</span>
                <span className="text-sm text-text-muted">
                  {en.createEdition.editionsCount.replace('{count}', String(brand.editionCount))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Card className="flex flex-col gap-3">
        <h3 className="m-0 text-base font-bold">{en.createEdition.createBrandHeading}</h3>
        {brandFormError && <p className="m-0 text-sm text-danger">{brandFormError}</p>}
        <form onSubmit={handleCreateBrand} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="create-brand-name" className="text-sm font-bold">
              {en.createEdition.brandNameLabel}
            </label>
            <input
              id="create-brand-name"
              type="text"
              maxLength={120}
              value={brandNameInput}
              onChange={(e) => {
                setBrandNameInput(e.target.value)
                setBrandSimilar([])
                setBrandFormError(null)
              }}
              placeholder={en.createEdition.brandNamePlaceholder}
              className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text text-base"
            />
          </div>
          {brandSimilar.length > 0 && (
            <SimilarNamesWarning
              heading={en.similarity.brandsHeading}
              explanation={en.similarity.explanation}
              items={brandSimilar.map((m) => ({
                id: m.id,
                name: m.name,
                strong: m.similarity.strong,
                exact: m.similarity.exact,
              }))}
              exactBlockedMessage={
                brandExactDuplicate ? en.similarity.exactBrandBlocked : undefined
              }
            />
          )}
          <Button type="submit" loading={creatingBrand} disabled={brandExactDuplicate}>
            {creatingBrand ? en.createEdition.creatingBrand : en.createEdition.createBrandButton}
          </Button>
        </form>
      </Card>
    </div>
  )

  const renderFlavourStep = () => (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-lg font-bold">{en.createEdition.flavourStepTitle}</h2>
      {targetBrandName && <p className="m-0 text-sm text-text-muted">{targetBrandName}</p>}

      {flavoursLoading && <LoadingState message={en.createEdition.flavoursLoading} />}

      {!flavoursLoading && flavoursError && (
        <ErrorState
          message={flavoursError}
          onRetry={() =>
            brandSelection?.kind === 'existing' && void loadFlavours(brandSelection.id)
          }
        />
      )}

      {!flavoursLoading && !flavoursError && brandDetail && brandDetail.flavours.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {brandDetail.flavours.map((flavour) => (
            <li key={flavour.id}>
              <button
                type="button"
                onClick={() => handleSelectExistingFlavour(flavour.id, flavour.name)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-lg bg-card p-4 text-left text-text hover:bg-card/80"
              >
                <span className="font-bold">{flavour.name}</span>
                <span className="text-sm text-text-muted">
                  {en.createEdition.editionsCount.replace('{count}', String(flavour.editionCount))}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <Card className="flex flex-col gap-3">
        <h3 className="m-0 text-base font-bold">{en.createEdition.createFlavourHeading}</h3>
        {flavourFormError && <p className="m-0 text-sm text-danger">{flavourFormError}</p>}
        <form onSubmit={handleCreateFlavour} className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <label htmlFor="create-flavour-name" className="text-sm font-bold">
              {en.createEdition.flavourNameLabel}
            </label>
            <input
              id="create-flavour-name"
              type="text"
              maxLength={120}
              value={flavourNameInput}
              onChange={(e) => {
                setFlavourNameInput(e.target.value)
                setFlavourSimilar([])
                setFlavourFormError(null)
              }}
              placeholder={en.createEdition.flavourNamePlaceholder}
              className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text text-base"
            />
          </div>
          {flavourSimilar.length > 0 && (
            <SimilarNamesWarning
              heading={en.similarity.flavoursHeading}
              explanation={en.similarity.explanation}
              items={flavourSimilar.map((m) => ({
                id: m.id,
                name: m.name,
                strong: m.similarity.strong,
                exact: m.similarity.exact,
              }))}
              exactBlockedMessage={
                flavourExactDuplicate ? en.similarity.exactFlavourBlocked : undefined
              }
            />
          )}
          <Button type="submit" loading={creatingFlavour} disabled={flavourExactDuplicate}>
            {creatingFlavour
              ? en.createEdition.creatingFlavour
              : en.createEdition.createFlavourButton}
          </Button>
        </form>
      </Card>
    </div>
  )

  /** Barcode question card (E11-S3): link the EAN to an existing Standard or create a Special. */
  const renderBarcodePrompt = () => {
    if (!barcodePrompt) return null
    return (
      <Card className="flex flex-col gap-3">
        <h3 className="m-0 text-base font-bold">{en.createEdition.barcodeQuestionTitle}</h3>
        <p className="m-0 text-sm text-text-muted">{en.createEdition.barcodeQuestionBody}</p>
        {barcodePrompt.standards.map((standard) => (
          <Button
            key={standard.id}
            variant="secondary"
            disabled={attachingBarcode}
            onClick={() => void handleLinkBarcode(standard)}
          >
            {en.createEdition.linkBarcodeToEdition.replace(
              '{name}',
              editionDisplayName(standard, barcodePrompt.flavourName),
            )}
          </Button>
        ))}
        <Button disabled={attachingBarcode} onClick={handleCreateSpecialFromPrompt}>
          {en.createEdition.createSpecialEditionButton}
        </Button>
        <Button variant="ghost" onClick={handleCancelBarcodePrompt}>
          {en.createEdition.barcodeQuestionCancel}
        </Button>
      </Card>
    )
  }

  const renderNewEditionForm = () => (
    <Card className="flex flex-col gap-3">
      <h3 className="m-0 text-base font-bold">{en.createEdition.newEditionHeading}</h3>
      {editionFormError && <p className="m-0 text-sm text-danger">{editionFormError}</p>}
      {!createdEditionId && !barcodePrompt && (
        <form onSubmit={handleCreateEdition} className="flex flex-col gap-3">
          {/* Edition type selector (E11-S3): hidden when the flavour already has a Standard. */}
          {!hasExistingStandard ? (
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="text-sm font-bold">{en.createEdition.editionTypeHeading}</legend>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-text">
                <input
                  type="radio"
                  name="edition-type"
                  value="STANDARD"
                  checked={editionTypeInput === 'STANDARD'}
                  onChange={() => {
                    setEditionTypeInput('STANDARD')
                    setEditionNameInput('')
                    setEditionSimilar([])
                    setEditionScopedExact(false)
                    setEditionFormError(null)
                  }}
                  className="h-5 w-5"
                />
                {en.createEdition.standardOption}
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-text">
                <input
                  type="radio"
                  name="edition-type"
                  value="SPECIAL"
                  checked={editionTypeInput === 'SPECIAL'}
                  onChange={() => {
                    setEditionTypeInput('SPECIAL')
                    setEditionFormError(null)
                  }}
                  className="h-5 w-5"
                />
                {en.createEdition.specialOption}
              </label>
              {editionTypeInput === 'STANDARD' && (
                <p className="m-0 text-sm text-text-muted">
                  {en.createEdition.standardEditionHint}
                </p>
              )}
            </fieldset>
          ) : (
            <p className="m-0 text-sm text-text-muted">{en.createEdition.standardAlreadyExists}</p>
          )}

          {/* Name input: only for Special editions (E11-S3). */}
          {editionTypeInput === 'SPECIAL' && (
            <div className="flex flex-col gap-1">
              <label htmlFor="create-edition-name" className="text-sm font-bold">
                {en.createEdition.editionNameLabel}
              </label>
              <input
                id="create-edition-name"
                type="text"
                maxLength={120}
                required
                value={editionNameInput}
                onChange={(e) => {
                  setEditionNameInput(e.target.value)
                  setEditionSimilar([])
                  setEditionScopedExact(false)
                  setEditionFormError(null)
                }}
                placeholder={en.createEdition.editionNamePlaceholder}
                className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text text-base"
              />
            </div>
          )}

          {editionTypeInput === 'SPECIAL' && editionSimilar.length > 0 && (
            <SimilarNamesWarning
              heading={en.similarity.editionsHeading}
              explanation={en.similarity.explanationEdition}
              items={editionSimilar.map((m) => ({
                id: m.id,
                name: m.name,
                subtitle: `${m.brandName} · ${m.flavourName}`,
                showPhoto: true,
                titlePhotoId: m.titlePhotoId,
                strong: m.similarity.strong,
                exact: m.similarity.exact,
              }))}
              // Only block-worthy when the exact match is under the target flavour;
              // an exact match elsewhere must not show a misleading blocked message.
              exactBlockedMessage={
                editionExactDuplicate ? en.similarity.exactEditionBlocked : undefined
              }
            />
          )}

          <div className="flex flex-col gap-2">
            <p className="m-0 text-sm font-bold">{en.createEdition.photoOptionalHeading}</p>
            {photo ? (
              <Button type="button" variant="secondary" onClick={() => setPhoto(null)}>
                {en.photoCapture.retake}
              </Button>
            ) : (
              <>
                <CapturePhoto onConfirm={handlePhotoConfirmed} disabled={creatingEdition} />
                <p className="m-0 text-sm text-text-muted">{en.createEdition.addPhotoHint}</p>
              </>
            )}
          </div>

          {photo && (
            <>
              <p className="m-0 text-sm text-text-muted">{en.createEdition.photoCreatesFindHint}</p>

              <div className="flex flex-col gap-1">
                <label htmlFor="create-edition-place" className="text-sm font-bold">
                  {en.findForm.placeLabel}
                </label>
                <input
                  id="create-edition-place"
                  type="text"
                  maxLength={100}
                  value={placeText}
                  onChange={(e) => setPlaceText(e.target.value)}
                  placeholder={en.findForm.placePlaceholder}
                  className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text text-base"
                />
              </div>

              <CountryPicker
                id="create-edition-country"
                label={en.findForm.countryLabel}
                value={countryCode}
                onChange={setCountryCode}
              />
            </>
          )}

          <Button type="submit" loading={creatingEdition} disabled={editionExactDuplicate}>
            {creatingEdition
              ? en.createEdition.creatingEdition
              : photo
                ? en.createEdition.createAndCollectButton
                : en.createEdition.createOnlyButton}
          </Button>
        </form>
      )}
    </Card>
  )

  const renderEditionStep = () => (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-lg font-bold">{en.createEdition.editionsStepTitle}</h2>
      {(targetBrandName || targetFlavourName) && (
        <p className="m-0 text-sm text-text-muted">
          {[targetBrandName, targetFlavourName].filter(Boolean).join(' · ')}
        </p>
      )}

      {editionsLoading && <LoadingState message={en.createEdition.editionsLoading} />}

      {!editionsLoading && editionsError && (
        <ErrorState
          message={editionsError}
          onRetry={() => {
            if (directMode) void loadDirectFlavour()
            else if (targetFlavourId) void loadEditions(targetFlavourId)
          }}
        />
      )}

      {!editionsLoading && !editionsError && flavourDetail && (
        <EditionList
          editions={flavourDetail.editions}
          onSelect={handleOpenEdition}
          onYours={handleYours}
          onAddNew={handleStartNewEdition}
          showAddNew={!showNewEditionForm && !barcodePrompt}
          emptyMessage={en.createEdition.noEditions}
        />
      )}

      {barcodePrompt ? renderBarcodePrompt() : showNewEditionForm && renderNewEditionForm()}
    </div>
  )

  return (
    <div className="flex flex-col gap-4">
      {/* Header: back button top-left, EAN context and source badge */}
      <header className="flex flex-col gap-2">
        <Button variant="ghost" onClick={goBack} aria-label={en.createEdition.back}>
          ← {en.createEdition.back}
        </Button>
        <div className="flex flex-wrap items-center gap-2">
          {ean && (
            <span className="text-sm text-text-muted">
              {en.createEdition.eanContext.replace('{ean}', ean)}
            </span>
          )}
          <span
            role="status"
            className="inline-block rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]"
          >
            {sourceBadge}
          </span>
        </div>
      </header>

      {notice && <p className="m-0 text-sm text-text-muted">{notice}</p>}
      {!online && (
        <p role="status" className="m-0 rounded-lg bg-card p-3 text-sm text-text-muted">
          {en.offline.createEditionOfflineHint}
        </p>
      )}
      {warning && (
        <div className="flex flex-col gap-2">
          <p role="status" className="m-0 rounded-lg bg-card p-3 text-sm text-accent-text">
            {warning}
          </p>
          {createdEditionId && !createdEditionId.startsWith('local-') && (
            <Button onClick={() => navigate(`/editions/${encodeURIComponent(createdEditionId)}`)}>
              {en.createEdition.continueToEdition}
            </Button>
          )}
        </div>
      )}

      {/* Offline-queued edition: show the saved status and a button to the outbox. */}
      {createdEditionId && createdEditionId.startsWith('local-') && (
        <div className="flex flex-col gap-2">
          <Button onClick={() => navigate('/outbox')}>{en.outbox.title}</Button>
        </div>
      )}

      {/* Opt-in Open Food Facts offer after a saved edition (E10-S1). */}
      {online && createdEditionId && !createdEditionId.startsWith('local-') && (
        <div className="flex flex-col gap-2">
          <Button variant="secondary" onClick={() => setShowOffDialog(true)}>
            {en.offContribution.offerButton}
          </Button>
          {showOffDialog && (
            <OffContributionDialog
              editionId={createdEditionId}
              photos={createdPhotoId ? [{ id: createdPhotoId }] : []}
              onClose={() => setShowOffDialog(false)}
            />
          )}
        </div>
      )}

      {step === 'brand' && renderBrandStep()}
      {step === 'flavour' && renderFlavourStep()}
      {step === 'edition' && renderEditionStep()}
    </div>
  )
}
