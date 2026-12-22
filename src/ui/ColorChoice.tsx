import { TRACK_COLORS, type TrackColor } from '../core/schema'
import { trackStyle } from './force'

interface Props {
  label: string
  value: TrackColor
  onChange: (color: TrackColor) => void
}

/** Ten metals to choose from, made for the foot of a menu. */
export function ColorChoice({ label, value, onChange }: Props) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-10 gap-1 px-2.5 py-2">
      {TRACK_COLORS.map((color) => (
        <button
          key={color}
          type="button"
          aria-label={color}
          aria-pressed={color === value}
          onClick={() => onChange(color)}
          style={trackStyle(color)}
          className="flex size-4 items-center justify-center rounded-xs bg-track"
        >
          {color === value && <span className="size-1.5 rounded-full bg-on-track" />}
        </button>
      ))}
    </div>
  )
}
