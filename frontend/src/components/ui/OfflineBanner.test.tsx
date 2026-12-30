import { act, render, screen } from '@testing-library/react'
import OfflineBanner from './OfflineBanner'

describe('OfflineBanner', () => {
  beforeEach(() => {
    // Reset navigator.onLine to true by default
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      writable: true,
      configurable: true,
    })
  })

  it('renders nothing when online and not forced offline', () => {
    const { container } = render(<OfflineBanner />)
    expect(container.firstChild).toBeNull()
  })

  it('renders banner when forcedOffline is true', () => {
    render(<OfflineBanner forcedOffline={true} />)
    const status = screen.getByRole('status')
    expect(status).toBeInTheDocument()
    expect(status).toHaveTextContent(
      'Offline — showing the last signed-in user. Server features need a connection.',
    )
  })

  it('renders banner when navigator.onLine is false', () => {
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      writable: true,
      configurable: true,
    })

    render(<OfflineBanner />)
    const status = screen.getByRole('status')
    expect(status).toBeInTheDocument()
  })

  it('shows banner when offline event is dispatched', () => {
    render(<OfflineBanner />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    // Dispatch offline event
    act(() => {
      window.dispatchEvent(new Event('offline'))
    })

    const status = screen.getByRole('status')
    expect(status).toBeInTheDocument()
  })

  it('hides banner when online event is dispatched', () => {
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      writable: true,
      configurable: true,
    })

    render(<OfflineBanner />)
    expect(screen.getByRole('status')).toBeInTheDocument()

    // Dispatch online event
    act(() => {
      window.dispatchEvent(new Event('online'))
    })

    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('cleans up event listeners on unmount', () => {
    const removeEventListenerSpy = vi.spyOn(window, 'removeEventListener')

    const { unmount } = render(<OfflineBanner />)
    unmount()

    expect(removeEventListenerSpy).toHaveBeenCalledWith('offline', expect.any(Function))
    expect(removeEventListenerSpy).toHaveBeenCalledWith('online', expect.any(Function))

    removeEventListenerSpy.mockRestore()
  })
})
