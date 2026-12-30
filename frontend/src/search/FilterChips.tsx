import type { SearchFilters } from './SearchEngine'
import { en } from '../i18n/en'

type Props = {
  filters: SearchFilters
  onChange: (filters: SearchFilters) => void
}

const FILTER_KEYS = ['have', 'miss', 'nobody', 'rare', 'discoveredByMe'] as const

/**
 * Multi-select filter chips for search results. Each chip toggles one filter
 * independently; active chips get the gold accent treatment.
 */
export default function FilterChips({ filters, onChange }: Props) {
  return (
    <div role="group" aria-label={en.search.filtersLabel} className="flex flex-wrap gap-2">
      {FILTER_KEYS.map((key) => {
        const active = Boolean(filters[key])
        return (
          <button
            key={key}
            type="button"
            aria-pressed={active}
            onClick={() => onChange({ ...filters, [key]: !filters[key] })}
            className={[
              'min-h-11 rounded-full border px-4 py-2 text-sm',
              active
                ? 'border-accent bg-accent font-bold text-[#141C30]'
                : 'border-text/25 bg-card text-text',
            ].join(' ')}
          >
            {en.search.filters[key]}
          </button>
        )
      })}
    </div>
  )
}
