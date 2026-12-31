import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import AdminWipeData from './AdminWipeData'
import * as adminApi from '../api/admin'
import { ApiError } from '../api/client'
import { NetworkError } from '../lib/errors'
import { en } from '../i18n/en'
import { getCatalogueStore } from '../offline/CatalogueStore'
import { clearPendingScans } from '../offline/PendingScans'
import { dispatchOutboxChanged } from '../offline/Outbox'

vi.mock('../api/admin', () => ({
  WIPE_CONFIRMATION_PHRASE: 'WIPE ALL DATA',
  wipeAllData: vi.fn(),
}))

vi.mock('../offline/CatalogueStore', () => ({
  getCatalogueStore: vi.fn(),
}))

vi.mock('../offline/PendingScans', () => ({
  clearPendingScans: vi.fn(),
}))

vi.mock('../offline/Outbox', () => ({
  dispatchOutboxChanged: vi.fn(),
}))

const clearAllMock = vi.fn()

function openPanel() {
  fireEvent.click(screen.getByRole('button', { name: en.adminWipe.openButton }))
}

function typePhrase(value: string) {
  fireEvent.change(screen.getByLabelText(en.adminWipe.phraseLabel), { target: { value } })
}

describe('AdminWipeData', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    clearAllMock.mockResolvedValue(undefined)
    vi.mocked(getCatalogueStore).mockResolvedValue({ clearAll: clearAllMock } as never)
    vi.mocked(clearPendingScans).mockResolvedValue(undefined)
    vi.mocked(dispatchOutboxChanged).mockImplementation(() => {})
    vi.mocked(adminApi.wipeAllData).mockResolvedValue({ ok: true })
  })

  it('shows the danger zone button and hides the panel initially', () => {
    render(<AdminWipeData />)

    expect(screen.getByRole('heading', { name: en.adminWipe.title })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.adminWipe.openButton })).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(en.adminWipe.phraseLabel)).not.toBeInTheDocument()
    expect(adminApi.wipeAllData).not.toHaveBeenCalled()
  })

  it('opens a panel listing what is wiped and kept, with the exact phrase', () => {
    render(<AdminWipeData />)
    openPanel()

    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: en.adminWipe.panelTitle })).toBeInTheDocument()
    expect(screen.getByText(en.adminWipe.warning)).toBeInTheDocument()
    expect(screen.getByText(en.adminWipe.irreversibleNote)).toBeInTheDocument()
    expect(screen.getByText(en.adminWipe.wipedTitle)).toBeInTheDocument()
    expect(screen.getByText(en.adminWipe.keptTitle)).toBeInTheDocument()
    for (const item of en.adminWipe.wipedItems) {
      expect(screen.getByText(item)).toBeInTheDocument()
    }
    for (const item of en.adminWipe.keptItems) {
      expect(screen.getByText(item)).toBeInTheDocument()
    }
    expect(screen.getByText(adminApi.WIPE_CONFIRMATION_PHRASE)).toBeInTheDocument()
    const input = screen.getByLabelText(en.adminWipe.phraseLabel)
    expect(input).toHaveAttribute('id', 'admin-wipe-phrase')
    expect(input).toHaveAttribute('autocomplete', 'off')
    expect(screen.getByRole('button', { name: en.adminWipe.confirmButton })).toBeDisabled()
  })

  it('keeps confirm disabled for wrong case, extra whitespace and empty input', () => {
    render(<AdminWipeData />)
    openPanel()
    const confirm = screen.getByRole('button', { name: en.adminWipe.confirmButton })

    expect(confirm).toBeDisabled()
    typePhrase('wipe all data')
    expect(confirm).toBeDisabled()
    typePhrase('WIPE ALL DATA ')
    expect(confirm).toBeDisabled()
    typePhrase(' WIPE ALL DATA')
    expect(confirm).toBeDisabled()
    typePhrase('WIPE ALL DATA')
    expect(confirm).toBeEnabled()
  })

  it('wipes with the exact phrase, clears local data, resyncs and shows success', async () => {
    render(<AdminWipeData />)
    openPanel()
    typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))

    expect(await screen.findByRole('status')).toHaveTextContent(en.adminWipe.success)
    expect(adminApi.wipeAllData).toHaveBeenCalledTimes(1)
    expect(adminApi.wipeAllData).toHaveBeenCalledWith('WIPE ALL DATA')
    expect(clearAllMock).toHaveBeenCalledTimes(1)
    expect(clearPendingScans).toHaveBeenCalledTimes(1)
    expect(dispatchOutboxChanged).toHaveBeenCalledTimes(1)
    // Panel closes and the input is reset.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.adminWipe.openButton })).toBeInTheDocument()
  })

  it('shows wiping state, disables controls and guards double submit while pending', async () => {
    let resolveWipe: (value: { ok: boolean }) => void = () => {}
    vi.mocked(adminApi.wipeAllData).mockImplementation(
      () =>
        new Promise<{ ok: boolean }>((resolve) => {
          resolveWipe = resolve
        }),
    )
    render(<AdminWipeData />)
    openPanel()
    typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))

    const wipingButton = await screen.findByRole('button', { name: en.adminWipe.wiping })
    expect(wipingButton).toBeDisabled()
    expect(wipingButton).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByLabelText(en.adminWipe.phraseLabel)).toBeDisabled()
    expect(screen.getByRole('button', { name: en.adminWipe.cancel })).toBeDisabled()

    // A second click on the disabled confirm must not submit again.
    fireEvent.click(wipingButton)
    expect(adminApi.wipeAllData).toHaveBeenCalledTimes(1)

    resolveWipe({ ok: true })
    expect(await screen.findByRole('status')).toHaveTextContent(en.adminWipe.success)
    expect(adminApi.wipeAllData).toHaveBeenCalledTimes(1)
  })

  it('shows the server error, keeps the panel open and does not clear local data', async () => {
    vi.mocked(adminApi.wipeAllData).mockRejectedValue(
      new ApiError(400, 'CONFIRMATION_MISMATCH', 'Confirmation phrase does not match'),
    )
    render(<AdminWipeData />)
    openPanel()
    typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Confirmation phrase does not match')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByLabelText(en.adminWipe.phraseLabel)).toHaveValue('WIPE ALL DATA')
    expect(screen.getByRole('button', { name: en.adminWipe.confirmButton })).toBeEnabled()
    expect(clearAllMock).not.toHaveBeenCalled()
    expect(clearPendingScans).not.toHaveBeenCalled()
    expect(dispatchOutboxChanged).not.toHaveBeenCalled()
  })

  it('shows the network error fallback on a network failure', async () => {
    vi.mocked(adminApi.wipeAllData).mockRejectedValue(new NetworkError())
    render(<AdminWipeData />)
    openPanel()
    typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))

    expect(await screen.findByRole('alert')).toHaveTextContent(en.common.networkError)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(clearAllMock).not.toHaveBeenCalled()
    expect(dispatchOutboxChanged).not.toHaveBeenCalled()
  })

  it('shows the generic error for unexpected failures', async () => {
    vi.mocked(adminApi.wipeAllData).mockRejectedValue(new Error('boom'))
    render(<AdminWipeData />)
    openPanel()
    typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))

    expect(await screen.findByRole('alert')).toHaveTextContent(en.adminWipe.errorGeneric)
    expect(clearPendingScans).not.toHaveBeenCalled()
    expect(dispatchOutboxChanged).not.toHaveBeenCalled()
  })

  it('still shows success when local clearing fails', async () => {
    vi.mocked(getCatalogueStore).mockRejectedValue(new Error('store unavailable'))
    vi.mocked(clearPendingScans).mockRejectedValue(new Error('pending scans unavailable'))
    render(<AdminWipeData />)
    openPanel()
    typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))

    expect(await screen.findByRole('status')).toHaveTextContent(en.adminWipe.success)
    expect(dispatchOutboxChanged).toHaveBeenCalledTimes(1)
  })

  it('cancel closes the panel and resets the input', () => {
    render(<AdminWipeData />)
    openPanel()
    typePhrase('partial')
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.cancel }))

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    openPanel()
    expect(screen.getByLabelText(en.adminWipe.phraseLabel)).toHaveValue('')
    expect(adminApi.wipeAllData).not.toHaveBeenCalled()
  })

  it('never uses window.confirm', async () => {
    const confirmSpy = vi.fn()
    vi.stubGlobal('confirm', confirmSpy)
    try {
      render(<AdminWipeData />)
      openPanel()
      typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
      fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))
      await screen.findByRole('status')
      expect(confirmSpy).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('allows retry after an error', async () => {
    vi.mocked(adminApi.wipeAllData)
      .mockRejectedValueOnce(new ApiError(409, 'ERROR', 'Wipe failed'))
      .mockResolvedValueOnce({ ok: true })
    render(<AdminWipeData />)
    openPanel()
    typePhrase(adminApi.WIPE_CONFIRMATION_PHRASE)
    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))
    expect(await screen.findByRole('alert')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: en.adminWipe.confirmButton }))
    expect(await screen.findByRole('status')).toHaveTextContent(en.adminWipe.success)
    expect(adminApi.wipeAllData).toHaveBeenCalledTimes(2)
    await waitFor(() => expect(clearAllMock).toHaveBeenCalledTimes(1))
  })
})
