import { updateSampler } from '../../core/commands'
import type { SamplerInstrument, Track } from '../../core/schema'
import { findSound } from '../../library/catalog'
import { edit } from '../../state/projectStore'
import { LengthKnob, LevelKnob, PanKnob, TuneKnob } from './knobs'
import { PanelSection } from './PanelSection'
import { SoundSwitch } from './SoundSwitch'
import { Knobs, SynthPanel, Toggle } from './SynthPanel'

/** Everything that shapes the sound of one track. */
export function InstrumentPanel({ track }: { track: Track }) {
  const { id, instrument } = track
  const sound = findSound(instrument.soundId)
  return (
    <>
      <PanelSection
        title={instrument.type === 'synth' ? 'Synthesizer' : 'Sampler'}
        aside={<span className="truncate text-xs text-ink-3">{sound?.category}</span>}
      >
        <SoundSwitch track={track} />
        <div className="mt-3">
          <Knobs>
            <LevelKnob track={track} />
            <PanKnob track={track} />
          </Knobs>
        </div>
      </PanelSection>
      {instrument.type === 'synth' ? (
        <SynthPanel trackId={id} synth={instrument} />
      ) : (
        <SamplerPanel trackId={id} sampler={instrument} />
      )}
    </>
  )
}

function SamplerPanel({ trackId, sampler }: { trackId: string; sampler: SamplerInstrument }) {
  return (
    <PanelSection title="Playback">
      <Knobs>
        <TuneKnob trackId={trackId} sampler={sampler} />
        <LengthKnob trackId={trackId} sampler={sampler} />
        <Toggle
          label="Hold"
          hint="Notes end when they end. Off, every note rings out, however short it is"
          on={sampler.gate}
          onChange={(gate) => edit('hold', (p) => updateSampler(p, trackId, { gate }))}
        />
        <Toggle
          label="One voice"
          hint="A new note cuts the last one, as an 808 should"
          on={sampler.mono}
          onChange={(mono) => edit('one voice', (p) => updateSampler(p, trackId, { mono }))}
        />
      </Knobs>
    </PanelSection>
  )
}
