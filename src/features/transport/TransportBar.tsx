import { Metronome, Pause, Play, Repeat, Volume2 } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { useTransport } from '../../app/hooks'
import { engine } from '../../app/services'
import { updateProject } from '../../core/commands'
import { formatDb } from '../../core/gain'
import {
  BPM_MAX,
  BPM_MIN,
  GAIN_MAX_DB,
  GAIN_MIN_DB,
  SWING_MAX,
  SWING_MIN,
  type Project,
} from '../../core/schema'
import { positionAt, removeSwing, tempoFromTaps, ticksToSeconds } from '../../core/timing'
import { edit } from '../../state/projectStore'
import { Button, IconButton } from '../../ui/Button'
import { Fader, Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { NumberField } from '../../ui/NumberField'
import { OutputStrip } from './OutputStrip'

export function TransportBar({ project }: { project: Project }) {
  return (
    <footer
      aria-label="Transport"
      className="grid min-h-18 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-x-6 gap-y-2 border-t border-line-strong bg-panel px-4 max-xl:grid-cols-[auto_1fr_auto] max-wide:grid-cols-[1fr_auto] max-wide:py-2.5"
    >
      <div className="flex min-w-0 items-center gap-6 max-sm:gap-4">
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
            className="font-stamp text-2xl leading-none font-medium"
            onChange={(swing, gesture) => edit('swing', (p) => updateProject(p, { swing }), gesture)}
          />
        </Field>
      </div>
      <Controls />
      <div className="flex min-w-0 items-center justify-end gap-5">
        <OutputStrip />
        <label className="flex items-center gap-2 text-ink-3 max-sm:hidden">
          <Volume2 size={16} strokeWidth={1.75} aria-hidden />
          <Fader
            label="Master volume"
            hint={`Master volume: ${formatDb(project.master.gainDb)}`}
            className="w-32"
            value={project.master.gainDb}
            min={GAIN_MIN_DB}
            max={GAIN_MAX_DB}
            step={0.5}
            onChange={(gainDb) =>
              edit('master volume', (p) => updateProject(p, { master: { gainDb } }), 'master')
            }
          />
        </label>
      </div>
    </footer>
  )
}

function Controls() {
  const status = useTransport((s) => s.status)
  const recording = useTransport((s) => s.recording)
  const loop = useTransport((s) => s.loop)
  const metronome = useTransport((s) => s.metronome)
  const playing = status === 'playing'

  return (
    <div className="flex items-center justify-center gap-2 max-wide:order-last max-wide:col-span-2">
      <IconButton
        label="Metronome"
        hint="Metronome (M). Never part of the output"
        pressed={metronome}
        onClick={() => engine.setMetronome(!metronome)}
      >
        <Metronome size={18} strokeWidth={1.75} />
      </IconButton>
      <IconButton
        label="Loop"
        hint={loop ? 'Loop is on (L): the pattern repeats' : 'Loop is off (L): the pattern plays once'}
        pressed={loop}
        onClick={() => engine.setLoop(!loop)}
      >
        <Repeat size={18} strokeWidth={1.75} />
      </IconButton>
      <IconButton
        label="Stop"
        hint="Stop and go back to the start (Space)"
        className="ml-2 size-10!"
        onClick={() => engine.stop()}
      >
        <span className="size-3.5 rounded-[2px] bg-current" />
      </IconButton>
      <button
        type="button"
        aria-label={playing ? 'Pause' : 'Play'}
        data-hint={playing ? 'Pause here' : 'Play (Space)'}
        onClick={() => (playing ? engine.pause() : void engine.play())}
        className="flex size-12 items-center justify-center rounded-lg bg-accent text-on-accent transition-colors hover:bg-accent-hover active:translate-y-px"
      >
        {playing ? (
          <Pause size={22} strokeWidth={0} fill="currentColor" />
        ) : (
          <Play size={22} strokeWidth={0} fill="currentColor" className="translate-x-px" />
        )}
      </button>
      <IconButton
        label="Record"
        hint="Record (R): play tracks with the keys 1 to 9, hits land on the nearest step"
        aria-pressed={recording}
        className={cx('mr-2 size-10!', recording ? 'bg-record! text-panel!' : 'text-record!')}
        onClick={() => void engine.setRecording(!recording)}
      >
        <span className="size-3.5 rounded-full bg-current" />
      </IconButton>
      <Segmented
        label="Playback mode"
        value="pattern"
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
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs leading-none text-ink-3">{label}</span>
      {children}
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
    <div className="flex w-20 flex-col gap-1" data-hint="Position: bar, beat, 16th">
      <span ref={time} className="tabular text-xs leading-none text-ink-3">
        0.00 s
      </span>
      <span ref={bars} data-position className="tabular font-stamp text-2xl leading-none font-medium">
        1.1.1
      </span>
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
    <div className="flex items-end gap-2">
      <Field label="Tempo">
        <NumberField
          label="Tempo"
          value={project.bpm}
          min={BPM_MIN}
          max={BPM_MAX}
          digits={1}
          unit="BPM"
          hint="Tempo: drag up or down, or click to type"
          className="font-stamp text-2xl leading-none font-medium"
          onChange={(bpm, gesture) => edit('tempo', (p) => updateProject(p, { bpm }), gesture)}
        />
      </Field>
      <Button
        variant="quiet"
        className="h-7! px-2! max-sm:hidden"
        data-hint="Tap along to the music to set the tempo"
        onPointerDown={tap}
        onKeyDown={(event) => event.key === 'Enter' && tap()}
      >
        Tap
      </Button>
    </div>
  )
}
