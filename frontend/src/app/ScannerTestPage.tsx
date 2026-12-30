import { useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import OfflineBanner from '../components/ui/OfflineBanner'
import Scanner from '../scanner/Scanner'

type Props = {
  offline?: boolean
}

/**
 * Full-screen live scanner test page (E0-S10/E0-S11 diagnostics).
 * Clearly marked as a test so users never mistake it for the real scan flow.
 */
export default function ScannerTestPage({ offline }: Props) {
  const [lastCode, setLastCode] = useState<string | null>(null)

  const handleDetected = (code: string) => {
    setLastCode(code)
  }

  return (
    <div className="fixed inset-0">
      {/* Live camera preview (Scanner is fixed inset-0 itself). */}
      <Scanner active onDetected={handleDetected} />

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

      {/* Bottom panel: offline hint, test badge, description, hint and last detection result. */}
      <div className="pointer-events-auto absolute inset-x-0 bottom-0 z-[60] bg-card/95 p-4 pb-[calc(16px+env(safe-area-inset-bottom))]">
        <OfflineBanner forcedOffline={offline} />
        <div
          role="status"
          className="mb-2 inline-block rounded-full bg-accent px-3 py-1 text-sm font-bold text-[#141C30]"
        >
          {en.scannerTest.testBadge}: {en.scannerTest.title}
        </div>
        <p className="m-0 text-sm">{en.scannerTest.description}</p>
        <p className="m-0 mt-2 text-sm text-text-muted">{en.scannerTest.hint}</p>
        <p aria-live="polite" className="m-0 mt-2 font-bold">
          {lastCode ? `${en.scannerTest.detectedLabel}: ${lastCode}` : en.scannerTest.noDetection}
        </p>
      </div>
    </div>
  )
}
