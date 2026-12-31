import SettingsRow from '../components/ui/SettingsRow'
import { navigate } from '../app/router'
import { en } from '../i18n/en'
import type { Theme } from '../theme/theme'

type Props = {
  isAdmin: boolean
  theme: Theme
  onToggleTheme: () => void
  installPromptAvailable: boolean
  onPromptInstall: () => void
  onLogout: () => void
}

export default function SettingsScreen({
  isAdmin,
  theme,
  onToggleTheme,
  installPromptAvailable,
  onPromptInstall,
  onLogout,
}: Props) {
  return (
    <div className="flex flex-col gap-5">
      <h1 className="m-0 text-2xl font-bold text-accent-text">{en.settings.title}</h1>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-bold uppercase tracking-wide text-text-muted">
          {en.settings.sectionAccount}
        </h2>
        <div className="flex flex-col divide-y divide-text/10 rounded-lg bg-card">
          <SettingsRow
            label={en.passkeys.title}
            chevron
            onClick={() => navigate('/settings/passkeys')}
          />
          <SettingsRow
            label={en.me.notifications}
            chevron
            onClick={() => navigate('/settings/notifications')}
          />
          <SettingsRow
            label={en.inviteCreate.title}
            chevron
            onClick={() => navigate('/settings/invite')}
          />
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-bold uppercase tracking-wide text-text-muted">
          {en.settings.sectionApp}
        </h2>
        <div className="flex flex-col divide-y divide-text/10 rounded-lg bg-card">
          <SettingsRow
            label={en.settings.appearance}
            value={theme === 'dark' ? en.theme.dark : en.theme.light}
            onClick={onToggleTheme}
          />
          <SettingsRow label={en.sync.title} chevron onClick={() => navigate('/settings/sync')} />
          <SettingsRow
            label={en.me.installGuide}
            chevron
            onClick={() => navigate('/install-guide')}
          />
          {installPromptAvailable && (
            <SettingsRow label={en.me.installApp} onClick={onPromptInstall} />
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="m-0 text-xs font-bold uppercase tracking-wide text-text-muted">
          {en.settings.sectionHelp}
        </h2>
        <div className="flex flex-col divide-y divide-text/10 rounded-lg bg-card">
          <SettingsRow
            label={en.me.deviceCheck}
            chevron
            onClick={() => navigate('/device-check')}
          />
          <SettingsRow label={en.me.about} chevron onClick={() => navigate('/about')} />
        </div>
      </section>

      {isAdmin && (
        <section className="flex flex-col gap-2">
          <h2 className="m-0 text-xs font-bold uppercase tracking-wide text-text-muted">
            {en.settings.sectionAdministration}
          </h2>
          <div className="flex flex-col divide-y divide-text/10 rounded-lg bg-card">
            <SettingsRow label={en.me.admin} chevron onClick={() => navigate('/admin')} />
          </div>
        </section>
      )}

      <div className="rounded-lg bg-card">
        <SettingsRow label={en.logout} onClick={onLogout} testId="settings-logout" />
      </div>

      <div className="border-t border-text/15 pt-4">
        <div className="rounded-lg bg-card">
          <SettingsRow
            label={en.me.deleteAccount}
            danger
            chevron
            onClick={() => navigate('/account/delete')}
            testId="settings-delete-account"
          />
        </div>
      </div>
    </div>
  )
}
