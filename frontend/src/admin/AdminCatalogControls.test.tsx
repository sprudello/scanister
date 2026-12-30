import { render, screen, waitFor, within, fireEvent } from '@testing-library/react'
import { DeleteEditionControl, DeletedEditionsAdminSection } from './AdminCatalogControls'
import * as catalogApi from '../api/catalog'
import type { DeletedEdition } from '../api/catalog'
import { ApiError } from '../api/client'
import { en } from '../i18n/en'
import { notifyCatalogueMutation } from '../offline/SyncManager'

vi.mock('../api/catalog')
vi.mock('../app/router', () => ({
  navigate: vi.fn(),
}))
vi.mock('../offline/SyncManager', () => ({
  notifyCatalogueMutation: vi.fn(),
}))

const mockDeletedEdition: DeletedEdition = {
  id: 'e1',
  name: '330ml',
  flavourId: 'f1',
  editionType: 'SPECIAL',
  flavourName: 'Original',
  brandId: 'b1',
  brandName: 'Red Bull',
  deleted: true,
  deletedAt: '2026-10-01T12:00:00.000Z',
  deletedBy: 'u1',
  deletedByName: 'Alice',
}

describe('DeleteEditionControl', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the delete button with accessible label including edition name', async () => {
    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={vi.fn()} />)

    const button = await screen.findByRole('button', {
      name: `${en.catalogAdmin.deleteAction}: 330ml`,
    })
    expect(button).toBeInTheDocument()
    expect(button).toHaveTextContent(en.catalogAdmin.deleteAction)
  })

  it('shows confirmation when delete button is clicked', async () => {
    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: /Delete edition/ }))

    expect(screen.getByText(en.catalogAdmin.deleteConfirm)).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: en.catalogAdmin.deleteConfirmButton }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.catalogAdmin.cancel })).toBeInTheDocument()
  })

  it('cancel hides confirmation and does not call deleteEditionAdmin', async () => {
    const onDeleted = vi.fn()
    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={onDeleted} />)

    fireEvent.click(await screen.findByRole('button', { name: /Delete edition/ }))
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.cancel }))

    expect(screen.queryByText(en.catalogAdmin.deleteConfirm)).not.toBeInTheDocument()
    expect(catalogApi.deleteEditionAdmin).not.toHaveBeenCalled()
    expect(onDeleted).not.toHaveBeenCalled()
  })

  it('confirm calls deleteEditionAdmin and onDeleted', async () => {
    const onDeleted = vi.fn()
    vi.mocked(catalogApi.deleteEditionAdmin).mockResolvedValue({
      id: 'e1',
      name: '330ml',
      flavourId: 'f1',
      deleted: true,
      deletedAt: '2026-10-01T12:00:00.000Z',
      deletedBy: 'admin1',
    })

    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={onDeleted} />)

    fireEvent.click(await screen.findByRole('button', { name: /Delete edition/ }))
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.deleteConfirmButton }))

    await waitFor(() => {
      expect(catalogApi.deleteEditionAdmin).toHaveBeenCalledWith('e1')
      expect(onDeleted).toHaveBeenCalled()
    })
    // Successful delete triggers a catalogue sync.
    expect(notifyCatalogueMutation).toHaveBeenCalledTimes(1)
  })

  it('shows deleting state while request is in flight', async () => {
    vi.mocked(catalogApi.deleteEditionAdmin).mockReturnValue(new Promise(() => {}))

    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: /Delete edition/ }))
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.deleteConfirmButton }))

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.catalogAdmin.deleting })).toBeInTheDocument()
    })
  })

  it('shows ApiError message when delete fails', async () => {
    vi.mocked(catalogApi.deleteEditionAdmin).mockRejectedValue(
      new ApiError(409, 'EDITION_MERGED', 'Cannot delete merged edition'),
    )

    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: /Delete edition/ }))
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.deleteConfirmButton }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('Cannot delete merged edition')
    })
    // Failed delete must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('shows generic fallback message for plain Error', async () => {
    vi.mocked(catalogApi.deleteEditionAdmin).mockRejectedValue(new Error('Network failure'))

    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={vi.fn()} />)

    fireEvent.click(await screen.findByRole('button', { name: /Delete edition/ }))
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.deleteConfirmButton }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(en.catalogAdmin.deleteFailed)
    })
    // Failed delete must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('retry after error keeps confirmation open and allows another attempt', async () => {
    vi.mocked(catalogApi.deleteEditionAdmin).mockRejectedValueOnce(new Error('First failure'))
    vi.mocked(catalogApi.deleteEditionAdmin).mockResolvedValue({
      id: 'e1',
      name: '330ml',
      flavourId: 'f1',
      deleted: true,
      deletedAt: '2026-10-01T12:00:00.000Z',
      deletedBy: 'admin1',
    })

    const onDeleted = vi.fn()
    render(<DeleteEditionControl editionId="e1" editionName="330ml" onDeleted={onDeleted} />)

    fireEvent.click(await screen.findByRole('button', { name: /Delete edition/ }))
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.deleteConfirmButton }))

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    // Retry: click confirm again.
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.deleteConfirmButton }))

    await waitFor(() => {
      expect(catalogApi.deleteEditionAdmin).toHaveBeenCalledTimes(2)
      expect(onDeleted).toHaveBeenCalled()
    })
    // Only the successful attempt triggers a catalogue sync.
    expect(notifyCatalogueMutation).toHaveBeenCalledTimes(1)
  })
})

describe('DeletedEditionsAdminSection', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('shows loading state initially then renders list newest first with fields', async () => {
    const editions: DeletedEdition[] = [
      {
        id: 'e2',
        name: '500ml',
        flavourId: 'f1',
        flavourName: 'Original',
        brandId: 'b1',
        brandName: 'Red Bull',
        deleted: true,
        deletedAt: '2026-10-02T12:00:00.000Z',
        deletedBy: 'u1',
        deletedByName: 'Bob',
      },
      {
        id: 'e1',
        name: '330ml',
        flavourId: 'f1',
        flavourName: 'Original',
        brandId: 'b1',
        brandName: 'Red Bull',
        deleted: true,
        deletedAt: '2026-10-01T12:00:00.000Z',
        deletedBy: null,
        deletedByName: null,
      },
    ]

    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue(editions)

    render(<DeletedEditionsAdminSection />)

    // Loading state first.
    expect(screen.getByRole('status')).toHaveTextContent(en.catalogAdmin.recycleLoading)

    // Then list appears.
    await waitFor(() => {
      const container = screen.getByTestId('deleted-editions-admin')
      expect(within(container).getByText('500ml')).toBeInTheDocument()
      expect(within(container).getByText('330ml')).toBeInTheDocument()
    })

    // Check order: 500ml (newer) appears before 330ml.
    const container = screen.getByTestId('deleted-editions-admin')
    const items = within(container).getAllByRole('listitem')
    expect(items[0]).toHaveTextContent('500ml')
    expect(items[1]).toHaveTextContent('330ml')

    // Check fields: brand · flavour, deleted date, deleted by.
    expect(within(container).getAllByText(/Red Bull · Original/)).toHaveLength(2)
    expect(within(container).getAllByText(/Deleted 02\.10\.2026/).length).toBeGreaterThan(0)
    expect(within(container).getByText('by Bob')).toBeInTheDocument()
  })

  it('shows the flavour name and uses it in restore labels for a deleted STANDARD edition', async () => {
    const standardEdition: DeletedEdition = {
      id: 'e9',
      name: 'Standard',
      flavourId: 'f1',
      editionType: 'STANDARD',
      flavourName: 'Original',
      brandId: 'b1',
      brandName: 'Red Bull',
      deleted: true,
      deletedAt: '2026-10-03T12:00:00.000Z',
      deletedBy: 'u1',
      deletedByName: 'Alice',
    }

    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([standardEdition])

    render(<DeletedEditionsAdminSection />)

    // Headline shows the flavour name, never the literal "Standard".
    await waitFor(() => {
      expect(screen.getByText('Original')).toBeInTheDocument()
    })
    expect(screen.queryByText('Standard')).not.toBeInTheDocument()

    const restoreButton = screen.getByRole('button', {
      name: en.catalogAdmin.restoreLabel.replace('{name}', 'Original'),
    })
    fireEvent.click(restoreButton)

    expect(
      screen.getByRole('button', {
        name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', 'Original'),
      }),
    ).toBeInTheDocument()
  })

  it('shows empty state when no deleted editions', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([])

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(en.catalogAdmin.recycleEmpty)).toBeInTheDocument()
    })
  })

  it('shows error state with retry when fetch fails', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockRejectedValue(new Error('Network failure'))

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })
    expect(screen.getByText(en.catalogAdmin.recycleLoadFailed)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })

  it('retry button reloads the list', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockRejectedValueOnce(new Error('First failure'))
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByRole('alert')).toBeInTheDocument()
    })

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => {
      expect(catalogApi.getDeletedEditionsAdmin).toHaveBeenCalledTimes(2)
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })
  })

  it('back button navigates to /admin', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([])
    const router = await import('../app/router')

    render(<DeletedEditionsAdminSection />)

    fireEvent.click(await screen.findByRole('button', { name: en.catalogAdmin.recycleBack }))

    expect(router.navigate).toHaveBeenCalledWith('/admin')
  })

  it('shows restore confirmation when restore button is clicked', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })

    fireEvent.click(
      screen.getByRole('button', { name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml') }),
    )

    expect(screen.getByText(en.catalogAdmin.restoreConfirm)).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', '330ml'),
      }),
    ).toBeInTheDocument()
  })

  it('cancel hides confirmation and does not call restoreEditionAdmin', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })

    fireEvent.click(
      screen.getByRole('button', { name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml') }),
    )
    fireEvent.click(screen.getByRole('button', { name: en.catalogAdmin.cancel }))

    expect(screen.queryByText(en.catalogAdmin.restoreConfirm)).not.toBeInTheDocument()
    expect(catalogApi.restoreEditionAdmin).not.toHaveBeenCalled()
  })

  it('confirm calls restoreEditionAdmin and reloads list', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])
    vi.mocked(catalogApi.restoreEditionAdmin).mockResolvedValue({
      id: 'e1',
      name: '330ml',
      flavourId: 'f1',
      deleted: false,
      deletedAt: null,
      deletedBy: null,
    })

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })

    fireEvent.click(
      screen.getByRole('button', { name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml') }),
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', '330ml'),
      }),
    )

    await waitFor(() => {
      expect(catalogApi.restoreEditionAdmin).toHaveBeenCalledWith('e1')
      // List is reloaded after restore.
      expect(catalogApi.getDeletedEditionsAdmin).toHaveBeenCalledTimes(2)
    })
    // Successful restore triggers a catalogue sync exactly once.
    expect(notifyCatalogueMutation).toHaveBeenCalledTimes(1)
  })

  it('shows restoring state while request is in flight', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])
    vi.mocked(catalogApi.restoreEditionAdmin).mockReturnValue(new Promise(() => {}))

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })

    fireEvent.click(
      screen.getByRole('button', { name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml') }),
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', '330ml'),
      }),
    )

    await waitFor(() => {
      expect(screen.getByRole('button', { name: en.catalogAdmin.restoring })).toBeInTheDocument()
    })
  })

  it('shows ApiError message when restore fails and keeps confirmation open', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])
    vi.mocked(catalogApi.restoreEditionAdmin).mockRejectedValue(
      new ApiError(409, 'DUPLICATE_EDITION', 'An edition with this name already exists'),
    )

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })

    fireEvent.click(
      screen.getByRole('button', { name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml') }),
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', '330ml'),
      }),
    )

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'An edition with this name already exists',
      )
    })
    // Confirmation stays open.
    expect(screen.getByText(en.catalogAdmin.restoreConfirm)).toBeInTheDocument()
    // Failed restore must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('shows generic fallback message for plain Error on restore failure', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])
    vi.mocked(catalogApi.restoreEditionAdmin).mockRejectedValue(new Error('Network failure'))

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })

    fireEvent.click(
      screen.getByRole('button', { name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml') }),
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', '330ml'),
      }),
    )

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(en.catalogAdmin.restoreFailed)
    })
    // Failed restore must not trigger a catalogue sync.
    expect(notifyCatalogueMutation).not.toHaveBeenCalled()
  })

  it('restore button labels include edition name', async () => {
    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue([mockDeletedEdition])

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText(mockDeletedEdition.name)).toBeInTheDocument()
    })

    const restoreButton = screen.getByRole('button', {
      name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml'),
    })
    expect(restoreButton).toHaveTextContent(en.catalogAdmin.restoreAction)

    fireEvent.click(restoreButton)

    const confirmButton = screen.getByRole('button', {
      name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', '330ml'),
    })
    expect(confirmButton).toBeInTheDocument()
  })

  it('disables other restore buttons while a restore is in flight', async () => {
    const editions: DeletedEdition[] = [
      mockDeletedEdition,
      {
        id: 'e2',
        name: '500ml',
        flavourId: 'f1',
        flavourName: 'Original',
        brandId: 'b1',
        brandName: 'Red Bull',
        deleted: true,
        deletedAt: '2026-10-02T12:00:00.000Z',
        deletedBy: null,
        deletedByName: null,
      },
    ]

    vi.mocked(catalogApi.getDeletedEditionsAdmin).mockResolvedValue(editions)
    vi.mocked(catalogApi.restoreEditionAdmin).mockReturnValue(new Promise(() => {}))

    render(<DeletedEditionsAdminSection />)

    await waitFor(() => {
      expect(screen.getByText('330ml')).toBeInTheDocument()
      expect(screen.getByText('500ml')).toBeInTheDocument()
    })

    // Start restore on first edition.
    fireEvent.click(
      screen.getByRole('button', { name: en.catalogAdmin.restoreLabel.replace('{name}', '330ml') }),
    )
    fireEvent.click(
      screen.getByRole('button', {
        name: en.catalogAdmin.restoreConfirmLabel.replace('{name}', '330ml'),
      }),
    )

    // The other restore button should be disabled.
    await waitFor(() => {
      const otherRestore = screen.getByRole('button', {
        name: en.catalogAdmin.restoreLabel.replace('{name}', '500ml'),
      })
      expect(otherRestore).toBeDisabled()
    })
  })
})
