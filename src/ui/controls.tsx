import { ChevronDown } from 'lucide-react'
import type { CSSProperties, InputHTMLAttributes, SelectHTMLAttributes } from 'react'
import { cx } from './cx'

interface SegmentedProps<T extends string | number> {
  label: string
  value: T
  options: readonly { value: T; label: string; hint?: string; disabled?: boolean }[]
  onChange: (value: T) => void
  className?: string
}

/** One of a few. The chosen one is raised out of the well. */
export function Segmented<T extends string | number>({
  label,
  value,
  options,
  onChange,
  className,
}: SegmentedProps<T>) {
  return (
    <div role="group" aria-label={label} className={cx('flex shrink-0 rounded-md bg-well p-0.5', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          // Stays hoverable, so the hint can say why it is not available yet.
          aria-disabled={option.disabled}
          data-hint={option.hint}
          onClick={() => !option.disabled && onChange(option.value)}
          className={cx(
            'h-7 flex-1 rounded-sm px-2.5 text-sm whitespace-nowrap transition-colors',
            option.value === value ? 'bg-raised text-ink' : 'text-ink-2 hover:text-ink',
            option.disabled && 'opacity-45 hover:text-ink-2',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function Select({
  label,
  compact,
  className,
  children,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { label: string; compact?: boolean }) {
  return (
    <span className={cx('relative inline-flex', className)}>
      <select
        aria-label={label}
        className={cx(
          'w-full appearance-none rounded-md border border-line bg-raised pr-7 text-sm text-ink transition-colors hover:border-line-strong',
          compact ? 'h-8 pl-2.5' : 'h-9 pl-3',
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        size={14}
        strokeWidth={1.75}
        className="pointer-events-none absolute top-1/2 right-2 -translate-y-1/2 text-ink-3"
      />
    </span>
  )
}

interface SwitchProps {
  label: string
  hint: string
  on: boolean
  onChange: (on: boolean) => void
}

/** On or off, as a row with its label. */
export function Switch({ label, hint, on, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      data-hint={hint}
      onClick={() => onChange(!on)}
      className="flex h-8 w-full items-center justify-between gap-3 rounded-sm text-left text-sm text-ink-2 transition-colors hover:text-ink"
    >
      {label}
      <span className={cx('flex h-5 w-9 shrink-0 rounded-sm bg-well p-0.5', on && 'justify-end')}>
        <span className={cx('h-4 w-4 rounded-xs transition-colors', on ? 'bg-accent' : 'bg-pad')} />
      </span>
    </button>
  )
}

interface FaderProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  onChange: (value: number) => void
}

export function Fader({ label, hint, value, min, max, onChange, className, ...props }: FaderProps) {
  const fill = `${((value - min) / (max - min)) * 100}%`
  return (
    <input
      type="range"
      aria-label={label}
      data-hint={hint ?? label}
      value={value}
      min={min}
      max={max}
      onChange={(event) => onChange(event.target.valueAsNumber)}
      className={cx('fader', className)}
      style={{ '--fill': fill } as CSSProperties}
      {...props}
    />
  )
}

export const inputClass =
  'h-9 w-full min-w-0 rounded-md border border-line bg-raised px-3 text-sm text-ink transition-colors placeholder:text-ink-3 hover:border-line-strong'
