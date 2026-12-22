import { useEffect, useEffectEvent, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { clamp } from '../core/timing'
import { openContextMenu } from './ContextMenu'
import { cx } from './cx'
import type { MenuItem } from './Menu'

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
  /** `log` gives every octave the same room, for frequencies and times. */
  curve?: 'linear' | 'log'
  /** Without a visible label only the knob is drawn. */
  compact?: boolean
  /**
   * Something else moves the knob. Calls back with every picture where it is, or
   * with null while it stands where `value` says.
   */
  follow?: (draw: (value: number | null) => void) => () => void
  /** What else can be done with it, on a right click. */
  menu?: readonly MenuItem[]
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
  size = 38,
  curve = 'linear',
  compact,
  follow,
  menu,
  onChange,
}: Props) {
  const pointer = useRef<SVGLineElement>(null)
  const track = useRef<SVGPathElement>(null)
  const text = useRef<HTMLSpanElement>(null)
  const drag = useRef<{ y: number; value: number; gesture: string } | null>(null)
  const isLog = curve === 'log'
  /** Between a value and its place on the dial, from 0 to 1. */
  const toDial = (v: number) =>
    isLog ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min)
  const fromDial = (d: number) => {
    const place = clamp(d, 0, 1)
    return isLog ? min * (max / min) ** place : min + place * (max - min)
  }
  const angleOf = (v: number) => toDial(v) * SWEEP - SWEEP / 2
  const angle = angleOf(value)
  const arcTo = (at: number) =>
    Math.abs(at - angleOf(origin)) > 1 ? arc(angleOf(origin), at, 44) : 'M0 0'

  /** Straight to the DOM, because it happens with every picture. */
  const draw = useEffectEvent((moved: number | null) => {
    const shown = moved ?? value
    pointer.current?.setAttribute('transform', `rotate(${angleOf(shown)} 50 50)`)
    track.current?.setAttribute('d', arcTo(angleOf(shown)))
    if (text.current) text.current.textContent = format(shown)
  })
  const isMoved = follow !== undefined
  useEffect(() => {
    if (!follow) return
    const stop = follow((moved) => draw(moved))
    return () => {
      stop()
      draw(null)
    }
  }, [follow])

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
    const delta = ((start.y - event.clientY) / DRAG_RANGE) * speed
    set(fromDial(toDial(start.value) + delta), start.gesture)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    if (isLog) {
      const share = { ArrowUp: 0.02, ArrowRight: 0.02, ArrowDown: -0.02, ArrowLeft: -0.02, PageUp: 0.1, PageDown: -0.1 }
      const by = share[event.key as keyof typeof share]
      if (by === undefined) return
      event.preventDefault()
      set(fromDial(toDial(value) + by), `knob-key-${label}`)
      return
    }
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
        data-hint={`${hint ?? label}: ${format(value)}. ${isMoved ? 'The song moves it. ' : ''}Drag up or down, Shift for fine steps, double-click to reset${menu ? ', right-click for more' : ''}`}
        className="cursor-ns-resize touch-none rounded-full"
        style={{ width: size, height: size }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onContextMenu={menu && ((event) => openContextMenu(event, menu))}
        onDoubleClick={() => set(defaultValue, `knob-reset-${++gestureCount}`)}
        onKeyDown={onKeyDown}
      >
        <svg viewBox="0 0 100 100" className="size-full" aria-hidden>
          <path
            d={arc(-SWEEP / 2, SWEEP / 2, 44)}
            fill="none"
            stroke="var(--well)"
            strokeWidth="9"
          />
          <path ref={track} d={arcTo(angle)} fill="none" stroke="var(--track, var(--ink-2))" strokeWidth="9" />
          <circle cx="50" cy="50" r="33" fill="var(--raised)" stroke="var(--line-strong)" strokeWidth="3" />
          {isMoved && <circle cx="88" cy="12" r="10" fill="var(--accent)" />}
          <line
            ref={pointer}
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
          <span ref={text} className={cx('tabular text-xs text-ink-3')}>
            {format(value)}
          </span>
        </>
      )}
    </div>
  )
}
