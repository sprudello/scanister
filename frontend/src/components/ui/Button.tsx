import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost'

const variantClasses: Record<Variant, string> = {
  primary: 'border border-transparent bg-accent font-bold text-[#141C30] hover:brightness-105',
  secondary: 'border border-text/25 bg-canvas text-text hover:bg-card',
  ghost: 'border border-text/15 bg-transparent text-text-muted hover:text-text',
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
  loading?: boolean
}

export default function Button({
  variant = 'primary',
  type = 'button',
  disabled,
  loading,
  children,
  className,
  ...rest
}: Props) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={[
        'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-4 py-3 text-center disabled:opacity-50',
        variantClasses[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {loading && (
        <span
          aria-hidden="true"
          data-testid="button-spinner"
          className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      {children}
    </button>
  )
}
