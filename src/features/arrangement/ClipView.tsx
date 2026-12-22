import { memo, type CSSProperties } from 'react'
import type { TrackColor } from '../../core/schema'
import { cx } from '../../ui/cx'
import { trackStyle } from '../../ui/force'
import { useFinePeaks } from './finePeaks'
import { NAME_HEIGHT } from './layout'
import { waveOf } from './pictures'

interface Props {
  id: string
  /** Read out by screen readers. */
  label: string
  name: string
  color: TrackColor
  start: number
  length: number
  top: number
  height: number
  selected: boolean
  /** Its row is muted, or another one is on solo. */
  silent: boolean
  /** The notes of a pattern. */
  print?: string
  /** A recording: id of its sound and length of the whole of it in seconds. */
  soundId?: string
  whole?: number
  /** Length of the picture and how much of it lies before the clip, in ticks. */
  pictureTicks: number
  pictureOffset: number
  /** As shares of the clip. */
  fadeIn?: number
  fadeOut?: number
}

/** Ticks as a length on the screen. Zooming only changes `--px`, no clip has to be drawn again. */
export const px = (ticks: number) => `calc(${ticks} * var(--px))`

/**
 * One clip. Has only plain values as props, so moving one does not redraw the
 * others. The gestures find it by its `data-clip`.
 */
export const ClipView = memo(function ClipView(props: Props) {
  const { id, label, name, color, start, length, top, height, selected, silent } = props
  const { print, soundId, whole = 0, pictureTicks, pictureOffset, fadeIn = 0, fadeOut = 0 } = props
  const peaks = useFinePeaks(soundId ?? null, whole)
  const image = print ?? waveOf(peaks)
  const picture: CSSProperties = {
    maskImage: image,
    maskSize: `${px(pictureTicks)} 100%`,
    maskPosition: `${px(-pictureOffset)} 0`,
    maskRepeat: print ? 'repeat-x' : 'no-repeat',
  }
  return (
    <div
      data-clip={id}
      data-selected={selected ? '' : undefined}
      role="img"
      aria-label={selected ? `${label}, selected` : label}
      data-hint={`${label}. Drag to move, Shift copies, pull an edge to change the length, double-click opens it`}
      className={cx('clip', silent && 'opacity-40')}
      style={{
        ...trackStyle(color),
        left: px(start),
        width: px(length),
        top: top + 1,
        height: height - 2,
      }}
    >
      <span className="clip-name" style={{ height: NAME_HEIGHT }}>
        <span>{name}</span>
      </span>
      <span
        className="absolute inset-x-0 bottom-0.5 bg-track"
        style={{ top: NAME_HEIGHT + 2, ...picture }}
      />
      {(fadeIn > 0 || fadeOut > 0) && (
        <svg
          viewBox="0 0 1 1"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 fill-well opacity-65"
          style={{ top: NAME_HEIGHT, width: '100%', height: height - 2 - NAME_HEIGHT }}
          aria-hidden
        >
          <path d={`M0 0H${fadeIn}L0 1ZM1 0H${1 - fadeOut}L1 1Z`} />
        </svg>
      )}
      <span data-edge="start" className="absolute inset-y-0 left-0 w-[min(7px,25%)] cursor-ew-resize" />
      <span data-edge="end" className="absolute inset-y-0 right-0 w-[min(7px,25%)] cursor-ew-resize" />
    </div>
  )
})
