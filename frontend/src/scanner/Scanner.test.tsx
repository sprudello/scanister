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
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    await waitFor(() => {
      expect(mockTrack.stop).toHaveBeenCalled()
    })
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
