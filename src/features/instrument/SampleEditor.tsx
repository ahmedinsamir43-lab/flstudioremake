import { Maximize, Pencil, Play, Square, ZoomIn, ZoomOut } from 'lucide-react'
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { editSample } from '../../app/samples'
import { engine } from '../../app/services'
import { toMono } from '../../audio/decode'
import { updateSampler } from '../../core/commands'
import { gainToDb } from '../../core/gain'
import { moveLoop, moveRegion, snapToZero, toggleLoop, uncut } from '../../core/sampler'
import type { SamplerInstrument, Span, Track } from '../../core/schema'
import { clamp } from '../../core/timing'
import { findSound } from '../../library/catalog'
import { edit } from '../../state/projectStore'
import { Button, IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Dialog } from '../../ui/Dialog'
import { trackStyle } from '../../ui/force'
import { Knob } from '../../ui/Knob'
import { formatTime, SampleGainKnob, TuneKnob } from './knobs'
import { Toggle } from './Toggle'

const ICON = { size: 16, strokeWidth: 1.75 } as const
/** Seconds around a cut in which the wave may be searched for a silent spot. */
const SNAP_SECONDS = 0.003
/** The closest look: this many seconds across the whole picture. */
const CLOSEST = 0.01
/** Longest a held note sounds when it is only listened to. */
const LISTEN_SECONDS = 4

type Changes = Partial<Omit<SamplerInstrument, 'type' | 'soundId'>>

interface Props {
  track: Track
  sampler: SamplerInstrument
  onClose: () => void
}

interface Loaded {
  buffer: AudioBuffer
  mono: Float32Array
}

const seconds = (value: number) => `${value.toFixed(value < 10 ? 3 : 2)} s`

/** Cuts, loops and fades a sample. The recording stays as it is, the track only remembers the cuts. */
export function SampleEditor({ track, sampler, onClose }: Props) {
  const { soundId, region, loop, reverse } = sampler
  const sound = findSound(soundId)
  const [loaded, setLoaded] = useState<Loaded | 'failed' | null>(null)
  const [view, setView] = useState<Span>({ start: 0, end: 1 })
  const [listening, setListening] = useState(false)
  const stage = useRef<HTMLDivElement>(null)
  const cursor = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    engine.bufferOf(soundId).then(
      (buffer) => !cancelled && setLoaded({ buffer, mono: toMono(buffer) }),
      (error: unknown) => {
        console.error('Could not show the sample', error)
        if (!cancelled) setLoaded('failed')
      },
    )
    return () => {
      cancelled = true
    }
  }, [soundId])

  const change = (label: string, patch: Changes, gesture?: string) =>
    edit(label, (p) => updateSampler(p, track.id, patch), gesture)
  const audio = loaded === 'failed' ? null : loaded
  const duration = audio?.buffer.duration ?? 1

  // Backwards, the picture is turned round, so it always reads from left to right.
  const mirror = (share: number) => (reverse ? 1 - share : share)
  const toX = (share: number) => ((mirror(share) - view.start) / (view.end - view.start)) * 100
  const shareAt = (clientX: number) => {
    const box = stage.current!.getBoundingClientRect()
    return mirror(view.start + ((clientX - box.left) / box.width) * (view.end - view.start))
  }
  const snapped = (share: number) => {
    if (!audio) return share
    const { mono, buffer } = audio
    return snapToZero(mono, share * mono.length, SNAP_SECONDS * buffer.sampleRate) / mono.length
  }

  const zoom = (factor: number, around = 0.5) => {
    setView(({ start, end }) => {
      const size = clamp((end - start) * factor, CLOSEST / duration, 1)
      const from = clamp(start + (end - start - size) * around, 0, 1 - size)
      return { start: from, end: from + size }
    })
  }
  const pan = (by: number) =>
    setView(({ start, end }) => {
      const move = clamp(by * (end - start), -start, 1 - end)
      return { start: start + move, end: end + move }
    })
  // React listens to wheels passively, and then the dialog would scroll as well.
  const wheel = useRef<(event: WheelEvent) => void>(() => {})
  useLayoutEffect(() => {
    wheel.current = (event) => {
      event.preventDefault()
      const box = stage.current!.getBoundingClientRect()
      if (event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        pan((event.deltaX || event.deltaY) / box.width)
      } else zoom(1.0025 ** event.deltaY, (event.clientX - box.left) / box.width)
    }
  })
  useEffect(() => {
    const element = stage.current
    const listener = (event: WheelEvent) => wheel.current(event)
    element?.addEventListener('wheel', listener, { passive: false })
    return () => element?.removeEventListener('wheel', listener)
  }, [])

  // Listening

  const stop = useRef<(() => void) | null>(null)
  const listen = () => {
    if (stop.current) {
      stop.current()
      return
    }
    const press = engine.press(track.id, { pitch: sound?.rootPitch ?? 60, velocity: 110 })
    if (!press) return
    const rate = 2 ** (sampler.tune / 12)
    const played = ((region.end - region.start) * duration) / rate
    const total = loop && sampler.gate ? Math.max(played, LISTEN_SECONDS) : played
    const from = performance.now() + 40
    let frame = 0
    const finish = () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer)
      press.release()
      // Without Hold a note does not listen to its key, and nothing else is playing anyway.
      if (engine.getState().status !== 'playing') engine.stop()
      stop.current = null
      setListening(false)
    }
    const timer = setTimeout(finish, total * 1000 + 120)
    const move = () => {
      frame = requestAnimationFrame(move)
      let place = (Math.max(0, performance.now() - from) / 1000 / duration) * rate
      const start = reverse ? 1 - region.end : region.start
      if (loop && sampler.gate) {
        const span = reverse ? { start: 1 - loop.end, end: 1 - loop.start } : loop
        const into = start + place - span.start
        if (into > 0) place = span.start - start + (into % (span.end - span.start))
      }
      cursor.current?.style.setProperty('--at', String(start + place))
    }
    move()
    stop.current = finish
    setListening(true)
  }
  useEffect(() => () => stop.current?.(), [])

  const normalise = () => {
    if (!audio) return
    const { mono, buffer } = audio
    let peak = 0
    const [from, to] = [Math.floor(region.start * mono.length), Math.ceil(region.end * mono.length)]
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const data = buffer.getChannelData(channel)
      for (let i = from; i < to; i++) peak = Math.max(peak, Math.abs(data[i]!))
    }
    if (peak > 0) change('normalise', { gainDb: clamp(Math.round(-gainToDb(peak) * 10) / 10, -36, 36) })
  }

  const handle = (kind: 'region' | 'loop', edge: keyof Span) => {
    const span = kind === 'region' ? region : loop
    if (!span) return null
    const isLeft = (edge === 'start') !== reverse
    const word = isLeft ? 'start' : 'end'
    return (
      <Handle
        key={`${kind}-${edge}`}
        label={kind === 'region' ? (isLeft ? 'Start' : 'End') : `Loop ${word}`}
        value={mirror(span[edge])}
        text={seconds(mirror(span[edge]) * duration)}
        x={toX(span[edge])}
        kind={kind}
        isLeft={isLeft}
        place={(clientX) => snapped(shareAt(clientX))}
        nudge={(by) => span[edge] + (reverse ? -by : by) * (view.end - view.start)}
        onMove={(to, gesture) =>
          change(
            kind === 'region' ? 'cut' : 'loop',
            kind === 'region' ? moveRegion(sampler, edge, to) : moveLoop(sampler, edge, to),
            gesture,
          )
        }
      />
    )
  }
  const [left, right] = [toX(region.start), toX(region.end)].sort((a, b) => a - b) as [number, number]
  const selected = (region.end - region.start) * duration
  const width = 100 / (view.end - view.start) / duration

  return (
    <Dialog title={`Edit ${sound?.name ?? 'sample'}`} onClose={onClose} wide>
      <div className="flex flex-col gap-4 p-5" style={trackStyle(track.color)}>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            onClick={listen}
            disabled={!audio}
            data-hint="Listen to what is left of the sample"
          >
            {listening ? <Square {...ICON} /> : <Play {...ICON} />}
            {listening ? 'Stop' : 'Listen'}
          </Button>
          <Button
            onClick={normalise}
            disabled={!audio}
            data-hint="Raise or lower the gain until the loudest spot is at 0 dB"
          >
            Normalise
          </Button>
          <Button
            variant="quiet"
            onClick={() => change('sample reset', uncut())}
            data-hint="Back to the untouched recording"
          >
            Reset
          </Button>
          {sound?.group === 'own' && (
            <Button
              variant="quiet"
              onClick={() => editSample(sound.id)}
              data-hint="Name, root note, tempo and tags"
            >
              <Pencil {...ICON} />
              Details
            </Button>
          )}
          <span className="tabular ml-auto text-sm text-ink-2">
            {audio && `${seconds(selected)} of ${seconds(duration)}`}
          </span>
          <IconButton label="Zoom out" onClick={() => zoom(2)}>
            <ZoomOut {...ICON} />
          </IconButton>
          <IconButton
            label="Zoom in"
            hint="Zoom in. The wheel over the picture does the same"
            onClick={() => zoom(0.5)}
          >
            <ZoomIn {...ICON} />
          </IconButton>
          <IconButton label="Show everything" onClick={() => setView({ start: 0, end: 1 })}>
            <Maximize {...ICON} />
          </IconButton>
        </div>

        <div
          ref={stage}
          className="relative h-52 touch-none overflow-hidden rounded-md bg-well"
          data-hint="Drag the edges to cut. Cuts snap to where the wave is silent"
        >
          {audio && <Wave audio={audio} view={view} reverse={reverse} />}
          {loaded === 'failed' && (
            <p className="absolute inset-0 grid place-items-center text-sm text-ink-2">
              This sample could not be read
            </p>
          )}
          {/* What is cut off stays visible, but steps back. */}
          <div
            className="absolute inset-y-0 left-0 bg-well/75"
            style={{ width: `${clamp(left, 0, 100)}%` }}
          />
          <div
            className="absolute inset-y-0 right-0 bg-well/75"
            style={{ width: `${clamp(100 - right, 0, 100)}%` }}
          />
          {loop && (
            <div
              className="absolute top-0 h-5 bg-track/35"
              style={{
                left: `${Math.min(toX(loop.start), toX(loop.end))}%`,
                width: `${Math.abs(toX(loop.end) - toX(loop.start))}%`,
              }}
            />
          )}
          <svg
            className="pointer-events-none absolute inset-0 size-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
          >
            <g fill="none" stroke="var(--ink)" strokeWidth="1.5">
              {sampler.fadeIn > 0 && (
                <path
                  vectorEffect="non-scaling-stroke"
                  d={`M${left} 100 L${left + Math.min(sampler.fadeIn, selected) * width} 0`}
                />
              )}
              {sampler.fadeOut > 0 && !loop && (
                <path
                  vectorEffect="non-scaling-stroke"
                  d={`M${right} 100 L${right - Math.min(sampler.fadeOut, selected) * width} 0`}
                />
              )}
            </g>
          </svg>
          <div
            ref={cursor}
            className={cx('pointer-events-none absolute inset-y-0 w-px bg-ink', !listening && 'hidden')}
            style={{ left: `calc((var(--at, 0) - ${view.start}) / ${view.end - view.start} * 100%)` }}
          />
          {handle('loop', 'start')}
          {handle('loop', 'end')}
          {handle('region', 'start')}
          {handle('region', 'end')}
        </div>

        <div className="flex flex-wrap gap-x-7 gap-y-3">
          <TuneKnob trackId={track.id} sampler={sampler} />
          <SampleGainKnob trackId={track.id} sampler={sampler} />
          {(['fadeIn', 'fadeOut'] as const).map((side) => (
            <Knob
              key={side}
              label={side === 'fadeIn' ? 'Fade in' : 'Fade out'}
              value={sampler[side]}
              min={0}
              max={Math.max(0.05, Math.min(8, Math.ceil(selected * 100) / 100))}
              step={0.005}
              defaultValue={0}
              format={(n) => (n === 0 ? 'Off' : formatTime(n))}
              onChange={(value, gesture) =>
                change(side === 'fadeIn' ? 'fade in' : 'fade out', { [side]: value }, gesture)
              }
            />
          ))}
          <Toggle
            label="Reverse"
            hint="Plays the sample backwards"
            on={reverse}
            onChange={(next) => change('reverse', { reverse: next })}
          />
          <Toggle
            label="Loop"
            hint="Repeats the marked part while a note is held"
            on={loop !== null}
            onChange={() => change('loop', toggleLoop(sampler))}
          />
          <Toggle
            label="Hold"
            hint="Notes end when they end. A loop needs it"
            on={sampler.gate}
            onChange={(gate) => change('hold', { gate })}
          />
        </div>
      </div>
    </Dialog>
  )
}

interface HandleProps {
  label: string
  value: number
  text: string
  /** Percent from the left. */
  x: number
  kind: 'region' | 'loop'
  isLeft: boolean
  place: (clientX: number) => number
  nudge: (by: number) => number
  onMove: (to: number, gesture: string) => void
}

let gestureCount = 0

/** An edge that can be dragged, or moved with the arrow keys. */
function Handle({ label, value, text, x, kind, isLeft, place, nudge, onMove }: HandleProps) {
  const drag = useRef<{ offset: number; gesture: string } | null>(null)
  if (x < -1 || x > 101) return null
  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={1}
      aria-valuenow={Number(value.toFixed(4))}
      aria-valuetext={text}
      data-hint={`${label}: ${text}. Drag it, or use the arrow keys`}
      className={cx(
        'group absolute flex w-4 -translate-x-1/2 cursor-ew-resize justify-center',
        kind === 'region' ? 'inset-y-0' : 'top-0 h-1/2',
      )}
      style={{ left: `${x}%` }}
      onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
        event.currentTarget.setPointerCapture(event.pointerId)
        const box = event.currentTarget.getBoundingClientRect()
        drag.current = {
          offset: event.clientX - (box.left + box.width / 2),
          gesture: `handle-${++gestureCount}`,
        }
      }}
      onPointerMove={(event) => {
        const { current } = drag
        if (current) onMove(place(event.clientX - current.offset), current.gesture)
      }}
      onPointerUp={() => (drag.current = null)}
      onPointerCancel={() => (drag.current = null)}
      onKeyDown={(event: KeyboardEvent) => {
        const by = { ArrowLeft: -0.005, ArrowRight: 0.005, PageDown: -0.05, PageUp: 0.05 }[event.key]
        if (by === undefined) return
        event.preventDefault()
        onMove(nudge(by), `handle-key-${label}`)
      }}
    >
      <span className={cx('h-full w-0.5', kind === 'region' ? 'bg-ink' : 'bg-track')} />
      <span
        className={cx(
          'absolute top-0 h-5 w-2.5 transition-[filter] group-hover:brightness-125',
          kind === 'region' ? 'bg-ink' : 'bg-track',
          isLeft ? 'left-1/2 rounded-r-xs' : 'right-1/2 rounded-l-xs',
          kind === 'region' && 'top-auto bottom-0',
        )}
      />
    </div>
  )
}

/** Lowest and highest value per column, so a close look shows the real wave. */
function Wave({ audio, view, reverse }: { audio: Loaded; view: Span; reverse: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const element = canvas.current!
    const draw = () => {
      const { clientWidth, clientHeight } = element
      const ratio = devicePixelRatio
      element.width = Math.round(clientWidth * ratio)
      element.height = Math.round(clientHeight * ratio)
      const ctx = element.getContext('2d')
      if (!ctx) return
      const { mono } = audio
      const columns = element.width
      const middle = element.height / 2
      const height = middle * 0.92
      ctx.fillStyle = getComputedStyle(element).color
      const from = view.start * mono.length
      const size = ((view.end - view.start) * mono.length) / columns
      let [lastLow, lastHigh] = [0, 0]
      for (let x = 0; x < columns; x++) {
        const first = Math.floor(from + x * size)
        const last = Math.min(mono.length, Math.max(first + 1, Math.floor(from + (x + 1) * size)))
        let [low, high] = [1, -1]
        for (let i = first; i < last; i++) {
          const v = mono[reverse ? mono.length - 1 - i : i]!
          if (v < low) low = v
          if (v > high) high = v
        }
        if (low > high) continue
        // Joined to the column before, or a close look would fall apart into dots.
        const bottom = x && size < 4 ? Math.min(low, lastHigh) : low
        const top = x && size < 4 ? Math.max(high, lastLow) : high
        ctx.fillRect(x, middle - top * height, 1, Math.max(ratio, (top - bottom) * height))
        ;[lastLow, lastHigh] = [low, high]
      }
    }
    draw()
    const observer = new ResizeObserver(draw)
    observer.observe(element)
    return () => observer.disconnect()
  }, [audio, view, reverse])
  return <canvas ref={canvas} className="absolute inset-0 size-full text-track" aria-hidden />
}
