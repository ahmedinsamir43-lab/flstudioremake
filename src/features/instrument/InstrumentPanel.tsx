import type { Instrument, Track } from '../../core/schema'
import { findSound } from '../../library/catalog'
import { BassPanel } from './BassPanel'
import { ChannelSection } from './ChannelSection'
import { LevelKnob, PanKnob } from './knobs'
import { PanelSection } from './PanelSection'
import { SamplerPanel } from './SamplerPanel'
import { SoundSwitch } from './SoundSwitch'
import { SynthPanel } from './SynthPanel'
import { Knobs } from './Toggle'

const TITLES: Record<Instrument['type'], string> = {
  sampler: 'Sampler',
  synth: 'Synthesizer',
  bass808: '808',
}

/** Everything that shapes the sound of one track. */
export function InstrumentPanel({ track }: { track: Track }) {
  const { id, instrument } = track
  const sound = findSound(instrument.soundId)
  return (
    <>
      <PanelSection
        title={TITLES[instrument.type]}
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
      ) : instrument.type === 'bass808' ? (
        <BassPanel trackId={id} bass={instrument} />
      ) : (
        <SamplerPanel track={track} sampler={instrument} />
      )}
      <ChannelSection track={track} />
    </>
  )
}
