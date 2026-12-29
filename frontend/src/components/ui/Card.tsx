import type { HTMLAttributes } from 'react'

type Props = HTMLAttributes<HTMLDivElement>

export default function Card({ className, ...rest }: Props) {
  return (
    <div className={['rounded-lg bg-card p-4', className].filter(Boolean).join(' ')} {...rest} />
  )
}
