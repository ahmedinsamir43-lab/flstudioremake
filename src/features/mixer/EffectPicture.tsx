import { useRef, type ReactNode } from 'react'
import { engine } from '../../app/services'
import { bend } from '../../audio/effects/distortion'
import { filterResponse } from '../../audio/effects/filters'
import { reductionAt } from '../../audio/worklets/compressor'
import { delaySeconds, type Effect, type EffectWith } from '../../core/effects'
import { clamp } from '../../core/timing'
import { EqPicture } from './EqPicture'
import { HERTZ, PICTURE, xOf } from './scales'
import { useFrames } from './useFrames'

const { width: W, height: H } = PICTURE

interface Props {
  channelId: string
  effect: Effect
  bpm: number
}

/** What an effect does right now, drawn from its settings and from the sound itself. */
export function EffectPicture({ channelId, effect, bpm }: Props) {
  switch (effect.type) {
    case 'eq':
      return <EqPicture channelId={channelId} effect={effect} />
    case 'compressor':
      return <CompressorPicture channelId={channelId} effect={effect} />
    case 'limiter':
      return (
        <Frame label="How much the limiter turns down">
          <Reduction channelId={channelId} effectId={effect.id} left={0} />
        </Frame>
      )
    case 'reverb':
      return <ReverbPicture {...effect.params} />
    case 'delay':
      return <DelayPicture {...effect.params} seconds={delaySeconds(effect.params, bpm)} bpm={bpm} />
    case 'distortion':
      return <BendPicture {...effect.params} />
    case 'filter':
      return <FilterPicture params={effect.params} />
    case 'chorus':
      return <ChorusPicture {...effect.params} />
    case 'width':
      return <WidthPicture {...effect.params} />
  }
}

export function Frame({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      className="block w-full rounded-sm bg-well"
      fill="none"
      strokeWidth="1"
    >
      {children}
    </svg>
  )
}

const Grid = ({ d }: { d: string }) => <path d={d} stroke="var(--edge)" strokeOpacity="0.55" />
const Line = ({ d }: { d: string }) => <path d={d} stroke="var(--track)" strokeWidth="2" strokeLinejoin="round" />
const Area = ({ d }: { d: string }) => <path d={d} fill="var(--track)" fillOpacity="0.2" />
const Text = ({ x, y, anchor, children }: { x: number; y: number; anchor?: 'middle' | 'end'; children: ReactNode }) => (
  <text x={x} y={y} textAnchor={anchor} fill="var(--ink-3)" className="tabular text-xs">
    {children}
  </text>
)

const toPath = (points: readonly (readonly [number, number])[]) =>
  points.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('')

/** Decibels from the top to the bottom of the reduction picture. */
const REDUCTION_RANGE = 24
const REDUCTION_STEP = 2

/** The last seconds of how far something was turned down, hanging from the top like icicles. */
function Reduction({ channelId, effectId, left }: { channelId: string; effectId: string; left: number }) {
  const area = useRef<SVGPathElement>(null)
  const number = useRef<SVGTextElement>(null)
  const history = useRef<number[]>([])
  const held = useRef(0)
  const count = Math.floor((W - left) / REDUCTION_STEP)
  useFrames(() => {
    const value = engine.readReduction(channelId, effectId)
    history.current = [...history.current, value].slice(-count)
    held.current = Math.max(value, held.current - 0.25)
    const points = history.current.map(
      (v, i) =>
        `L${W - (history.current.length - 1 - i) * REDUCTION_STEP} ${(clamp(v / REDUCTION_RANGE, 0, 1) * H).toFixed(1)}`,
    )
    area.current?.setAttribute('d', `M${W - (points.length - 1) * REDUCTION_STEP} 0${points.join('')}L${W} 0Z`)
    if (number.current) number.current.textContent = `${held.current > 0.05 ? '-' : ''}${held.current.toFixed(1)} dB`
  })
  return (
    <>
      <Grid d={[6, 12, 18].map((v) => `M${left} ${(v / REDUCTION_RANGE) * H + 0.5}H${W}`).join('')} />
      {[6, 12, 18].map((v) => (
        <Text key={v} x={W - 4} y={(v / REDUCTION_RANGE) * H - 3} anchor="end">
          -{v}
        </Text>
      ))}
      <path ref={area} fill="var(--track)" fillOpacity="0.55" />
      <text ref={number} x={left + 8} y={H - 8} fill="var(--ink)" className="tabular text-sm">
        0.0 dB
      </text>
    </>
  )
}

function CompressorPicture({ channelId, effect }: { channelId: string; effect: EffectWith<'compressor'> }) {
  const { params } = effect
  // What comes in from left to right, what goes out from bottom to top, from -60 to 0 dB.
  const at = (db: number) => ((db + 60) / 60) * H
  const curve = Array.from({ length: 61 }, (_, i) => {
    const db = i - 60
    const out = db - reductionAt(db, params) * params.mix + params.gain
    return [at(db), H - at(clamp(out, -62, 2))] as const
  })
  const x = at(params.threshold)
  return (
    <Frame label="What comes out for what goes in, and how much is turned down">
      <Grid d={`M0 ${H}L${H} 0M${x.toFixed(1)} 0V${H}`} />
      <Line d={toPath(curve)} />
      <path d={`M${H + 0.5} 0V${H}`} stroke="var(--line-strong)" />
      <Reduction channelId={channelId} effectId={effect.id} left={H + 1} />
    </Frame>
  )
}

/** Marks for time from left to right. */
function Seconds({ total }: { total: number }) {
  const step = [0.1, 0.25, 0.5, 1, 2, 5].find((s) => total / s <= 6) ?? 5
  const marks = Array.from({ length: Math.floor(total / step) }, (_, i) => (i + 1) * step).filter(
    (t) => t < total * 0.96,
  )
  return (
    <>
      <Grid d={marks.map((t) => `M${((t / total) * W).toFixed(1)} 0V${H}`).join('')} />
      {marks.map((t) => (
        <Text key={t} x={(t / total) * W + 3} y={H - 4}>
          {Number(t.toFixed(2))} s
        </Text>
      ))}
    </>
  )
}

function ReverbPicture({ decay, size, predelay, damp, width, mix }: EffectWith<'reverb'>['params']) {
  const total = Math.max(0.5, predelay + decay)
  const x = (t: number) => (t / total) * W
  const middle = H / 2 - 6
  // Decibels, because that is how a tail is heard. The treble goes first.
  const tail = (speed: number, sign: 1 | -1) =>
    Array.from({ length: 60 }, (_, i) => {
      const t = (i / 59) * decay
      const level = clamp(1 - (t * speed) / decay, 0, 1) * (1 - Math.exp(-t / (0.004 + size * 0.05)))
      return [x(predelay + t), middle - sign * level * middle * 0.92 * (sign === 1 ? 1 : width)] as const
    })
  const shape = (speed: number) => `${toPath([...tail(speed, 1), ...tail(speed, -1).toReversed()])}Z`
  const treble = 1 + 2.2 * (1 - Math.log(damp / 500) / Math.log(36))
  const early = Array.from({ length: 7 }, (_, i) => {
    const t = predelay + (0.003 + size * 0.008) + i * (0.002 + size * 0.011)
    const reach = middle * 0.95 * 0.82 ** i
    return `M${x(t).toFixed(1)} ${(middle - reach).toFixed(1)}V${(middle + reach * width).toFixed(1)}`
  })
  return (
    <Frame label="How the room answers over time">
      <Seconds total={total} />
      <g opacity={0.35 + 0.65 * Math.min(1, mix * 2)}>
        <Area d={shape(1)} />
        <Area d={shape(treble)} />
        <path d={early.join('')} stroke="var(--track)" strokeWidth="2" />
      </g>
      <path d={`M1 ${middle * 0.05}V${middle * 1.95}`} stroke="var(--ink)" strokeWidth="2" opacity={Math.min(1, 2 - 2 * mix)} />
    </Frame>
  )
}

function DelayPicture({
  seconds,
  bpm,
  feedback,
  pingPong,
  mix,
}: EffectWith<'delay'>['params'] & { seconds: number; bpm: number }) {
  const beat = 60 / bpm
  // Whole bars, as many as it takes to see a few echoes.
  const beats = [4, 8, 16].find((b) => b * beat >= seconds * 4.5) ?? 16
  const total = beats * beat
  const x = (t: number) => 6 + (t / total) * (W - 12)
  const middle = H / 2
  const wet = Math.min(1, 2 * mix)
  const echoes = Array.from({ length: 64 }, (_, i) => ({
    t: (i + 1) * seconds,
    level: wet * feedback ** i,
    up: !pingPong || i % 2 === 0,
    down: !pingPong || i % 2 === 1,
  })).filter(({ t, level }) => t < total && level > 0.02)
  return (
    <Frame label="When the echoes come and from which side">
      <Grid
        d={Array.from({ length: beats + 1 }, (_, i) => `M${x(i * beat).toFixed(1)} 0V${H}`).join('') + `M0 ${middle}H${W}`}
      />
      <Text x={W - 6} y={14} anchor="end">
        Left
      </Text>
      <Text x={W - 6} y={H - 6} anchor="end">
        Right
      </Text>
      <path
        d={`M${x(0)} ${middle - 56}V${middle + 56}`}
        stroke="var(--ink)"
        strokeWidth="4"
        opacity={Math.min(1, 2 - 2 * mix)}
      />
      {echoes.map(({ t, level, up, down }) => (
        <path
          key={t}
          d={`M${x(t).toFixed(1)} ${middle - (up ? 56 * level : 0)}V${middle + (down ? 56 * level : 0)}`}
          stroke="var(--track)"
          strokeWidth="4"
        />
      ))}
    </Frame>
  )
}

function BendPicture({ shape, drive, mix }: EffectWith<'distortion'>['params']) {
  const middle = H / 2
  // A sine wave, before and after. What it does to a wave says more than the curve does.
  const wave = (fn: (x: number) => number) =>
    toPath(
      Array.from({ length: 180 }, (_, i) => [(i / 179) * W, middle - fn(Math.sin((i / 179) * Math.PI * 4)) * middle * 0.82]),
    )
  return (
    <Frame label="What becomes of a sine wave">
      <Grid d={`M0 ${middle}H${W}`} />
      <path d={wave((x) => x)} stroke="var(--ink-3)" strokeDasharray="3 4" />
      <Line d={wave((x) => mix * clamp(bend({ shape, drive }, x), -1.15, 1.15) + (1 - mix) * x)} />
    </Frame>
  )
}

const RESPONSE_TOP = 24
const RESPONSE_RANGE = 72

export const HertzGrid = () => (
  <>
    <Grid d={[50, 100, 200, 500, 1000, 2000, 5000, 10000].map((f) => `M${xOf(f).toFixed(1)} 0V${H}`).join('')} />
    {[
      [100, '100'],
      [1000, '1k'],
      [10000, '10k'],
    ].map(([f, text]) => (
      <Text key={text} x={xOf(f as number) + 3} y={H - 4}>
        {text}
      </Text>
    ))}
  </>
)

function FilterPicture({ params }: { params: EffectWith<'filter'>['params'] }) {
  const y = (db: number) => clamp(((RESPONSE_TOP - db) / RESPONSE_RANGE) * H, -4, H + 4)
  const at = (octaves: number) => {
    const cutoff = clamp(params.cutoff * 2 ** octaves, 20, 20000)
    const levels = filterResponse({ ...params, cutoff }, HERTZ)
    return toPath([...levels].map((db, i) => [xOf(HERTZ[i]!), y(db)]))
  }
  return (
    <Frame label="Which frequencies get through">
      <HertzGrid />
      <Grid d={`M0 ${y(0).toFixed(1)}H${W}`} />
      {params.depth > 0.05 && (
        <g opacity="0.45">
          <Line d={at(-params.depth)} />
          <Line d={at(params.depth)} />
        </g>
      )}
      <Area d={`${at(0)}L${W} ${H}L0 ${H}Z`} />
      <Line d={at(0)} />
    </Frame>
  )
}

function ChorusPicture({ rate, depth, spread, mix }: EffectWith<'chorus'>['params']) {
  const middle = H / 2
  // Two seconds of how far the copies are off, one for each side.
  const reach = Math.min(1, (depth * 0.0032) / rate / 0.007) * middle * 0.7 + 3
  const voice = (phase: number, side: number) =>
    toPath(
      Array.from({ length: 160 }, (_, i) => [
        (i / 159) * W,
        middle + side * spread * 12 - Math.sin(2 * Math.PI * rate * (i / 159) * 2 + phase) * reach,
      ]),
    )
  return (
    <Frame label="How the copies drift over two seconds">
      <Grid d={`M0 ${middle}H${W}M${W / 2} 0V${H}`} />
      <Text x={W / 2 + 3} y={H - 4}>
        1 s
      </Text>
      <g opacity={0.3 + 0.7 * Math.min(1, mix * 2)}>
        <Line d={voice(0, -1)} />
        <g opacity="0.55">
          <Line d={voice(Math.PI / 2, 1)} />
        </g>
      </g>
      <path d={`M0 ${middle}H${W}`} stroke="var(--ink)" strokeWidth="1.5" opacity={Math.min(1, 2 - 2 * mix)} />
    </Frame>
  )
}

function WidthPicture({ width, monoBelow }: EffectWith<'width'>['params']) {
  const floor = H - 14
  const reach = (share: number) => share * W * 0.24
  const middle = W / 2
  // Low at the bottom, high at the top. The waist is where the bass comes together.
  const waist = monoBelow ? floor - (Math.log(monoBelow / 20) / Math.log(1000)) * (floor - 10) : floor
  const wide = reach(width)
  const shape = (half: number, neck: number) =>
    `M${middle - half} 10L${middle - half} ${neck - 16}Q${middle - half} ${neck} ${middle - 2} ${neck}V${floor}H${middle + 2}V${neck}Q${middle + half} ${neck} ${middle + half} ${neck - 16}V10Z`
  const box = (half: number) => `M${middle - half} 10H${middle + half}V${floor}H${middle - half}Z`
  return (
    <Frame label="How far the sound spreads, from the bass at the bottom to the treble at the top">
      <Grid d={`M${middle} 0V${H}`} />
      <path d={box(reach(1))} stroke="var(--ink-3)" strokeDasharray="3 4" />
      <Area d={monoBelow > 20 ? shape(Math.max(2, wide), waist) : box(Math.max(2, wide))} />
      <Text x={8} y={H - 6}>
        Left
      </Text>
      <Text x={W - 8} y={H - 6} anchor="end">
        Right
      </Text>
    </Frame>
  )
}
