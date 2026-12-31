type Props = {
  label: string
  description?: string
  value?: string
  onClick: () => void
  danger?: boolean
  chevron?: boolean
  testId?: string
}

export default function SettingsRow({
  label,
  description,
  value,
  onClick,
  danger = false,
  chevron = false,
  testId,
}: Props) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={testId}
      className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-4 py-3 text-left text-base text-text hover:bg-canvas/40"
    >
      <span className="flex min-w-0 flex-col">
        <span className={danger ? 'font-medium text-danger' : 'font-medium'}>{label}</span>
        {description !== undefined && (
          <>
            {' '}
            <span className="text-xs text-text-muted">{description}</span>
          </>
        )}
      </span>
      {(value !== undefined || chevron) && (
        <>
          {' '}
          <span className="flex shrink-0 items-center gap-2">
            {value !== undefined && <span className="text-sm text-text-muted">{value}</span>}
            {chevron && (
              <span aria-hidden="true" className="text-text-muted">
                ›
              </span>
            )}
          </span>
        </>
      )}
    </button>
  )
}
