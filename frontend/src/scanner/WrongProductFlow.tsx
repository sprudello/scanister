/**
 * Wrong-product flow (E11-S5 P6a): re-link a scanned barcode to the correct
 * catalogue entry. Steps: summary -> brand -> flavour -> target. Online, the
 * selected target is sent via `reassignEan`; offline (or on a network error)
 * a REASSIGN_EAN outbox mutation is queued instead so it syncs later. All
 * lists fall back to the local catalogue store when offline or when the server
 * cannot be reached, merging pending local rows into online results by id.
 */

import { useCallback, useEffect, useState } from 'react'
import type { EanLookup, EanTarget } from '../api/catalog'
import { getBrand, getFlavour, listBrands, reassignEan } from '../api/catalog'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import { ApiError } from '../api/client'
import { editionDisplayName } from '../catalog/editionDisplay'
import { enqueueOutboxMutation } from '../offline/Outbox'
import { deletePendingScan } from '../offline/PendingScans'
import { notifyCatalogueMutation } from '../offline/SyncManager'
import { readLocalBrands, readLocalBrand, readLocalFlavour } from '../offline/localCatalog'
import useOnlineStatus from '../lib/useOnlineStatus'
import { isNetworkError } from '../lib/errors'
import { en } from '../i18n/en'

type Props = {
  code: string
  targets: EanTarget[]
  onCancel: () => void
  /** Online success passes the updated lookup from `reassignEan`; queued (offline/network-error) completions pass no argument. */
  onDone: (updated?: EanLookup) => void
}

type Step = 'summary' | 'brand' | 'flavour' | 'target'

/** A reassignment target: a flavour link or an edition link (never both). */
type ReassignTarget = { flavourId?: string; editionId?: string }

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

/** Map errors to friendly messages, falling back to a story-specific message. */
function errorMessageFor(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message) {
    return error.message
  }
  return fallback
}

/** Case-insensitive name compare, then id ascending for determinism. */
function byNameThenId(a: { name: string; id: string }, b: { name: string; id: string }): number {
  const cmp = a.name.toLowerCase().localeCompare(b.name.toLowerCase())
  if (cmp !== 0) return cmp
  return a.id.localeCompare(b.id)
}

/** Merge pending local rows into an online list by id (server rows win). */
function mergePendingById<T extends { id: string; pending?: boolean }>(
  online: T[],
  local: Array<T & { pending?: boolean }>,
): T[] {
  const seen = new Set(online.map((item) => item.id))
  const merged = [...online]
  for (const item of local) {
    if (item.pending === true && !seen.has(item.id)) {
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}

/** Readable summary of the currently linked targets ("brand · flavour" style). */
function summarizeTargets(targets: EanTarget[]): string {
  const parts: string[] = []
  for (const target of targets) {
    if (target.edition) {
      // Edition target: brand · flavour · edition display name.
      parts.push(
        [
          target.edition.brandName,
          target.edition.flavourName,
          editionDisplayName(target.edition, target.edition.flavourName),
        ]
          .filter(Boolean)
          .join(' · '),
      )
    } else if (target.flavour) {
      // Flavour-level target: brand · flavour.
      parts.push([target.flavour.brandName, target.flavour.name].filter(Boolean).join(' · '))
    }
  }
  return parts.join(', ')
}

/**
 * Wrong-product flow for one barcode: pick the correct brand -> flavour ->
 * entry and re-link the code. Works fully offline via the local catalogue and
 * queues the reassignment through the outbox when the server is unreachable.
 */
export default function WrongProductFlow({ code, targets, onCancel, onDone }: Props) {
  const online = useOnlineStatus()

  const [step, setStep] = useState<Step>('summary')
  const [message, setMessage] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Brand step state.
  const [brands, setBrands] = useState<Array<{ id: string; name: string }> | null>(null)
  const [brandsLoading, setBrandsLoading] = useState(false)
  const [brandsError, setBrandsError] = useState<string | null>(null)

  // Flavour step state.
  const [brandId, setBrandId] = useState<string | null>(null)
  const [brandName, setBrandName] = useState<string>('')
  const [flavours, setFlavours] = useState<Array<{ id: string; name: string }> | null>(null)
  const [flavoursLoading, setFlavoursLoading] = useState(false)
  const [flavoursError, setFlavoursError] = useState<string | null>(null)

  // Target step state.
  const [flavourId, setFlavourId] = useState<string | null>(null)
  const [flavourName, setFlavourName] = useState<string>('')
  const [editions, setEditions] = useState<
    Array<{ id: string; name: string; editionType?: 'STANDARD' | 'SPECIAL' }>
  >([])
  const [editionsLoading, setEditionsLoading] = useState(false)
  const [editionsError, setEditionsError] = useState<string | null>(null)

  // Monotonic request guards for stale-async race conditions.
  const [brandsGuard] = useState(createRequestGuard)
  const [flavoursGuard] = useState(createRequestGuard)
  const [editionsGuard] = useState(createRequestGuard)

  // Unmount guard: async callbacks never update state after unmount.
  const [lifetime] = useState(() => ({ active: true }))
  useEffect(
    () => () => {
      lifetime.active = false
    },
    [lifetime],
  )

  /** True while the flow is mounted and the guard id is still current. */
  const isLive = useCallback(
    (guard: ReturnType<typeof createRequestGuard>, requestId: number) =>
      lifetime.active && guard.isCurrent(requestId),
    [lifetime],
  )

  // ---------------------------------------------------------------------------
  // Loading (online fetch merged with pending local rows; offline local only)
  // ---------------------------------------------------------------------------

  const loadBrands = useCallback(async () => {
    const requestId = brandsGuard.next()
    setBrandsLoading(true)
    setBrandsError(null)
    try {
      if (online) {
        let merged: Array<{ id: string; name: string }> | null = null
        try {
          const server = await listBrands()
          if (!isLive(brandsGuard, requestId)) return
          // Pending local rows the server does not know yet are still selectable.
          try {
            const local = await readLocalBrands()
            // mergePendingById already returns the online rows plus pending
            // locals (server wins on id conflicts): do not prepend server again.
            merged = mergePendingById(server, local).sort(byNameThenId)
          } catch {
            merged = server
          }
        } catch (err: unknown) {
          if (!isLive(brandsGuard, requestId)) return
          // Cold-offline fallback: the local catalogue on network errors.
          if (isNetworkError(err)) {
            try {
              const local = await readLocalBrands()
              if (isLive(brandsGuard, requestId)) {
                if (local.length > 0) {
                  setBrands(local.map(({ id, name }) => ({ id, name })).sort(byNameThenId))
                  return
                }
                setBrandsError(en.wrongProduct.offlineNotSaved)
                return
              }
            } catch {
              // Local fallback failed: fall through to the error message.
            }
          } else {
            setBrandsError(errorMessageFor(err, en.wrongProduct.brandsLoadFailed))
            return
          }
        }
        if (isLive(brandsGuard, requestId)) {
          setBrands(merged ?? [])
        }
      } else {
        // Offline: local catalogue only.
        const local = await readLocalBrands()
        if (!isLive(brandsGuard, requestId)) return
        if (local.length > 0) {
          setBrands(local.map(({ id, name }) => ({ id, name })).sort(byNameThenId))
        } else {
          setBrandsError(en.wrongProduct.offlineNotSaved)
        }
      }
    } finally {
      if (isLive(brandsGuard, requestId)) setBrandsLoading(false)
    }
  }, [online, brandsGuard, isLive])

  const loadFlavours = useCallback(
    async (id: string) => {
      const requestId = flavoursGuard.next()
      setFlavoursLoading(true)
      setFlavoursError(null)
      try {
        // Pending local brands (`local-…`) do not exist on the server yet:
        // never call getBrand for them, even when online.
        if (online && !id.startsWith('local-')) {
          let merged: Array<{ id: string; name: string }> | null = null
          try {
            const detail = await getBrand(id)
            if (!isLive(flavoursGuard, requestId)) return
            // Pending local flavours the server does not know yet stay selectable.
            try {
              const local = await readLocalBrand(id)
              merged = mergePendingById(detail.flavours, local?.flavours ?? [])
                .map(({ id: flavourId, name }) => ({ id: flavourId, name }))
                .sort(byNameThenId)
            } catch {
              merged = detail.flavours.map(({ id: flavourId, name }) => ({ id: flavourId, name }))
            }
          } catch (err: unknown) {
            if (!isLive(flavoursGuard, requestId)) return
            // Cold-offline fallback: the local catalogue on network errors.
            if (isNetworkError(err)) {
              try {
                const local = await readLocalBrand(id)
                if (isLive(flavoursGuard, requestId)) {
                  if (local !== null && local.flavours.length > 0) {
                    setFlavours(
                      local.flavours
                        .map(({ id: flavourId, name }) => ({ id: flavourId, name }))
                        .sort(byNameThenId),
                    )
                    return
                  }
                  setFlavoursError(en.wrongProduct.offlineNotSaved)
                  return
                }
              } catch {
                // Local fallback failed: fall through to the error message.
              }
            } else {
              setFlavoursError(errorMessageFor(err, en.wrongProduct.flavoursLoadFailed))
              return
            }
          }
          if (isLive(flavoursGuard, requestId)) {
            setFlavours(merged ?? [])
          }
        } else {
          // Offline: local catalogue only.
          const local = await readLocalBrand(id)
          if (!isLive(flavoursGuard, requestId)) return
          if (local !== null && local.flavours.length > 0) {
            setFlavours(
              local.flavours
                .map(({ id: flavourId, name }) => ({ id: flavourId, name }))
                .sort(byNameThenId),
            )
          } else {
            setFlavoursError(en.wrongProduct.offlineNotSaved)
          }
        }
      } finally {
        if (isLive(flavoursGuard, requestId)) setFlavoursLoading(false)
      }
    },
    [online, flavoursGuard, isLive],
  )

  const loadEditions = useCallback(
    async (id: string) => {
      const requestId = editionsGuard.next()
      setEditionsLoading(true)
      setEditionsError(null)
      try {
        // Pending local flavours (`local-…`) do not exist on the server yet:
        // never call getFlavour for them, even when online.
        if (online && !id.startsWith('local-')) {
          let merged: Array<{
            id: string
            name: string
            editionType?: 'STANDARD' | 'SPECIAL'
          }> | null = null
          try {
            const detail = await getFlavour(id)
            if (!isLive(editionsGuard, requestId)) return
            setFlavourName(detail.name)
            // Pending local editions the server does not know yet stay selectable.
            try {
              const local = await readLocalFlavour(id)
              merged = mergePendingById(detail.editions, local?.editions ?? []).map((edition) => ({
                id: edition.id,
                name: edition.name,
                editionType: edition.editionType,
              }))
            } catch {
              merged = detail.editions.map((edition) => ({
                id: edition.id,
                name: edition.name,
                editionType: edition.editionType,
              }))
            }
          } catch (err: unknown) {
            if (!isLive(editionsGuard, requestId)) return
            // Cold-offline fallback: the local catalogue on network errors.
            if (isNetworkError(err)) {
              try {
                const local = await readLocalFlavour(id)
                if (isLive(editionsGuard, requestId)) {
                  if (local !== null && local.editions.length > 0) {
                    setFlavourName(local.name)
                    setEditions(
                      local.editions.map((edition) => ({
                        id: edition.id,
                        name: edition.name,
                        editionType: edition.editionType,
                      })),
                    )
                    return
                  }
                  setEditionsError(en.wrongProduct.offlineNotSaved)
                  return
                }
              } catch {
                // Local fallback failed: fall through to the error message.
              }
            } else {
              setEditionsError(errorMessageFor(err, en.wrongProduct.editionsLoadFailed))
              return
            }
          }
          if (isLive(editionsGuard, requestId)) {
            setEditions(merged ?? [])
          }
        } else {
          // Offline: local catalogue only.
          const local = await readLocalFlavour(id)
          if (!isLive(editionsGuard, requestId)) return
          if (local !== null && local.editions.length > 0) {
            setFlavourName(local.name)
            setEditions(
              local.editions.map((edition) => ({
                id: edition.id,
                name: edition.name,
                editionType: edition.editionType,
              })),
            )
          } else {
            setEditionsError(en.wrongProduct.offlineNotSaved)
          }
        }
      } finally {
        if (isLive(editionsGuard, requestId)) setEditionsLoading(false)
      }
    },
    [online, editionsGuard, isLive],
  )

  // ---------------------------------------------------------------------------
  // Step navigation
  // ---------------------------------------------------------------------------

  const openBrandStep = () => {
    setStep('brand')
    void loadBrands()
  }

  const handleSelectBrand = (id: string, name: string) => {
    setMessage(null)
    setBrandId(id)
    setBrandName(name)
    setFlavours(null)
    setFlavourId(null)
    setEditions([])
    setStep('flavour')
    void loadFlavours(id)
  }

  const handleSelectFlavour = (id: string, name: string) => {
    setMessage(null)
    setFlavourId(id)
    setFlavourName(name)
    setStep('target')
    void loadEditions(id)
  }

  const goBack = () => {
    setMessage(null)
    if (step === 'brand') {
      brandsGuard.invalidate()
      setStep('summary')
      return
    }
    if (step === 'flavour') {
      flavoursGuard.invalidate()
      setBrandId(null)
      setBrandName('')
      setFlavours(null)
      setStep('brand')
      void loadBrands()
      return
    }
    if (step === 'target') {
      editionsGuard.invalidate()
      setFlavourId(null)
      setEditions([])
      setStep('flavour')
    }
  }

  // ---------------------------------------------------------------------------
  // Submit
  // ---------------------------------------------------------------------------

  /** Queue the reassignment through the outbox (offline or network error). */
  const queueReassign = async (target: ReassignTarget, label: string): Promise<boolean> => {
    try {
      await enqueueOutboxMutation({
        type: 'REASSIGN_EAN',
        payload: { code, ...target },
        name: label,
      })
      notifyCatalogueMutation()
      void deletePendingScan(code).catch(() => {})
      onDone()
      return true
    } catch {
      if (lifetime.active) {
        setMessage(en.wrongProduct.failed)
        setSaving(false)
      }
      return false
    }
  }

  const submit = async (target: ReassignTarget, label: string) => {
    // Double-submit guard: a second rapid click must not start while the first
    // is still running.
    if (saving) return
    setSaving(true)
    setMessage(null)

    if (online) {
      // Pending local targets (`local-…`) do not exist on the server yet:
      // the server would return 404, so queue the reassignment instead.
      if (target.flavourId?.startsWith('local-') || target.editionId?.startsWith('local-')) {
        await queueReassign(target, label)
        return
      }
      try {
        const updated = await reassignEan(code, target)
        if (!lifetime.active) return
        notifyCatalogueMutation()
        void deletePendingScan(code).catch(() => {})
        onDone(updated)
        return
      } catch (err: unknown) {
        if (!lifetime.active) return
        // Network unavailable: queue the reassignment so it syncs later.
        if (isNetworkError(err)) {
          await queueReassign(target, label)
          return
        }
        // Non-network error: show a friendly message (the server's ApiError
        // message wins when available); retry stays allowed.
        setMessage(err instanceof ApiError && err.message ? err.message : en.wrongProduct.failed)
        setSaving(false)
        return
      }
    }

    // Offline: never call the API; queue through the outbox.
    await queueReassign(target, label)
  }

  // ---------------------------------------------------------------------------
  // Render helpers per step
  // ---------------------------------------------------------------------------

  const renderSummary = () => {
    const current = summarizeTargets(targets)
    return (
      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.wrongProduct.title}</h2>
        <p className="m-0 text-sm text-text-muted">{en.wrongProduct.body}</p>
        {current !== '' && (
          <p className="m-0 text-sm">
            {en.wrongProduct.currentTarget.replace('{target}', current)}
          </p>
        )}
        <Button onClick={openBrandStep}>{en.wrongProduct.chooseBrandTitle}</Button>
        <Button variant="ghost" onClick={onCancel}>
          {en.wrongProduct.cancel}
        </Button>
      </Card>
    )
  }

  const renderBrandStep = () => (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-lg font-bold">{en.wrongProduct.chooseBrandTitle}</h2>

      {brandsLoading && <LoadingState message={en.wrongProduct.loading} />}

      {!brandsLoading && brandsError && (
        <ErrorState message={brandsError} onRetry={() => void loadBrands()} />
      )}

      {!brandsLoading && !brandsError && brands !== null && brands.length === 0 && (
        <p className="m-0 text-sm text-text-muted">{en.catalogBrowse.noBrands}</p>
      )}

      {!brandsLoading && !brandsError && brands !== null && brands.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {brands.map((brand) => (
            <li key={brand.id}>
              <button
                type="button"
                onClick={() => handleSelectBrand(brand.id, brand.name)}
                className="flex min-h-11 w-full cursor-pointer items-center rounded-lg bg-card p-4 text-left font-bold text-text hover:bg-card/80"
              >
                {brand.name}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2">
        <Button variant="ghost" onClick={goBack}>
          ← {en.wrongProduct.back}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {en.wrongProduct.cancel}
        </Button>
      </div>
    </div>
  )

  const renderFlavourStep = () => (
    <div className="flex flex-col gap-4">
      <h2 className="m-0 text-lg font-bold">{en.wrongProduct.chooseFlavourTitle}</h2>

      {flavoursLoading && <LoadingState message={en.wrongProduct.loading} />}

      {!flavoursLoading && flavoursError && (
        <ErrorState
          message={flavoursError}
          onRetry={() => brandId !== null && void loadFlavours(brandId)}
        />
      )}

      {!flavoursLoading && !flavoursError && flavours !== null && flavours.length === 0 && (
        <p className="m-0 text-sm text-text-muted">{en.catalogBrowse.noFlavours}</p>
      )}

      {!flavoursLoading && !flavoursError && flavours !== null && flavours.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {flavours.map((flavour) => (
            <li key={flavour.id}>
              <button
                type="button"
                onClick={() => handleSelectFlavour(flavour.id, flavour.name)}
                className="flex min-h-11 w-full cursor-pointer items-center rounded-lg bg-card p-4 text-left font-bold text-text hover:bg-card/80"
              >
                {flavour.name}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2">
        <Button variant="ghost" onClick={goBack}>
          ← {en.wrongProduct.back}
        </Button>
        <Button variant="ghost" onClick={onCancel}>
          {en.wrongProduct.cancel}
        </Button>
      </div>
    </div>
  )

  const renderTargetStep = () => {
    // Flavour option label: "brand · flavour" when the brand name is known.
    const flavourOptionLabel = en.wrongProduct.linkToFlavour.replace(
      '{name}',
      brandName !== '' ? `${brandName} · ${flavourName}` : flavourName,
    )
    return (
      <div className="flex flex-col gap-4">
        <h2 className="m-0 text-lg font-bold">{en.wrongProduct.chooseTargetTitle}</h2>

        {editionsLoading && <LoadingState message={en.wrongProduct.loading} />}

        {!editionsLoading && editionsError && (
          <ErrorState
            message={editionsError}
            onRetry={() => flavourId !== null && void loadEditions(flavourId)}
          />
        )}

        {!editionsLoading && !editionsError && editions.length === 0 && (
          <p className="m-0 text-sm text-text-muted">{en.catalogBrowse.noEditions}</p>
        )}

        {!editionsLoading && !editionsError && (
          <div className="flex flex-col gap-2">
            {/* Flavour-level target: link the code to the whole flavour. */}
            {flavourId !== null && (
              <Button
                disabled={saving}
                onClick={() => void submit({ flavourId }, flavourOptionLabel)}
              >
                {flavourOptionLabel}
              </Button>
            )}
            {/* Edition-level targets: one button per edition of the flavour. */}
            {!editionsLoading &&
              !editionsError &&
              editions.map((edition) => {
                const label = en.wrongProduct.linkToEdition.replace(
                  '{name}',
                  editionDisplayName(edition, flavourName),
                )
                return (
                  <Button
                    key={edition.id}
                    variant="secondary"
                    disabled={saving}
                    onClick={() => void submit({ editionId: edition.id }, label)}
                  >
                    {label}
                  </Button>
                )
              })}
          </div>
        )}

        {saving && (
          <p role="status" className="m-0 text-sm text-text-muted">
            {en.wrongProduct.saving}
          </p>
        )}
        {message && (
          <p role="alert" className="m-0 rounded-lg bg-card p-3 text-sm text-red-400">
            {message}
          </p>
        )}

        <div className="flex flex-col gap-2">
          <Button variant="ghost" disabled={saving} onClick={goBack}>
            ← {en.wrongProduct.back}
          </Button>
          <Button variant="ghost" disabled={saving} onClick={onCancel}>
            {en.wrongProduct.cancel}
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {step === 'summary' && renderSummary()}
      {step === 'brand' && renderBrandStep()}
      {step === 'flavour' && renderFlavourStep()}
      {step === 'target' && renderTargetStep()}
    </div>
  )
}
