import { render, screen, fireEvent } from '@testing-library/react'
import ScannerTestPage from './ScannerTestPage'
import { en } from '../i18n/en'

type MockDebug = {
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

let emittedDebug: MockDebug | null = null

vi.mock('../scanner/Scanner', () => ({
  default: ({
    onDetected,
    onDebug,
  }: {
    onDetected?: (code: string) => void
    onDebug?: (debug: MockDebug) => void
  }) => (
    <div>
      <div data-testid="scanner-preview" />
      <button type="button" onClick={() => onDetected?.('4001234567890')}>
        mock detect
      </button>
      <button type="button" onClick={() => emittedDebug && onDebug?.(emittedDebug)}>
        emit debug
      </button>
    </div>
  ),
  stopCameraStream: vi.fn(),
}))

describe('ScannerTestPage', () => {
  let assignSpy: ReturnType<typeof vi.fn>
  let originalLocation: Location

  beforeEach(() => {
    vi.clearAllMocks()
    emittedDebug = null
    // Stub window.location.assign so navigation does not leave jsdom.
    originalLocation = window.location
    assignSpy = vi.fn()
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: { ...originalLocation, assign: assignSpy },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    // Restore the original location so later tests are not affected.
    Object.defineProperty(window, 'location', {
      writable: true,
      configurable: true,
      value: originalLocation,
    })
    // Ensure document.visibilityState is back to visible for later tests.
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible' as DocumentVisibilityState,
    })
  })

  it('renders the live scanner preview', () => {
    render(<ScannerTestPage />)
    expect(screen.getByTestId('scanner-preview')).toBeInTheDocument()
  })

  it('marks the page clearly as a test', () => {
    render(<ScannerTestPage />)
    const badge = screen.getByRole('status')
    expect(badge).toHaveTextContent(en.scannerTest.testBadge)
    expect(badge).toBeInTheDocument()
  })

  it('shows the title, description and hint', () => {
    render(<ScannerTestPage />)
    // The test badge contains the title text.
    expect(screen.getByRole('status')).toHaveTextContent(en.scannerTest.title)
    expect(screen.getByText(en.scannerTest.description)).toBeInTheDocument()
    expect(screen.getByText(en.scannerTest.hint)).toBeInTheDocument()
  })

  it('shows no detection initially', () => {
    render(<ScannerTestPage />)
    expect(screen.getByText(en.scannerTest.noDetection)).toBeInTheDocument()
  })

  it('shows the detected code after a detection event', () => {
    render(<ScannerTestPage />)
    fireEvent.click(screen.getByRole('button', { name: 'mock detect' }))
    expect(screen.getByText(`${en.scannerTest.detectedLabel}: 4001234567890`)).toBeInTheDocument()
  })

  it('navigates back to device check when Back is clicked', () => {
    render(<ScannerTestPage />)
    fireEvent.click(screen.getByRole('button', { name: en.scannerTest.back }))
    expect(assignSpy).toHaveBeenCalledWith('/device-check')
  })

  it('shows the offline hint when forcedOffline is true', () => {
    render(<ScannerTestPage offline={true} />)
    // The OfflineBanner renders the localized offline hint text.
    expect(screen.getByText(en.shell.offlineHint)).toBeInTheDocument()
  })

  it('does not show the offline hint when online by default', () => {
    // jsdom defaults navigator.onLine to true, so no banner is rendered.
    render(<ScannerTestPage />)
    expect(screen.queryByText(en.shell.offlineHint)).not.toBeInTheDocument()
  })

  it('shows camera notice always', () => {
    render(<ScannerTestPage />)
    expect(screen.getByText(en.scannerTest.cameraNotice)).toBeInTheDocument()
  })

  it('does not show debug panel initially when no debug data', () => {
    render(<ScannerTestPage />)
    expect(screen.queryByTestId('scanner-debug')).not.toBeInTheDocument()
  })

  it('shows all debug values after Scanner emits debug info', () => {
    emittedDebug = {
      videoWidth: 1280,
      videoHeight: 720,
      readyState: 4,
      paused: false,
      trackState: 'live',
      openStreams: 1,
      framesDecoded: 42,
      lastError: null,
      mode: 'installed',
    }

    render(<ScannerTestPage />)
    fireEvent.click(screen.getByRole('button', { name: 'emit debug' }))

    const panel = screen.getByTestId('scanner-debug')
    expect(panel).toBeInTheDocument()

    // All 8 debug entries must be present with correct values.
    expect(screen.getByTestId('debug-video-size')).toHaveTextContent('1280×720')
    expect(screen.getByTestId('debug-ready-state')).toHaveTextContent('4')
    expect(screen.getByTestId('debug-paused')).toHaveTextContent(en.scannerTest.debugNo)
    expect(screen.getByTestId('debug-track-state')).toHaveTextContent('live')
    expect(screen.getByTestId('debug-open-streams')).toHaveTextContent('1')
    expect(screen.getByTestId('debug-frames-decoded')).toHaveTextContent('42')
    expect(screen.getByTestId('debug-last-error')).toHaveTextContent(en.scannerTest.debugNone)
    expect(screen.getByTestId('debug-mode')).toHaveTextContent(en.scannerTest.debugModeInstalled)
  })

  it('shows paused as yes when debug.paused is true', () => {
    emittedDebug = {
      videoWidth: 640,
      videoHeight: 480,
      readyState: 2,
      paused: true,
      trackState: 'ended',
      openStreams: 0,
      framesDecoded: 10,
      lastError: 'Camera error',
      mode: 'browser',
    }

    render(<ScannerTestPage />)
    fireEvent.click(screen.getByRole('button', { name: 'emit debug' }))

    expect(screen.getByTestId('debug-paused')).toHaveTextContent(en.scannerTest.debugYes)
    expect(screen.getByTestId('debug-last-error')).toHaveTextContent('Camera error')
    expect(screen.getByTestId('debug-mode')).toHaveTextContent(en.scannerTest.debugModeBrowser)
  })

  it('passes onDebug callback to Scanner component', () => {
    emittedDebug = {
      videoWidth: 800,
      videoHeight: 600,
      readyState: 3,
      paused: false,
      trackState: 'live',
      openStreams: 1,
      framesDecoded: 5,
      lastError: null,
      mode: 'installed',
    }

    render(<ScannerTestPage />)
    // The mock accepts onDebug and the button triggers it, proving the prop is passed.
    expect(screen.getByRole('button', { name: 'emit debug' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'emit debug' }))
    expect(screen.getByTestId('scanner-debug')).toBeInTheDocument()
  })

  it('shows the debug title above the debug panel', () => {
    emittedDebug = {
      videoWidth: 640,
      videoHeight: 480,
      readyState: 2,
      paused: false,
      trackState: 'live',
      openStreams: 1,
      framesDecoded: 3,
      lastError: null,
      mode: 'browser',
    }

    render(<ScannerTestPage />)
    fireEvent.click(screen.getByRole('button', { name: 'emit debug' }))

    // The title is visible and the debug panel still renders below it.
    expect(screen.getByText(en.scannerTest.debugTitle)).toBeInTheDocument()
    expect(screen.getByTestId('scanner-debug')).toBeInTheDocument()
  })

  it('clears the detected code when the page goes to background', () => {
    // Make document.visibilityState configurable so the test can flip it.
    const originalDescriptor = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    let visibility: DocumentVisibilityState = 'visible'
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibility,
    })

    render(<ScannerTestPage />)
    fireEvent.click(screen.getByRole('button', { name: 'mock detect' }))
    expect(screen.getByText(`${en.scannerTest.detectedLabel}: 4001234567890`)).toBeInTheDocument()

    // Background the page: the stale detected code must be cleared.
    visibility = 'hidden'
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.getByText(en.scannerTest.noDetection)).toBeInTheDocument()

    // Returning to foreground does not restore the old code; it must be
    // produced freshly by the restarted camera/detector.
    visibility = 'visible'
    fireEvent(document, new Event('visibilitychange'))
    expect(screen.getByText(en.scannerTest.noDetection)).toBeInTheDocument()
    expect(
      screen.queryByText(`${en.scannerTest.detectedLabel}: 4001234567890`),
    ).not.toBeInTheDocument()

    // Restore the original visibilityState descriptor.
    if (originalDescriptor) {
      Object.defineProperty(document, 'visibilityState', originalDescriptor)
    } else {
      delete (document as { visibilityState?: unknown }).visibilityState
    }
  })
})
