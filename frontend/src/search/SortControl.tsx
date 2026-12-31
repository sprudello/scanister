import { en } from '../i18n/en'

export type SearchSortChoice = 'best' | 'newest' | 'rarest' | 'name'

type Props = {
  value: SearchSortChoice
  onChange: (value: SearchSortChoice) => void
}

const SORT_OPTIONS: readonly SearchSortChoice[] = ['best', 'newest', 'rarest', 'name']

/** Sort selector for search results. */
export default function SortControl({ value, onChange }: Props) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor="search-sort" className="text-sm text-text-muted">
        {en.search.sortLabel}
      </label>
      <select
        id="search-sort"
        value={value}
        onChange={(e) => onChange(e.target.value as SearchSortChoice)}
        className="min-h-11 flex-1 rounded-lg border border-text/25 bg-canvas px-3 py-2 text-text text-base"
      >
        {SORT_OPTIONS.map((option) => (
          <option key={option} value={option}>
            {en.search.sortOptions[option]}
          </option>
        ))}
      </select>
    </div>
  )
}
