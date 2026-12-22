import { updateChannel, updateSampler, updateSynth } from '../../core/commands'
import { formatDb } from '../../core/gain'
import { GAIN_MAX_DB, type SamplerInstrument, type SynthInstrument, type Track } from '../../core/schema'
import { edit } from '../../state/projectStore'
import { Knob } from '../../ui/Knob'

/** Ranges and wording of the knobs that show up in more than one place. */

export const formatShare = (share: number) => `${Math.round(share * 100)} %`
export const formatPan = (pan: number) =>
  Math.abs(pan) < 0.01 ? 'Centre' : `${Math.round(Math.abs(pan) * 100)} ${pan < 0 ? 'L' : 'R'}`
export const formatSemitones = (n: number) => `${n > 0 ? '+' : ''}${n} st`
export const formatTime = (seconds: number) =>
  seconds < 1 ? `${Math.round(seconds * 1000)} ms` : `${seconds.toFixed(1)} s`
export const formatHertz = (hertz: number) =>
  hertz < 1000 ? `${Math.round(hertz)} Hz` : `${(hertz / 1000).toFixed(1)} kHz`

interface KnobProps {
  track: Track
  size?: number
  compact?: boolean
}

export function LevelKnob({ track, ...props }: KnobProps) {
  return (
    <Knob
      {...props}
      label={props.compact ? `${track.name} level` : 'Level'}
      value={track.channel.gainDb}
      min={-36}
      max={GAIN_MAX_DB}
      step={0.5}
      defaultValue={0}
      format={formatDb}
      onChange={(gainDb, gesture) =>
        edit('level', (p) => updateChannel(p, track.id, { gainDb }), gesture)
      }
    />
  )
}

export function PanKnob({ track, ...props }: KnobProps) {
  return (
    <Knob
      {...props}
      label={props.compact ? `${track.name} pan` : 'Pan'}
      value={track.channel.pan}
      min={-1}
      max={1}
      step={0.01}
      origin={0}
      defaultValue={0}
      format={formatPan}
      onChange={(pan, gesture) => edit('pan', (p) => updateChannel(p, track.id, { pan }), gesture)}
    />
  )
}

interface SamplerProps {
  trackId: string
  sampler: SamplerInstrument
}

export const TuneKnob = ({ trackId, sampler }: SamplerProps) => (
  <Knob
    label="Tune"
    value={sampler.tune}
    min={-24}
    max={24}
    origin={0}
    defaultValue={0}
    format={formatSemitones}
    hint="Tune in semitones"
    onChange={(tune, gesture) => edit('tune', (p) => updateSampler(p, trackId, { tune }), gesture)}
  />
)

export const LengthKnob = ({ trackId, sampler }: SamplerProps) => (
  <Knob
    label="Length"
    value={sampler.length}
    min={0.02}
    max={1}
    step={0.01}
    defaultValue={1}
    format={formatShare}
    hint="How much of the sound plays before it fades"
    onChange={(length, gesture) => edit('length', (p) => updateSampler(p, trackId, { length }), gesture)}
  />
)

export const SampleGainKnob = ({ trackId, sampler }: SamplerProps) => (
  <Knob
    label="Gain"
    value={sampler.gainDb}
    min={-36}
    max={36}
    step={0.1}
    origin={0}
    defaultValue={0}
    format={formatDb}
    hint="Louder or quieter before everything else"
    onChange={(gainDb, gesture) => edit('sample gain', (p) => updateSampler(p, trackId, { gainDb }), gesture)}
  />
)

interface SynthProps {
  trackId: string
  synth: SynthInstrument
}

export const CutoffKnob = ({ trackId, synth }: SynthProps) => (
  <Knob
    label="Cutoff"
    value={synth.filter.cutoff}
    min={40}
    max={18000}
    step={1}
    curve="log"
    defaultValue={6000}
    format={formatHertz}
    hint="Where the filter starts to take away: turn down for darker"
    onChange={(cutoff, gesture) =>
      edit(
        'cutoff',
        (p) => updateSynth(p, trackId, (s) => ({ ...s, filter: { ...s.filter, cutoff } })),
        gesture,
      )
    }
  />
)

export const ReleaseKnob = ({ trackId, synth }: SynthProps) => (
  <Knob
    label="Release"
    value={synth.envelope.release}
    min={0.01}
    max={8}
    step={0.001}
    curve="log"
    defaultValue={0.2}
    format={formatTime}
    hint="How long a note rings on after its end"
    onChange={(release, gesture) =>
      edit(
        'release',
        (p) => updateSynth(p, trackId, (s) => ({ ...s, envelope: { ...s.envelope, release } })),
        gesture,
      )
    }
  />
)
