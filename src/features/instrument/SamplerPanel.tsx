import { Scissors } from 'lucide-react'
import { useState } from 'react'
import { updateSampler } from '../../core/commands'
import { toggleLoop } from '../../core/sampler'
import type { SamplerInstrument, Track } from '../../core/schema'
import { edit } from '../../state/projectStore'
import { Button } from '../../ui/Button'
import { Knob } from '../../ui/Knob'
import { EnvelopeSection } from './EnvelopeSection'
import { formatTime, LengthKnob, SampleGainKnob, TuneKnob } from './knobs'
import { PanelSection } from './PanelSection'
import { SampleEditor } from './SampleEditor'
import { Knobs, Toggle } from './Toggle'

/** How a recording is played. Cutting it happens in the sample editor. */
export function SamplerPanel({ track, sampler }: { track: Track; sampler: SamplerInstrument }) {
  const trackId = track.id
  const [editing, setEditing] = useState(false)
  const change = (
    label: string,
    patch: Partial<Omit<SamplerInstrument, 'type' | 'soundId'>>,
    gesture?: string,
  ) => edit(label, (p) => updateSampler(p, trackId, patch), gesture)
  return (
    <>
      <PanelSection
        title="Sample"
        aside={
          <Button
            className="h-7!"
            data-hint="Cut, loop, fade and normalise the sample"
            onClick={() => setEditing(true)}
          >
            <Scissors size={14} strokeWidth={1.75} />
            Edit sample
          </Button>
        }
      >
        <Knobs>
          <TuneKnob trackId={trackId} sampler={sampler} />
          <LengthKnob trackId={trackId} sampler={sampler} />
          <SampleGainKnob trackId={trackId} sampler={sampler} />
          <Knob
            label="Glide"
            value={sampler.glide}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0}
            format={(n) => (n === 0 ? 'Off' : formatTime(n))}
            hint="Slides from note to note where they touch. Needs One voice"
            onChange={(glide, gesture) => change('glide', { glide }, gesture)}
          />
          <Toggle
            label="Hold"
            hint="Notes end when they end. Off, every note rings out, however short it is"
            on={sampler.gate}
            onChange={(gate) => change('hold', { gate })}
          />
          <Toggle
            label="One voice"
            hint="A new note cuts the last one, as an 808 should"
            on={sampler.mono}
            onChange={(mono) => change('one voice', { mono })}
          />
          <Toggle
            label="Reverse"
            hint="Plays the sample backwards"
            on={sampler.reverse}
            onChange={(reverse) => change('reverse', { reverse })}
          />
          <Toggle
            label="Loop"
            hint="Repeats a part of the sample while a note is held. Edit sample shows which"
            on={sampler.loop !== null}
            onChange={() => change('loop', toggleLoop(sampler))}
          />
        </Knobs>
      </PanelSection>
      <EnvelopeSection
        envelope={sampler.envelope}
        needsHold={!sampler.gate}
        onChange={(stage, value, gesture) =>
          change(stage, { envelope: { ...sampler.envelope, [stage]: value } }, gesture)
        }
      />
      {editing && <SampleEditor track={track} sampler={sampler} onClose={() => setEditing(false)} />}
    </>
  )
}
