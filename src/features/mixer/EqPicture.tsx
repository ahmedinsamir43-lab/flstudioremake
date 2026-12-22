import { useEffect, useEffectEvent, useRef, type PointerEvent } from 'react'
import { engine } from '../../app/services'
import { EQ_BANDS, eqResponse } from '../../audio/effects/filters'
import { resonanceDb } from '../../audio/effects/unit'
import { specsOf, type EffectWith } from '../../core/effects'
import { setEffectParams } from '../../core/mixer'
import { clamp } from '../../core/timing'
import { setMixer, useMixer } from '../../state/mixerStore'
import { edit } from '../../state/projectStore'
import { cx } from '../../ui/cx'
import { followPointer } from '../../ui/drag'
import { EQ_LABELS } from './bands'
import { Frame, HertzGrid } from './EffectPicture'
import { HERTZ, hertzAt, PICTURE, xOf } from './scales'
import { useFrames } from './useFrames'

const { width: W, height: H } = PICTURE
/** Decibels above and below the middle. */
const RANGE = 21
const NODE = 7
/** Pixels around a node that still count as it. */
const REACH = 20
const BINS = 2048
/** What fills the height of the spectrum. Music falls towards the treble, so the picture is tilted. */
const FLOOR_DB = -84
const SPAN_DB = 78
const TILT = 3.5

const yOf = (db: number) => H / 2 - (db / RANGE) * (H / 2)
let gestureCount = 0

interface Props {
  channelId: string
  effect: EffectWith<'eq'>
}

/** The curve, with a handle for each band, in front of what is playing. */
export function EqPicture({ channelId, effect }: Props) {
  const { id, params } = effect
  const chosen = useMixer((s) => s.band)
  const frame = useRef<HTMLDivElement>(null)
  const specs = specsOf('eq')

  const nodes = EQ_BANDS.map((band) => ({
    x: xOf(params[band.frequency]),
    // The handle of a cut stands on its edge, which it lifts.
    y: clamp(yOf(band.gain ? params[band.gain] : resonanceDb(params[band.q])), NODE, H - NODE),
    isOn: !band.on || params[band.on] === 1,
  }))

  const set = (patch: Record<string, number>, gesture: string) => {
    const rounded = Object.fromEntries(
      Object.entries(patch).map(([name, value]) => {
        const { min, max, step = 0.01 } = specs[name]!
        return [name, Number(clamp(Math.round(value / step) * step, min, max).toFixed(4))]
      }),
    )
    edit('equalizer', (p) => setEffectParams(p, channelId, id, rounded), gesture)
  }

  const pointOf = (event: { clientX: number; clientY: number }) => {
    const box = frame.current!.getBoundingClientRect()
    const scale = W / box.width
    return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale }
  }
  const nearest = (event: { clientX: number; clientY: number }): number | null => {
    const { x, y } = pointOf(event)
    const distances = nodes.map((node) => Math.hypot(node.x - x, node.y - y))
    const best = distances.indexOf(Math.min(...distances))
    return distances[best]! <= REACH ? best : null
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const index = nearest(event)
    if (index === null) return
    setMixer({ band: index })
    const band = EQ_BANDS[index]!
    const start = nodes[index]!
    const from = pointOf(event)
    const gesture = `eq-${++gestureCount}`
    followPointer(event, (move) => {
      const to = pointOf(move)
      const fine = move.shiftKey ? 0.25 : 1
      const db = -((start.y + (to.y - from.y) * fine - H / 2) / (H / 2)) * RANGE
      set(
        {
          [band.frequency]: hertzAt(clamp(start.x + (to.x - from.x) * fine, 0, W)),
          ...(band.gain ? { [band.gain]: db } : { [band.q]: 10 ** (db / 20) }),
          ...(band.on && { [band.on]: 1 }),
        },
        gesture,
      )
    })
  }

  const onDoubleClick = (event: React.MouseEvent) => {
    const index = nearest(event)
    if (index === null) return
    const { on, gain } = EQ_BANDS[index]!
    set(on ? { [on]: params[on] ? 0 : 1 } : { [gain!]: 0 }, `eq-reset-${++gestureCount}`)
  }

  const onWheel = useEffectEvent((event: WheelEvent) => {
    const index = nearest(event) ?? chosen
    const { q } = EQ_BANDS[index]!
    if (!q) return
    event.preventDefault()
    setMixer({ band: index })
    set({ [q]: params[q] * 2 ** (-event.deltaY / 400) }, `eq-wheel-${id}-${index}`)
  })
  useEffect(() => {
    const element = frame.current
    const listen = (event: WheelEvent) => onWheel(event)
    // React listens passively, and then the panel would scroll along.
    element?.addEventListener('wheel', listen, { passive: false })
    return () => element?.removeEventListener('wheel', listen)
  }, [])

  const curve = [...eqResponse(params, HERTZ)]
    .map((db, i) => `${i ? 'L' : 'M'}${xOf(HERTZ[i]!).toFixed(1)} ${clamp(yOf(db), -4, H + 4).toFixed(1)}`)
    .join('')
  const zero = H / 2

  return (
    <div
      ref={frame}
      data-eq
      className="relative touch-none select-none"
      data-hint="Drag a handle to turn its band up or down, scroll over it for a narrower or wider one, double-click to reset"
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
    >
      <Frame label="What the equalizer does to every frequency">
        <HertzGrid />
        <path
          d={[-12, 0, 12].map((db) => `M0 ${yOf(db).toFixed(1)}H${W}`).join('')}
          stroke="var(--edge)"
          strokeOpacity="0.55"
        />
        <Spectrum channelId={channelId} />
        <path d={`${curve}L${W} ${zero}L0 ${zero}Z`} fill="var(--track)" fillOpacity="0.18" />
        <path d={curve} stroke="var(--track)" strokeWidth="2" strokeLinejoin="round" />
      </Frame>
      {nodes.map(({ x, y, isOn }, i) => (
        <span
          key={EQ_LABELS[i]}
          data-band={EQ_LABELS[i]}
          className={cx(
            'pointer-events-none absolute flex size-4 -translate-1/2 items-center justify-center rounded-full border-2',
            isOn ? 'border-track' : 'border-ink-3',
            i === chosen ? 'bg-ink' : isOn ? 'bg-track' : 'bg-well',
          )}
          style={{ left: `${(x / W) * 100}%`, top: `${(y / H) * 100}%` }}
        />
      ))}
    </div>
  )
}

/** What is playing, behind all effects of the channel. */
function Spectrum({ channelId }: { channelId: string }) {
  const path = useRef<SVGPathElement>(null)
  const levels = useRef<Float32Array<ArrayBuffer>>(null)
  useFrames(() => {
    levels.current ??= new Float32Array(BINS)
    const rate = engine.info?.sampleRate
    if (!path.current || !rate || !engine.readSpectrum(channelId, levels.current)) return
    const perBin = rate / 2 / BINS
    const points: string[] = []
    for (let x = 0; x <= W; x += 3) {
      const from = hertzAt(x) / perBin
      const to = Math.min(BINS - 1, hertzAt(x + 3) / perBin)
      // Low down several points share a bin, so what lies between two is drawn between them.
      const below = Math.floor(from)
      let db = levels.current[below]! + (levels.current[below + 1]! - levels.current[below]!) * (from - below)
      for (let bin = Math.ceil(from); bin <= to; bin++) db = Math.max(db, levels.current[bin]!)
      const tilted = db + TILT * Math.log2(hertzAt(x) / 1000)
      const level = clamp((tilted - FLOOR_DB) / SPAN_DB, 0, 1) || 0
      points.push(`L${x} ${(H - level * H).toFixed(1)}`)
    }
    path.current.setAttribute('d', `M0 ${H}${points.join('')}L${W} ${H}Z`)
  })
  return <path ref={path} fill="var(--ink-3)" fillOpacity="0.28" />
}
