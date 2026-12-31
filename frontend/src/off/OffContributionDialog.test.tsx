import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import OffContributionDialog from './OffContributionDialog'
import * as offApi from '../api/offContribution'
import { en } from '../i18n/en'

vi.mock('../api/offContribution')

const mockedGet = vi.mocked(offApi.getOffContribution)
const mockedPost = vi.mocked(offApi.contributeToOff)

describe('OffContributionDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockedGet.mockResolvedValue({ enabled: true, eligible: true, reason: 'ok' })
    mockedPost.mockResolvedValue({ status: 'sent' })
  })

  it('fetches eligibility on open and sends only after confirm', async () => {
    render(<OffContributionDialog editionId="ed1" photos={[{ id: 'p1' }]} onClose={vi.fn()} />)
    await waitFor(() => expect(mockedGet).toHaveBeenCalledWith('ed1'))
    const confirm = await screen.findByRole('button', {
      name: en.offContribution.confirmButton,
    })
    expect(confirm).toBeDisabled()
    fireEvent.change(screen.getByLabelText(en.offContribution.sizeLabel), {
      target: { value: '330ml' },
    })
    expect(confirm).not.toBeDisabled()
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith('ed1', { size: '330ml', includePhoto: false }),
    )
    expect(await screen.findByText(en.offContribution.sentMessage)).toBeInTheDocument()
  })

  it('requires photo selection and consent when including a photo', async () => {
    render(<OffContributionDialog editionId="ed1" photos={[{ id: 'p1' }]} onClose={vi.fn()} />)
    const confirm = await screen.findByRole('button', {
      name: en.offContribution.confirmButton,
    })
    fireEvent.change(screen.getByLabelText(en.offContribution.sizeLabel), {
      target: { value: '330ml' },
    })
    fireEvent.click(screen.getByLabelText(en.offContribution.includePhotoLabel))
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByLabelText(en.offContribution.photoConsentLabel))
    expect(confirm).toBeDisabled()
    fireEvent.click(screen.getByRole('radio'))
    expect(confirm).not.toBeDisabled()
    fireEvent.click(confirm)
    await waitFor(() =>
      expect(mockedPost).toHaveBeenCalledWith('ed1', {
        size: '330ml',
        includePhoto: true,
        photoId: 'p1',
        photoConsent: true,
      }),
    )
  })

  it('hides the form when disabled', async () => {
    mockedGet.mockResolvedValue({ enabled: false, eligible: false, reason: 'disabled' })
    render(<OffContributionDialog editionId="ed1" onClose={vi.fn()} />)
    expect(await screen.findByText(en.offContribution.disabledMessage)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: en.offContribution.confirmButton }),
    ).not.toBeInTheDocument()
  })

  it('shows already-exists without a confirm button', async () => {
    mockedGet.mockResolvedValue({ enabled: true, eligible: false, reason: 'already-exists' })
    render(<OffContributionDialog editionId="ed1" onClose={vi.fn()} />)
    expect(await screen.findByText(en.offContribution.alreadyExistsMessage)).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: en.offContribution.confirmButton }),
    ).not.toBeInTheDocument()
  })

  it('labels photos by index, never by raw photo id', async () => {
    render(
      <OffContributionDialog
        editionId="ed1"
        photos={[{ id: 'photo-uuid-1234' }, { id: 'photo-uuid-5678' }]}
        onClose={vi.fn()}
      />,
    )
    await screen.findByRole('button', { name: en.offContribution.confirmButton })
    fireEvent.click(screen.getByLabelText(en.offContribution.includePhotoLabel))
    expect(
      screen.getByText(en.offContribution.photoOptionLabel.replace('{index}', '1')),
    ).toBeInTheDocument()
    expect(
      screen.getByText(en.offContribution.photoOptionLabel.replace('{index}', '2')),
    ).toBeInTheDocument()
    expect(screen.queryByText('photo-uuid-1234')).not.toBeInTheDocument()
    expect(screen.queryByText('photo-uuid-5678')).not.toBeInTheDocument()
  })

  it('retries the eligibility check after a check failure', async () => {
    mockedGet.mockRejectedValueOnce(new Error('offline')).mockResolvedValue({
      enabled: true,
      eligible: true,
      reason: 'ok',
    })
    render(<OffContributionDialog editionId="ed1" onClose={vi.fn()} />)
    expect(await screen.findByText(en.offContribution.checkFailed)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: en.offContribution.retryButton }))
    expect(
      await screen.findByRole('button', { name: en.offContribution.confirmButton }),
    ).toBeInTheDocument()
    expect(mockedGet).toHaveBeenCalledTimes(2)
  })

  it('shows the distinct photo-failure message when the server reports it', async () => {
    mockedPost.mockResolvedValue({
      status: 'failed',
      message: 'Product added, photo could not be sent.',
    })
    render(<OffContributionDialog editionId="ed1" onClose={vi.fn()} />)
    const confirm = await screen.findByRole('button', {
      name: en.offContribution.confirmButton,
    })
    fireEvent.change(screen.getByLabelText(en.offContribution.sizeLabel), {
      target: { value: '330ml' },
    })
    fireEvent.click(confirm)
    expect(await screen.findByText(en.offContribution.photoFailedMessage)).toBeInTheDocument()
    expect(screen.queryByText(en.offContribution.failedMessage)).not.toBeInTheDocument()
  })

  it('offers retry after a failure', async () => {
    mockedPost.mockResolvedValue({ status: 'failed' })
    render(<OffContributionDialog editionId="ed1" onClose={vi.fn()} />)
    const confirm = await screen.findByRole('button', {
      name: en.offContribution.confirmButton,
    })
    fireEvent.change(screen.getByLabelText(en.offContribution.sizeLabel), {
      target: { value: '330ml' },
    })
    fireEvent.click(confirm)
    expect(await screen.findByText(en.offContribution.failedMessage)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.offContribution.retryButton })).toBeInTheDocument()
  })
})
