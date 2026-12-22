import { useState } from 'react'
import { cx } from './cx'

interface Props {
  value: string
  label: string
  className?: string
  onCommit: (value: string) => void
}

/** Text that turns into an input on double click, or on Enter when focused. */
export function EditableText({ value, label, className, onCommit }: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) {
    return (
      <span
        className={cx('truncate', className)}
        title={value}
        data-hint={`${label}. Double-click to rename`}
        onDoubleClick={(event) => {
          event.stopPropagation()
          setDraft(value)
        }}
      >
        {value}
      </span>
    )
  }
  const finish = (save: boolean) => {
    if (save && draft.trim() && draft.trim() !== value) onCommit(draft.trim())
    setDraft(null)
  }
  return (
    <input
      autoFocus
      aria-label={label}
      value={draft}
      maxLength={80}
      onFocus={(event) => event.target.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => finish(true)}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key === 'Enter') finish(true)
        if (event.key === 'Escape') finish(false)
      }}
      className={cx('w-full min-w-0 rounded-xs bg-raised outline-2 outline-accent', className)}
    />
  )
}
