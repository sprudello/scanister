import { useState, useEffect, useRef, useCallback } from 'react'
import { en } from '../i18n/en'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import Button from '../components/ui/Button'
import { loadBarcodeDetector } from './useBarcodeDetector'
import type { DetectorHandle } from './useBarcodeDetector'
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

  // Keep the latest detection/debug callbacks in refs so parent re-renders with a new
  // callback do not restart the camera (the effect must depend only on active/visible/startCamera).
  const onDetectedRef = useRef(onDetected)
  const onDebugRef = useRef(onDebug)

  const [status, setStatus] = useState<'loading' | 'scanning' | 'error'>('loading')
  const [errorMessage, setErrorMessage] = useState<string>('')
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [visible, setVisible] = useState(true)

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
    detectorRef.current = null
    stopCameraStream(streamRef.current)
    streamRef.current = null
    if (video) {
      video.srcObject = null
    }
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
    setStatus('loading')
    setErrorMessage('')
    setTorchOn(false)
    setTorchAvailable(false)
    emitDebug()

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

      // Request camera access (video only, no audio)
      const request = navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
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

          // Start detection loop (300ms interval, reads ONLY videoRef.current)
          intervalRef.current = window.setInterval(() => {
            if (runIdRef.current !== runId || !videoRef.current || !detectorRef.current) return

            const vid = videoRef.current
            if (vid.readyState >= 2) {
              detectorRef.current
                .detect(vid)
                .then((results) => {
                  if (runIdRef.current !== runId || results.length === 0) return
                  const first = results[0]
                  if (first?.rawValue && onDetectedRef.current) {
                    onDetectedRef.current(first.rawValue)
                  }
                })
                .catch(() => {
                  // Ignore detection errors, continue scanning
                })
            }
          }, 300)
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
  }, [stopMedia, emitDebug, invalidateRun])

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
          <div className="h-64 w-64 rounded-lg border-2 border-accent/50" />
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
