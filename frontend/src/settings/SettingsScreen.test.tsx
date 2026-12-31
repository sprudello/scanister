import { render, screen, fireEvent } from '@testing-library/react'
import SettingsScreen from './SettingsScreen'
import * as router from '../app/router'
import { en } from '../i18n/en'
import type { Theme } from '../theme/theme'

vi.mock('../app/router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../app/router')>()
  return {
    ...actual,
    navigate: vi.fn(),
  }
})

type DefaultProps = {
  isAdmin: boolean
  theme: Theme
  onToggleTheme: () => void
  installPromptAvailable: boolean
  onPromptInstall: () => void
  onLogout: () => void
}

function defaultProps(overrides: Partial<DefaultProps> = {}): DefaultProps {
  return {
    isAdmin: true,
    theme: 'dark',
    onToggleTheme: vi.fn(),
    installPromptAvailable: false,
    onPromptInstall: vi.fn(),
    onLogout: vi.fn(),
    ...overrides,
  }
}

describe('SettingsScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('renders the title and all four group headings for an admin', () => {
    render(<SettingsScreen {...defaultProps({ isAdmin: true })} />)

    expect(screen.getByRole('heading', { level: 1, name: en.settings.title })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: en.settings.sectionAccount })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: en.settings.sectionApp })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: en.settings.sectionHelp })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: en.settings.sectionAdministration }),
    ).toBeInTheDocument()
  })

  it('hides Administration for a member but keeps all other rows', () => {
    render(<SettingsScreen {...defaultProps({ isAdmin: false })} />)

    expect(
      screen.queryByRole('heading', { name: en.settings.sectionAdministration }),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: en.me.admin })).not.toBeInTheDocument()

    expect(screen.getByRole('button', { name: en.passkeys.title })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.notifications })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.inviteCreate.title })).toBeInTheDocument()
    expect(
      screen.getByRole('button', {
        name: new RegExp(`${en.settings.appearance}\\s+${en.theme.dark}`),
      }),
    ).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.sync.title })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.installGuide })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.deviceCheck })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: en.me.about })).toBeInTheDocument()
    expect(screen.getByTestId('settings-logout')).toBeInTheDocument()
    expect(screen.getByTestId('settings-delete-account')).toBeInTheDocument()
  })

  it('navigates to the exact path for every navigation row', () => {
    render(<SettingsScreen {...defaultProps({ isAdmin: true })} />)

    const cases: Array<[string, string]> = [
      [en.passkeys.title, '/settings/passkeys'],
      [en.me.notifications, '/settings/notifications'],
      [en.inviteCreate.title, '/settings/invite'],
      [en.sync.title, '/settings/sync'],
      [en.me.installGuide, '/install-guide'],
      [en.me.deviceCheck, '/device-check'],
      [en.me.about, '/about'],
      [en.me.admin, '/admin'],
      [en.me.deleteAccount, '/account/delete'],
    ]

    for (const [label, path] of cases) {
      vi.mocked(router.navigate).mockClear()
      fireEvent.click(screen.getByRole('button', { name: label }))
      expect(router.navigate).toHaveBeenCalledTimes(1)
      expect(router.navigate).toHaveBeenCalledWith(path)
    }
  })

  it('shows the current theme value in the Appearance row and toggles on click', () => {
    const onToggleTheme = vi.fn()
    const { rerender } = render(
      <SettingsScreen {...defaultProps({ theme: 'dark', onToggleTheme })} />,
    )

    const darkRow = screen.getByRole('button', {
      name: new RegExp(`${en.settings.appearance}\\s+${en.theme.dark}`),
    })
    expect(darkRow).toBeInTheDocument()
    fireEvent.click(darkRow)
    expect(onToggleTheme).toHaveBeenCalledTimes(1)

    rerender(<SettingsScreen {...defaultProps({ theme: 'light', onToggleTheme })} />)

    expect(
      screen.getByRole('button', {
        name: new RegExp(`${en.settings.appearance}\\s+${en.theme.light}`),
      }),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole('button', {
        name: new RegExp(`${en.settings.appearance}\\s+${en.theme.dark}`),
      }),
    ).not.toBeInTheDocument()
  })

  it('hides the Install app row when no install prompt is available', () => {
    render(<SettingsScreen {...defaultProps({ installPromptAvailable: false })} />)

    expect(screen.queryByRole('button', { name: en.me.installApp })).not.toBeInTheDocument()
  })

  it('shows the Install app row and prompts on click when available', () => {
    const onPromptInstall = vi.fn()
    render(<SettingsScreen {...defaultProps({ installPromptAvailable: true, onPromptInstall })} />)

    fireEvent.click(screen.getByRole('button', { name: en.me.installApp }))
    expect(onPromptInstall).toHaveBeenCalledTimes(1)
  })

  it('calls onLogout from the Log out row', () => {
    const onLogout = vi.fn()
    render(<SettingsScreen {...defaultProps({ onLogout })} />)

    fireEvent.click(screen.getByTestId('settings-logout'))
    expect(onLogout).toHaveBeenCalledTimes(1)
  })

  it('renders Delete account as a danger row separated from Log out', () => {
    render(<SettingsScreen {...defaultProps()} />)

    const logoutRow = screen.getByTestId('settings-logout')
    const deleteRow = screen.getByTestId('settings-delete-account')

    expect(logoutRow).toBeInTheDocument()
    expect(deleteRow).toBeInTheDocument()
    expect(deleteRow.querySelector('.text-danger')).not.toBeNull()
    expect(deleteRow.closest('.border-t')).not.toBeNull()
    expect(logoutRow.closest('.border-t')).toBeNull()
  })
})
