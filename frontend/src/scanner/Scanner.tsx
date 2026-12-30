import { useState, useEffect, useRef } from 'react'
import { en } from '../i18n/en'
import Card from '../components/ui/Card'
import ErrorState from '../components/ui/ErrorState'
import LoadingState from '../components/ui/LoadingState'
import Button from '../components/ui/Button'
import { loadBarcodeDetector } from './useBarcodeDetector'
import type { DetectorHandle } from './useBarcodeDetector'

type Props = {
  onDetected?: (code: string) => void
  active?: boolean
}

export function stopCameraStream(stream: MediaStream | null) {
  if (!stream) return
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

export default function Scanner({ onDetected, active = true }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectorRef = useRef<DetectorHandle | null>(null)
  const intervalRef = useRef<number | null>(null)
  const stoppedRef = useRef(false)
  // Keep the latest detection callback in a ref so parent re-renders with a new
  // callback do not restart the camera (the effect must depend only on active/visible).
  const onDetectedRef = useRef(onDetected)

  const [status, setStatus] = useState<'loading' | 'scanning' | 'error'>('loading')
  const [errorMessage, setErrorMessage] = useState<string>('')
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [visible, setVisible] = useState(true)

  useEffect(() => {
    onDetectedRef.current = onDetected
  }, [onDetected])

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
      // Cleanup when inactive or hidden
      stoppedRef.current = true
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
      stopCameraStream(streamRef.current)
      streamRef.current = null
      const video = videoRef.current
      if (video) {
        video.srcObject = null
      }
      return
    }

    let cancelled = false
    stoppedRef.current = false

    const startCamera = async () => {
      try {
        // Check if getUserMedia is available
        if (!navigator.mediaDevices?.getUserMedia) {
          setStatus('error')
          setErrorMessage(en.scanner.startError)
          return
        }

        // Request camera access
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        })

        if (cancelled || stoppedRef.current) {
          stopCameraStream(stream)
          return
        }

        streamRef.current = stream

        // Attach stream to video element
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          try {
            await videoRef.current.play()
          } catch {
            // Ignore play errors, some browsers require user interaction
          }
        }

        // Reset torch state before reporting capabilities so a stale "on" from a
        // previous session never shows after background/resume.
        setTorchOn(false)

        // Check torch capability
        const track = stream.getVideoTracks()[0]
        const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined
        setTorchAvailable(Boolean(caps?.torch))

        setStatus('scanning')

        // Load detector lazily on first scan loop start
        loadBarcodeDetector()
          .then((detector) => {
            if (cancelled || stoppedRef.current) return
            detectorRef.current = detector

            // Start detection loop
            intervalRef.current = window.setInterval(() => {
              if (stoppedRef.current || !videoRef.current || !detectorRef.current) return

              const video = videoRef.current
              if (video.readyState >= 2) {
                detectorRef.current
                  .detect(video)
                  .then((results) => {
                    if (stoppedRef.current || results.length === 0) return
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
            if (!cancelled && !stoppedRef.current) {
              // Stop the camera before showing the error so no track keeps running.
              stopCameraStream(streamRef.current)
              streamRef.current = null
              detectorRef.current = null
              const video = videoRef.current
              if (video) {
                video.srcObject = null
              }
              setStatus('error')
              setErrorMessage(en.scanner.startError)
            }
          })
      } catch (err: unknown) {
        // getUserMedia rejects without a stream, but stop defensively in case a
        // later step failed after the stream was assigned.
        stopCameraStream(streamRef.current)
        streamRef.current = null
        const videoAfterError = videoRef.current
        if (videoAfterError) {
          videoAfterError.srcObject = null
        }
        if (!cancelled && !stoppedRef.current) {
          setStatus('error')
          // Check if it's a permission error
          if (err instanceof DOMException && err.name === 'NotAllowedError') {
            setErrorMessage(en.scanner.permissionDenied)
          } else {
            setErrorMessage(en.scanner.startError)
          }
        }
      }
    }

    startCamera()

    return () => {
      cancelled = true
      stoppedRef.current = true
      if (intervalRef.current !== null) {
        clearInterval(intervalRef.current)
        intervalRef.current = null
      }
      stopCameraStream(streamRef.current)
      streamRef.current = null
      detectorRef.current = null
      const video = videoRef.current
      if (video) {
        video.srcObject = null
      }
    }
    // Camera lifecycle depends only on active/visible; onDetected is read via ref.
  }, [active, visible])

  const handleTorchToggle = () => {
    const track = streamRef.current?.getVideoTracks()[0]
    if (!track) return

    const next = !torchOn
    setTorchOn(next)

    track
      .applyConstraints({
        advanced: [{ torch: next }],
      } as unknown as MediaTrackConstraints)
      .catch(() => {
        // Ignore constraint errors, revert state
        setTorchOn(!next)
      })
  }

  if (status === 'error') {
    return (
      <div className="fixed inset-0 bg-black">
        <Card className="absolute left-4 right-4 top-[calc(72px+env(safe-area-inset-top))]">
          <ErrorState message={errorMessage} />
        </Card>
      </div>
    )
  }

  if (status === 'loading') {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-black">
        <LoadingState message={en.scanner.loading} />
      </div>
    )
  }

  return (
    <div className="fixed inset-0 bg-black">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        muted
        className="h-full w-full object-cover"
        aria-label={en.nav.scan}
      />

      {/* Overlay scanning frame */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div className="h-64 w-64 rounded-lg border-2 border-accent/50" />
      </div>

      {/* Controls at top */}
      <div className="absolute left-4 right-4 top-[calc(16px+env(safe-area-inset-top))] flex justify-end gap-2">
        {torchAvailable && (
          <Button
            variant="secondary"
            onClick={handleTorchToggle}
            aria-label={en.scanner.torchToggle}
          >
            {torchOn ? en.scanner.torchOn : en.scanner.torchOff}
          </Button>
        )}
      </div>
    </div>
  )
}
