import { render, screen, fireEvent } from '@testing-library/react'
import ScannerTestPage from './ScannerTestPage'
import { en } from '../i18n/en'

vi.mock('../scanner/Scanner', () => ({
  default: ({ onDetected }: { onDetected?: (code: string) => void }) => (
    <div>
      <div data-testid="scanner-preview" />
      <button type="button" onClick={() => onDetected?.('4001234567890')}>
        mock detect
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
})
