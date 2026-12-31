import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import InviteScreen from './InviteScreen'
import { createInvite } from '../api/invites'
import type { CreatedInvite } from '../api/invites'
import { ApiError } from '../api/client'
import { NetworkError } from '../lib/errors'
import { en } from '../i18n/en'

vi.mock('../api/invites', () => ({
  createInvite: vi.fn(),
}))

const mockedCreateInvite = vi.mocked(createInvite)

const firstInvite: CreatedInvite = {
  id: 'invite-1',
  token: 'token-1',
  url: 'https://example.test/invite/token-1',
  expiresAt: '2026-12-31T12:34:00Z',
}

const secondInvite: CreatedInvite = {
  id: 'invite-2',
  token: 'token-2',
  url: 'https://example.test/invite/token-2',
  expiresAt: '2027-01-15T09:05:00Z',
}

function stubClipboard(writeText: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  })
}

function stubShare(share: ReturnType<typeof vi.fn>) {
  Object.defineProperty(navigator, 'share', {
    value: share,
    configurable: true,
    writable: true,
  })
}

function removeShare() {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  delete (navigator as any).share
}

async function renderWithCreatedInvite(invite: CreatedInvite = firstInvite) {
  mockedCreateInvite.mockResolvedValue(invite)
  render(<InviteScreen />)
  fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))
  await waitFor(() => {
    expect(screen.getByLabelText(en.inviteCreate.createdLabel)).toHaveValue(invite.url)
  })
  return invite
}

describe('InviteScreen', () => {
  beforeEach(() => {
    mockedCreateInvite.mockReset()
    removeShare()
  })

  afterEach(() => {
    removeShare()
    vi.useRealTimers()
  })

  it('renders heading, description and create button without a link card initially', () => {
    render(<InviteScreen />)

    expect(
      screen.getByRole('heading', { level: 1, name: en.inviteCreate.title }),
    ).toBeInTheDocument()
    expect(screen.getByText(en.inviteCreate.description)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.inviteCreate.createButton })).toBeInTheDocument()
    expect(screen.queryByLabelText(en.inviteCreate.createdLabel)).not.toBeInTheDocument()
    expect(document.getElementById('invite-url')).toBeNull()
    expect(
      screen.queryByRole('button', { name: en.inviteCreate.shareButton }),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('calls createInvite once on click and shows the created link', async () => {
    mockedCreateInvite.mockResolvedValue(firstInvite)
    render(<InviteScreen />)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))

    await waitFor(() => {
      expect(screen.getByLabelText(en.inviteCreate.createdLabel)).toHaveValue(firstInvite.url)
    })
    expect(mockedCreateInvite).toHaveBeenCalledTimes(1)
    expect(mockedCreateInvite).toHaveBeenCalledWith()
  })

  it('shows busy text and disables the button while creating', async () => {
    let resolveCreate: (value: CreatedInvite) => void = () => {}
    mockedCreateInvite.mockImplementation(
      () =>
        new Promise<CreatedInvite>((resolve) => {
          resolveCreate = resolve
        }),
    )
    render(<InviteScreen />)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))

    const busyButton = screen.getByRole('button', { name: en.inviteCreate.creating })
    expect(busyButton).toBeDisabled()

    await act(async () => {
      resolveCreate(firstInvite)
    })

    await waitFor(() => {
      expect(screen.getByLabelText(en.inviteCreate.createdLabel)).toHaveValue(firstInvite.url)
    })
    expect(screen.getByRole('button', { name: en.inviteCreate.createButton })).not.toBeDisabled()
  })

  it('shows a read-only input with the exact URL and a formatted expiry', async () => {
    await renderWithCreatedInvite(firstInvite)

    const input = screen.getByLabelText(en.inviteCreate.createdLabel) as HTMLInputElement
    expect(input).toHaveValue(firstInvite.url)
    expect(input.readOnly).toBe(true)
    expect(input.id).toBe('invite-url')
    expect(screen.getByText(/Expires \d{2}\.\d{2}\.\d{4} \d{2}:\d{2}/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.common.copy })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.inviteCreate.shareButton })).toBeInTheDocument()
  })

  it('copies the URL to the clipboard and switches the label to Copied!', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard(writeText)
    await renderWithCreatedInvite(firstInvite)

    fireEvent.click(screen.getByRole('button', { name: en.common.copy }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.common.copied })).toBeInTheDocument()
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(firstInvite.url)
  })

  it('shows copyFailed when clipboard write fails', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))
    stubClipboard(writeText)
    await renderWithCreatedInvite(firstInvite)

    fireEvent.click(screen.getByRole('button', { name: en.common.copy }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(en.inviteCreate.errors.copyFailed)
    })
    expect(screen.getByRole('button', { name: en.common.copy })).toBeInTheDocument()
  })

  it('shares with navigator.share when available', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    stubShare(share)
    await renderWithCreatedInvite(firstInvite)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.shareButton }))

    await waitFor(() => {
      expect(share).toHaveBeenCalledTimes(1)
    })
    expect(share).toHaveBeenCalledWith({
      title: en.inviteCreate.shareTitle,
      url: firstInvite.url,
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('ignores AbortError from navigator.share', async () => {
    const abortError = new Error('aborted')
    abortError.name = 'AbortError'
    const share = vi.fn().mockRejectedValue(abortError)
    stubShare(share)
    await renderWithCreatedInvite(firstInvite)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.shareButton }))

    await waitFor(() => {
      expect(share).toHaveBeenCalledTimes(1)
    })
    // Flush the rejection handler before asserting no alert was shown.
    await act(async () => {
      await Promise.resolve()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('shows shareFailed for other navigator.share errors', async () => {
    const share = vi.fn().mockRejectedValue(new Error('share failed'))
    stubShare(share)
    await renderWithCreatedInvite(firstInvite)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.shareButton }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(en.inviteCreate.errors.shareFailed)
    })
  })

  it('falls back to clipboard copy when navigator.share is unavailable', async () => {
    removeShare()
    const writeText = vi.fn().mockResolvedValue(undefined)
    stubClipboard(writeText)
    await renderWithCreatedInvite(firstInvite)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.shareButton }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.common.copied })).toBeInTheDocument()
    })
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText).toHaveBeenCalledWith(firstInvite.url)
  })

  it('shows the ApiError message on create failure', async () => {
    mockedCreateInvite.mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'Invite creation denied'))
    render(<InviteScreen />)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Invite creation denied')
    })
    expect(screen.queryByLabelText(en.inviteCreate.createdLabel)).not.toBeInTheDocument()
  })

  it('shows createFailed for a generic non-ApiError rejection', async () => {
    mockedCreateInvite.mockRejectedValue('unexpected failure')
    render(<InviteScreen />)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(en.inviteCreate.errors.createFailed)
    })
  })

  it('shows networkError for a NetworkError', async () => {
    mockedCreateInvite.mockRejectedValue(new NetworkError())
    render(<InviteScreen />)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(en.common.networkError)
    })
  })

  it('retries after an error, succeeds and clears the alert', async () => {
    mockedCreateInvite
      .mockRejectedValueOnce(new ApiError(500, 'ERROR', 'Server error'))
      .mockResolvedValueOnce(firstInvite)
    render(<InviteScreen />)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))
    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))

    await waitFor(() => {
      expect(screen.getByLabelText(en.inviteCreate.createdLabel)).toHaveValue(firstInvite.url)
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mockedCreateInvite).toHaveBeenCalledTimes(2)
  })

  it('replaces the shown link when creating a second invite', async () => {
    mockedCreateInvite.mockResolvedValueOnce(firstInvite).mockResolvedValueOnce(secondInvite)
    render(<InviteScreen />)

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))
    await waitFor(() => {
      expect(screen.getByLabelText(en.inviteCreate.createdLabel)).toHaveValue(firstInvite.url)
    })

    fireEvent.click(screen.getByRole('button', { name: en.inviteCreate.createButton }))
    await waitFor(() => {
      expect(screen.getByLabelText(en.inviteCreate.createdLabel)).toHaveValue(secondInvite.url)
    })
    expect(mockedCreateInvite).toHaveBeenCalledTimes(2)
    expect(screen.getAllByLabelText(en.inviteCreate.createdLabel)).toHaveLength(1)
  })
})
