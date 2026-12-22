import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { clamp } from '../core/timing'
import { cx } from './cx'

interface Props {
  label: string
  value: number
  min: number
  max: number
  /** Double click goes back here. */
  defaultValue: number
  step?: number
  /** Where the arc starts. Pan and tune grow out of the middle. */
  origin?: number
  format: (value: number) => string
  hint?: string
  size?: number
  /** Without a visible label only the knob is drawn. */
  compact?: boolean
  onChange: (value: number, gesture: string) => void
}

const SWEEP = 270
const DRAG_RANGE = 160

const point = (angle: number, radius: number) => {
  const rad = ((angle - 90) * Math.PI) / 180
  return `${50 + radius * Math.cos(rad)} ${50 + radius * Math.sin(rad)}`
}

function arc(from: number, to: number, radius: number): string {
  const [a, b] = from < to ? [from, to] : [to, from]
  return `M ${point(a, radius)} A ${radius} ${radius} 0 ${b - a > 180 ? 1 : 0} 1 ${point(b, radius)}`
}

let gestureCount = 0

export function Knob({
  label,
  value,
  min,
  max,
  defaultValue,
  step = 1,
  origin = min,
  format,
  hint,
  size = 40,
  compact,
  onChange,
}: Props) {
  const drag = useRef<{ y: number; value: number; gesture: string } | null>(null)
  const angleOf = (v: number) => ((v - min) / (max - min)) * SWEEP - SWEEP / 2
  const angle = angleOf(value)

  const set = (next: number, gesture: string) => {
    const snapped = clamp(Math.round(next / step) * step, min, max)
    if (snapped !== value) onChange(Number(snapped.toFixed(4)), gesture)
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { y: event.clientY, value, gesture: `knob-${++gestureCount}` }
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const start = drag.current
    if (!start) return
    const speed = event.shiftKey ? 0.2 : 1
    const delta = ((start.y - event.clientY) / DRAG_RANGE) * (max - min) * speed
    set(start.value + delta, start.gesture)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const big = (max - min) / 10
    const moves: Record<string, number> = {
      ArrowUp: step,
      ArrowRight: step,
      ArrowDown: -step,
      ArrowLeft: -step,
      PageUp: big,
      PageDown: -big,
    }
    const move = moves[event.key]
    if (move === undefined) return
    event.preventDefault()
    set(value + move, `knob-key-${label}`)
  }

  return (
    <div className="flex flex-col items-center gap-0.5 select-none">
      <div
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={format(value)}
        data-hint={`${hint ?? label}: ${format(value)}. Drag up or down, Shift for fine steps, double-click to reset`}
        className="cursor-ns-resize touch-none rounded-full"
        style={{ width: size, height: size }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onDoubleClick={() => set(defaultValue, `knob-reset-${++gestureCount}`)}
        onKeyDown={onKeyDown}
      >
        <svg viewBox="0 0 100 100" className="size-full" aria-hidden>
          <path
            d={arc(-SWEEP / 2, SWEEP / 2, 44)}
            fill="none"
            stroke="var(--line-strong)"
            strokeWidth="6"
          />
          {Math.abs(angle - angleOf(origin)) > 1 && (
            <path d={arc(angleOf(origin), angle, 44)} fill="none" stroke="var(--ink)" strokeWidth="6" />
          )}
          <circle cx="50" cy="50" r="32" fill="var(--raised)" stroke="var(--line-strong)" strokeWidth="2" />
          <line
            x1="50"
            y1="21"
            x2="50"
            y2="40"
            stroke="var(--ink)"
            strokeWidth="7"
            strokeLinecap="round"
            transform={`rotate(${angle} 50 50)`}
          />
        </svg>
      </div>
      {!compact && (
        <>
          <span className="text-xs text-ink-2">{label}</span>
          <span className={cx('tabular text-xs text-ink-3')}>{format(value)}</span>
        </>
      )}
    </div>
  )
}
