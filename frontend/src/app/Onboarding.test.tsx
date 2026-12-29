import { render, screen, fireEvent } from '@testing-library/react'
import Onboarding from './Onboarding'
import * as deviceDetect from '../lib/deviceDetect'

vi.mock('../lib/deviceDetect')
vi.mock('./InviteAccept', () => ({
  default: ({ token }: { token: string }) => (
    <div data-testid="invite-accept">invite-accept:{token}</div>
  ),
}))

describe('Onboarding', () => {
  const originalLocation = window.location

  afterEach(() => {
    // Restore the real location so later tests are not affected by stubs.
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    })
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows InstallGuide when iOS Safari not standalone', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(true)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    expect(screen.getByRole('heading', { name: 'Install Scanister first' })).toBeInTheDocument()
    expect(screen.queryByLabelText('Invite code or link')).not.toBeInTheDocument()
  })

  it('passes inviteUrl and inviteCode to InstallGuide when initialInviteToken provided', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(true)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    // Mock window.location.origin
    Object.defineProperty(window, 'location', {
      value: { origin: 'https://example.com' },
      writable: true,
      configurable: true,
    })

    render(<Onboarding initialInviteToken="test-token-123" />)

    expect(screen.getByRole('heading', { name: 'Install Scanister first' })).toBeInTheDocument()
    // With both inviteUrl and inviteCode, InstallGuide prefers the link label and URL value.
    expect(screen.getByLabelText('Invite link (copy this):')).toHaveValue(
      'https://example.com/invite/test-token-123',
    )
  })

  it('shows welcome screen when install guide is skipped on iOS Safari', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(true)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    expect(screen.getByRole('heading', { name: 'Install Scanister first' })).toBeInTheDocument()

    const skipButton = screen.getByRole('button', { name: 'Skip for now' })
    fireEvent.click(skipButton)

    // Should now show welcome screen with warning about separate storage
    expect(screen.getByRole('heading', { name: 'Welcome to Scanister' })).toBeInTheDocument()
    expect(
      screen.getByText(
        'Safari and home screen app have separate storage. Install the app before accepting your invite or scanning cans to avoid losing data.',
      ),
    ).toBeInTheDocument()
  })

  it('shows install guide link again after skipping on iOS Safari', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(true)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const skipButton = screen.getByRole('button', { name: 'Skip for now' })
    fireEvent.click(skipButton)

    expect(screen.getByRole('heading', { name: 'Welcome to Scanister' })).toBeInTheDocument()

    // Should show a link/button to re-open the install guide
    const installGuideButton = screen.getByRole('button', { name: 'Install guide' })
    fireEvent.click(installGuideButton)

    expect(screen.getByRole('heading', { name: 'Install Scanister first' })).toBeInTheDocument()
  })

  it('shows welcome screen when standalone mode', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(true)

    render(<Onboarding />)

    expect(screen.getByRole('heading', { name: 'Welcome to Scanister' })).toBeInTheDocument()
    expect(screen.getByLabelText('Invite code or link')).toBeInTheDocument()
  })

  it('shows welcome screen when non-iOS device', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    expect(screen.getByRole('heading', { name: 'Welcome to Scanister' })).toBeInTheDocument()
    expect(screen.getByLabelText('Invite code or link')).toBeInTheDocument()
  })

  it('prefills invite input when initialInviteToken provided', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding initialInviteToken="prefilled-token" />)

    expect(screen.getByLabelText('Invite code or link')).toHaveValue('prefilled-token')
  })

  it('shows warning about separate storage on iOS device', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(true)

    render(<Onboarding />)

    expect(
      screen.getByText(
        'Safari and home screen app have separate storage. Install the app before accepting your invite or scanning cans to avoid losing data.',
      ),
    ).toBeInTheDocument()
  })

  it('shows outbox warning on iOS device', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(true)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(true)

    render(<Onboarding />)

    expect(
      screen.getByText('Scans made in Safari will not appear in the installed app.'),
    ).toBeInTheDocument()
  })

  it('shows validation error when invite input is empty', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    // The Continue button is disabled for empty input, so submit the form directly
    // (fireEvent on the form bypasses the disabled-button guard) to exercise validation.
    const form = screen.getByLabelText('Invite code or link').closest('form') as HTMLFormElement
    fireEvent.submit(form)

    expect(screen.getByText('Please enter a valid invite code or link.')).toBeInTheDocument()
  })

  it('shows validation error when invite input is whitespace only', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const input = screen.getByLabelText('Invite code or link')
    fireEvent.change(input, { target: { value: '   ' } })

    // Whitespace-only input also disables the Continue button; submit the form
    // directly so the validation error path runs.
    const form = input.closest('form') as HTMLFormElement
    fireEvent.submit(form)

    expect(screen.getByText('Please enter a valid invite code or link.')).toBeInTheDocument()
  })

  it('renders InviteAccept when valid raw token is entered', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const input = screen.getByLabelText('Invite code or link')
    fireEvent.change(input, { target: { value: 'raw-token-123' } })

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    fireEvent.click(continueButton)

    expect(screen.getByTestId('invite-accept')).toHaveTextContent('invite-accept:raw-token-123')
  })

  it('renders InviteAccept when valid invite URL is entered', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const input = screen.getByLabelText('Invite code or link')
    fireEvent.change(input, { target: { value: 'https://example.com/invite/url-token-456' } })

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    fireEvent.click(continueButton)

    expect(screen.getByTestId('invite-accept')).toHaveTextContent('invite-accept:url-token-456')
  })

  it('renders InviteAccept when invite URL with query params is entered', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const input = screen.getByLabelText('Invite code or link')
    fireEvent.change(input, { target: { value: 'https://example.com/invite/token789?ref=abc' } })

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    fireEvent.click(continueButton)

    expect(screen.getByTestId('invite-accept')).toHaveTextContent('invite-accept:token789')
  })

  it('shows back button and returns to welcome when clicked', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const input = screen.getByLabelText('Invite code or link')
    fireEvent.change(input, { target: { value: 'test-token' } })

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    fireEvent.click(continueButton)

    expect(screen.getByTestId('invite-accept')).toBeInTheDocument()

    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    expect(screen.getByRole('heading', { name: 'Welcome to Scanister' })).toBeInTheDocument()
    expect(screen.queryByTestId('invite-accept')).not.toBeInTheDocument()
  })

  it('disables continue button when input is empty', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    expect(continueButton).toBeDisabled()
  })

  it('enables continue button when input has content', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    const input = screen.getByLabelText('Invite code or link')
    fireEvent.change(input, { target: { value: 'test' } })

    const continueButton = screen.getByRole('button', { name: 'Continue' })
    expect(continueButton).not.toBeDisabled()
  })

  it('shows Back button when onBack is provided and calls it', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    const mockOnBack = vi.fn()

    render(<Onboarding onBack={mockOnBack} />)

    expect(screen.getByRole('heading', { name: 'Welcome to Scanister' })).toBeInTheDocument()
    const backButton = screen.getByRole('button', { name: 'Back to sign in' })
    fireEvent.click(backButton)

    expect(mockOnBack).toHaveBeenCalled()
  })

  it('does not show Back button when onBack is not provided', () => {
    vi.mocked(deviceDetect.isIOSSafariNotStandalone).mockReturnValue(false)
    vi.mocked(deviceDetect.isIOS).mockReturnValue(false)
    vi.mocked(deviceDetect.isStandalone).mockReturnValue(false)

    render(<Onboarding />)

    expect(screen.getByRole('heading', { name: 'Welcome to Scanister' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Back to sign in' })).not.toBeInTheDocument()
  })
})
