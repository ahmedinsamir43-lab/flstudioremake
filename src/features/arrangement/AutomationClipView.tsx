import { memo } from 'react'
import { curveAt, placeIn, type KnobSpec } from '../../core/automation'
import type { AutomationClip, TrackColor } from '../../core/schema'
import { cx } from '../../ui/cx'
import { trackStyle } from '../../ui/force'
import { px } from './ClipView'
import { CURVE_INSET, NAME_HEIGHT } from './layout'

interface Props {
  clip: AutomationClip
  label: string
  name: string
  color: TrackColor
  /** Has the same content for the same knob, so it is compared by what is in it. */
  spec: KnobSpec
  top: number
  height: number
  selected: boolean
  silent: boolean
  /** The point that is held, and what it says. */
  held: number | null
  heldText: string
}

/** Pieces that a bent line is drawn with. */
const PIECES = 16

/** The curve in ticks and places, from one end of the clip to the other. */
function lineOf({ points, offset, length }: AutomationClip, spec: KnobSpec): string {
  const from = offset
  const to = offset + length
  const y = (at: number) => (1 - curveAt(spec, points, at)).toFixed(4)
  const parts = [`M${from} ${y(from)}`]
  points.forEach((point, i) => {
    const { at, value, bend } = point
    if (at > from && at <= to) {
      // From the left first, because a second point at the same tick makes a jump.
      const before = points[i - 1]
      if (before && before.at < at) parts.push(`L${at} ${(1 - placeIn(spec, value)).toFixed(4)}`)
      else parts.push(`V${(1 - placeIn(spec, value)).toFixed(4)}`)
    }
    const next = points[i + 1]
    if (!bend || !next || next.at <= from || at >= to) return
    for (let piece = 1; piece < PIECES; piece++) {
      const tick = at + ((next.at - at) * piece) / PIECES
      if (tick > from && tick < to) parts.push(`L${tick.toFixed(1)} ${y(tick)}`)
    }
  })
  parts.push(`L${to} ${y(to)}`)
  return parts.join('')
}

/** A clip that moves a knob: its curve with a handle on every point. */
export const AutomationClipView = memo(
  function AutomationClipView(props: Props) {
    const { clip, label, name, color, spec, top, height, selected, silent, held, heldText } = props
    const { id, start, length, offset, points } = clip
    const line = lineOf(clip, spec)
    return (
      <div
        data-clip={id}
        data-automation
        data-selected={selected ? '' : undefined}
        role="img"
        aria-label={selected ? `${label}, selected` : label}
        data-hint={`${label}. Drag the line to pull out a point, Alt bends it, right-click takes a point away`}
        className={cx('clip', silent && 'opacity-40')}
        style={{
          ...trackStyle(color),
          left: px(start),
          width: px(length),
          top: top + 1,
          height: height - 2,
          overflow: 'visible',
        }}
      >
        <span className="clip-name" style={{ height: NAME_HEIGHT }}>
          <span>{name}</span>
        </span>
        <span data-edge="start" className="absolute inset-y-0 left-0 w-[min(7px,25%)] cursor-ew-resize" />
        <span data-edge="end" className="absolute inset-y-0 right-0 w-[min(7px,25%)] cursor-ew-resize" />
        <span
          className="absolute inset-x-0"
          style={{ top: NAME_HEIGHT + CURVE_INSET, bottom: CURVE_INSET }}
        >
          <svg
            viewBox={`${offset} 0 ${length} 1`}
            preserveAspectRatio="none"
            className="absolute inset-0 size-full overflow-visible"
            fill="none"
            aria-hidden
          >
            <path d={`${line}V1H${offset}Z`} fill="var(--track)" fillOpacity="0.25" />
            <path d={line} stroke="var(--track)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
            <path
              data-line
              d={line}
              stroke="transparent"
              strokeWidth="14"
              vectorEffect="non-scaling-stroke"
              className="cursor-grab touch-none [pointer-events:stroke]"
            />
          </svg>
          {points.map(({ at, value }, i) =>
            at < offset || at > offset + length ? null : (
              <span
                key={i}
                data-point={i}
                className="absolute flex size-4 -translate-1/2 cursor-grab touch-none items-center justify-center"
                style={{ left: px(at - offset), top: `${(1 - placeIn(spec, value)) * 100}%` }}
              >
                <span
                  className={cx(
                    'size-2 rounded-full border border-well',
                    selected || held === i ? 'bg-ink' : 'bg-track',
                    held === i && 'scale-125',
                  )}
                />
                {held === i && (
                  <span className="tabular absolute bottom-full rounded-xs bg-ink px-1.5 text-xs whitespace-nowrap text-ground">
                    {heldText}
                  </span>
                )}
              </span>
            ),
          )}
        </span>
      </div>
    )
  },
  (before, after) =>
    (Object.keys(after) as (keyof Props)[]).every((key) =>
      key === 'spec'
        ? before.spec.min === after.spec.min && before.spec.max === after.spec.max && before.spec.curve === after.spec.curve
        : before[key] === after[key],
    ),
)
