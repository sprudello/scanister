import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import InstallGuide from './InstallGuide'

describe('InstallGuide', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    // Stub clipboard API
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      writable: true,
      configurable: true,
    })
  })

  it('renders title and installation message', () => {
    render(<InstallGuide />)
    expect(screen.getByRole('heading', { name: 'Install Scanister first' })).toBeInTheDocument()
    expect(
      screen.getByText(
        'Scanister works best as an installed app. Follow these steps to install it on your iPhone:',
      ),
    ).toBeInTheDocument()
  })

  it('renders all four installation steps', () => {
    render(<InstallGuide />)
    expect(screen.getByText('Installation steps:')).toBeInTheDocument()
    expect(screen.getByText('Tap the Share button in Safari.')).toBeInTheDocument()
    expect(screen.getByText('Choose "Add to Home Screen".')).toBeInTheDocument()
    expect(
      screen.getByText('Open the installed Scanister app from your home screen.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Accept your invite inside the installed app.')).toBeInTheDocument()
  })

  it('renders warning about separate storage', () => {
    render(<InstallGuide />)
    expect(
      screen.getByText(
        'Safari and home screen app have separate storage. Install the app before accepting your invite or scanning cans to avoid losing data.',
      ),
    ).toBeInTheDocument()
  })

  it('renders outbox warning about lost scans', () => {
    render(<InstallGuide />)
    expect(
      screen.getByText('Scans made in Safari will not appear in the installed app.'),
    ).toBeInTheDocument()
  })

  it('renders link to device testing checklist', () => {
    render(<InstallGuide />)
    const link = screen.getByRole('link', { name: 'Open the iPhone test checklist' })
    expect(link).toBeInTheDocument()
    expect(link).toHaveAttribute('href', '/docs/device-testing.md')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noreferrer')
  })

  it('renders invite code input when inviteCode is provided', () => {
    render(<InstallGuide inviteCode="test-code-123" />)
    expect(screen.getByText('Invite code (copy this):')).toBeInTheDocument()
    expect(screen.getByLabelText('Invite code (copy this):')).toHaveValue('test-code-123')
  })

  it('renders invite link input when inviteUrl is provided', () => {
    const url = 'https://example.com/invite/test-token'
    render(<InstallGuide inviteUrl={url} />)
    expect(screen.getByText('Invite link (copy this):')).toBeInTheDocument()
    expect(screen.getByLabelText('Invite link (copy this):')).toHaveValue(url)
  })

  it('prefers inviteUrl over inviteCode when both provided', () => {
    const url = 'https://example.com/invite/test-token'
    render(<InstallGuide inviteUrl={url} inviteCode="test-code" />)
    expect(screen.getByLabelText('Invite link (copy this):')).toHaveValue(url)
  })

  it('does not render input section when no invite code or URL provided', () => {
    render(<InstallGuide />)
    expect(screen.queryByLabelText(/Invite (code|link)/)).not.toBeInTheDocument()
  })

  it('copies invite code to clipboard and shows copied state', async () => {
    const mockWriteText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: mockWriteText },
      writable: true,
      configurable: true,
    })

    render(<InstallGuide inviteCode="test-code-123" />)

    const copyButton = screen.getByRole('button', { name: 'Copy invite code' })
    fireEvent.click(copyButton)

    await waitFor(() => {
      expect(mockWriteText).toHaveBeenCalledWith('test-code-123')
    })

    // Both the button label and the aria-live region show "Copied!"; assert the live region.
    const liveRegion = await screen.findByText('Copied!', { selector: 'p[aria-live]' })
    expect(liveRegion).toBeInTheDocument()
  })

  it('copies invite link to clipboard and shows copied state', async () => {
    const mockWriteText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: mockWriteText },
      writable: true,
      configurable: true,
    })

    const url = 'https://example.com/invite/test-token'
    render(<InstallGuide inviteUrl={url} />)

    const copyButton = screen.getByRole('button', { name: 'Copy invite link' })
    fireEvent.click(copyButton)

    await waitFor(() => {
      expect(mockWriteText).toHaveBeenCalledWith(url)
    })

    // Both the button label and the aria-live region show "Copied!"; assert the live region.
    const liveRegion = await screen.findByText('Copied!', { selector: 'p[aria-live]' })
    expect(liveRegion).toBeInTheDocument()
  })

  it('shows error message when clipboard write fails', async () => {
    const mockWriteText = vi.fn().mockRejectedValue(new Error('Clipboard not available'))
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: mockWriteText },
      writable: true,
      configurable: true,
    })

    render(<InstallGuide inviteCode="test-code-123" />)

    const copyButton = screen.getByRole('button', { name: 'Copy invite code' })
    fireEvent.click(copyButton)

    expect(
      await screen.findByText('Failed to copy to clipboard. Please copy manually.'),
    ).toBeInTheDocument()
  })

  it('renders four install screenshots with expected src paths and alt text', () => {
    render(<InstallGuide />)
    const images = screen.getAllByRole('img')
    expect(images).toHaveLength(4)

    expect(images[0]).toHaveAttribute('src', '/docs/images/install/safari-add-to-home.png')
    expect(images[0]).toHaveAttribute(
      'alt',
      'Safari Add to Home Screen — Placeholder screenshot — will be replaced after real iPhone testing.',
    )

    expect(images[1]).toHaveAttribute('src', '/docs/images/install/invite-code-copy.png')
    expect(images[1]).toHaveAttribute(
      'alt',
      'Copy invite code — Placeholder screenshot — will be replaced after real iPhone testing.',
    )

    expect(images[2]).toHaveAttribute('src', '/docs/images/install/passkey-registration.png')
    expect(images[2]).toHaveAttribute(
      'alt',
      'Passkey registration — Placeholder screenshot — will be replaced after real iPhone testing.',
    )

    expect(images[3]).toHaveAttribute('src', '/docs/images/install/push-permission.png')
    expect(images[3]).toHaveAttribute(
      'alt',
      'Push notification permission — Placeholder screenshot — will be replaced after real iPhone testing.',
    )
  })

  it('renders placeholder notice for each screenshot', () => {
    render(<InstallGuide />)
    const notices = screen.getAllByText(
      'Placeholder screenshot — will be replaced after real iPhone testing.',
    )
    expect(notices).toHaveLength(4)
  })

  it('renders skip button when onDismiss is provided', () => {
    const mockOnDismiss = vi.fn()
    render(<InstallGuide onDismiss={mockOnDismiss} />)
    const skipButton = screen.getByRole('button', { name: 'Skip for now' })
    expect(skipButton).toBeInTheDocument()

    fireEvent.click(skipButton)
    expect(mockOnDismiss).toHaveBeenCalledTimes(1)
  })

  it('does not render skip button when onDismiss is not provided', () => {
    render(<InstallGuide />)
    expect(screen.queryByRole('button', { name: 'Skip for now' })).not.toBeInTheDocument()
  })
})
