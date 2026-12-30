import { render, screen, fireEvent } from '@testing-library/react'
import About from './About'
import * as routerModule from './router'
import { en } from '../i18n/en'

vi.mock('./router', () => ({
  navigate: vi.fn(),
  usePath: vi.fn(() => '/about'),
}))

describe('About', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the attribution heading and license notes', () => {
    render(<About />)

    expect(screen.getByRole('heading', { name: en.about.title })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: en.about.offHeading })).toBeInTheDocument()
    expect(screen.getByText(en.about.offDataNote)).toBeInTheDocument()
    expect(screen.getByText(en.about.offPhotosNote)).toBeInTheDocument()
    expect(screen.getByText(en.about.scanisterLicenseNote)).toBeInTheDocument()
  })

  it('links to the Open Food Facts website in a new tab with noopener', () => {
    render(<About />)

    const link = screen.getByRole('link', { name: en.about.offLinkLabel })
    expect(link).toHaveAttribute('href', 'https://world.openfoodfacts.org')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('links to the ODbL 1.0 license in a new tab with noopener', () => {
    render(<About />)

    const link = screen.getByRole('link', { name: en.about.odblLicenseLinkLabel })
    expect(link).toHaveAttribute('href', 'https://opendatacommons.org/licenses/odbl/1-0/')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('links to the CC BY-SA 4.0 license in a new tab with noopener', () => {
    render(<About />)

    const link = screen.getByRole('link', { name: en.about.ccBySaLicenseLinkLabel })
    expect(link).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'noopener noreferrer')
  })

  it('calls onBack when the Back button is clicked and it is provided', () => {
    const onBack = vi.fn()
    render(<About onBack={onBack} />)

    fireEvent.click(screen.getByRole('button', { name: en.about.back }))

    expect(onBack).toHaveBeenCalled()
    expect(routerModule.navigate).not.toHaveBeenCalled()
  })

  it('navigates to / when Back is clicked without onBack', () => {
    render(<About />)

    fireEvent.click(screen.getByRole('button', { name: en.about.back }))

    expect(routerModule.navigate).toHaveBeenCalledWith('/')
  })
})
