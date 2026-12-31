import { render, screen, waitFor, fireEvent } from '@testing-library/react'
import WrappedBanner from './WrappedBanner'
import * as wrappedApi from '../api/wrapped'
import { en } from '../i18n/en'

vi.mock('../api/wrapped')

describe('WrappedBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.localStorage.clear()
    vi.useFakeTimers({ shouldAdvanceTime: true })
    vi.setSystemTime(new Date(2026, 0, 15))
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows in January when the previous year is available and unseen', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025, 2024])
    const onOpen = vi.fn()
    render(<WrappedBanner onOpen={onOpen} />)

    expect(await screen.findByTestId('wrapped-banner')).toBeInTheDocument()
    expect(screen.getByText(en.wrapped.bannerText.replace('{year}', '2025'))).toBeInTheDocument()
  })

  it('does not fetch or show outside January', async () => {
    vi.setSystemTime(new Date(2026, 5, 15))
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    render(<WrappedBanner onOpen={vi.fn()} />)

    await waitFor(() => {
      expect(wrappedApi.getWrappedYears).not.toHaveBeenCalled()
    })
    expect(screen.queryByTestId('wrapped-banner')).not.toBeInTheDocument()
  })

  it('hides when the previous year is not available', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2024])
    render(<WrappedBanner onOpen={vi.fn()} />)

    await waitFor(() => {
      expect(wrappedApi.getWrappedYears).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByTestId('wrapped-banner')).not.toBeInTheDocument()
  })

  it('hides when the year was already seen', async () => {
    window.localStorage.setItem('scanister.wrapped.seen.2025', '1')
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    render(<WrappedBanner onOpen={vi.fn()} />)

    await waitFor(() => {
      expect(wrappedApi.getWrappedYears).not.toHaveBeenCalled()
    })
    expect(screen.queryByTestId('wrapped-banner')).not.toBeInTheDocument()
  })

  it('hides silently when the years fetch fails', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockRejectedValue(new Error('offline'))
    render(<WrappedBanner onOpen={vi.fn()} />)

    await waitFor(() => {
      expect(wrappedApi.getWrappedYears).toHaveBeenCalledTimes(1)
    })
    expect(screen.queryByTestId('wrapped-banner')).not.toBeInTheDocument()
  })

  it('marks seen and calls onOpen when tapped', async () => {
    vi.mocked(wrappedApi.getWrappedYears).mockResolvedValue([2025])
    const onOpen = vi.fn()
    render(<WrappedBanner onOpen={onOpen} />)

    fireEvent.click(await screen.findByRole('button', { name: en.wrapped.bannerButton }))

    expect(window.localStorage.getItem('scanister.wrapped.seen.2025')).toBe('1')
    expect(onOpen).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('wrapped-banner')).not.toBeInTheDocument()
  })
})
