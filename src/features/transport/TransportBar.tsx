import { Metronome, Pause, Play, Repeat } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTransport } from '../../app/hooks'
import { engine } from '../../app/services'
import { updateProject } from '../../core/commands'
import {
  BPM_MAX,
  BPM_MIN,
  SWING_MAX,
  SWING_MIN,
  type Project,
} from '../../core/schema'
import { positionAt, removeSwing, tempoFromTaps, ticksToSeconds } from '../../core/timing'
import { edit } from '../../state/projectStore'
import { Button, IconButton } from '../../ui/Button'
import { Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { NumberField } from '../../ui/NumberField'

/** Starts, stops and times the song. The panel in the middle shows where it is. */
export function TransportBar({ project }: { project: Project }) {
  return (
    <section
      aria-label="Transport"
      className="flex h-14 min-w-0 items-center justify-center gap-3 max-sm:gap-1.5 max-wide:order-last max-wide:col-span-2 max-wide:border-t max-wide:border-line"
    >
      <Controls />
      <div className="flex h-11 items-center gap-5 rounded-md bg-well px-3.5 max-sm:gap-2.5 max-sm:px-2">
        <Position project={project} />
        <Tempo project={project} />
        <Field label="Swing">
          <NumberField
            label="Swing"
            value={project.swing}
            min={SWING_MIN}
            max={SWING_MAX}
            unit="%"
            hint="Swing: 50 is straight, 66 is a triplet feel. Drag or click to type"
            className={READOUT}
            onChange={(swing, gesture) => edit('swing', (p) => updateProject(p, { swing }), gesture)}
          />
        </Field>
      </div>
      <Aids />
    </section>
  )
}

const READOUT = 'font-stamp text-[1.375rem] leading-none font-medium'

function Controls() {
  const status = useTransport((s) => s.status)
  const recording = useTransport((s) => s.recording)
  const playing = status === 'playing'

  return (
    <div className="flex items-center gap-1.5 max-sm:gap-0.5">
      <Segmented
        label="Playback mode"
        value="pattern"
        className="mr-1.5 max-xl:hidden"
        onChange={() => {}}
        options={[
          { value: 'pattern', label: 'Pattern', hint: 'Plays the pattern you are editing' },
          {
            value: 'song',
            label: 'Song',
            disabled: true,
            hint: 'Song mode needs the arrangement, which is planned for phase 5',
          },
        ]}
      />
      <IconButton
        label="Stop"
        hint="Stop and go back to the start (Space)"
        className="size-9!"
        onClick={() => engine.stop()}
      >
        <span className="size-3.5 rounded-[2px] bg-current" />
      </IconButton>
      <button
        type="button"
        aria-label={playing ? 'Pause' : 'Play'}
        data-hint={playing ? 'Pause here' : 'Play (Space)'}
        onClick={() => (playing ? engine.pause() : void engine.play())}
        className="flex h-10 w-12 items-center justify-center rounded-md bg-accent text-on-accent transition-colors hover:bg-accent-hover active:translate-y-px"
      >
        {playing ? (
          <Pause size={20} strokeWidth={0} fill="currentColor" />
        ) : (
          <Play size={20} strokeWidth={0} fill="currentColor" className="translate-x-px" />
        )}
      </button>
      <IconButton
        label="Record"
        hint="Record (R): what you play on keys, pads or MIDI is written into the pattern"
        aria-pressed={recording}
        className={cx('size-9!', recording ? 'bg-record! text-well!' : 'text-record!')}
        onClick={() => void engine.setRecording(!recording)}
      >
        <span className="size-3.5 rounded-full bg-current" />
      </IconButton>
    </div>
  )
}

function Aids() {
  const loop = useTransport((s) => s.loop)
  const metronome = useTransport((s) => s.metronome)
  return (
    <div className="flex items-center gap-1 max-sm:gap-0">
      <IconButton
        label="Loop"
        hint={loop ? 'Loop is on (L): the pattern repeats' : 'Loop is off (L): the pattern plays once'}
        pressed={loop}
        onClick={() => engine.setLoop(!loop)}
      >
        <Repeat size={18} strokeWidth={1.75} />
      </IconButton>
      <IconButton
        label="Metronome"
        hint="Metronome (M). Never part of the output"
        pressed={metronome}
        onClick={() => engine.setMetronome(!metronome)}
      >
        <Metronome size={18} strokeWidth={1.75} />
      </IconButton>
    </div>
  )
}

function Field({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="flex flex-col">
      <span className="h-3.5 text-xs leading-3.5 text-ink-3">{label}</span>
      <span className="flex h-5.5 items-center">{children}</span>
    </div>
  )
}

/** Written by the engine's animation loop, never by React. */
function Position({ project }: { project: Project }) {
  const bars = useRef<HTMLSpanElement>(null)
  const time = useRef<HTMLSpanElement>(null)
  const { timeSignature, swing, bpm } = project

  useEffect(
    () =>
      engine.onFrame(({ tick }) => {
        const { bar, beat, step } = positionAt(removeSwing(tick, swing), timeSignature)
        const seconds = ticksToSeconds(tick, bpm)
        if (bars.current) bars.current.textContent = `${bar}.${beat}.${step}`
        if (time.current) time.current.textContent = `${seconds.toFixed(2)} s`
      }),
    [timeSignature, swing, bpm],
  )

  return (
    <div className="w-16" data-hint="Position: bar, beat, 16th">
      <Field label={<span ref={time} className="tabular">0.00 s</span>}>
        <span ref={bars} data-position className={cx('tabular', READOUT)}>
          1.1.1
        </span>
      </Field>
    </div>
  )
}

function Tempo({ project }: { project: Project }) {
  const taps = useRef<number[]>([])
  const tap = () => {
    const now = performance.now()
    // After two seconds of silence somebody is counting in a new tempo.
    if (now - (taps.current.at(-1) ?? 0) > 2000) taps.current = []
    taps.current.push(now)
    const bpm = tempoFromTaps(taps.current)
    if (bpm) edit('tempo', (p) => updateProject(p, { bpm: Math.round(bpm) }), 'tap')
  }
  return (
    <div className="flex items-center gap-2">
      <Field label="Tempo">
        <NumberField
          label="Tempo"
          value={project.bpm}
          min={BPM_MIN}
          max={BPM_MAX}
          digits={1}
          unit="BPM"
          hint="Tempo: drag up or down, or click to type"
          className={READOUT}
          onChange={(bpm, gesture) => edit('tempo', (p) => updateProject(p, { bpm }), gesture)}
        />
      </Field>
      <Button
        variant="quiet"
        className="h-7! bg-bar px-2! max-sm:hidden"
        data-hint="Tap along to the music to set the tempo"
        onPointerDown={tap}
        onKeyDown={(event) => event.key === 'Enter' && tap()}
      >
        Tap
      </Button>
    </div>
  )
}
