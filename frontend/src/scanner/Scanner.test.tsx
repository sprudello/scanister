import { render, screen, waitFor, fireEvent, act } from '@testing-library/react'
import Scanner, { getOpenCameraStreamCount } from './Scanner'
import * as useBarcodeDetectorModule from './useBarcodeDetector'
import { en } from '../i18n/en'

vi.mock('./useBarcodeDetector')

describe('Scanner', () => {
  let mockTrack: {
    stop: ReturnType<typeof vi.fn>
    getCapabilities: ReturnType<typeof vi.fn>
    applyConstraints: ReturnType<typeof vi.fn>
    getSettings?: ReturnType<typeof vi.fn>
    readyState?: string
  }
  let mockStream: {
    getTracks: ReturnType<typeof vi.fn>
    getVideoTracks: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    vi.clearAllMocks()

    // Mock track
    mockTrack = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
      applyConstraints: vi.fn().mockResolvedValue(undefined),
      readyState: 'live',
    }

    // Mock stream
    mockStream = {
      getTracks: vi.fn().mockReturnValue([mockTrack]),
      getVideoTracks: vi.fn().mockReturnValue([mockTrack]),
    }

    // Mock navigator.mediaDevices.getUserMedia
    Object.defineProperty(navigator, 'mediaDevices', {
      writable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue(mockStream),
      },
    })

    // Mock HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined)

    // Mock loadBarcodeDetector to return a detector that finds nothing by default
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockResolvedValue({
      detect: vi.fn().mockResolvedValue([]),
      source: 'wasm',
    })
  })

  afterEach(() => {
    // Restore spies (e.g. document.createElement) so they never leak into the
    // next test, where a leaked spy would recurse on itself.
    vi.restoreAllMocks()
    // Reset visibility state to visible so later tests start from a known state.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'visible',
    })
    vi.useRealTimers()
  })

  it('shows loading state initially', () => {
    // Make getUserMedia hang to keep loading state
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValue(new Promise(() => {}))

    render(<Scanner active={true} />)

    expect(screen.getByText(en.scanner.loading)).toBeInTheDocument()
  })

  it('shows torch button when torch is available and scanning', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })
  })

  it('hides torch button when torch capability is not available', async () => {
    mockTrack.getCapabilities.mockReturnValue({})

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    expect(screen.queryByRole('button', { name: en.scanner.torchToggle })).not.toBeInTheDocument()
  })

  it('toggles torch on click and calls applyConstraints', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    const torchButton = screen.getByRole('button', { name: en.scanner.torchToggle })

    // Click to turn on
    fireEvent.click(torchButton)

    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })

    // Button text should change to "Torch on"
    expect(screen.getByText(en.scanner.torchOn)).toBeInTheDocument()

    // Click again to turn off
    fireEvent.click(torchButton)

    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: false }],
      })
    })

    // Button text should change back to "Torch off"
    expect(screen.getByText(en.scanner.torchOff)).toBeInTheDocument()
  })

  it('calls track.stop on unmount', async () => {
    const { unmount } = render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    unmount()

    expect(mockTrack.stop).toHaveBeenCalled()
  })

  it('calls track.stop when visibility changes to hidden', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    // Simulate visibility change to hidden
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(mockTrack.stop).toHaveBeenCalled()
    })
  })

  it('resets torch state when the page becomes hidden and back visible', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    // Turn the torch on.
    fireEvent.click(screen.getByRole('button', { name: en.scanner.torchToggle }))
    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })
    expect(screen.getByText(en.scanner.torchOn)).toBeInTheDocument()

    // Go hidden: camera stops and torch state resets.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => {
      expect(mockTrack.stop).toHaveBeenCalled()
    })

    // Come back visible: camera restarts fresh with the torch off.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'visible',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })
    // The button must show "Torch off", not the stale "Torch on".
    expect(screen.queryByText(en.scanner.torchOn)).not.toBeInTheDocument()
    expect(screen.getByText(en.scanner.torchOff)).toBeInTheDocument()
  })

  it('does not restart the camera when a new onDetected callback is passed', async () => {
    const firstCallback = vi.fn()
    const secondCallback = vi.fn()

    // Mock detector to return a barcode so detection can be verified.
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockResolvedValue({
      detect: vi.fn().mockResolvedValue([{ rawValue: '4001234567890', format: 'ean_13' }]),
      source: 'wasm',
    })

    // Mock video element to have readyState >= 2 so the detection loop runs.
    const mockVideo = document.createElement('video')
    Object.defineProperty(mockVideo, 'readyState', {
      writable: true,
      configurable: true,
      value: 4,
    })
    const originalCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'video') {
        return mockVideo
      }
      return originalCreateElement(tagName)
    })

    const { rerender, unmount } = render(<Scanner active={true} onDetected={firstCallback} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)
    })
    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    // Rerender with a new callback identity (e.g. parent state update).
    rerender(<Scanner active={true} onDetected={secondCallback} />)

    // The camera must not restart: no second getUserMedia, no track stop.
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)
    expect(mockTrack.stop).not.toHaveBeenCalled()

    // Detection still calls the latest callback (interval is 300ms).
    await waitFor(
      () => {
        expect(secondCallback).toHaveBeenCalledWith('4001234567890')
      },
      { timeout: 1000 },
    )
    // The old callback must not be called anymore.
    expect(firstCallback).not.toHaveBeenCalled()

    unmount()
    vi.restoreAllMocks()
  })

  it('stops tracks when the barcode detector fails to load', async () => {
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockRejectedValue(
      new Error('wasm fetch failed'),
    )

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    // The camera must be released even though the detector failed.
    expect(mockTrack.stop).toHaveBeenCalledTimes(1)
    expect(screen.getByText(/Failed to start camera/)).toBeInTheDocument()
  })

  it('stops tracks on unmount while the barcode detector is still loading', async () => {
    // Keep the detector load pending so the stream is live at unmount time.
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockReturnValue(new Promise(() => {}))

    const { unmount } = render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    unmount()

    expect(mockTrack.stop).toHaveBeenCalledTimes(1)
  })

  it('shows permission denied error when getUserMedia rejects with NotAllowedError', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(
      new DOMException('Permission denied', 'NotAllowedError'),
    )

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(screen.getByText(/Camera access denied/)).toBeInTheDocument()
  })

  it('shows start error when getUserMedia rejects with other error', async () => {
    vi.mocked(navigator.mediaDevices.getUserMedia).mockRejectedValue(new Error('Some other error'))

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(screen.getByText(/Failed to start camera/)).toBeInTheDocument()
  })

  it('calls onDetected when barcode is detected', async () => {
    const onDetected = vi.fn()

    // Mock detector to return a barcode
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockResolvedValue({
      detect: vi.fn().mockResolvedValue([{ rawValue: '4001234567890', format: 'ean_13' }]),
      source: 'wasm',
    })

    // Mock video element to have readyState >= 2
    const mockVideo = document.createElement('video')
    Object.defineProperty(mockVideo, 'readyState', {
      writable: true,
      value: 4,
    })

    // Spy on createElement to return our mock video
    const originalCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'video') {
        return mockVideo
      }
      return originalCreateElement(tagName)
    })

    render(<Scanner active={true} onDetected={onDetected} />)

    // Wait for detection to occur (interval is 300ms)
    await waitFor(
      () => {
        expect(onDetected).toHaveBeenCalledWith('4001234567890')
      },
      { timeout: 1000 },
    )

    // Restore createElement
    vi.restoreAllMocks()
  })

  it('does not call onDetected when active is false', async () => {
    const onDetected = vi.fn()

    render(<Scanner active={false} onDetected={onDetected} />)

    // Wait a bit to ensure no detection happens
    await new Promise((resolve) => setTimeout(resolve, 400))

    expect(onDetected).not.toHaveBeenCalled()
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled()
  })

  it('mounts video element before getUserMedia resolves and attaches stream on first start', async () => {
    // Make getUserMedia resolve after a delay so we can check the video is mounted first.
    let resolveStream!: (stream: MediaStream) => void
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValue(
      new Promise<MediaStream>((resolve) => {
        resolveStream = resolve
      }),
    )

    const { container } = render(<Scanner active={true} />)

    // Video element must be mounted immediately, even while loading.
    const video = container.querySelector('video')
    expect(video).toBeInTheDocument()

    // Resolve the stream after a tick.
    resolveStream(mockStream as unknown as MediaStream)

    // Wait for srcObject to be set and play to be called.
    await waitFor(() => {
      expect((video as HTMLVideoElement).srcObject).toBe(mockStream)
    })
    await waitFor(() => {
      expect(HTMLMediaElement.prototype.play).toHaveBeenCalled()
    })

    // No visibility toggle needed; first open works.
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)
  })

  it('calls getUserMedia with video facingMode ideal environment and audio false', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      })
    })
  })

  it('shows frame timeout error after 3000ms and allows retry', async () => {
    vi.useFakeTimers()

    // Mock video element to never have readyState >= 2 or videoWidth > 0.
    const mockVideo = document.createElement('video')
    Object.defineProperty(mockVideo, 'readyState', {
      writable: true,
      configurable: true,
      value: 0,
    })
    Object.defineProperty(mockVideo, 'videoWidth', {
      writable: true,
      configurable: true,
      value: 0,
    })

    const originalCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'video') {
        return mockVideo
      }
      return originalCreateElement(tagName)
    })

    try {
      render(<Scanner active={true} />)

      // Flush the microtask that schedules startCamera and the getUserMedia
      // promise. waitFor cannot be used under fake timers, so flush explicitly.
      await act(async () => {
        await Promise.resolve()
      })
      await act(async () => {
        await Promise.resolve()
      })
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)

      // Advance time by 3000ms to trigger the frame timeout.
      await act(async () => {
        vi.advanceTimersByTime(3000)
      })

      // Error state with Try again button is shown synchronously after the flush.
      expect(screen.getByRole('alert')).toBeInTheDocument()
      expect(screen.getByText(en.scanner.frameTimeout)).toBeInTheDocument()
      expect(screen.getByRole('button', { name: en.scanner.tryAgain })).toBeInTheDocument()

      // Camera must be stopped (track.stop called) and no open streams remain.
      expect(mockTrack.stop).toHaveBeenCalled()
      expect(getOpenCameraStreamCount()).toBe(0)

      // Click Try again to recover.
      vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValue(
        mockStream as unknown as MediaStream,
      )
      fireEvent.click(screen.getByRole('button', { name: en.scanner.tryAgain }))

      // Flush microtasks so the retry's getUserMedia resolves and attaches.
      await act(async () => {
        await Promise.resolve()
      })
      await act(async () => {
        await Promise.resolve()
      })
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2)

      // Simulate frame arrival by setting readyState and videoWidth.
      Object.defineProperty(mockVideo, 'readyState', {
        writable: true,
        configurable: true,
        value: 4,
      })
      Object.defineProperty(mockVideo, 'videoWidth', {
        writable: true,
        configurable: true,
        value: 640,
      })

      // Advance time to let the fallback poll detect the frame and scanning start.
      await act(async () => {
        vi.advanceTimersByTime(150)
      })

      // Scanning state reached (torch button visible).
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
      vi.restoreAllMocks()
    }
  })

  it('clears frame timeout when requestVideoFrameCallback fires and increments framesDecoded', async () => {
    const onDebug = vi.fn()

    // Mock video element with requestVideoFrameCallback.
    const mockVideo = document.createElement('video')
    const frameCallback: { fn: (() => void) | null } = { fn: null }
    Object.defineProperty(mockVideo, 'requestVideoFrameCallback', {
      writable: true,
      value: vi.fn((cb: () => void) => {
        frameCallback.fn = cb
        return 1
      }),
    })
    Object.defineProperty(mockVideo, 'cancelVideoFrameCallback', {
      writable: true,
      value: vi.fn(),
    })
    Object.defineProperty(mockVideo, 'readyState', {
      writable: true,
      value: 4,
    })
    Object.defineProperty(mockVideo, 'videoWidth', {
      writable: true,
      value: 640,
    })

    const originalCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'video') {
        return mockVideo
      }
      return originalCreateElement(tagName)
    })

    render(<Scanner active={true} onDebug={onDebug} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    // Simulate frame callback firing (updates debug state, so wrap in act).
    await act(async () => {
      frameCallback.fn?.()
    })

    // Wait for debug to be called with framesDecoded > 0.
    await waitFor(() => {
      const calls = onDebug.mock.calls
      const lastCall = calls[calls.length - 1]
      if (lastCall && lastCall[0]) {
        expect(lastCall[0].framesDecoded).toBeGreaterThan(0)
      }
    })

    vi.restoreAllMocks()
  })

  it('emits debug with video size, readyState, paused, track state, open streams, frames decoded, last error, and mode', async () => {
    const onDebug = vi.fn()

    // Mock video element with properties.
    const mockVideo = document.createElement('video')
    Object.defineProperty(mockVideo, 'readyState', {
      writable: true,
      value: 4,
    })
    Object.defineProperty(mockVideo, 'videoWidth', {
      writable: true,
      value: 640,
    })
    Object.defineProperty(mockVideo, 'videoHeight', {
      writable: true,
      value: 480,
    })
    Object.defineProperty(mockVideo, 'paused', {
      writable: true,
      value: false,
    })

    const originalCreateElement = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      if (tagName === 'video') {
        return mockVideo
      }
      return originalCreateElement(tagName)
    })

    render(<Scanner active={true} onDebug={onDebug} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    // Wait for a debug snapshot with the expected live-camera values.
    await waitFor(() => {
      const calls = onDebug.mock.calls
      const lastCall = calls[calls.length - 1]
      expect(lastCall?.[0]).toMatchObject({
        videoWidth: 640,
        videoHeight: 480,
        readyState: 4,
        paused: false,
        trackState: 'live',
        openStreams: 1,
        mode: 'browser',
      })
    })

    vi.restoreAllMocks()
  })

  it('reverts torch state when applyConstraints rejects', async () => {
    mockTrack.applyConstraints.mockRejectedValue(new Error('Torch not supported'))

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    const torchButton = screen.getByRole('button', { name: en.scanner.torchToggle })

    // Click to turn on (will fail).
    fireEvent.click(torchButton)

    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })

    // Button should revert to "Torch off" since applyConstraints rejected.
    expect(screen.getByText(en.scanner.torchOff)).toBeInTheDocument()
  })

  it('uses getSettings(torch:false) after resolved apply shows Torch off', async () => {
    mockTrack.getSettings = vi.fn().mockReturnValue({ torch: false })
    mockTrack.applyConstraints.mockResolvedValue(undefined)

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    const torchButton = screen.getByRole('button', { name: en.scanner.torchToggle })

    // Click to turn on.
    fireEvent.click(torchButton)

    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })

    // getSettings returns torch:false, so button should show "Torch off".
    expect(screen.getByText(en.scanner.torchOff)).toBeInTheDocument()
  })

  it('resets torch state on hidden and new start', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    // Turn the torch on.
    fireEvent.click(screen.getByRole('button', { name: en.scanner.torchToggle }))
    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })
    expect(screen.getByText(en.scanner.torchOn)).toBeInTheDocument()

    // Go hidden: torch state resets.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(mockTrack.stop).toHaveBeenCalled()
    })

    // Come back visible: torch should be off.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'visible',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })
    expect(screen.queryByText(en.scanner.torchOn)).not.toBeInTheDocument()
    expect(screen.getByText(en.scanner.torchOff)).toBeInTheDocument()
  })

  it('stops tracks on unmount and open stream count is 0', async () => {
    const { unmount } = render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    // While live, open stream count should be 1.
    expect(getOpenCameraStreamCount()).toBe(1)

    unmount()

    expect(mockTrack.stop).toHaveBeenCalledTimes(1)
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('stops tracks when visibility becomes hidden and open stream count is 0', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    // While live, open stream count should be 1.
    expect(getOpenCameraStreamCount()).toBe(1)

    // Simulate visibility change to hidden.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(mockTrack.stop).toHaveBeenCalled()
    })

    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('stops tracks when detector fails to load and open stream count is 0', async () => {
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockRejectedValue(
      new Error('wasm fetch failed'),
    )

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    expect(mockTrack.stop).toHaveBeenCalledTimes(1)
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('returns from hidden calls getUserMedia again and reattaches', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)
    })

    // Go hidden.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(mockTrack.stop).toHaveBeenCalled()
    })

    // Come back visible.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'visible',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2)
    })

    // Stream should be reattached. The video is found by its accessible label.
    const video = document.querySelector('video') as HTMLVideoElement | null
    expect(video).not.toBeNull()
    await waitFor(() => {
      expect(video?.srcObject).toBe(mockStream)
    })
  })

  it('serializes concurrent getUserMedia calls when visibility toggles rapidly', async () => {
    // Create two distinct mock streams and tracks.
    const track1 = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
      applyConstraints: vi.fn().mockResolvedValue(undefined),
      readyState: 'live',
    }
    const stream1 = {
      getTracks: vi.fn().mockReturnValue([track1]),
      getVideoTracks: vi.fn().mockReturnValue([track1]),
    }

    const track2 = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
      applyConstraints: vi.fn().mockResolvedValue(undefined),
      readyState: 'live',
    }
    const stream2 = {
      getTracks: vi.fn().mockReturnValue([track2]),
      getVideoTracks: vi.fn().mockReturnValue([track2]),
    }

    // First getUserMedia call returns a deferred promise.
    let resolveFirst!: (stream: MediaStream) => void
    vi.mocked(navigator.mediaDevices.getUserMedia).mockImplementationOnce(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveFirst = resolve
        }),
    )

    // Second call resolves immediately with stream2.
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      stream2 as unknown as MediaStream,
    )

    render(<Scanner active={true} />)

    // Wait for the first getUserMedia to be called (it's now pending).
    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)
    })

    // Rapidly toggle hidden then visible before the first resolves.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'visible',
    })
    fireEvent(document, new Event('visibilitychange'))

    // The second getUserMedia should not be called yet (first is still pending).
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(1)

    // Resolve the first request.
    resolveFirst(stream1 as unknown as MediaStream)

    // Wait for the second getUserMedia to be called after the first settles.
    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledTimes(2)
    })

    // The first stream's track should have been stopped (stale run cleanup).
    expect(track1.stop).toHaveBeenCalled()

    // Wait for the second stream to attach.
    const video = document.querySelector('video') as HTMLVideoElement | null
    await waitFor(() => {
      expect(video?.srcObject).toBe(stream2)
    })

    // Only one open stream at a time.
    expect(getOpenCameraStreamCount()).toBe(1)
  })

  it('does not update torch state when applyConstraints resolves after hidden/visible cycle', async () => {
    // Create two distinct streams for the two getUserMedia calls.
    const track1 = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
      applyConstraints: vi.fn().mockResolvedValue(undefined),
      readyState: 'live',
    }
    const stream1 = {
      getTracks: vi.fn().mockReturnValue([track1]),
      getVideoTracks: vi.fn().mockReturnValue([track1]),
    }

    const track2 = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
      applyConstraints: vi.fn().mockResolvedValue(undefined),
      readyState: 'live',
    }
    const stream2 = {
      getTracks: vi.fn().mockReturnValue([track2]),
      getVideoTracks: vi.fn().mockReturnValue([track2]),
    }

    // First getUserMedia resolves with stream1.
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      stream1 as unknown as MediaStream,
    )
    // Second getUserMedia resolves with stream2.
    vi.mocked(navigator.mediaDevices.getUserMedia).mockResolvedValueOnce(
      stream2 as unknown as MediaStream,
    )

    render(<Scanner active={true} />)

    // Wait for scanning state and torch button.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    // Make the first track's applyConstraints return a deferred promise.
    let resolveApply!: () => void
    track1.applyConstraints.mockReturnValue(
      new Promise<void>((resolve) => {
        resolveApply = resolve
      }),
    )

    // Click torch on (this will call applyConstraints on track1, which is pending).
    fireEvent.click(screen.getByRole('button', { name: en.scanner.torchToggle }))

    await waitFor(() => {
      expect(track1.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })

    // Go hidden then visible so a new stream starts and the old run is invalidated.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(track1.stop).toHaveBeenCalled()
    })

    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'visible',
    })
    fireEvent(document, new Event('visibilitychange'))

    // Wait for the second stream to attach and torch button to reappear.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.scanner.torchToggle })).toBeInTheDocument()
    })

    // Resolve the old applyConstraints (from track1, now stale).
    resolveApply()

    // Wait a tick for any state updates to flush.
    await act(async () => {
      await Promise.resolve()
    })

    // The torch button must still show "Torch off" (not the stale "Torch on").
    expect(screen.queryByText(en.scanner.torchOn)).not.toBeInTheDocument()
    expect(screen.getByText(en.scanner.torchOff)).toBeInTheDocument()
  })

  it('handles play() rejection gracefully and reports error in debug', async () => {
    const onDebug = vi.fn()

    // Mock play to reject with an error.
    HTMLMediaElement.prototype.play = vi.fn().mockRejectedValue(new Error('play failed'))

    render(<Scanner active={true} onDebug={onDebug} />)

    // Wait for getUserMedia to be called and the component to stabilize.
    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    // Wait for a debug snapshot that includes the play error.
    await waitFor(() => {
      const calls = onDebug.mock.calls
      const lastCall = calls[calls.length - 1]
      if (lastCall?.[0]) {
        expect(lastCall[0].lastError).toContain('play failed')
      }
    })

    // The component should not crash; it should still be in the DOM.
    expect(document.querySelector('video')).toBeInTheDocument()
  })
})
