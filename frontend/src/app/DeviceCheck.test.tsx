import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import DeviceCheck from './DeviceCheck'
import * as deviceDetect from '../lib/deviceDetect'
import * as webauthn from '../auth/webauthn'
import * as useBarcodeDetectorModule from '../scanner/useBarcodeDetector'
import * as pushClient from '../push/pushClient'
import { getOpenCameraStreamCount } from '../scanner/Scanner'

vi.mock('../lib/deviceDetect')
vi.mock('../auth/webauthn')
vi.mock('../scanner/useBarcodeDetector')
vi.mock('../push/pushClient')

type MockTrack = {
  stop: ReturnType<typeof vi.fn>
  getCapabilities: ReturnType<typeof vi.fn>
}

function stubPermissions(state: string): void {
  Object.defineProperty(navigator, 'permissions', {
    value: { query: vi.fn().mockResolvedValue({ state }) },
    writable: true,
    configurable: true,
  })
}

function stubServiceWorker(controller: ServiceWorker | null): void {
  Object.defineProperty(navigator, 'serviceWorker', {
    value: {
      ready: Promise.resolve({ active: {} }),
      controller,
    },
    writable: true,
    configurable: true,
  })
}

function stubMediaDevices(track: MockTrack): void {
  Object.defineProperty(navigator, 'mediaDevices', {
    value: {
      getUserMedia: vi.fn().mockResolvedValue({
        getVideoTracks: () => [track],
        getTracks: () => [track],
      }),
    },
    writable: true,
    configurable: true,
  })
}

describe('DeviceCheck', () => {
  let assignSpy: ReturnType<typeof vi.fn>
  let originalVisibilityState: DocumentVisibilityState

  beforeEach(() => {
    vi.clearAllMocks()

    // Stub window.location.assign so navigation does not leave jsdom.
    assignSpy = vi.fn()
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: { ...window.location, assign: assignSpy },
    })

    // Reset visibility state to visible before each test.
    originalVisibilityState = document.visibilityState
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'visible',
    })

    vi.mocked(deviceDetect.isStandalone).mockReturnValue(true)
    vi.mocked(webauthn.isPasskeySupported).mockReturnValue(true)
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockResolvedValue({
      source: 'wasm',
      detect: vi.fn(),
    })
    vi.mocked(pushClient.pushSupported).mockReturnValue(true)
    vi.mocked(pushClient.enablePushNotifications).mockResolvedValue({ subscribed: true })
    vi.mocked(pushClient.sendTestPush).mockResolvedValue({ delivered: 1, failed: 0 })

    stubPermissions('granted')
    stubServiceWorker({} as ServiceWorker)

    // Remove native BarcodeDetector by default (expected on iOS).
    delete (window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector
  })

  afterEach(() => {
    vi.restoreAllMocks()
    // Restore original visibility state so later tests are not affected.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: originalVisibilityState,
    })
    // Ensure no camera stream leaks between tests.
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('renders the heading and back button', () => {
    render(<DeviceCheck />)
    expect(screen.getByRole('heading', { name: 'Device check' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
  })

  it('shows standalone status from device detection', () => {
    render(<DeviceCheck />)
    // 'Yes' also appears on the passkey and push rows, so scope to the standalone row.
    const label = screen.getByText('Installed app (standalone)')
    const row = label.closest('div') as HTMLElement
    expect(within(row).getByText('Yes')).toBeInTheDocument()
  })

  it('shows browser mode when not standalone', () => {
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)
    render(<DeviceCheck />)
    expect(screen.getByText('No (running in browser)')).toBeInTheDocument()
  })

  it('shows granted camera permission from the permissions API', async () => {
    render(<DeviceCheck />)
    expect(await screen.findByText('Granted')).toBeInTheDocument()
    expect(navigator.permissions.query).toHaveBeenCalledWith({ name: 'camera' })
  })

  it('shows denied camera permission', async () => {
    stubPermissions('denied')
    render(<DeviceCheck />)
    expect(await screen.findByText('Denied')).toBeInTheDocument()
  })

  it('shows unknown camera permission when the permissions API is unavailable', async () => {
    Object.defineProperty(navigator, 'permissions', {
      value: undefined,
      writable: true,
      configurable: true,
    })
    render(<DeviceCheck />)
    await waitFor(() => {
      expect(screen.getByText('Camera permission')).toBeInTheDocument()
    })
    // The camera permission badge stays "Unknown" when the API is unavailable.
    expect(screen.getByText('Unknown')).toBeInTheDocument()
  })

  it('shows BarcodeDetector unavailable with WASM fallback note', () => {
    render(<DeviceCheck />)
    expect(screen.getByText('BarcodeDetector API')).toBeInTheDocument()
    expect(screen.getByText('Not available (using ZXing WASM fallback)')).toBeInTheDocument()
  })

  it('shows BarcodeDetector available when the native API exists', () => {
    class MockNativeBarcodeDetector {
      constructor() {}
      async detect(): Promise<[]> {
        return []
      }
    }
    ;(window as unknown as { BarcodeDetector: unknown }).BarcodeDetector = MockNativeBarcodeDetector

    render(<DeviceCheck />)
    expect(screen.getByText('Available')).toBeInTheDocument()
  })

  it('shows passkey support status', () => {
    render(<DeviceCheck />)
    expect(screen.getByText('Passkeys')).toBeInTheDocument()
    // 'Yes' appears for standalone and passkey rows.
    expect(screen.getAllByText('Yes').length).toBeGreaterThanOrEqual(2)
  })

  it('shows service worker active when a controller exists', async () => {
    render(<DeviceCheck />)
    expect(await screen.findByText('Active')).toBeInTheDocument()
  })

  it('shows service worker not supported when navigator lacks serviceWorker', async () => {
    Object.defineProperty(navigator, 'serviceWorker', {
      value: undefined,
      writable: true,
      configurable: true,
    })
    render(<DeviceCheck />)
    expect(await screen.findByText('Not supported')).toBeInTheDocument()
  })

  it('does not load the scanner until the button is tapped', () => {
    render(<DeviceCheck />)
    expect(useBarcodeDetectorModule.loadBarcodeDetector).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Load scanner' })).toBeInTheDocument()
  })

  it('loads the WASM scanner from own origin on tap', async () => {
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Load scanner' }))

    expect(await screen.findByText('Loaded from own origin (WASM)')).toBeInTheDocument()
    expect(useBarcodeDetectorModule.loadBarcodeDetector).toHaveBeenCalledTimes(1)
  })

  it('shows the native source when the detector loaded natively', async () => {
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockResolvedValue({
      source: 'native',
      detect: vi.fn(),
    })
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Load scanner' }))

    expect(await screen.findByText('Loaded from own origin (native)')).toBeInTheDocument()
  })

  it('shows an error when the scanner fails to load', async () => {
    vi.mocked(useBarcodeDetectorModule.loadBarcodeDetector).mockRejectedValue(
      new Error('wasm fetch failed'),
    )
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Load scanner' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load the scanner.')
  })

  it('checks torch availability and stops the camera stream', async () => {
    const track: MockTrack = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
    }
    stubMediaDevices(track)

    render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Check camera and torch' }))

    expect(await screen.findByText('Torch available')).toBeInTheDocument()
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    })
    expect(track.stop).toHaveBeenCalledTimes(1)
    // The stream is untracked after the check completes.
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('shows torch not available when the capability is missing', async () => {
    const track: MockTrack = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({}),
    }
    stubMediaDevices(track)

    render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Check camera and torch' }))

    expect(await screen.findByText('Torch not available (control hidden)')).toBeInTheDocument()
    expect(track.stop).toHaveBeenCalledTimes(1)
    // The stream is untracked after the check completes.
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('shows an error when the camera check fails', async () => {
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: vi.fn().mockRejectedValue(new Error('denied')) },
      writable: true,
      configurable: true,
    })

    render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Check camera and torch' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not check the camera.')
    // No stream was opened on failure.
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('stops all tracks of a multi-track stream and untracks it after the torch check', async () => {
    const videoTrack: MockTrack = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
    }
    const audioTrack: MockTrack = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({}),
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getVideoTracks: () => [videoTrack],
          getTracks: () => [videoTrack, audioTrack],
        }),
      },
      writable: true,
      configurable: true,
    })

    render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Check camera and torch' }))

    expect(await screen.findByText('Torch available')).toBeInTheDocument()
    // getUserMedia is still called video-only with audio disabled.
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    })
    // Every track of the stream is stopped, not just the video track.
    await waitFor(() => {
      expect(videoTrack.stop).toHaveBeenCalledTimes(1)
      expect(audioTrack.stop).toHaveBeenCalledTimes(1)
    })
    // The stream is untracked after the check completes.
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('stops tracks on unmount while getUserMedia is pending', async () => {
    const track: MockTrack = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
    }
    let resolveStream!: (stream: MediaStream) => void
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: vi.fn().mockReturnValue(
          new Promise<MediaStream>((resolve) => {
            resolveStream = resolve
          }),
        ),
      },
      writable: true,
      configurable: true,
    })

    const { unmount } = render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Check camera and torch' }))

    // Unmount while getUserMedia is still pending.
    unmount()

    // Resolve the stream after unmount; it must be stopped exactly once.
    resolveStream({
      getVideoTracks: () => [track],
      getTracks: () => [track],
    } as unknown as MediaStream)

    await waitFor(() => {
      expect(track.stop).toHaveBeenCalledTimes(1)
    })
    // The stream is untracked after the pending check resolves.
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('does not use the camera when visibility becomes hidden while getUserMedia is pending', async () => {
    const track: MockTrack = {
      stop: vi.fn(),
      getCapabilities: vi.fn().mockReturnValue({ torch: true }),
    }
    let resolveStream!: (stream: MediaStream) => void
    Object.defineProperty(navigator, 'mediaDevices', {
      value: {
        getUserMedia: vi.fn().mockReturnValue(
          new Promise<MediaStream>((resolve) => {
            resolveStream = resolve
          }),
        ),
      },
      writable: true,
      configurable: true,
    })

    render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Check camera and torch' }))

    // Page becomes hidden while getUserMedia is still pending.
    Object.defineProperty(document, 'visibilityState', {
      writable: true,
      configurable: true,
      value: 'hidden',
    })
    fireEvent(document, new Event('visibilitychange'))

    // Resolve the stream after going hidden; it must be stopped exactly once.
    resolveStream({
      getVideoTracks: () => [track],
      getTracks: () => [track],
    } as unknown as MediaStream)

    await waitFor(() => {
      expect(track.stop).toHaveBeenCalledTimes(1)
    })
    // The check must not report a torch result while hidden.
    expect(screen.queryByText('Torch available')).not.toBeInTheDocument()
    expect(screen.queryByText('Torch not available (control hidden)')).not.toBeInTheDocument()
    // The stream is untracked after the pending check resolves.
    expect(getOpenCameraStreamCount()).toBe(0)
  })

  it('enables push notifications on tap', async () => {
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Enable notifications' }))

    await waitFor(() => {
      expect(pushClient.enablePushNotifications).toHaveBeenCalledTimes(1)
    })
    expect(await screen.findByText('Notifications enabled.')).toBeInTheDocument()
  })

  it('shows an alert when enabling push fails', async () => {
    vi.mocked(pushClient.enablePushNotifications).mockRejectedValue(
      new Error('Notifications were not allowed.'),
    )
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Enable notifications' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Notifications were not allowed.')
  })

  it('maps network errors to a friendly message when enabling push fails', async () => {
    vi.mocked(pushClient.enablePushNotifications).mockRejectedValue(new Error('Load failed'))
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Enable notifications' }))

    const alert = await screen.findByRole('alert')
    expect(alert).not.toHaveTextContent('Load failed')
    // The friendly offline message should be shown instead.
    expect(alert).toBeInTheDocument()
  })

  it('sends a test notification and shows delivered/failed counts', async () => {
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Send test notification' }))

    await waitFor(() => {
      expect(pushClient.sendTestPush).toHaveBeenCalledTimes(1)
    })
    expect(await screen.findByText('Test push sent: 1 delivered, 0 failed.')).toBeInTheDocument()
  })

  it('shows an alert when the test push fails', async () => {
    vi.mocked(pushClient.sendTestPush).mockRejectedValue(new Error('No subscriptions'))
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Send test notification' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('No subscriptions')
  })

  it('maps network errors to a friendly message when the test push fails', async () => {
    vi.mocked(pushClient.sendTestPush).mockRejectedValue(new Error('Load failed'))
    render(<DeviceCheck />)

    fireEvent.click(screen.getByRole('button', { name: 'Send test notification' }))

    const alert = await screen.findByRole('alert')
    expect(alert).not.toHaveTextContent('Load failed')
    // The friendly offline message should be shown instead.
    expect(alert).toBeInTheDocument()
  })

  it('shows push support status and disables actions when unsupported', () => {
    vi.mocked(pushClient.pushSupported).mockReturnValue(false)
    render(<DeviceCheck />)

    expect(screen.getByText('Push notifications')).toBeInTheDocument()
    expect(screen.getByText('No')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Enable notifications' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send test notification' })).toBeDisabled()
  })

  it('navigates to "/" when Back is clicked without onBack', () => {
    render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(assignSpy).toHaveBeenCalledWith('/')
  })

  it('calls onBack when Back is clicked and does not assign location', () => {
    const onBack = vi.fn()
    render(<DeviceCheck onBack={onBack} />)
    fireEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onBack).toHaveBeenCalledTimes(1)
    expect(assignSpy).not.toHaveBeenCalled()
  })

  it('navigates to the scan test page when the button is clicked', () => {
    render(<DeviceCheck />)
    fireEvent.click(screen.getByRole('button', { name: 'Open live scanner test' }))
    expect(assignSpy).toHaveBeenCalledWith('/device-check/scan')
  })
})
