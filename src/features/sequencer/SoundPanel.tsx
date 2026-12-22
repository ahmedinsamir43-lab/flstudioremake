import type { Track } from '../../core/schema'
import { CutoffKnob, LengthKnob, LevelKnob, PanKnob, ReleaseKnob, TuneKnob } from '../instrument/knobs'
import { DecayKnob, DriveKnob } from '../instrument/BassPanel'
import { SoundSwitch } from '../instrument/SoundSwitch'
import { HEAD_WIDTH } from './geometry'

/** The sound of a track and how it is played. Sits below the track heads. */
export function SoundPanel({ track }: { track: Track }) {
  const { id, instrument } = track
  return (
    <div
      className="sticky left-0 z-10 flex shrink-0 flex-col gap-2 border-r border-line bg-panel px-3 py-2.5"
      style={{ width: HEAD_WIDTH }}
    >
      <SoundSwitch track={track} />
      <div className="flex justify-between px-1">
        <LevelKnob track={track} />
        <PanKnob track={track} />
        {instrument.type === 'sampler' ? (
          <>
            <TuneKnob trackId={id} sampler={instrument} />
            <LengthKnob trackId={id} sampler={instrument} />
          </>
        ) : instrument.type === 'bass808' ? (
          <>
            <DriveKnob trackId={id} bass={instrument} />
            <DecayKnob trackId={id} bass={instrument} />
          </>
        ) : (
          <>
            <CutoffKnob trackId={id} synth={instrument} />
            <ReleaseKnob trackId={id} synth={instrument} />
          </>
        )}
      </div>
    </div>
  )
}
