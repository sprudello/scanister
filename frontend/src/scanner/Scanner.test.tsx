import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import Scanner from './Scanner'
import * as useBarcodeDetectorModule from './useBarcodeDetector'

vi.mock('./useBarcodeDetector')

describe('Scanner', () => {
  let mockTrack: {
    stop: ReturnType<typeof vi.fn>
    getCapabilities: ReturnType<typeof vi.fn>
    applyConstraints: ReturnType<typeof vi.fn>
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
    vi.useRealTimers()
  })

  it('shows loading state initially', () => {
    // Make getUserMedia hang to keep loading state
    vi.mocked(navigator.mediaDevices.getUserMedia).mockReturnValue(new Promise(() => {}))

    render(<Scanner active={true} />)

    expect(screen.getByText('Starting camera…')).toBeInTheDocument()
  })

  it('shows torch button when torch is available and scanning', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Toggle torch' })).toBeInTheDocument()
    })
  })

  it('hides torch button when torch capability is not available', async () => {
    mockTrack.getCapabilities.mockReturnValue({})

    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalled()
    })

    expect(screen.queryByRole('button', { name: 'Toggle torch' })).not.toBeInTheDocument()
  })

  it('toggles torch on click and calls applyConstraints', async () => {
    render(<Scanner active={true} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Toggle torch' })).toBeInTheDocument()
    })

    const torchButton = screen.getByRole('button', { name: 'Toggle torch' })

    // Click to turn on
    fireEvent.click(torchButton)

    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })

    // Button text should change to "Torch on"
    expect(screen.getByText('Torch on')).toBeInTheDocument()

    // Click again to turn off
    fireEvent.click(torchButton)

    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: false }],
      })
    })

    // Button text should change back to "Torch off"
    expect(screen.getByText('Torch off')).toBeInTheDocument()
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
      expect(screen.getByRole('button', { name: 'Toggle torch' })).toBeInTheDocument()
    })

    // Turn the torch on.
    fireEvent.click(screen.getByRole('button', { name: 'Toggle torch' }))
    await waitFor(() => {
      expect(mockTrack.applyConstraints).toHaveBeenCalledWith({
        advanced: [{ torch: true }],
      })
    })
    expect(screen.getByText('Torch on')).toBeInTheDocument()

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
      expect(screen.getByRole('button', { name: 'Toggle torch' })).toBeInTheDocument()
    })
    // The button must show "Torch off", not the stale "Torch on".
    expect(screen.queryByText('Torch on')).not.toBeInTheDocument()
    expect(screen.getByText('Torch off')).toBeInTheDocument()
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
      expect(screen.getByRole('button', { name: 'Toggle torch' })).toBeInTheDocument()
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
})
