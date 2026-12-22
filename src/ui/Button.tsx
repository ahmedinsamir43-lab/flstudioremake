import type { ButtonHTMLAttributes, Ref } from 'react'
import { cx } from './cx'

interface Props extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'quiet'
  ref?: Ref<HTMLButtonElement>
}

const VARIANTS = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover font-medium',
  secondary: 'bg-raised text-ink border border-line hover:border-line-strong',
  quiet: 'text-ink-2 hover:text-ink hover:bg-raised',
}

export function Button({ variant = 'secondary', className, ...props }: Props) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md px-3 text-sm whitespace-nowrap transition-colors active:translate-y-px disabled:pointer-events-none disabled:opacity-40',
        VARIANTS[variant],
        className,
      )}
      {...props}
    />
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  /** Spoken name. */
  label: string
  /** Longer explanation for the hint line, defaults to the label. */
  hint?: string
  /** For toggles. Leave undefined for plain actions. */
  pressed?: boolean
  ref?: Ref<HTMLButtonElement>
}

export function IconButton({ label, hint, pressed, className, ...props }: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      data-hint={hint ?? label}
      className={cx(
        'inline-flex size-8 shrink-0 items-center justify-center rounded-md transition-colors active:translate-y-px disabled:pointer-events-none disabled:opacity-35',
        pressed ? 'bg-well text-accent' : 'text-ink-2 hover:bg-raised hover:text-ink',
        className,
      )}
      {...props}
    />
  )
}
