import { useState, useCallback, useRef, useEffect } from 'react'
import { en } from '../i18n/en'
import Scanner from './Scanner'
import ManualEntry from './ManualEntry'
import Button from '../components/ui/Button'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import { resolveEan } from './EanLookup'
import type { EanLookupOutcome, OffProduct } from './EanLookup'
import { isValidEanCode } from './eanCode'
import { navigate } from '../app/router'
import { getCatalogueStore } from '../offline/CatalogueStore'
import { deletePendingScan, savePendingScan } from '../offline/PendingScans'
import { editionDisplayName } from '../catalog/editionDisplay'

type Mode = 'camera' | 'manual'

type Props = {
  onClose: () => void
}

/**
 * Full-screen scan route with camera and manual EAN entry tabs.
 * Resolves codes via resolveEan (local catalogue first, then Open Food
 * Facts): shows the local result panel, an OFF product panel with source
 * attribution, the unknown-EAN fallback, or rate-limited/error/offline
 * states with retry and manual-entry fallbacks.
 */
export default function ScanScreen({ onClose }: Props) {
  const [mode, setMode] = useState<Mode>('camera')
  const [scannerActive, setScannerActive] = useState(true)
  const [loading, setLoading] = useState(false)
  const [outcome, setOutcome] = useState<EanLookupOutcome | null>(null)
  const [lastAttemptedCode, setLastAttemptedCode] = useState('')
  const [pendingSaved, setPendingSaved] = useState(false)
  /** Code detected by the camera awaiting confirmation; nothing is looked up until confirmed. */
  const [confirmCode, setConfirmCode] = useState<string | null>(null)

  // Refs for tab buttons to support arrow key navigation
  const cameraTabRef = useRef<HTMLButtonElement>(null)
  const manualTabRef = useRef<HTMLButtonElement>(null)

  // Lookup lifecycle: request id guards against stale responses, the abort
  // controller cancels a superseded or unmounted lookup's OFF request.
  const lookupIdRef = useRef(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const lookupInFlightRef = useRef(false)

  // Abort any in-flight lookup when the screen unmounts. The request id is
  // also bumped so late lookup results do not set state or start a new pending
  // save after leaving (a save already started may still complete).
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
      lookupIdRef.current += 1
    }
  }, [])

  // Derived view state from the current outcome.
  const localResult = outcome?.status === 'local' ? outcome.ean : null
  const offProduct: OffProduct | null = outcome?.status === 'off' ? outcome.product : null
  const offCached = outcome?.status === 'off' ? outcome.cached : false
  const notFoundCode = outcome?.status === 'not-found' ? lastAttemptedCode : null
  const rateLimited = outcome?.status === 'rate-limited' ? outcome : null
  const lookupError = outcome?.status === 'error' ? en.scanScreen.lookupFailed : null
  const offlineMessage = outcome?.status === 'offline' ? en.scanScreen.offlineMessage : null

  const performLookup = useCallback(async (code: string) => {
    lookupInFlightRef.current = true

    // Abort any previous in-flight request and start a fresh one.
    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller

    const requestId = ++lookupIdRef.current

    setLastAttemptedCode(code)
    setLoading(true)
    setOutcome(null)
    setPendingSaved(false)
    // Stop the camera as soon as the lookup starts to save battery.
    setScannerActive(false)

    try {
      // Step 1: Try local catalogue store first (offline-first).
      let localEan = null
      try {
        const store = await getCatalogueStore()
        localEan = await store.lookupEan(code)
      } catch {
        // Store unavailable or lookup failed; fall through to resolveEan.
        localEan = null
      }

      // Ignore stale responses from superseded lookups.
      if (requestId !== lookupIdRef.current) return

      if (localEan) {
        // Local catalogue hit: clear any stale pending scan for this code.
        void deletePendingScan(code).catch(() => {})
        setOutcome({ status: 'local', ean: localEan })
        return
      }

      // Step 2: Call resolveEan (which tries server catalogue, then OFF).
      const result = await resolveEan(code, { signal: controller.signal })

      // Ignore stale responses from superseded lookups.
      if (requestId !== lookupIdRef.current) return

      // Local or OFF hit: clear any stale pending scan for this code so a
      // previously saved offline entry does not linger. Best-effort only.
      if (result.status === 'local' || result.status === 'off') {
        void deletePendingScan(code).catch(() => {})
      }

      // Step 3: For offline/not-found outcomes, attempt to save as pending scan.
      if (result.status === 'offline' || result.status === 'not-found') {
        try {
          await savePendingScan({ ean: code, scannedAt: new Date().toISOString() })
          if (requestId === lookupIdRef.current) {
            setPendingSaved(true)
          }
        } catch {
          // Best effort; keep existing UI even if save fails.
        }
      }

      // Check stale again after the await before setting outcome.
      if (requestId !== lookupIdRef.current) return
      setOutcome(result)
    } catch {
      // resolveEan maps failures to outcomes; this is a safety net only.
      if (requestId !== lookupIdRef.current) return
      setOutcome({ status: 'error' })
    } finally {
      // Only the latest request clears the in-flight flag; a superseded old
      // lookup must not clear it for the new request.
      if (requestId === lookupIdRef.current) {
        lookupInFlightRef.current = false
      }
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      // Only the latest request clears the loading state.
      if (requestId === lookupIdRef.current) {
        setLoading(false)
      }
    }
  }, [])

  const handleDetected = useCallback(
    (code: string) => {
      // Ignore detections when not in camera mode or a lookup is in progress.
      if (mode !== 'camera' || lookupInFlightRef.current) return
      // Validate before showing the confirmation panel; invalid codes are ignored.
      if (!isValidEanCode(code)) return
      // Pause the camera and show the confirmation panel. Nothing is looked up
      // or saved until the user taps "Look up".
      setConfirmCode(code)
      setScannerActive(false)
    },
    [mode],
  )

  /** Confirm the detected code: run the lookup for it. */
  const handleConfirmCode = () => {
    if (!confirmCode) return
    const code = confirmCode
    setConfirmCode(null)
    void performLookup(code)
  }

  /** Discard the detected code and go back to the live camera without saving. */
  const handleScanAgainFromConfirm = () => {
    setConfirmCode(null)
    setScannerActive(true)
    setMode('camera')
  }

  const handleScanAnother = () => {
    // Cancel any in-flight lookup and ignore its outcome.
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    lookupIdRef.current++
    lookupInFlightRef.current = false
    setLoading(false)
    setOutcome(null)
    setPendingSaved(false)
    setConfirmCode(null)
    setScannerActive(true)
    setMode('camera')
  }

  const handleClose = () => {
    // Cancel any in-flight lookup; the component unmounts right after. Bump
    // the request id too so late lookup results do not set state or start a
    // new pending save (a save already started may still complete).
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    lookupIdRef.current += 1
    onClose()
  }

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault()
      const nextMode: Mode = mode === 'camera' ? 'manual' : 'camera'
      setMode(nextMode)
      // Focus the newly selected tab after React re-renders.
      // requestAnimationFrame is a real browser API (not a timer); it runs
      // after the DOM has been updated so refs point to the fresh elements.
      requestAnimationFrame(() => {
        if (nextMode === 'camera') {
          cameraTabRef.current?.focus()
        } else {
          manualTabRef.current?.focus()
        }
      })
    }
  }

  const hasPanel = Boolean(
    confirmCode ||
    localResult ||
    offProduct ||
    notFoundCode ||
    rateLimited ||
    lookupError ||
    offlineMessage,
  )

  return (
    <div className="fixed inset-0 bg-canvas">
      {/* Camera view: active only when camera tab is selected and no panel shown */}
      <div className={mode === 'camera' && !hasPanel ? '' : 'hidden'}>
        <Scanner
          active={scannerActive && mode === 'camera' && !hasPanel}
          onDetected={handleDetected}
        />
      </div>

      {/* Top controls: back button top-left, torch is handled by Scanner */}
      <div className="pointer-events-none absolute left-4 right-4 top-[calc(16px+env(safe-area-inset-top))] z-[60]">
        <Button
          variant="secondary"
          className="pointer-events-auto"
          onClick={handleClose}
          aria-label={en.scanScreen.closeLabel}
        >
          {en.scanScreen.closeButton}
        </Button>
      </div>

      {/* Loading state: rendered below the header so Close stays clickable */}
      {loading && (
        <div className="absolute inset-0 z-[50] flex items-center justify-center bg-black/50">
          <LoadingState message={en.scanScreen.loadingLookup} />
        </div>
      )}

      {/* Result panel: shown when the local catalogue has the code */}
      {localResult && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3">
            {/* Source badge */}
            <div
              role="status"
              className="inline-block self-start rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]"
            >
              {localResult.source === 'OURS' ? en.scanScreen.sourceOurs : en.scanScreen.sourceOff}
            </div>

            {/* Target info */}
            <div className="flex flex-col gap-1">
              {localResult.edition && (
                <>
                  <p className="m-0 text-lg font-bold">
                    {editionDisplayName(localResult.edition, localResult.edition.flavourName)}
                  </p>
                  <p className="m-0 text-sm text-text-muted">
                    {localResult.edition.brandName} · {localResult.edition.flavourName}
                  </p>
                </>
              )}
              {!localResult.edition && localResult.flavour && (
                <>
                  <p className="m-0 text-lg font-bold">{localResult.flavour.name}</p>
                  <p className="m-0 text-sm text-text-muted">{localResult.flavour.brandName}</p>
                </>
              )}
            </div>

            {/* Action buttons */}
            <div className="flex flex-col gap-2">
              {localResult.edition && (
                <Button
                  onClick={() =>
                    navigate(`/editions/${encodeURIComponent(localResult.edition!.id)}`)
                  }
                >
                  {en.scanScreen.openEdition}
                </Button>
              )}
              {!localResult.edition && localResult.flavour && (
                <Button
                  onClick={() =>
                    navigate(`/catalog/flavours/${encodeURIComponent(localResult.flavour!.id)}`)
                  }
                >
                  {en.scanScreen.chooseEdition}
                </Button>
              )}
              <Button variant="secondary" onClick={handleScanAnother}>
                {en.scanScreen.scanAnother}
              </Button>
            </div>

            {/* Attribution link */}
            <Button variant="ghost" onClick={() => navigate('/about')}>
              {en.scanScreen.aboutLink}
            </Button>
          </div>
        </div>
      )}

      {/* Open Food Facts product panel: shown when OFF (or cache) has the code */}
      {offProduct && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3">
            {/* Source badge */}
            <div
              role="status"
              className="inline-block self-start rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]"
            >
              {en.scanScreen.sourceOff}
            </div>

            {/* Remote OFF image: hotlinked with attribution, never stored */}
            {offProduct.imageUrl && (
              <img
                src={offProduct.imageUrl}
                alt={offProduct.name}
                referrerPolicy="no-referrer"
                className="h-32 w-32 self-center rounded-lg object-contain"
              />
            )}

            {/* Product info */}
            <div className="flex flex-col gap-1">
              <p className="m-0 text-lg font-bold">{offProduct.name}</p>
              {offProduct.brands.length > 0 && (
                <p className="m-0 text-sm text-text-muted">{offProduct.brands.join(', ')}</p>
              )}
              {offProduct.quantity && (
                <p className="m-0 text-sm text-text-muted">{offProduct.quantity}</p>
              )}
            </div>

            {/* Attribution */}
            <p className="m-0 text-xs text-text-muted">
              {en.scanScreen.offAttribution}{' '}
              <button
                type="button"
                onClick={() => navigate('/about')}
                className="min-h-11 cursor-pointer border-none bg-transparent p-0 text-accent underline hover:text-accent/80"
              >
                {en.scanScreen.aboutLink}
              </button>
            </p>

            {offCached && <p className="m-0 text-xs text-text-muted">{en.scanScreen.fromCache}</p>}

            {/* Action buttons */}
            <div className="flex flex-col gap-2">
              <Button
                onClick={() =>
                  navigate(
                    `/create?ean=${encodeURIComponent(lastAttemptedCode)}` +
                      `&name=${encodeURIComponent(offProduct.name)}` +
                      `&brands=${encodeURIComponent(offProduct.brands.join(','))}` +
                      '&source=OPEN_FOOD_FACTS',
                  )
                }
              >
                {en.scanScreen.addToCatalogue}
              </Button>
              <Button variant="secondary" onClick={handleScanAnother}>
                {en.scanScreen.scanAnother}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Unknown EAN fallback: shown when neither catalogue nor OFF know the code */}
      {notFoundCode && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3">
            <p className="m-0 text-lg font-bold">{en.scanScreen.unknownEanTitle}</p>
            <p className="m-0 text-sm text-text-muted">
              {en.scanScreen.unknownEanMessage} ({notFoundCode})
            </p>
            {pendingSaved && (
              <>
                <p role="status" className="m-0 text-sm text-text-muted">
                  {en.scanScreen.savedAsPending}
                </p>
                <Button variant="secondary" onClick={() => navigate('/pending-scans')}>
                  {en.scanScreen.openPendingScans}
                </Button>
              </>
            )}
            <div className="flex flex-col gap-2">
              <Button onClick={() => navigate(`/create?ean=${encodeURIComponent(notFoundCode)}`)}>
                {en.scanScreen.enterManually}
              </Button>
              <Button variant="secondary" onClick={() => navigate('/search')}>
                {en.scanScreen.searchCatalogue}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Rate-limited state: OFF request budget exhausted */}
      {rateLimited && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3">
            <p className="m-0 text-lg font-bold">{en.common.errorTitle}</p>
            <p className="m-0 text-sm text-text-muted">
              {en.scanScreen.rateLimitedMessage.replace(
                '{seconds}',
                String(Math.ceil(rateLimited.retryAfterMs / 1000)),
              )}
            </p>
            <div className="flex flex-col gap-2">
              <Button onClick={() => void performLookup(lastAttemptedCode)}>
                {en.scanner.tryAgain}
              </Button>
              <Button
                variant="secondary"
                onClick={() => navigate(`/create?ean=${encodeURIComponent(lastAttemptedCode)}`)}
              >
                {en.scanScreen.enterManually}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Error/offline state: shown on lookup failure */}
      {(lookupError || offlineMessage) && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3">
            <ErrorState message={lookupError ?? offlineMessage ?? ''} />
            {offlineMessage && pendingSaved && (
              <>
                <p role="status" className="m-0 text-sm text-text-muted">
                  {en.scanScreen.savedAsPending}
                </p>
                <Button variant="secondary" onClick={() => navigate('/pending-scans')}>
                  {en.scanScreen.openPendingScans}
                </Button>
              </>
            )}
            <div className="flex flex-col gap-2">
              <Button onClick={() => void performLookup(lastAttemptedCode)}>
                {en.scanner.tryAgain}
              </Button>
              <Button
                variant="secondary"
                onClick={() => navigate(`/create?ean=${encodeURIComponent(lastAttemptedCode)}`)}
              >
                {en.scanScreen.enterManually}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Confirmation panel: shown after a camera detection, before any lookup */}
      {confirmCode && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3">
            <p className="m-0 text-lg font-bold">{en.scanScreen.confirmCodeTitle}</p>
            <p
              role="status"
              data-testid="confirm-code"
              className="m-0 break-all text-3xl font-bold tracking-wider"
            >
              {confirmCode}
            </p>
            {/* Action buttons: primary Look up, secondary Scan again (both ≥44px) */}
            <div className="flex flex-col gap-2">
              <Button onClick={handleConfirmCode}>{en.scanScreen.continueButton}</Button>
              <Button variant="secondary" onClick={handleScanAgainFromConfirm}>
                {en.scanner.scanAgain}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Mode tabs and manual entry: shown when no result panel is displayed */}
      {!hasPanel && (
        <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
          <div className="flex flex-col gap-3">
            {/* Mode tabs */}
            <div
              role="tablist"
              aria-label={en.scanScreen.modeLabel}
              onKeyDown={handleTabKeyDown}
              className="flex gap-2"
            >
              <button
                ref={cameraTabRef}
                id="scan-mode-camera"
                type="button"
                role="tab"
                aria-selected={mode === 'camera'}
                aria-controls="scan-mode-panel"
                tabIndex={mode === 'camera' ? 0 : -1}
                onClick={() => setMode('camera')}
                className={[
                  'min-h-11 flex-1 rounded-lg px-4 py-3 text-center font-bold',
                  mode === 'camera' ? 'bg-accent text-[#141C30]' : 'bg-canvas text-text',
                ].join(' ')}
              >
                {en.scanScreen.cameraTab}
              </button>
              <button
                ref={manualTabRef}
                id="scan-mode-manual"
                type="button"
                role="tab"
                aria-selected={mode === 'manual'}
                aria-controls="scan-mode-panel"
                tabIndex={mode === 'manual' ? 0 : -1}
                onClick={() => setMode('manual')}
                className={[
                  'min-h-11 flex-1 rounded-lg px-4 py-3 text-center font-bold',
                  mode === 'manual' ? 'bg-accent text-[#141C30]' : 'bg-canvas text-text',
                ].join(' ')}
              >
                {en.scanScreen.manualTab}
              </button>
            </div>

            {/* Tab panel: camera notice and manual entry form */}
            <div
              id="scan-mode-panel"
              role="tabpanel"
              aria-labelledby={mode === 'camera' ? 'scan-mode-camera' : 'scan-mode-manual'}
            >
              <p className="m-0 text-xs text-text-muted">{en.scanScreen.cameraNotice}</p>
              {mode === 'manual' && <ManualEntry onSubmit={(code) => void performLookup(code)} />}
            </div>

            {/* Search fallback link */}
            <Button variant="ghost" onClick={() => navigate('/search')}>
              {en.scanScreen.searchFallback}
            </Button>

            {/* About & attribution link */}
            <Button variant="ghost" onClick={() => navigate('/about')}>
              {en.scanScreen.aboutLink}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
