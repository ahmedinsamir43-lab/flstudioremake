import type { Envelope } from '../../core/schema'
import { Knob } from '../../ui/Knob'
import { EnvelopeCurve } from './EnvelopeCurve'
import { formatShare, formatTime } from './knobs'
import { PanelSection } from './PanelSection'
import { Knobs } from './Toggle'

interface Props {
  envelope: Envelope
  /** The end of a note does nothing now, so neither does what depends on it. */
  needsHold?: boolean
  onChange: (stage: keyof Envelope, value: number, gesture: string) => void
}

const STAGES = [
  ['attack', 'Attack', 0.005, 'How long a note takes to get loud'],
  ['decay', 'Decay', 0.3, 'How long it takes to fall from there to the sustain level'],
  ['sustain', 'Sustain', 0.8, 'How loud a note stays while it is held'],
  ['release', 'Release', 0.2, 'How long a note rings on after its end'],
] as const

/** The course of a note, the same for every instrument that has one. */
export function EnvelopeSection({ envelope, needsHold, onChange }: Props) {
  return (
    <PanelSection title="Envelope">
      <EnvelopeCurve envelope={envelope} />
      <Knobs>
        {STAGES.map(([stage, label, defaultValue, hint]) =>
          stage === 'sustain' ? (
            <Knob
              key={stage}
              label={label}
              value={envelope.sustain}
              min={0}
              max={1}
              step={0.01}
              defaultValue={defaultValue}
              format={formatShare}
              hint={needsHold ? `${hint}. Needs Hold` : hint}
              onChange={(value, gesture) => onChange(stage, value, gesture)}
            />
          ) : (
            <Knob
              key={stage}
              label={label}
              value={envelope[stage]}
              min={0.001}
              max={8}
              step={0.001}
              curve="log"
              defaultValue={defaultValue}
              format={formatTime}
              hint={stage === 'release' && needsHold ? `${hint}. Needs Hold` : hint}
              onChange={(value, gesture) => onChange(stage, value, gesture)}
            />
          ),
        )}
      </Knobs>
    </PanelSection>
  )
}
