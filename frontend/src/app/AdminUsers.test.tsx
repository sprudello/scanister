import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import AdminUsers from './AdminUsers'
import {
  CACHED_USER_KEY,
  UNAUTHORIZED_EVENT,
  loadCachedUser,
  saveCachedUser,
} from '../auth/authCache'

describe('AdminUsers', () => {
  const originalLocation = window.location

  afterEach(() => {
    // Restore the real location so later tests are not affected by stubs.
    Object.defineProperty(window, 'location', {
      value: originalLocation,
      writable: true,
      configurable: true,
    })
    localStorage.clear()
  })

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    // Stub clipboard API
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      writable: true,
      configurable: true,
    })
    // Remove navigator.share by default; tests can add it back as needed
    delete (navigator as unknown as { share?: unknown }).share
  })

  it('shows loading state initially', () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => new Promise(() => {})), // Never resolves
    )
    render(<AdminUsers />)
    expect(screen.getByText('Loading users and invites…')).toBeInTheDocument()
  })

  it('shows error state when initial fetch fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    )

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('clears cache and dispatches unauthorized event on 401 from /api/admin/users', async () => {
    saveCachedUser({ id: 'user-1', displayName: 'Alice', role: 'ADMIN' })

    const unauthorizedListener = vi.fn()
    window.addEventListener(UNAUTHORIZED_EVENT, unauthorizedListener)

    vi.stubGlobal(
      'fetch',
      vi.fn(() =>
        Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'Unauthorized' } }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      ),
    )

    render(<AdminUsers />)

    await waitFor(() => {
      expect(unauthorizedListener).toHaveBeenCalled()
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    // Cache must be cleared by notifyUnauthorized()
    expect(loadCachedUser()).toBeNull()
    expect(localStorage.getItem(CACHED_USER_KEY)).toBeNull()

    window.removeEventListener(UNAUTHORIZED_EVENT, unauthorizedListener)
  })

  it('shows friendly offline message when fetch rejects with TypeError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.reject(new TypeError('Load failed'))),
    )

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    const alert = screen.getByRole('alert')
    expect(alert).toHaveTextContent(
      'You appear to be offline. Check your connection and try again.',
    )
    expect(alert).not.toHaveTextContent('Load failed')
  })

  it('renders users and invites', async () => {
    const mockFetch = vi.fn((url: string) => {
      if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'invite-1',
                createdAt: '2025-01-01T00:00:00Z',
                expiresAt: '2025-12-31T23:59:59Z',
                status: 'PENDING',
              },
              {
                id: 'invite-2',
                createdAt: '2025-01-02T00:00:00Z',
                expiresAt: '2025-12-31T23:59:59Z',
                status: 'USED',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: null,
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
    expect(screen.getByText('Pending')).toBeInTheDocument()
    // Backend returns USED (not ACCEPTED) for consumed invites; it must render the Used label
    expect(screen.getByText('Used')).toBeInTheDocument()
  })

  it('creates invite and shows URL with copy button', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'invite-1', url: 'https://example.com/invite/abc' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    })

    const createButton = screen.getByRole('button', { name: 'Create invite' })
    fireEvent.click(createButton)

    await waitFor(() => {
      expect(screen.getByLabelText(/Invitation link/)).toBeInTheDocument()
    })

    const copyButton = screen.getByRole('button', { name: 'Copy' })
    fireEvent.click(copyButton)

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://example.com/invite/abc')
    })
  })

  it('revokes pending invite', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE' && url.includes('/invite')) {
        return Promise.resolve(new Response(null, { status: 204 }))
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'invite-1',
                createdAt: '2025-01-01T00:00:00Z',
                expiresAt: '2025-12-31T23:59:59Z',
                status: 'PENDING',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Revoke' })).toBeInTheDocument()
    })

    const revokeButton = screen.getByRole('button', { name: 'Revoke' })
    fireEvent.click(revokeButton)

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        expect.stringContaining('/api/admin/users/invite-1/invite'),
        expect.objectContaining({ method: 'DELETE' }),
      )
    })
  })

  it('generates recovery link and shows URL', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/recovery')) {
        return Promise.resolve(
          new Response(JSON.stringify({ url: 'https://example.com/recover/xyz' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: null,
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Generate recovery link' })).toBeInTheDocument()
    })

    const generateButton = screen.getByRole('button', { name: 'Generate recovery link' })
    fireEvent.click(generateButton)

    await waitFor(() => {
      expect(screen.getByLabelText(/Recovery link/)).toBeInTheDocument()
    })
  })

  it('hides recovery action for disabled user', async () => {
    const mockFetch = vi.fn((url: string) => {
      if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: '2025-06-01T00:00:00Z',
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    // Disabled badge is shown, but no recovery action is rendered (backend returns 409 USER_DISABLED)
    expect(screen.getByText('Disabled')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Generate recovery link' })).not.toBeInTheDocument()
    expect(
      mockFetch.mock.calls.filter(([url]) => typeof url === 'string' && url.includes('/recovery')),
    ).toHaveLength(0)
  })

  it('toggles user role', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT' && url.includes('/api/admin/users/user-1')) {
        return Promise.resolve(new Response(null, { status: 204 }))
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: null,
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Toggle role' })).toBeInTheDocument()
    })

    const toggleButton = screen.getByRole('button', { name: 'Toggle role' })
    fireEvent.click(toggleButton)

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/admin/users/user-1',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ role: 'MEMBER' }),
        }),
      )
    })
  })

  it('disables user', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'PUT' && url.includes('/api/admin/users/user-1')) {
        return Promise.resolve(new Response(null, { status: 204 }))
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: null,
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Disable' })).toBeInTheDocument()
    })

    const disableButton = screen.getByRole('button', { name: 'Disable' })
    fireEvent.click(disableButton)

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/admin/users/user-1',
        expect.objectContaining({
          method: 'PUT',
          body: JSON.stringify({ disabled: true }),
        }),
      )
    })
  })

  it('deletes user after confirmation', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE' && url.includes('/api/admin/users/user-1')) {
        return Promise.resolve(new Response(null, { status: 204 }))
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: null,
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete user' })).toBeInTheDocument()
    })

    const deleteButton = screen.getByRole('button', { name: 'Delete user' })
    fireEvent.click(deleteButton)

    // First click only sets pending state; no DELETE call yet
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm delete' })).toBeInTheDocument()
    })
    expect(
      mockFetch.mock.calls.filter(
        ([, init]) => (init as RequestInit | undefined)?.method === 'DELETE',
      ),
    ).toHaveLength(0)

    // Confirm triggers the DELETE call
    const confirmButton = screen.getByRole('button', { name: 'Confirm delete' })
    fireEvent.click(confirmButton)

    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        '/api/admin/users/user-1',
        expect.objectContaining({ method: 'DELETE' }),
      )
    })
  })

  it('canceling delete confirmation does not call DELETE', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'DELETE' && url.includes('/api/admin/users/user-1')) {
        return Promise.resolve(new Response(null, { status: 204 }))
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: null,
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete user' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Delete user' }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Confirm delete' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))

    // Confirmation UI is gone and the Delete button is back
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Confirm delete' })).not.toBeInTheDocument()
    })
    expect(screen.getByRole('button', { name: 'Delete user' })).toBeInTheDocument()

    // No DELETE call was made at any point
    expect(
      mockFetch.mock.calls.filter(
        ([, init]) => (init as RequestInit | undefined)?.method === 'DELETE',
      ),
    ).toHaveLength(0)
  })

  it('shows error when API call fails', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify({ error: { message: 'Failed to create invite' } }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    })

    const createButton = screen.getByRole('button', { name: 'Create invite' })
    fireEvent.click(createButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('calls window.location.assign("/") when Back button is clicked', async () => {
    const mockFetch = vi.fn((url: string) => {
      if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      value: { ...window.location, pathname: '/admin', assign },
      writable: true,
      configurable: true,
    })

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
    })

    const backButton = screen.getByRole('button', { name: 'Back' })
    fireEvent.click(backButton)

    expect(assign).toHaveBeenCalledWith('/')
  })

  it('calls onBack when Back button is clicked and does not assign location', async () => {
    const mockFetch = vi.fn((url: string) => {
      if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    const assign = vi.fn()
    Object.defineProperty(window, 'location', {
      value: { ...window.location, pathname: '/admin', assign },
      writable: true,
      configurable: true,
    })

    const onBack = vi.fn()
    render(<AdminUsers onBack={onBack} />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Back' })).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Back' }))

    expect(onBack).toHaveBeenCalledTimes(1)
    expect(assign).not.toHaveBeenCalled()
  })

  it('renders formatted dates for invites and users', async () => {
    const mockFetch = vi.fn((url: string) => {
      if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'invite-1',
                createdAt: '2025-01-01T00:00:00Z',
                expiresAt: '2025-12-31T23:59:59Z',
                status: 'PENDING',
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      } else {
        return Promise.resolve(
          new Response(
            JSON.stringify([
              {
                id: 'user-1',
                displayName: 'Alice',
                role: 'ADMIN',
                createdAt: '2025-01-01T00:00:00Z',
                disabledAt: null,
                deletedAt: null,
              },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          ),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })

    // Check invite dates (formatDate returns DD.MM.YYYY format)
    const inviteCard = screen.getByText('Pending').closest('li')!
    expect(within(inviteCard).getByText(/Created 01\.01\.2025/)).toBeInTheDocument()
    expect(within(inviteCard).getByText(/Expires 31\.12\.2025/)).toBeInTheDocument()

    // Check user date
    const userCard = screen.getByText('Alice').closest('li')!
    expect(within(userCard).getByText(/Created 01\.01\.2025/)).toBeInTheDocument()
  })

  it('uses navigator.share when available', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'invite-1', url: 'https://example.com/invite/abc' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    const mockShare = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'share', {
      value: mockShare,
      writable: true,
      configurable: true,
    })

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    })

    const createButton = screen.getByRole('button', { name: 'Create invite' })
    fireEvent.click(createButton)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument()
    })

    const shareButton = screen.getByRole('button', { name: 'Share' })
    fireEvent.click(shareButton)

    await waitFor(() => {
      expect(mockShare).toHaveBeenCalledWith({
        title: 'Scanister invite',
        url: 'https://example.com/invite/abc',
      })
    })
  })

  it('falls back to clipboard when navigator.share is not available', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'invite-1', url: 'https://example.com/invite/abc' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    })

    const createButton = screen.getByRole('button', { name: 'Create invite' })
    fireEvent.click(createButton)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument()
    })

    const shareButton = screen.getByRole('button', { name: 'Share' })
    fireEvent.click(shareButton)

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith('https://example.com/invite/abc')
    })
  })

  it('shows error when share fails with non-AbortError', async () => {
    const mockFetch = vi.fn((url: string, init?: RequestInit) => {
      if (init?.method === 'POST' && url.includes('/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify({ id: 'invite-1', url: 'https://example.com/invite/abc' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    const shareError = new Error('Share failed')
    shareError.name = 'NotAllowedError'
    const mockShare = vi.fn().mockRejectedValue(shareError)
    Object.defineProperty(navigator, 'share', {
      value: mockShare,
      writable: true,
      configurable: true,
    })

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Create invite' })).toBeInTheDocument()
    })

    const createButton = screen.getByRole('button', { name: 'Create invite' })
    fireEvent.click(createButton)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Share' })).toBeInTheDocument()
    })

    const shareButton = screen.getByRole('button', { name: 'Share' })
    fireEvent.click(shareButton)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
  })

  it('shows deleted editions button that navigates to /admin/recycle', async () => {
    const router = await import('../app/router')
    vi.spyOn(router, 'navigate').mockImplementation(() => {})

    const mockFetch = vi.fn((url: string) => {
      if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      } else {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Deleted editions' })).toBeInTheDocument()
    })

    const deletedButton = screen.getByRole('button', { name: 'Deleted editions' })
    fireEvent.click(deletedButton)

    expect(router.navigate).toHaveBeenCalledWith('/admin/recycle')
  })

  it('renders the wipe-all-data danger zone without calling the wipe endpoint on mount', async () => {
    const { en } = await import('../i18n/en')
    const mockFetch = vi.fn((url: string) => {
      if (url.includes('/api/admin/users/invites')) {
        return Promise.resolve(
          new Response(JSON.stringify([]), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      return Promise.resolve(
        new Response(JSON.stringify([]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    })

    vi.stubGlobal('fetch', mockFetch)

    render(<AdminUsers />)

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.adminWipe.openButton })).toBeInTheDocument()
    })
    expect(screen.getByRole('heading', { name: en.adminWipe.title })).toBeInTheDocument()
    expect(
      mockFetch.mock.calls.filter(
        ([url]) => typeof url === 'string' && url.includes('/api/admin/wipe'),
      ),
    ).toHaveLength(0)
  })
})
