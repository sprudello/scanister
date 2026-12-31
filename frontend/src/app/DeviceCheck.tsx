import { useEffect, useRef, useState } from 'react'
import { en } from '../i18n/en'
import Button from '../components/ui/Button'
import Card from '../components/ui/Card'
import { isStandalone } from '../lib/deviceDetect'
import { isPasskeySupported } from '../auth/webauthn'
import { loadBarcodeDetector } from '../scanner/useBarcodeDetector'
import type { DetectorHandle } from '../scanner/useBarcodeDetector'
import { registerCameraStream, stopCameraStream } from '../scanner/Scanner'
import { enablePushNotifications, pushSupported, sendTestPush } from '../push/pushClient'
import { userFacingError } from '../lib/errors'

type CameraPermissionState = 'granted' | 'denied' | 'prompt' | 'unknown'

type ServiceWorkerStatus = 'active' | 'inactive' | 'unsupported'

type TorchCheckResult = { available: boolean } | null

function StatusBadge({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span>{label}</span>
      <span className="rounded-full bg-canvas px-3 py-1 text-sm font-bold text-accent-text">
        {value}
      </span>
    </div>
  )
}

type Props = {
  onBack?: () => void
}

export default function DeviceCheck({ onBack }: Props = {}) {
  // Synchronous capability checks (safe to compute during render, like Onboarding).
  const standalone = isStandalone()
  const passkeySupported = isPasskeySupported()
  const barcodeDetectorAvailable = typeof window !== 'undefined' && 'BarcodeDetector' in window
  const pushAvailable = pushSupported()

  // Async checks resolved in effects via promise callbacks (no sync setState).
  const [cameraPermission, setCameraPermission] = useState<CameraPermissionState>('unknown')
  const [serviceWorkerStatus, setServiceWorkerStatus] = useState<ServiceWorkerStatus | null>(null)

  // WASM scanner check (lazy: only on button tap).
  const [scannerLoading, setScannerLoading] = useState(false)
  const [scannerLoadedSource, setScannerLoadedSource] = useState<'native' | 'wasm' | null>(null)
  const [scannerError, setScannerError] = useState<string | null>(null)

  // Torch check (only on button tap).
  const [torchChecking, setTorchChecking] = useState(false)
  const [torchResult, setTorchResult] = useState<TorchCheckResult>(null)
  const [torchError, setTorchError] = useState<string | null>(null)

  // Push notification actions (only on button tap).
  const [pushBusy, setPushBusy] = useState(false)
  const [pushSubscribed, setPushSubscribed] = useState(false)
  const [enableError, setEnableError] = useState<string | null>(null)
  const [testBusy, setTestBusy] = useState(false)
  const [testResult, setTestResult] = useState<{ delivered: number; failed: number } | null>(null)
  const [testError, setTestError] = useState<string | null>(null)

  // Live camera stream used by the torch check; released on unmount/hidden.
  const streamRef = useRef<MediaStream | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        stopCameraStream(streamRef.current)
        streamRef.current = null
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)

    return () => {
      mountedRef.current = false
      document.removeEventListener('visibilitychange', handleVisibilityChange)
      stopCameraStream(streamRef.current)
      streamRef.current = null
    }
  }, [])

  useEffect(() => {
    let cancelled = false

    if (typeof navigator !== 'undefined' && navigator.permissions?.query) {
      navigator.permissions
        .query({ name: 'camera' as PermissionName })
        .then((status) => {
          if (cancelled) return
          const state = status.state
          if (state === 'granted' || state === 'denied' || state === 'prompt') {
            setCameraPermission(state)
          } else {
            setCameraPermission('unknown')
          }
        })
        .catch(() => {
          if (!cancelled) setCameraPermission('unknown')
        })
    }

    if (
      typeof navigator !== 'undefined' &&
      navigator.serviceWorker &&
      typeof navigator.serviceWorker.ready !== 'undefined'
    ) {
      const sw = navigator.serviceWorker
      sw.ready
        .then((registration) => {
          if (cancelled) return
          const controlled = Boolean(sw.controller) || registration.active
          setServiceWorkerStatus(controlled ? 'active' : 'inactive')
        })
        .catch(() => {
          if (!cancelled) setServiceWorkerStatus('inactive')
        })
    } else {
      // Service worker not supported in this browser.
      queueMicrotask(() => {
        if (!cancelled) setServiceWorkerStatus('unsupported')
      })
    }

    return () => {
      cancelled = true
    }
  }, [])

  const handleLoadScanner = async () => {
    setScannerLoading(true)
    setScannerError(null)
    try {
      const handle: DetectorHandle = await loadBarcodeDetector()
      // Verify the handle really loaded before marking it as loaded.
      if (handle.source === 'wasm' || handle.source === 'native') {
        setScannerLoadedSource(handle.source)
      } else {
        setScannerError(en.deviceCheck.loadError)
      }
    } catch {
      setScannerError(en.deviceCheck.loadError)
    } finally {
      setScannerLoading(false)
    }
  }

  const handleTorchCheck = async () => {
    setTorchChecking(true)
    setTorchResult(null)
    setTorchError(null)
    let stream: MediaStream | null = null
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
      // Track the opened stream immediately so it is released even when the
      // component unmounts or the page goes hidden before this check finishes.
      registerCameraStream(stream)
      if (!mountedRef.current || document.visibilityState === 'hidden') {
        // Unmounted or page hidden while getUserMedia was pending: do not use the
        // camera. The finally block below stops the stream exactly once.
        return
      }
      streamRef.current = stream
      const track = stream.getVideoTracks()[0]
      const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined
      setTorchResult({ available: Boolean(caps?.torch) })
    } catch {
      if (mountedRef.current) {
        setTorchError(en.deviceCheck.torchError)
      }
    } finally {
      stopCameraStream(stream)
      if (streamRef.current === stream) {
        streamRef.current = null
      }
      if (mountedRef.current) {
        setTorchChecking(false)
      }
    }
  }

  const handleEnablePush = async () => {
    setPushBusy(true)
    setEnableError(null)
    try {
      const result = await enablePushNotifications()
      if (result.subscribed) {
        setPushSubscribed(true)
      } else if (result.message) {
        setEnableError(result.message)
      }
    } catch (err: unknown) {
      setEnableError(userFacingError(err, en.common.errorTitle))
    } finally {
      setPushBusy(false)
    }
  }

  const handleSendTest = async () => {
    setTestBusy(true)
    setTestResult(null)
    setTestError(null)
    try {
      const result = await sendTestPush()
      setTestResult({ delivered: result.delivered, failed: result.failed })
    } catch (err: unknown) {
      setTestError(userFacingError(err, en.common.errorTitle))
    } finally {
      setTestBusy(false)
    }
  }

  const cameraPermissionLabel =
    cameraPermission === 'granted'
      ? en.deviceCheck.cameraGranted
      : cameraPermission === 'denied'
        ? en.deviceCheck.cameraDenied
        : cameraPermission === 'prompt'
          ? en.deviceCheck.cameraPrompt
          : en.deviceCheck.cameraUnknown

  return (
    <main className="shell flex flex-col gap-4">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-accent-text">{en.deviceCheck.title}</h1>
        <Button variant="ghost" onClick={onBack ?? (() => window.location.assign('/'))}>
          {en.deviceCheck.back}
        </Button>
      </header>

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.deviceCheck.checksTitle}</h2>
        <StatusBadge
          label={en.deviceCheck.standalone}
          value={standalone ? en.deviceCheck.standaloneYes : en.deviceCheck.standaloneNo}
        />
        <StatusBadge label={en.deviceCheck.cameraPermission} value={cameraPermissionLabel} />
        <StatusBadge
          label={en.deviceCheck.barcodeDetector}
          value={
            barcodeDetectorAvailable
              ? en.deviceCheck.barcodeAvailable
              : en.deviceCheck.barcodeUnavailable
          }
        />
        <StatusBadge
          label={en.deviceCheck.passkey}
          value={passkeySupported ? en.deviceCheck.passkeyYes : en.deviceCheck.passkeyNo}
        />
        <StatusBadge
          label={en.deviceCheck.serviceWorker}
          value={
            serviceWorkerStatus === 'active'
              ? en.deviceCheck.serviceWorkerActive
              : serviceWorkerStatus === 'inactive'
                ? en.deviceCheck.serviceWorkerInactive
                : serviceWorkerStatus === 'unsupported'
                  ? en.deviceCheck.serviceWorkerUnsupported
                  : en.common.loading
          }
        />
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.deviceCheck.wasmScanner}</h2>
        <Button variant="secondary" loading={scannerLoading} onClick={handleLoadScanner}>
          {scannerLoading ? en.deviceCheck.loadingScanner : en.deviceCheck.loadScanner}
        </Button>
        {scannerLoadedSource && (
          <p role="status" className="text-sm text-accent-text">
            {scannerLoadedSource === 'wasm'
              ? en.deviceCheck.wasmLoadedFromOwnOrigin
              : en.deviceCheck.nativeLoadedFromOwnOrigin}
          </p>
        )}
        {scannerError && (
          <p role="alert" className="text-sm text-danger">
            {scannerError}
          </p>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.deviceCheck.torchCheck}</h2>
        <Button variant="secondary" loading={torchChecking} onClick={handleTorchCheck}>
          {torchChecking ? en.deviceCheck.checkingTorch : en.deviceCheck.checkTorch}
        </Button>
        {torchResult && (
          <p role="status" className="text-sm text-accent-text">
            {torchResult.available
              ? en.deviceCheck.torchAvailable
              : en.deviceCheck.torchUnavailable}
          </p>
        )}
        {torchError && (
          <p role="alert" className="text-sm text-danger">
            {torchError}
          </p>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.push.title}</h2>
        <StatusBadge
          label={en.push.supportStatus}
          value={pushAvailable ? en.push.supportStatusYes : en.push.supportStatusNo}
        />
        <Button
          variant="secondary"
          loading={pushBusy}
          disabled={!pushAvailable}
          onClick={handleEnablePush}
        >
          {pushBusy ? en.push.enabling : en.push.enableButton}
        </Button>
        {pushSubscribed && (
          <p role="status" className="text-sm text-accent-text">
            {en.push.subscribed}
          </p>
        )}
        {enableError && (
          <p role="alert" className="text-sm text-danger">
            {enableError}
          </p>
        )}
        <Button
          variant="secondary"
          loading={testBusy}
          disabled={!pushAvailable}
          onClick={handleSendTest}
        >
          {testBusy ? en.push.sendingTest : en.push.testButton}
        </Button>
        {testResult && (
          <p role="status" className="text-sm text-accent-text">
            {en.push.testResult
              .replace('{delivered}', String(testResult.delivered))
              .replace('{failed}', String(testResult.failed))}
          </p>
        )}
        {testError && (
          <p role="alert" className="text-sm text-danger">
            {testError}
          </p>
        )}
      </Card>

      <Card className="flex flex-col gap-3">
        <h2 className="m-0 text-lg font-bold">{en.deviceCheck.scanTestSection}</h2>
        <p className="m-0 text-sm text-text-muted">{en.deviceCheck.scanTestHint}</p>
        <Button variant="secondary" onClick={() => window.location.assign('/device-check/scan')}>
          {en.deviceCheck.openScanTest}
        </Button>
      </Card>
    </main>
  )
}
