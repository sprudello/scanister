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
import type { BrandDetail, BrandWithCounts, FlavourDetail, Source } from '../api/catalog'
import CapturePhoto from '../photos/CapturePhoto'
import type { CompressedPhoto } from '../photos/compressImage'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { navigate } from '../app/router'
import { submitSyncMutation } from '../api/sync'
import { COUNTRIES, countryName } from '../lib/countries'
import {
  blobToBase64,
  enqueueOutboxMutation,
  resolveLocalId,
  createClientMutationId,
} from '../offline/Outbox'
import { notifyCatalogueMutation } from '../offline/SyncManager'
import { deletePendingScan } from '../offline/PendingScans'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { en } from '../i18n/en'
import { normalizeName } from '../lib/normalizeName'
import EditionList from './EditionList'
import SimilarNamesWarning from './SimilarNamesWarning'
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
}

/** Selected brand: either an existing catalogue entry or a newly created one. */
type BrandSelection =
  { kind: 'existing'; id: string; name: string } | { kind: 'new'; id: string; name: string }

type Step = 'brand' | 'flavour' | 'edition'

/** Map errors to friendly messages, falling back to a story-specific message. */
function errorMessageFor(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) {
    return error.message
  }
  return fallback
}

/**
 * Create-edition flow (E1-S6), route /create. Existing editions first:
 * brand -> flavour -> edition steps; an existing flavour shows its known
 * editions before offering the new-edition form. Creating an edition never
 * creates a find (stub without owning); the user adds a find on the edition
 * page later.
 */
export default function CreateEditionFlow({ ean, prefilledName, prefilledBrand, source }: Props) {
  const effectiveSource: Source = source ?? 'OURS'
  const online = useOnlineStatus()

  const [step, setStep] = useState<Step>('brand')
  const [notice, setNotice] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  // Brand step state.
  const [brands, setBrands] = useState<BrandWithCounts[] | null>(null)
  const [brandsLoading, setBrandsLoading] = useState(true)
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

  // Edition step state.
  const [targetFlavourId, setTargetFlavourId] = useState<string | null>(null)
  const [targetBrandName, setTargetBrandName] = useState<string | null>(null)
  const [targetFlavourName, setTargetFlavourName] = useState<string | null>(null)
  const [flavourDetail, setFlavourDetail] = useState<FlavourDetail | null>(null)
  const [editionsLoading, setEditionsLoading] = useState(false)
  const [editionsError, setEditionsError] = useState<string | null>(null)
  const [showNewEditionForm, setShowNewEditionForm] = useState(false)
  const [editionNameInput, setEditionNameInput] = useState('')
  const [photo, setPhoto] = useState<CompressedPhoto | null>(null)
  const [placeText, setPlaceText] = useState('')
  const [countryCode, setCountryCode] = useState('')
  const [creatingEdition, setCreatingEdition] = useState(false)
  const [editionFormError, setEditionFormError] = useState<string | null>(null)
  const [createdEditionId, setCreatedEditionId] = useState<string | null>(null)

  // Remember which flavour the EAN was already attached to (attach once).
  const [eanAttachedFor] = useState(() => new Set<string>())

  // Monotonic request guards for stale-async race conditions.
  const [flavoursGuard] = useState(createRequestGuard)
  const [editionsGuard] = useState(createRequestGuard)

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

  // Debounced similar-edition detection while typing on the edition step. The
  // warning covers the whole catalogue (not just the target flavour); an exact
  // match under a different flavour does not block creation.
  useEffect(() => {
    const active = step === 'edition' && editionNameInput.trim() !== ''
    let cancelled = false
    const timer = window.setTimeout(
      () => {
        if (!active || targetFlavourId === null) {
          setEditionSimilar([])
          setEditionScopedExact(false)
          return
        }
        void Promise.all([
          detectSimilarEditions(editionNameInput.trim()),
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
  }, [step, editionNameInput, targetFlavourId])

  // Exact normalized duplicates block only at their own scope; near matches are
  // advisory and never disable creation.
  const brandExactDuplicate = brandSimilar.some((m) => m.similarity.exact)
  const flavourExactDuplicate = flavourSimilar.some((m) => m.similarity.exact)
  const editionExactDuplicate =
    editionScopedExact ||
    editionSimilar.some((m) => m.similarity.exact && m.flavourId === targetFlavourId)

  // Fetch the brand list. Runs only from the effect (initial load and retries);
  // state is set inside promise callbacks so no setState happens synchronously in the effect.
  useEffect(() => {
    let cancelled = false
    listBrands()
      .then((data) => {
        if (!cancelled) setBrands(data)
      })
      .catch((err: unknown) => {
        if (!cancelled) setBrandsError(errorMessageFor(err, en.createEdition.brandsLoadFailed))
      })
      .finally(() => {
        if (!cancelled) setBrandsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [reloadBrandsKey])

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
        setFlavoursError(errorMessageFor(err, en.createEdition.flavoursLoadFailed))
      } finally {
        if (flavoursGuard.isCurrent(requestId)) setFlavoursLoading(false)
      }
    },
    [flavoursGuard],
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
      } catch (err: unknown) {
        if (!editionsGuard.isCurrent(requestId)) return
        setEditionsError(errorMessageFor(err, en.createEdition.editionsLoadFailed))
      } finally {
        if (editionsGuard.isCurrent(requestId)) setEditionsLoading(false)
      }
    },
    [editionsGuard],
  )

  /** Attach the scanned EAN to a flavour; failures are non-blocking warnings. */
  const attachEan = useCallback(
    async (flavourId: string) => {
      if (!ean || eanAttachedFor.has(flavourId)) return
      eanAttachedFor.add(flavourId)
      try {
        await createEan({ code: ean, flavourId, source: effectiveSource })
        // EAN attached online: clear any stale pending scan for this code.
        void deletePendingScan(ean).catch(() => {})
        notifyCatalogueMutation()
        setWarning(null)
      } catch (err: unknown) {
        // Network unavailable: queue the EAN attach so it syncs later. Keep the
        // eanAttachedFor entry so it is not queued twice for this flavour.
        if (isNetworkError(err)) {
          try {
            await enqueueOutboxMutation({
              type: 'ATTACH_EAN',
              payload: { code: ean, ...(flavourId ? { flavourId } : {}), source: effectiveSource },
              name: ean,
            })
            // Queued offline: the pending scan is resolved by the sync flow,
            // so clear it here too (best-effort).
            void deletePendingScan(ean).catch(() => {})
            setWarning(null)
            return
          } catch {
            // Enqueue failed: fall through to the normal warning below.
          }
        }
        // Remove from set so a later retry for the same flavour is allowed.
        eanAttachedFor.delete(flavourId)
        setWarning(
          en.createEdition.eanAttachWarning.replace(
            '{message}',
            err instanceof ApiError && err.message ? err.message : en.common.errorTitle,
          ),
        )
      }
    },
    [ean, effectiveSource, eanAttachedFor],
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
    setEditionNameInput('')
    setPhoto(null)
    setPlaceText('')
    setCountryCode('')
    setEditionFormError(null)
    setCreatedEditionId(null)
    setEditionScopedExact(false)
    setTargetFlavourId(flavourId)
    setTargetFlavourName(flavourName)
    setShowNewEditionForm(false)
    // Invalidate any in-flight editions request for a previous flavour.
    editionsGuard.invalidate()
    setStep('edition')
    void loadEditions(flavourId)
    void attachEan(flavourId)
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
      // Reset edition form state for the new flavour.
      setEditionNameInput('')
      setPhoto(null)
      setPlaceText('')
      setCountryCode('')
      setEditionFormError(null)
      setCreatedEditionId(null)
      setEditionScopedExact(false)
      setFlavourSimilar([])
      setEditionSimilar([])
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
          // Reset edition form state for the new flavour.
          setEditionNameInput('')
          setPhoto(null)
          setPlaceText('')
          setCountryCode('')
          setEditionFormError(null)
          setCreatedEditionId(null)
          setEditionScopedExact(false)
          setFlavourSimilar([])
          setEditionSimilar([])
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

  const handleStartNewEdition = () => {
    setEditionFormError(null)
    setCreatedEditionId(null)
    setShowNewEditionForm(true)
  }

  const handlePhotoConfirmed = (captured: CompressedPhoto) => {
    setPhoto(captured)
  }

  /** Build the payload for CREATE_EDITION_FIND mutations. */
  const buildCreateEditionFindPayload = (
    localId: string,
    flavourId: string,
    name: string,
    source: Source,
  ): Record<string, unknown> => {
    const trimmedPlace = placeText.trim()
    return {
      localId,
      flavourId,
      name,
      source,
      clientFoundAt: new Date().toISOString(),
      ...(trimmedPlace ? { placeText: trimmedPlace } : {}),
      ...(countryCode ? { placeCountry: countryCode } : {}),
    }
  }

  const handleCreateEdition = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    // Double-submit guard: a second rapid submit must not start while the first
    // is still running its exact duplicate check.
    if (creatingEdition) return
    if (!targetFlavourId) return
    const name = editionNameInput.trim()
    if (!name) {
      setEditionFormError(en.createEdition.editionNameRequired)
      return
    }

    setCreatingEdition(true)
    setEditionFormError(null)
    try {
      // Resolve local flavour id to server id if available.
      const effectiveFlavourId = await resolveLocalId(targetFlavourId)

      // Submit-time exact duplicate check (not relying on debounced state).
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

      // Without photo: keep existing flow (stub creation without owning).
      if (!photo) {
        // Case C: targetFlavourId starts with local- (new brand/flavour queued offline).
        // Cannot server-create edition with local flavour id; queue directly.
        if (effectiveFlavourId.startsWith('local-')) {
          const localId = `local-${createClientMutationId()}`
          await enqueueOutboxMutation({
            type: 'CREATE_EDITION',
            payload: { localId, flavourId: effectiveFlavourId, name, source: effectiveSource },
            name,
          })
          setCreatedEditionId(localId)
          setNotice(en.createEdition.savedOffline)
          return
        }

        // Server flavour id: try direct create.
        try {
          const created = await createEdition({
            flavourId: effectiveFlavourId,
            name,
            source: effectiveSource,
          })
          notifyCatalogueMutation()
          navigate(`/editions/${encodeURIComponent(created.id)}`)
          return
        } catch (err: unknown) {
          // ApiError 409 DUPLICATE_EDITION: redirect to existing edition.
          if (
            err instanceof ApiError &&
            err.code === 'DUPLICATE_EDITION' &&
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
                payload: { localId, flavourId: effectiveFlavourId, name, source: effectiveSource },
                name,
              })
              setCreatedEditionId(localId)
              setNotice(en.createEdition.savedOffline)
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
        name,
        effectiveSource,
      )

      // Case C: targetFlavourId starts with local- (new brand/flavour queued offline).
      // Cannot server-create composite with local flavour id; queue single CREATE_EDITION_FIND.
      if (effectiveFlavourId.startsWith('local-')) {
        await enqueueOutboxMutation({
          clientMutationId,
          type: 'CREATE_EDITION_FIND',
          payload,
          name,
          scanTime: new Date().toISOString(),
          fullBlob: photo.full,
          previewBlob: photo.preview,
        })
        setCreatedEditionId(localEditionId)
        setNotice(en.createEdition.savedOffline)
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
          if (ean) void deletePendingScan(ean).catch(() => {})
          navigate(`/editions/${encodeURIComponent(String(response.result.id))}`)
          return
        } catch (err: unknown) {
          // ApiError 409 DUPLICATE_EDITION: redirect to existing edition.
          if (
            err instanceof ApiError &&
            err.code === 'DUPLICATE_EDITION' &&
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
              name,
              scanTime: new Date().toISOString(),
              fullBlob: photo.full,
              previewBlob: photo.preview,
            })
            setCreatedEditionId(localEditionId)
            setNotice(en.createEdition.savedOffline)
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
          name,
          scanTime: new Date().toISOString(),
          fullBlob: photo.full,
          previewBlob: photo.preview,
        })
        setCreatedEditionId(localEditionId)
        setNotice(en.createEdition.savedOffline)
        return
      }
    } catch (err: unknown) {
      if (
        err instanceof ApiError &&
        err.code === 'DUPLICATE_EDITION' &&
        typeof err.details?.existingEditionId === 'string'
      ) {
        // Exact duplicate: redirect to the existing edition instead.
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
      // Reset edition form state on back.
      setEditionNameInput('')
      setPhoto(null)
      setPlaceText('')
      setCountryCode('')
      setEditionFormError(null)
      setCreatedEditionId(null)
      setEditionScopedExact(false)
      // Clear stale similar-name warnings on step transition.
      setEditionSimilar([])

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
    navigate('/scan')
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
        {brandFormError && <p className="m-0 text-sm text-red-400">{brandFormError}</p>}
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
              className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text"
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
        {flavourFormError && <p className="m-0 text-sm text-red-400">{flavourFormError}</p>}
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
              className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text"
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

  const renderNewEditionForm = () => (
    <Card className="flex flex-col gap-3">
      <h3 className="m-0 text-base font-bold">{en.createEdition.newEditionHeading}</h3>
      {editionFormError && <p className="m-0 text-sm text-red-400">{editionFormError}</p>}
      {!createdEditionId && (
        <form onSubmit={handleCreateEdition} className="flex flex-col gap-3">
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
              className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text"
            />
          </div>

          {editionSimilar.length > 0 && (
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
                  className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label htmlFor="create-edition-country" className="text-sm font-bold">
                  {en.findForm.countryLabel}
                </label>
                <select
                  id="create-edition-country"
                  value={countryCode}
                  onChange={(e) => setCountryCode(e.target.value)}
                  className="min-h-11 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text"
                >
                  <option value="">{en.findForm.noCountryOption}</option>
                  {COUNTRIES.map((country) => (
                    <option key={country.code} value={country.code}>
                      {countryName(country.code)} ({country.code})
                    </option>
                  ))}
                </select>
              </div>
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
          onRetry={() => targetFlavourId && void loadEditions(targetFlavourId)}
        />
      )}

      {!editionsLoading && !editionsError && flavourDetail && (
        <EditionList
          editions={flavourDetail.editions}
          onSelect={handleOpenEdition}
          onYours={handleYours}
          onAddNew={handleStartNewEdition}
          showAddNew={!showNewEditionForm}
          emptyMessage={en.createEdition.noEditions}
        />
      )}

      {showNewEditionForm && renderNewEditionForm()}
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
          <p role="status" className="m-0 rounded-lg bg-card p-3 text-sm text-accent">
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

      {step === 'brand' && renderBrandStep()}
      {step === 'flavour' && renderFlavourStep()}
      {step === 'edition' && renderEditionStep()}
    </div>
  )
}
