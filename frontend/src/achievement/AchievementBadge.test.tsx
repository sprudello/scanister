import { render, screen } from '@testing-library/react'
import AchievementBadge from './AchievementBadge'
import type { Achievement } from '../api/achievements'
import { en } from '../i18n/en'
import { formatDate } from '../lib/formatDate'

function makeAchievement(overrides: Partial<Achievement> = {}): Achievement {
  return {
    code: 'FIRST_FIND',
    name: 'First Find',
    description: 'Find your first can.',
    icon: 'can',
    tier: 'BRONZE',
    secret: false,
    ruleType: 'FIRST_FIND',
    sortOrder: 1,
    earned: true,
    earnedAt: '2026-01-02T10:00:00Z',
    locked: false,
    progress: null,
    ...overrides,
  }
}

describe('AchievementBadge', () => {
  it('renders an earned non-secret badge with tier label, name, description and earned date', () => {
    render(<AchievementBadge achievement={makeAchievement()} />)

    const badge = screen.getByTestId('achievement-badge')
    expect(badge).toHaveAttribute('data-tier', 'BRONZE')
    expect(badge).toHaveAttribute('data-earned', 'true')
    expect(badge).toHaveAttribute('data-locked', 'false')
    const tierLabelEl = screen.getByText(en.achievements.tierBronze)
    expect(tierLabelEl).toBeInTheDocument()
    expect(tierLabelEl.className).toContain('text-bronze')
    expect(screen.getByText('First Find')).toBeInTheDocument()
    expect(screen.getByText('Find your first can.')).toBeInTheDocument()
    expect(screen.getByText(en.achievements.earnedLabel)).toBeInTheDocument()
    expect(
      screen.getByText(
        en.achievements.earnedOn.replace('{date}', formatDate('2026-01-02T10:00:00Z')),
      ),
    ).toBeInTheDocument()
    expect(badge.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })

  it.each([
    ['SILVER', en.achievements.tierSilver, 'text-silver'],
    ['GOLD', en.achievements.tierGold, 'text-gold'],
  ] as const)('shows %s tier label with tier color class', (tier, label, className) => {
    render(<AchievementBadge achievement={makeAchievement({ tier })} />)
    const labelEl = screen.getByText(label)
    expect(labelEl).toBeInTheDocument()
    expect(labelEl.className).toContain(className)
    expect(screen.getByTestId('achievement-badge')).toHaveAttribute('data-tier', tier)
  })

  it('renders a long name without error', () => {
    const longName = 'A very long achievement name that keeps going and going '.repeat(4).trim()
    render(<AchievementBadge achievement={makeAchievement({ name: longName })} />)
    const nameEl = screen.getByText(longName)
    expect(nameEl).toBeInTheDocument()
    expect(nameEl.className).toContain('break-words')
    expect(nameEl.parentElement?.className).toContain('min-w-0')
  })

  it('shows description and progress for a locked non-secret achievement, no earned date', () => {
    render(
      <AchievementBadge
        achievement={makeAchievement({
          earned: false,
          earnedAt: null,
          progress: { current: 3, target: 10 },
        })}
      />,
    )
    expect(screen.getByText('Find your first can.')).toBeInTheDocument()
    expect(
      screen.getByText(
        en.achievements.progressLabel.replace('{current}', '3').replace('{target}', '10'),
      ),
    ).toBeInTheDocument()
    expect(
      screen.queryByText(
        new RegExp(`^${en.achievements.earnedOn.replace('{date}', '\\d{2}\\.\\d{2}\\.\\d{4}')}$`),
      ),
    ).not.toBeInTheDocument()
    expect(screen.getByTestId('achievement-badge')).toHaveAttribute('data-earned', 'false')
  })

  it('hides the progress line when progress is null', () => {
    render(
      <AchievementBadge
        achievement={makeAchievement({ earned: false, earnedAt: null, progress: null })}
      />,
    )
    expect(
      screen.queryByText(
        new RegExp(
          `^${en.achievements.progressLabel.replace('{current}', '\\d+').replace('{target}', '\\d+')}$`,
        ),
      ),
    ).not.toBeInTheDocument()
  })

  it('renders a locked secret placeholder without leaking hidden fields', () => {
    // Defensive fixture: hidden fields are populated even though locked,
    // so the component boundary itself must gate them.
    render(
      <AchievementBadge
        achievement={{
          code: 'SECRET_CODE',
          name: 'Secret Name',
          description: 'Secret description',
          icon: 'star',
          tier: 'GOLD',
          secret: true,
          ruleType: 'SECRET_RULE',
          sortOrder: 7,
          earned: false,
          earnedAt: null,
          locked: true,
          progress: null,
        }}
      />,
    )
    const badge = screen.getByTestId('achievement-badge')
    expect(badge).toHaveAttribute('data-earned', 'false')
    expect(badge).toHaveAttribute('data-locked', 'true')
    expect(badge).toHaveAttribute('data-tier', '')
    expect(screen.getByText(en.achievements.lockedSecretName)).toBeInTheDocument()
    expect(screen.getByText(en.achievements.lockedSecretDescription)).toBeInTheDocument()
    expect(screen.getByText(en.achievements.secretLabel)).toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierGold)).not.toBeInTheDocument()
    expect(screen.getAllByText(en.achievements.lockedLabel)).toHaveLength(1)
    expect(
      screen.queryByText(
        new RegExp(
          `^${en.achievements.progressLabel.replace('{current}', '\\d+').replace('{target}', '\\d+')}$`,
        ),
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(
        new RegExp(`^${en.achievements.earnedOn.replace('{date}', '\\d{2}\\.\\d{2}\\.\\d{4}')}$`),
      ),
    ).not.toBeInTheDocument()
    const hiddenValues = [
      'SECRET_CODE',
      'Secret Name',
      'Secret description',
      'star',
      'GOLD',
      'SECRET_RULE',
    ]
    for (const hidden of hiddenValues) {
      expect(badge.textContent).not.toContain(hidden)
      expect(badge.innerHTML).not.toContain(hidden)
    }
    const allElements = [badge, ...Array.from(badge.querySelectorAll('*'))]
    for (const element of allElements) {
      for (const attr of Array.from(element.attributes)) {
        for (const hidden of [...hiddenValues, '7']) {
          // Token-based check: substring checks would false-positive on
          // e.g. the 'items-start' class containing 'star'.
          expect(attr.value).not.toBe(hidden)
          expect(attr.value.split(/\s+/)).not.toContain(hidden)
          if (hidden !== 'star' && hidden !== '7') {
            expect(attr.value).not.toContain(hidden)
          }
        }
      }
    }
  })

  it('hides an unearned secret with locked: false behind the lock icon', () => {
    // Defensive fixture: secret + unearned must gate the icon and
    // data-locked even when the server does not set locked: true.
    const hiddenAchievement: Achievement = {
      code: 'SECRET_CODE',
      name: 'Secret Name',
      description: 'Secret description',
      icon: 'star',
      tier: 'GOLD',
      secret: true,
      ruleType: 'SECRET_RULE',
      sortOrder: 7,
      earned: false,
      earnedAt: null,
      locked: false,
      progress: { current: 3, target: 10 },
    }

    const lockedRender = render(
      <AchievementBadge achievement={{ ...hiddenAchievement, locked: true }} />,
    )
    const lockedSvg = lockedRender.container.querySelector('svg')
    expect(lockedSvg).toBeInTheDocument()
    const lockedMarkup = lockedSvg?.innerHTML
    const lockedOuterMarkup = lockedSvg?.outerHTML
    lockedRender.unmount()

    render(<AchievementBadge achievement={hiddenAchievement} />)

    const badge = screen.getByTestId('achievement-badge')
    expect(badge).toHaveAttribute('data-earned', 'false')
    expect(badge).toHaveAttribute('data-locked', 'true')
    expect(badge).toHaveAttribute('data-tier', '')
    expect(screen.getByText(en.achievements.lockedSecretName)).toBeInTheDocument()
    expect(screen.getByText(en.achievements.lockedSecretDescription)).toBeInTheDocument()
    expect(screen.getByText(en.achievements.secretLabel)).toBeInTheDocument()
    expect(screen.queryByText(en.achievements.tierGold)).not.toBeInTheDocument()
    expect(screen.getAllByText(en.achievements.lockedLabel)).toHaveLength(1)
    expect(
      screen.queryByText(
        new RegExp(
          `^${en.achievements.progressLabel.replace('{current}', '\\d+').replace('{target}', '\\d+')}$`,
        ),
      ),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(
        new RegExp(`^${en.achievements.earnedOn.replace('{date}', '\\d{2}\\.\\d{2}\\.\\d{4}')}$`),
      ),
    ).not.toBeInTheDocument()

    const svg = badge.querySelector('svg')
    expect(svg).toBeInTheDocument()
    // Same lock icon (markup and muted color) as the locked: true case,
    // not the real star/can icon.
    expect(svg?.innerHTML).toBe(lockedMarkup)
    expect(svg?.outerHTML).toBe(lockedOuterMarkup)
    expect(svg?.innerHTML).toContain('M8 10.5V8a4 4 0 0 1 8 0v2.5')
    expect(svg?.innerHTML).not.toContain('M12 3l2.7 5.6')
    expect(svg?.getAttribute('class')).toContain('text-text-muted')
    expect(svg?.getAttribute('class')).not.toContain('text-gold')

    const hiddenValues = [
      'SECRET_CODE',
      'Secret Name',
      'Secret description',
      'star',
      'GOLD',
      'SECRET_RULE',
    ]
    for (const hidden of hiddenValues) {
      expect(badge.textContent).not.toContain(hidden)
      expect(badge.innerHTML).not.toContain(hidden)
    }
    const allElements = [badge, ...Array.from(badge.querySelectorAll('*'))]
    for (const element of allElements) {
      for (const attr of Array.from(element.attributes)) {
        for (const hidden of [...hiddenValues, '7']) {
          // Token-based check: substring checks would false-positive on
          // e.g. the 'items-start' class containing 'star'.
          expect(attr.value).not.toBe(hidden)
          expect(attr.value.split(/\s+/)).not.toContain(hidden)
          if (hidden !== 'star' && hidden !== '7') {
            expect(attr.value).not.toContain(hidden)
          }
        }
      }
    }
  })

  it('reveals an earned secret achievement fully', () => {
    render(
      <AchievementBadge
        achievement={makeAchievement({
          code: 'SECRET_ONE',
          name: 'Secret One',
          description: 'You found the secret.',
          icon: 'star',
          tier: 'GOLD',
          secret: true,
          ruleType: 'SECRET_RULE',
        })}
      />,
    )
    expect(screen.getByText('Secret One')).toBeInTheDocument()
    expect(screen.getByText('You found the secret.')).toBeInTheDocument()
    expect(screen.getByText(en.achievements.secretLabel)).toBeInTheDocument()
    expect(screen.getByText(en.achievements.tierGold)).toBeInTheDocument()
    expect(screen.getByTestId('achievement-badge')).toHaveAttribute('data-locked', 'false')
  })

  it('falls back to the can icon for an unknown icon key', () => {
    const unknownRender = render(
      <AchievementBadge achievement={makeAchievement({ icon: 'unknown-icon' })} />,
    )
    const unknownSvg = unknownRender.container.querySelector('svg')
    expect(unknownSvg).toBeInTheDocument()
    expect(screen.getByText('First Find')).toBeInTheDocument()
    const unknownMarkup = unknownSvg?.innerHTML
    const unknownOuterMarkup = unknownSvg?.outerHTML
    unknownRender.unmount()

    const canRender = render(<AchievementBadge achievement={makeAchievement({ icon: 'can' })} />)
    const canSvg = canRender.container.querySelector('svg')
    expect(canSvg).toBeInTheDocument()
    expect(canSvg?.innerHTML).toBe(unknownMarkup)
    expect(canSvg?.outerHTML).toBe(unknownOuterMarkup)
  })
})
