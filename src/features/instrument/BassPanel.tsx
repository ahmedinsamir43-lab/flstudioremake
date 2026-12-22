import { useMemo } from 'react'
import { driveOf } from '../../audio/instruments/bass808'
import { updateBass } from '../../core/commands'
import type { BassInstrument } from '../../core/schema'
import { edit } from '../../state/projectStore'
import { Knob } from '../../ui/Knob'
import { EnvelopeSection } from './EnvelopeSection'
import { formatHertz, formatSemitones, formatShare, formatTime } from './knobs'
import { PanelSection } from './PanelSection'
import { Knobs, Toggle } from './Toggle'

interface Props {
  trackId: string
  bass: BassInstrument
}

type Change = Parameters<typeof updateBass>[2]

/** The 808, in the order a note goes through it: strike, tone, slide, envelope. */
export function BassPanel({ trackId, bass }: Props) {
  const change = (label: string, patch: Change, gesture?: string) =>
    edit(label, (p) => updateBass(p, trackId, patch), gesture)
  return (
    <>
      <PanelSection title="Strike">
        <BassScope bass={bass} />
        <Knobs>
          <Knob
            label="Pitch"
            value={bass.tune}
            min={-24}
            max={24}
            origin={0}
            defaultValue={0}
            format={formatSemitones}
            hint="Tune in semitones"
            onChange={(tune, gesture) => change('pitch', { tune }, gesture)}
          />
          <Knob
            label="Punch"
            value={bass.punch}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.5}
            format={formatShare}
            hint="How far above its pitch a note starts, like the beater of a kick"
            onChange={(punch, gesture) => change('punch', { punch }, gesture)}
          />
          <Knob
            label="Drop"
            value={bass.drop}
            min={0.005}
            max={0.5}
            step={0.001}
            curve="log"
            defaultValue={0.06}
            format={formatTime}
            hint="How long it takes to fall to its pitch"
            onChange={(drop, gesture) => change('drop', { drop }, gesture)}
          />
          <Knob
            label="Click"
            value={bass.click}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.2}
            format={formatShare}
            hint="The short tick at the start, so it can be heard on small speakers"
            onChange={(click, gesture) => change('click', { click }, gesture)}
          />
        </Knobs>
      </PanelSection>

      <PanelSection title="Tone and slide">
        <Knobs>
          <DriveKnob trackId={trackId} bass={bass} />
          <Knob
            label="Tone"
            value={bass.tone}
            min={80}
            max={18000}
            step={1}
            curve="log"
            defaultValue={4000}
            format={formatHertz}
            hint="Takes the top off the distortion: turn down for a rounder sound"
            onChange={(tone, gesture) => change('tone', { tone }, gesture)}
          />
          <Knob
            label="Glide"
            value={bass.glide}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.08}
            format={(n) => (n === 0 ? 'Off' : formatTime(n))}
            hint="Slides to the next note where two notes touch or overlap. Needs One voice"
            onChange={(glide, gesture) => change('glide', { glide }, gesture)}
          />
          <Toggle
            label="One voice"
            hint="A new note cuts the last one, as an 808 should"
            on={bass.mono}
            onChange={(mono) => change('one voice', { mono })}
          />
          <Toggle
            label="Hold"
            hint="Notes end when they end. Off, every note rings until it has decayed"
            on={bass.gate}
            onChange={(gate) => change('hold', { gate })}
          />
        </Knobs>
      </PanelSection>

      <EnvelopeSection
        envelope={bass.gate ? bass.envelope : { ...bass.envelope, sustain: 0 }}
        needsHold={!bass.gate}
        onChange={(stage, value, gesture) => change(stage, { envelope: { [stage]: value } }, gesture)}
      />
    </>
  )
}

export const DriveKnob = ({ trackId, bass }: Props) => (
  <Knob
    label="Drive"
    value={bass.drive}
    min={0}
    max={1}
    step={0.01}
    defaultValue={0.2}
    format={formatShare}
    hint="Distortion: from a clean sine to a wall"
    onChange={(drive, gesture) => edit('drive', (p) => updateBass(p, trackId, { drive }), gesture)}
  />
)

export const DecayKnob = ({ trackId, bass }: Props) => (
  <Knob
    label="Decay"
    value={bass.envelope.decay}
    min={0.05}
    max={8}
    step={0.001}
    curve="log"
    defaultValue={1.6}
    format={formatTime}
    hint="How long the 808 rings"
    onChange={(decay, gesture) =>
      edit('decay', (p) => updateBass(p, trackId, { envelope: { decay } }), gesture)
    }
  />
)

const WIDTH = 240
const HEIGHT = 56
const POINTS = 480
/** Slow enough to see the single waves. What counts is the shape. */
const SPAN = 0.16
const HERTZ = 62

/** The start of a note, drawn from the same numbers it is played with. */
function BassScope({ bass }: { bass: BassInstrument }) {
  const { punch, drop, drive, envelope } = bass
  const path = useMemo(() => {
    const { push, level } = driveOf(drive)
    let phase = 0
    const points: string[] = []
    for (let i = 0; i <= POINTS; i++) {
      const t = (i / POINTS) * SPAN
      const octaves = punch * 3 * Math.exp((-4 * t) / drop)
      phase += HERTZ * 2 ** octaves * (SPAN / POINTS)
      const amp =
        t < envelope.attack
          ? t / envelope.attack
          : envelope.sustain +
            (1 - envelope.sustain) * Math.exp((-4 * (t - envelope.attack)) / envelope.decay)
      const y = Math.tanh(Math.sin(phase * 2 * Math.PI) * amp * push) * level
      points.push(
        `${((i / POINTS) * WIDTH).toFixed(1)} ${(HEIGHT / 2 - y * (HEIGHT / 2 - 5)).toFixed(1)}`,
      )
    }
    return `M${points.join('L')}`
  }, [punch, drop, drive, envelope])
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      className="mb-2 h-14 w-full rounded-sm bg-well"
      aria-hidden
    >
      <path
        d={path}
        fill="none"
        stroke="var(--track)"
        strokeWidth="1.75"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
