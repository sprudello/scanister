import { useCallback, useEffect, useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import OfflineBanner from '../components/ui/OfflineBanner'
import Scanner from '../scanner/Scanner'
import type { ScannerDebug } from '../scanner/Scanner'

type Props = {
  offline?: boolean
}

/**
 * Full-screen live scanner test page (E0-S10/E0-S11 diagnostics).
 * Clearly marked as a test so users never mistake it for the real scan flow.
 */
export default function ScannerTestPage({ offline }: Props) {
  const [lastCode, setLastCode] = useState<string | null>(null)
  const [debug, setDebug] = useState<ScannerDebug | null>(null)

  const handleDetected = useCallback((code: string) => {
    setLastCode(code)
  }, [])

  // Clear the last detected code when the page goes to background so a stale
  // code from before backgrounding is never shown after returning; the restarted
  // camera/detector must produce it freshly. The listener only calls setState
  // inside the event handler, never synchronously in the effect body.
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        setLastCode(null)
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  return (
    <div className="fixed inset-0">
      {/* Live camera preview (Scanner is fixed inset-0 itself). */}
      <Scanner active onDetected={handleDetected} onDebug={setDebug} />

      {/* Top control: back button top-left; the top-right stays free for the
          Scanner torch toggle. */}
      <div className="pointer-events-none absolute left-4 right-4 top-[calc(16px+env(safe-area-inset-top))] z-[60]">
        <Button
          variant="secondary"
          className="pointer-events-auto"
          onClick={() => window.location.assign('/device-check')}
        >
          {en.scannerTest.back}
        </Button>
      </div>

      {/* Bottom panel: offline hint, test badge, description, camera notice, hint,
          last detection result and scanner debug info. */}
      <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
        <OfflineBanner forcedOffline={offline} />
        <div
          role="status"
          className="mb-2 inline-block rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]"
        >
          {en.scannerTest.testBadge}: {en.scannerTest.title}
        </div>
        <p className="m-0 text-sm">{en.scannerTest.description}</p>
        <p className="m-0 mt-2 text-xs text-text-muted">{en.scannerTest.cameraNotice}</p>
        <p className="m-0 mt-2 text-sm text-text-muted">{en.scannerTest.hint}</p>
        <p aria-live="polite" className="m-0 mt-2 font-bold">
          {lastCode ? `${en.scannerTest.detectedLabel}: ${lastCode}` : en.scannerTest.noDetection}
        </p>
        {/* Debug panel: test page only, small text so the camera stays visible. */}
        {debug && (
          <>
            <p className="m-0 mt-2 text-[11px] font-bold text-text-muted">
              {en.scannerTest.debugTitle}
            </p>
            <dl data-testid="scanner-debug" className="m-0 mt-2 grid grid-cols-2 gap-x-3">
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugVideoSize}</dt>
                <dd data-testid="debug-video-size" className="m-0 font-mono">
                  {`${debug.videoWidth}×${debug.videoHeight}`}
                </dd>
              </div>
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugReadyState}</dt>
                <dd data-testid="debug-ready-state" className="m-0 font-mono">
                  {String(debug.readyState)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugPaused}</dt>
                <dd data-testid="debug-paused" className="m-0 font-mono">
                  {debug.paused ? en.scannerTest.debugYes : en.scannerTest.debugNo}
                </dd>
              </div>
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugTrackState}</dt>
                <dd data-testid="debug-track-state" className="m-0 font-mono">
                  {debug.trackState}
                </dd>
              </div>
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugOpenStreams}</dt>
                <dd data-testid="debug-open-streams" className="m-0 font-mono">
                  {String(debug.openStreams)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugFramesDecoded}</dt>
                <dd data-testid="debug-frames-decoded" className="m-0 font-mono">
                  {String(debug.framesDecoded)}
                </dd>
              </div>
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugLastError}</dt>
                <dd data-testid="debug-last-error" className="m-0 font-mono">
                  {debug.lastError ?? en.scannerTest.debugNone}
                </dd>
              </div>
              <div className="flex justify-between gap-2 text-[11px] leading-tight">
                <dt className="text-text-muted">{en.scannerTest.debugMode}</dt>
                <dd data-testid="debug-mode" className="m-0 font-mono">
                  {debug.mode === 'installed'
                    ? en.scannerTest.debugModeInstalled
                    : en.scannerTest.debugModeBrowser}
                </dd>
              </div>
            </dl>
          </>
        )}
      </div>
    </div>
  )
}
