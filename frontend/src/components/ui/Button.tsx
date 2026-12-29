import type { ButtonHTMLAttributes } from 'react'

type Variant = 'primary' | 'secondary' | 'ghost'

const variantClasses: Record<Variant, string> = {
  primary: 'bg-accent text-[#141C30] font-bold',
  secondary: 'bg-card text-text',
  ghost: 'bg-transparent text-text-muted hover:text-text',
}

type Props = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant
}

export default function Button({ variant = 'primary', className, ...rest }: Props) {
  return (
    <button
      type="button"
      className={[
        'min-h-11 rounded-lg px-4 py-3 disabled:opacity-50',
        variantClasses[variant],
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    />
  )
}
