import { cx } from '../../ui/cx'

export const Knobs = ({ children }: { children: React.ReactNode }) => (
  <div className="grid grid-cols-4 justify-items-center gap-y-2">{children}</div>
)

interface ToggleProps {
  label: string
  hint: string
  on: boolean
  onChange: (on: boolean) => void
}

/** A switch the size of a knob, so it can stand in a row of them. */
export function Toggle({ label, hint, on, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      data-hint={hint}
      onClick={() => onChange(!on)}
      className="flex flex-col items-center gap-0.5 rounded-sm"
    >
      <span className="flex h-[38px] items-center">
        <span className={cx('flex h-5 w-9 rounded-sm bg-well p-0.5', on && 'justify-end')}>
          <span className={cx('h-4 w-4 rounded-xs transition-colors', on ? 'bg-track' : 'bg-pad')} />
        </span>
      </span>
      <span className="text-xs whitespace-nowrap text-ink-2">{label}</span>
      <span className="text-xs text-ink-3">{on ? 'On' : 'Off'}</span>
    </button>
  )
}
