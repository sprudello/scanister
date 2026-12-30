import { useState, useEffect, useRef, useCallback } from 'react'
import { en } from '../i18n/en'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import Button from '../components/ui/Button'
import { loadBarcodeDetector } from './useBarcodeDetector'
import type { DetectorHandle } from './useBarcodeDetector'
import { createScanConsensus } from './scanConsensus'
import type { ScanConsensus } from './scanConsensus'
import { isStandalone } from '../lib/deviceDetect'

type Props = {
  onDetected?: (code: string) => void
  active?: boolean
  onDebug?: (debug: ScannerDebug) => void
}

export type ScannerDebug = {
  videoWidth: number
  videoHeight: number
  readyState: number
  paused: boolean
  trackState: string
  openStreams: number
  framesDecoded: number
  lastError: string | null
  mode: 'installed' | 'browser'
}

/** Detection loop interval in ms. */
const DETECT_INTERVAL_MS = 200
/** How long (ms) the scanner waits without an accepted result before showing the hint. */
const HINT_DELAY_MS = 3000
/** Fraction of min(videoWidth, videoHeight) used as the ROI square side (centre crop). */
const ROI_SIDE_FRACTION = 0.95

/** Module-level set of all currently open camera streams. */
const openCameraStreams = new Set<MediaStream>()

export function registerCameraStream(stream: MediaStream | null): void {
  if (stream) openCameraStreams.add(stream)
}

export function getOpenCameraStreamCount(): number {
  return openCameraStreams.size
}

export function stopCameraStream(stream: MediaStream | null): void {
  if (!stream) return
  openCameraStreams.delete(stream)
  // Stop every track so the camera light turns off even if some tracks fail.
  const tracks = stream.getTracks()
  const targets = tracks.length > 0 ? tracks : stream.getVideoTracks()
  targets.forEach((track) => {
    try {
      track.stop()
    } catch {
      // Ignore per-track stop failures so the remaining tracks still stop.
    }
  })
}

export default function Scanner({ onDetected, active = true, onDebug }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectorRef = useRef<DetectorHandle | null>(null)
  const intervalRef = useRef<number | null>(null)
  const frameTimeoutRef = useRef<number | null>(null)
  const fallbackPollRef = useRef<number | null>(null)
  const rVfcIdRef = useRef<number | null>(null)
  const runIdRef = useRef(0)
  const framesDecodedRef = useRef(0)
  const lastErrorRef = useRef<string | null>(null)
  const pendingGetUserMediaRef = useRef<Promise<MediaStream> | null>(null)
  /** Multi-frame consensus for the current camera run. */
  const consensusRef = useRef<ScanConsensus | null>(null)
  /** True once a code was accepted; further detections are paused until restart. */
  const detectedRef = useRef(false)
  /** Timer that shows the torch/manual hint after HINT_DELAY_MS without a result. */
  const hintTimerRef = useRef<number | null>(null)

  // Keep the latest detection/debug callbacks in refs so parent re-renders with a new
  // callback do not restart the camera (the effect must depend only on active/visible/startCamera).
  const onDetectedRef = useRef(onDetected)
  const onDebugRef = useRef(onDebug)

  const [status, setStatus] = useState<'loading' | 'scanning' | 'error'>('loading')
  const [errorMessage, setErrorMessage] = useState<string>('')
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [visible, setVisible] = useState(true)
  const [showHint, setShowHint] = useState(false)

  useEffect(() => {
    onDetectedRef.current = onDetected
  }, [onDetected])

  useEffect(() => {
    onDebugRef.current = onDebug
  }, [onDebug])

  /** Invalidate the current camera run so stale promises/timers cannot attach or update. */
  const invalidateRun = useCallback(() => {
    runIdRef.current += 1
  }, [])

  /** Emit debug snapshot to the onDebug callback. */
  const emitDebug = useCallback(() => {
    if (!onDebugRef.current) return
    const video = videoRef.current
    const stream = streamRef.current
    const track = stream?.getVideoTracks()[0]
    const debug: ScannerDebug = {
      videoWidth: video?.videoWidth ?? 0,
      videoHeight: video?.videoHeight ?? 0,
      readyState: video?.readyState ?? 0,
      paused: video?.paused ?? true,
      trackState: track?.readyState ?? 'none',
      openStreams: openCameraStreams.size,
      framesDecoded: framesDecodedRef.current,
      lastError: lastErrorRef.current,
      mode: isStandalone() ? 'installed' : 'browser',
    }
    onDebugRef.current(debug)
  }, [])

  /** Stop all timers, cancel rVFC, stop stream, clear srcObject. */
  const stopMedia = useCallback(() => {
    // Clear frame timeout
    if (frameTimeoutRef.current !== null) {
      clearTimeout(frameTimeoutRef.current)
      frameTimeoutRef.current = null
    }
    // Cancel requestVideoFrameCallback
    const video = videoRef.current
    if (video && rVfcIdRef.current !== null) {
      try {
        video.cancelVideoFrameCallback(rVfcIdRef.current)
      } catch {
        // Ignore cancel errors
      }
      rVfcIdRef.current = null
    }
    // Clear fallback frame poll
    if (fallbackPollRef.current !== null) {
      clearInterval(fallbackPollRef.current)
      fallbackPollRef.current = null
    }
    // Clear detection interval
    if (intervalRef.current !== null) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    // Clear the delayed hint timer so it cannot fire after the camera stopped.
    if (hintTimerRef.current !== null) {
      clearTimeout(hintTimerRef.current)
      hintTimerRef.current = null
    }
    detectorRef.current = null
    stopCameraStream(streamRef.current)
    streamRef.current = null
    consensusRef.current = null
    if (video) {
      video.srcObject = null
    }
  }, [])

  /** Crop the centre ROI (square, side = ROI_SIDE_FRACTION * min(video dims)) into a fresh canvas. */
  const cropRoi = useCallback((vid: HTMLVideoElement): HTMLCanvasElement => {
    // Create a fresh offscreen canvas per call so no hook-owned value is mutated.
    const canvas = document.createElement('canvas')
    // Square side covers the on-screen scan frame plus a small margin.
    const side = Math.max(
      1,
      Math.floor(Math.min(vid.videoWidth, vid.videoHeight) * ROI_SIDE_FRACTION),
    )
    canvas.width = side
    canvas.height = side
    const ctx = canvas.getContext('2d')
    if (ctx) {
      // Centre crop: source rect centred on the video frame.
      const sx = Math.floor((vid.videoWidth - side) / 2)
      const sy = Math.floor((vid.videoHeight - side) / 2)
      try {
        ctx.drawImage(vid, sx, sy, side, side, 0, 0, side, side)
      } catch {
        // Ignore draw failures (e.g. video not ready); detection continues on next frame.
      }
    }
    return canvas
  }, [])

  /** Single stable start function used for first open, return from background, and Try again. */
  const startCamera = useCallback(async () => {
    // Increment runId to invalidate any stale promises/timers from a previous run.
    invalidateRun()
    const runId = runIdRef.current

    // Stop any existing stream/timers/detector before starting fresh.
    stopMedia()

    // Reset state for new start.
    framesDecodedRef.current = 0
    lastErrorRef.current = null
    detectedRef.current = false
    consensusRef.current = createScanConsensus()
    setStatus('loading')
    setErrorMessage('')
    setTorchOn(false)
    setTorchAvailable(false)
    setShowHint(false)
    emitDebug()

    // Arm the delayed hint: after HINT_DELAY_MS without an accepted result, show
    // the torch/manual-entry suggestion. Cleared on stopMedia and when detected.
    if (hintTimerRef.current !== null) {
      clearTimeout(hintTimerRef.current)
    }
    hintTimerRef.current = window.setTimeout(() => {
      if (runIdRef.current !== runId) return
      if (!detectedRef.current) setShowHint(true)
    }, HINT_DELAY_MS)

    try {
      // Check if getUserMedia is available
      if (!navigator.mediaDevices?.getUserMedia) {
        lastErrorRef.current = 'getUserMedia not available'
        setStatus('error')
        setErrorMessage(en.scanner.startError)
        emitDebug()
        return
      }

      // Serialize concurrent getUserMedia calls: wait for any pending request to settle
      // before making a new one. This prevents duplicate streams when the user rapidly
      // toggles visibility or clicks Try again multiple times.
      const previousRequest = pendingGetUserMediaRef.current
      if (previousRequest) {
        try {
          await previousRequest
        } catch {
          // Ignore rejection from previous request; we only care that it settled.
        }
        // After waiting, check if this run is still current. If not, return early.
        if (runIdRef.current !== runId) return
      }

      // Request camera access (video only, no audio). Higher resolution and
      // continuous autofocus where supported improve barcode readability.
      const request = navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 },
          advanced: [{ focusMode: 'continuous' }],
        } as unknown as MediaTrackConstraints,
        audio: false,
      })
      pendingGetUserMediaRef.current = request

      let stream: MediaStream
      try {
        stream = await request
      } finally {
        if (pendingGetUserMediaRef.current === request) {
          pendingGetUserMediaRef.current = null
        }
      }

      // Check if this run is still current
      if (runIdRef.current !== runId) {
        stopCameraStream(stream)
        return
      }

      registerCameraStream(stream)
      streamRef.current = stream

      // Attach stream to video element (must exist; treat as error if missing)
      const video = videoRef.current
      if (!video) {
        lastErrorRef.current = 'Video element not mounted'
        stopMedia()
        setStatus('error')
        setErrorMessage(en.scanner.startError)
        return
      }

      video.srcObject = stream
      video.muted = true
      video.playsInline = true

      // Arm a 3000ms frame timeout: if no frame arrives, show error.
      frameTimeoutRef.current = window.setTimeout(() => {
        if (runIdRef.current !== runId) return
        // Timeout reached: invalidate this run, stop everything, show error.
        invalidateRun()
        const playError = lastErrorRef.current
        lastErrorRef.current = playError ? `${playError} + frame timeout` : en.scanner.frameTimeout
        stopMedia()
        setTorchOn(false)
        setTorchAvailable(false)
        setStatus('error')
        setErrorMessage(en.scanner.frameTimeout)
        emitDebug()
      }, 3000)

      // Observe first frame using requestVideoFrameCallback when available.
      if (video.requestVideoFrameCallback) {
        const handleFrame = () => {
          if (runIdRef.current !== runId) return
          framesDecodedRef.current++
          // Clear timeout on first frame
          if (frameTimeoutRef.current !== null) {
            clearTimeout(frameTimeoutRef.current)
            frameTimeoutRef.current = null
          }
          emitDebug()
          // Schedule next callback
          rVfcIdRef.current = video.requestVideoFrameCallback(handleFrame)
        }
        rVfcIdRef.current = video.requestVideoFrameCallback(handleFrame)
      } else {
        // Fallback polling interval (~100ms) that checks readyState/videoWidth.
        fallbackPollRef.current = window.setInterval(() => {
          if (runIdRef.current !== runId) return
          const vid = videoRef.current
          if (!vid) return
          if (vid.readyState >= 2 && vid.videoWidth > 0) {
            framesDecodedRef.current++
            // Clear timeout once frame arrives
            if (frameTimeoutRef.current !== null) {
              clearTimeout(frameTimeoutRef.current)
              frameTimeoutRef.current = null
            }
            emitDebug()
          }
        }, 100)
      }

      // Call play and handle rejection gracefully (some browsers require user interaction).
      try {
        await video.play()
      } catch (err: unknown) {
        // Store error message in lastErrorRef for debug but do not ignore/crash.
        // Only update if this run is still current.
        if (runIdRef.current === runId) {
          const errorMsg = err instanceof Error ? err.message : String(err)
          lastErrorRef.current = errorMsg
          emitDebug()
        }
      }

      // Check if this run is still current after play()
      if (runIdRef.current !== runId) return

      // Reset torch state before reporting capabilities so a stale "on" from a
      // previous session never shows after background/resume.
      setTorchOn(false)

      // Check torch capability
      const track = stream.getVideoTracks()[0]
      const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined
      setTorchAvailable(Boolean(caps?.torch))

      setStatus('scanning')
      emitDebug()

      // Load detector lazily on first scan loop start
      loadBarcodeDetector()
        .then((detector) => {
          if (runIdRef.current !== runId) return
          detectorRef.current = detector

          // Start detection loop (~200ms interval, reads ONLY videoRef.current).
          // Each frame is cropped to the centre ROI and fed through the multi-frame
          // consensus; only an accepted result reaches onDetected.
          intervalRef.current = window.setInterval(() => {
            if (runIdRef.current !== runId || !videoRef.current || !detectorRef.current) return
            // Pause further detections once a code was accepted (until restart).
            if (detectedRef.current) return

            const vid = videoRef.current
            if (vid.readyState >= 2 && vid.videoWidth > 0) {
              const source = cropRoi(vid)
              detectorRef.current
                .detect(source)
                .then((results) => {
                  if (runIdRef.current !== runId || detectedRef.current) return
                  const consensus = consensusRef.current
                  if (!consensus) return
                  const first = results[0]
                  const outcome = consensus.addFrame(first?.rawValue ?? null, first?.format ?? null)
                  if (outcome.accepted && outcome.code && onDetectedRef.current) {
                    detectedRef.current = true
                    // Stop the hint timer: a result was accepted.
                    if (hintTimerRef.current !== null) {
                      clearTimeout(hintTimerRef.current)
                      hintTimerRef.current = null
                    }
                    setShowHint(false)
                    onDetectedRef.current(outcome.code)
                  }
                })
                .catch(() => {
                  // Ignore detection errors, continue scanning
                })
            }
          }, DETECT_INTERVAL_MS)
        })
        .catch(() => {
          if (runIdRef.current !== runId) return
          // Stop the camera before showing the error so no track keeps running.
          lastErrorRef.current = 'Detector load failed'
          stopMedia()
          setTorchOn(false)
          setTorchAvailable(false)
          setStatus('error')
          setErrorMessage(en.scanner.startError)
          emitDebug()
        })
    } catch (err: unknown) {
      // Check if this run is still current
      if (runIdRef.current !== runId) return

      // getUserMedia rejects without a stream, but stop defensively in case a
      // later step failed after the stream was assigned.
      stopMedia()

      // Store actual Error message for debug
      const errorMsg = err instanceof Error ? err.message : String(err)
      lastErrorRef.current = errorMsg

      setTorchOn(false)
      setTorchAvailable(false)
      setStatus('error')

      // Check if it's a permission error
      if (err instanceof DOMException && err.name === 'NotAllowedError') {
        setErrorMessage(en.scanner.permissionDenied)
      } else {
        setErrorMessage(en.scanner.startError)
      }
      emitDebug()
    }
  }, [stopMedia, emitDebug, invalidateRun, cropRoi])

  useEffect(() => {
    const handleVisibilityChange = () => {
      const nextVisible = document.visibilityState !== 'hidden'
      if (!nextVisible) {
        // The camera stops while hidden; reset stale torch state so the UI does
        // not claim the torch is on after resuming.
        setTorchOn(false)
        setTorchAvailable(false)
      }
      setVisible(nextVisible)
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [])

  useEffect(() => {
    if (!active || !visible) {
      // Cleanup when inactive or hidden: increment runId, stop all media.
      invalidateRun()
      stopMedia()
      return
    }

    // Start the camera in a microtask to avoid synchronous setState in the effect body.
    // The disposed guard ensures a quick hide/unmount before the microtask does not start the camera.
    let disposed = false
    Promise.resolve().then(() => {
      if (!disposed) void startCamera()
    })

    return () => {
      disposed = true
      // Cleanup: increment runId to invalidate pending work, stop all media.
      invalidateRun()
      stopMedia()
    }
  }, [active, visible, startCamera, stopMedia, invalidateRun])

  /** Emit debug at 250ms interval while mounted (clear on unmount). */
  useEffect(() => {
    // Emit initial debug immediately
    emitDebug()

    const debugInterval = window.setInterval(() => {
      emitDebug()
    }, 250)

    return () => {
      clearInterval(debugInterval)
    }
  }, [emitDebug])

  const handleTorchToggle = async () => {
    const stream = streamRef.current
    if (!stream) return

    const track = stream.getVideoTracks()[0]
    if (!track || track.readyState === 'ended') return

    const previous = torchOn
    const next = !previous
    const runId = runIdRef.current

    try {
      await track.applyConstraints({
        advanced: [{ torch: next }],
      } as unknown as MediaTrackConstraints)

      // On success, read actual settings if same stream is still live and this run is current.
      if (runIdRef.current === runId && streamRef.current === stream) {
        if ('getSettings' in track) {
          const settings = track.getSettings() as { torch?: boolean }
          if (typeof settings.torch === 'boolean') {
            setTorchOn(settings.torch)
          } else {
            setTorchOn(next)
          }
        } else {
          setTorchOn(next)
        }
      }
    } catch {
      // On rejection, revert to previous state if same stream is still live and this run is current.
      if (runIdRef.current === runId && streamRef.current === stream) {
        if ('getSettings' in track) {
          const settings = track.getSettings() as { torch?: boolean }
          if (typeof settings.torch === 'boolean') {
            setTorchOn(settings.torch)
          } else {
            setTorchOn(previous)
          }
        } else {
          setTorchOn(previous)
        }
      }
    }
  }

  return (
    <div className="fixed inset-0 bg-black">
      {/* Video element always mounted so videoRef.current is non-null when stream resolves. */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="h-full w-full object-cover"
        aria-label={en.nav.scan}
      />

      {/* Overlay loading spinner when status === 'loading' */}
      {status === 'loading' && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/50">
          <LoadingState message={en.scanner.loading} />
        </div>
      )}

      {/* Overlay error Card when status === 'error' */}
      {status === 'error' && (
        <Card className="absolute left-4 right-4 top-[calc(72px+env(safe-area-inset-top))] z-50">
          <ErrorState message={errorMessage} />
          <Button variant="secondary" onClick={() => void startCamera()}>
            {en.scanner.tryAgain}
          </Button>
        </Card>
      )}

      {/* Overlay scanning frame */}
      {status === 'scanning' && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="h-64 w-64 rounded-lg border-2 border-accent/50" />
            <p className="m-0 text-sm font-bold text-white drop-shadow">{en.scanner.holdStill}</p>
          </div>
        </div>
      )}

      {/* Delayed hint: suggests torch/manual entry after HINT_DELAY_MS without a result */}
      {status === 'scanning' && showHint && (
        <div className="pointer-events-none absolute inset-x-4 bottom-[calc(96px+env(safe-area-inset-bottom))] z-50 flex justify-center">
          <p className="m-0 rounded-lg bg-black/70 px-3 py-2 text-center text-sm text-white">
            {torchAvailable ? en.scanner.afterDelayHint : en.scanner.afterDelayHintNoTorch}
          </p>
        </div>
      )}

      {/* Controls at top: torch button only when scanning and torchAvailable */}
      {status === 'scanning' && active && visible && torchAvailable && (
        <div className="absolute right-4 top-[calc(16px+env(safe-area-inset-top))] z-50">
          <Button
            variant="secondary"
            onClick={handleTorchToggle}
            aria-label={en.scanner.torchToggle}
          >
            {torchOn ? en.scanner.torchOn : en.scanner.torchOff}
          </Button>
        </div>
      )}
    </div>
  )
}
