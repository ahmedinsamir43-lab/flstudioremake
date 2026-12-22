import { useRef, useState, type PointerEvent } from 'react'
import { clamp } from '../core/timing'
import { cx } from './cx'

interface Props {
  label: string
  value: number
  min: number
  max: number
  /** Decimal places that are shown and kept. */
  digits?: number
  unit?: string
  hint: string
  className?: string
  onChange: (value: number, gesture: string) => void
}

let gestureCount = 0

/** A number you can drag, type or nudge with the arrow keys. */
export function NumberField({
  label,
  value,
  min,
  max,
  digits = 0,
  unit,
  hint,
  className,
  onChange,
}: Props) {
  const [draft, setDraft] = useState<string | null>(null)
  const drag = useRef<{ y: number; value: number; moved: boolean; gesture: string } | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const text = value.toFixed(digits).replace(/\.0+$/, '')

  const commit = (next: number, gesture: string) => {
    if (!Number.isFinite(next)) return
    const rounded = clamp(Number(next.toFixed(digits)), min, max)
    if (rounded !== value) onChange(rounded, gesture)
  }
  const finishTyping = () => {
    if (draft !== null) commit(Number.parseFloat(draft.replace(',', '.')), `type-${++gestureCount}`)
    setDraft(null)
  }

  const onPointerDown = (event: PointerEvent<HTMLInputElement>) => {
    if (event.button !== 0 || document.activeElement === event.currentTarget) return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, value, moved: false, gesture: `drag-${++gestureCount}` }
  }
  const onPointerMove = (event: PointerEvent<HTMLInputElement>) => {
    const start = drag.current
    if (!start) return
    const pixels = start.y - event.clientY
    if (Math.abs(pixels) > 3) start.moved = true
    if (start.moved) commit(start.value + Math.round(pixels / 2) * (event.shiftKey ? 0.1 : 1), start.gesture)
  }
  const onPointerUp = () => {
    // A press without movement means "let me type".
    if (drag.current && !drag.current.moved) {
      input.current?.focus()
      input.current?.select()
    }
    drag.current = null
  }

  return (
    <span className={cx('inline-flex items-baseline gap-1', className)}>
      <input
        ref={input}
        aria-label={label}
        data-hint={hint}
        inputMode="decimal"
        value={draft ?? text}
        // The field is exactly as wide as its longest value, so nothing jumps.
        style={{ width: `${Math.max(String(max).length + (digits ? digits + 0.4 : 0), 2) + 0.2}ch` }}
        className="tabular min-w-0 cursor-ns-resize touch-none rounded-xs bg-transparent focus:cursor-text"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={finishTyping}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur()
          if (event.key === 'Escape') {
            setDraft(null)
            requestAnimationFrame(() => input.current?.blur())
          }
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault()
            setDraft(null)
            commit(value + (event.key === 'ArrowUp' ? 1 : -1), `arrow-${label}`)
          }
        }}
      />
      {unit && <span className="text-xs text-ink-3">{unit}</span>}
    </span>
  )
}
