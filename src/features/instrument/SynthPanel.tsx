import { updateSynth } from '../../core/commands'
import { FILTER_TYPES, LFO_TARGETS, WAVES, type SynthInstrument, type Wave } from '../../core/schema'
import { edit } from '../../state/projectStore'
import { Knob } from '../../ui/Knob'
import { Segmented } from '../../ui/controls'
import { cx } from '../../ui/cx'
import { EnvelopeCurve } from './EnvelopeCurve'
import { CutoffKnob, formatSemitones, formatShare, formatTime, ReleaseKnob } from './knobs'
import { PanelSection } from './PanelSection'

interface Props {
  trackId: string
  synth: SynthInstrument
}

const FILTER_LABELS = {
  low: { label: 'Low', hint: 'Low-pass: takes the highs away, the usual way to make a sound darker' },
  band: { label: 'Band', hint: 'Band-pass: only what lies around the cutoff, like a small radio' },
  high: { label: 'High', hint: 'High-pass: takes the lows away and makes room for the bass' },
} as const
const LFO_LABELS = {
  pitch: { label: 'Pitch', hint: 'Vibrato: the pitch swings up and down' },
  filter: { label: 'Filter', hint: 'Wobble: the filter opens and closes' },
  level: { label: 'Level', hint: 'Tremolo: louder and quieter in turn' },
} as const

/** All settings of the synthesizer, in the order the sound takes through it. */
export function SynthPanel({ trackId, synth }: Props) {
  const { oscillators, filter, envelope, lfo } = synth
  const change = (label: string, next: (s: SynthInstrument) => SynthInstrument, gesture?: string) =>
    edit(label, (p) => updateSynth(p, trackId, next), gesture)

  return (
    <>
      {oscillators.map((osc, index) => {
        const name = `Oscillator ${index + 1}`
        const set = (patch: Partial<typeof osc>, gesture?: string) =>
          change(
            'oscillator',
            (s) => {
              const next: SynthInstrument['oscillators'] = [...s.oscillators]
              next[index] = { ...next[index]!, ...patch }
              return { ...s, oscillators: next }
            },
            gesture,
          )
        return (
          <PanelSection
            key={name}
            title={name}
            aside={
              <WavePicker label={`${name} wave`} value={osc.wave} onChange={(wave) => set({ wave })} />
            }
          >
            <Knobs>
              <Knob
                label="Level"
                value={osc.level}
                min={0}
                max={1}
                step={0.01}
                defaultValue={0.8}
                format={formatShare}
                onChange={(level, gesture) => set({ level }, gesture)}
              />
              <Knob
                label="Octave"
                value={osc.octave}
                min={-3}
                max={3}
                origin={0}
                defaultValue={0}
                format={(n) => (n > 0 ? `+${n}` : String(n))}
                onChange={(octave, gesture) => set({ octave }, gesture)}
              />
              <Knob
                label="Tune"
                value={osc.tune}
                min={-12}
                max={12}
                step={0.01}
                origin={0}
                defaultValue={0}
                format={(n) => formatSemitones(Number(n.toFixed(2)))}
                hint="Tune in semitones. A few hundredths apart from the other oscillator make the sound wider"
                onChange={(tune, gesture) => set({ tune }, gesture)}
              />
              {index === 0 ? (
                <Knob
                  label="Noise"
                  value={synth.noise}
                  min={0}
                  max={1}
                  step={0.01}
                  defaultValue={0}
                  format={formatShare}
                  hint="Breath and hiss on top of both oscillators"
                  onChange={(noise, gesture) => change('noise', (s) => ({ ...s, noise }), gesture)}
                />
              ) : (
                <span className="w-10" />
              )}
            </Knobs>
          </PanelSection>
        )
      })}

      <PanelSection title="Unison">
        <Knobs>
          <Knob
            label="Voices"
            value={synth.unison}
            min={1}
            max={7}
            defaultValue={1}
            format={String}
            hint="Copies that play the same note side by side"
            onChange={(unison, gesture) => change('unison', (s) => ({ ...s, unison }), gesture)}
          />
          <Knob
            label="Detune"
            value={synth.detune}
            min={0}
            max={100}
            defaultValue={12}
            format={(n) => `${n} ct`}
            hint="How far the copies are out of tune with each other, in hundredths of a semitone"
            onChange={(detune, gesture) => change('detune', (s) => ({ ...s, detune }), gesture)}
          />
          <Knob
            label="Glide"
            value={synth.glide}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0}
            format={(n) => (n === 0 ? 'Off' : formatTime(n))}
            hint="Slides from note to note where they touch. Needs One voice"
            onChange={(glide, gesture) => change('glide', (s) => ({ ...s, glide }), gesture)}
          />
          <Toggle
            label="One voice"
            hint="A new note takes over from the last one, for basses and leads"
            on={synth.mono}
            onChange={(mono) => change('one voice', (s) => ({ ...s, mono }))}
          />
        </Knobs>
      </PanelSection>

      <PanelSection
        title="Filter"
        aside={
          <Segmented
            label="Filter type"
            value={filter.type}
            onChange={(type) => change('filter type', (s) => ({ ...s, filter: { ...s.filter, type } }))}
            options={FILTER_TYPES.map((value) => ({ value, ...FILTER_LABELS[value] }))}
          />
        }
      >
        <Knobs>
          <CutoffKnob trackId={trackId} synth={synth} />
          <Knob
            label="Peak"
            value={filter.resonance}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.1}
            format={formatShare}
            hint="Resonance: how much the cutoff rings"
            onChange={(resonance, gesture) =>
              change('filter peak', (s) => ({ ...s, filter: { ...s.filter, resonance } }), gesture)
            }
          />
          <Knob
            label="Sweep"
            value={filter.sweep}
            min={-5}
            max={5}
            step={0.1}
            origin={0}
            defaultValue={0}
            format={(n) => `${n > 0 ? '+' : ''}${n.toFixed(1)} oct`}
            hint="Where the filter starts with every note, in octaves from the cutoff"
            onChange={(sweep, gesture) =>
              change('filter sweep', (s) => ({ ...s, filter: { ...s.filter, sweep } }), gesture)
            }
          />
          <Knob
            label="Fall"
            value={filter.decay}
            min={0.01}
            max={8}
            step={0.001}
            curve="log"
            defaultValue={0.3}
            format={formatTime}
            hint="How long the sweep takes to reach the cutoff"
            onChange={(decay, gesture) =>
              change('filter fall', (s) => ({ ...s, filter: { ...s.filter, decay } }), gesture)
            }
          />
        </Knobs>
      </PanelSection>

      <PanelSection title="Envelope">
        <EnvelopeCurve envelope={envelope} />
        <Knobs>
          {(['attack', 'decay'] as const).map((stage) => (
            <Knob
              key={stage}
              label={stage === 'attack' ? 'Attack' : 'Decay'}
              value={envelope[stage]}
              min={0.001}
              max={8}
              step={0.001}
              curve="log"
              defaultValue={stage === 'attack' ? 0.005 : 0.3}
              format={formatTime}
              hint={
                stage === 'attack'
                  ? 'How long a note takes to get loud'
                  : 'How long it takes to fall from there to the sustain level'
              }
              onChange={(value, gesture) =>
                change(stage, (s) => ({ ...s, envelope: { ...s.envelope, [stage]: value } }), gesture)
              }
            />
          ))}
          <Knob
            label="Sustain"
            value={envelope.sustain}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0.8}
            format={formatShare}
            hint="How loud a note stays while it is held"
            onChange={(sustain, gesture) =>
              change('sustain', (s) => ({ ...s, envelope: { ...s.envelope, sustain } }), gesture)
            }
          />
          <ReleaseKnob trackId={trackId} synth={synth} />
        </Knobs>
      </PanelSection>

      <PanelSection
        title="Movement"
        aside={
          <Segmented
            label="What moves"
            value={lfo.target}
            onChange={(target) => change('movement', (s) => ({ ...s, lfo: { ...s.lfo, target } }))}
            options={LFO_TARGETS.map((value) => ({ value, ...LFO_LABELS[value] }))}
          />
        }
      >
        <Knobs>
          <Knob
            label="Depth"
            value={lfo.depth}
            min={0}
            max={1}
            step={0.01}
            defaultValue={0}
            format={(n) => (n === 0 ? 'Off' : formatShare(n))}
            hint="How far it moves"
            onChange={(depth, gesture) =>
              change('movement', (s) => ({ ...s, lfo: { ...s.lfo, depth } }), gesture)
            }
          />
          <Knob
            label="Speed"
            value={lfo.rate}
            min={0.05}
            max={20}
            step={0.01}
            curve="log"
            defaultValue={4}
            format={(n) => `${n < 1 ? n.toFixed(2) : n.toFixed(1)} Hz`}
            hint="How often it moves in a second"
            onChange={(rate, gesture) =>
              change('movement', (s) => ({ ...s, lfo: { ...s.lfo, rate } }), gesture)
            }
          />
        </Knobs>
      </PanelSection>
    </>
  )
}

export const Knobs = ({ children }: { children: React.ReactNode }) => (
  <div className="grid grid-cols-4 justify-items-center">{children}</div>
)

interface ToggleProps {
  label: string
  hint: string
  on: boolean
  onChange: (on: boolean) => void
}

/** A switch the size of a knob, so it can stand in a row of them. */
export function Toggle({ label, hint, on, onChange }: ToggleProps) {
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      data-hint={hint}
      onClick={() => onChange(!on)}
      className="flex flex-col items-center gap-0.5 rounded-sm"
    >
      <span className="flex h-[38px] items-center">
        <span className={cx('flex h-5 w-9 rounded-sm bg-well p-0.5', on && 'justify-end')}>
          <span className={cx('h-4 w-4 rounded-xs transition-colors', on ? 'bg-track' : 'bg-pad')} />
        </span>
      </span>
      <span className="text-xs whitespace-nowrap text-ink-2">{label}</span>
      <span className="text-xs text-ink-3">{on ? 'On' : 'Off'}</span>
    </button>
  )
}

/** One period of each wave, as an oscilloscope shows it. */
const WAVE_PATHS: Record<Wave, string> = {
  sine: 'M1 7 C3 -1 7 -1 9 7 S15 15 17 7',
  triangle: 'M1 7 L5 1.5 L13 12.5 L17 7',
  saw: 'M1 12.5 L9 1.5 V12.5 L17 1.5 V12.5',
  square: 'M1 12.5 V1.5 H9 V12.5 H17 V1.5',
}
const WAVE_HINTS: Record<Wave, string> = {
  sine: 'Sine: a pure tone, good for sub',
  triangle: 'Triangle: soft and hollow',
  saw: 'Saw: bright and full, the classic synthesizer sound',
  square: 'Square: hollow and strong, like an old game',
}

function WavePicker(props: { label: string; value: Wave; onChange: (wave: Wave) => void }) {
  return (
    <div role="group" aria-label={props.label} className="flex rounded-md bg-well p-0.5">
      {WAVES.map((wave) => (
        <button
          key={wave}
          type="button"
          aria-label={wave}
          aria-pressed={wave === props.value}
          data-hint={WAVE_HINTS[wave]}
          onClick={() => props.onChange(wave)}
          className={cx(
            'flex h-7 w-8 items-center justify-center rounded-sm transition-colors',
            wave === props.value ? 'bg-raised text-ink' : 'text-ink-3 hover:text-ink',
          )}
        >
          <svg width="18" height="14" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
            <path d={WAVE_PATHS[wave]} strokeLinejoin="round" />
          </svg>
        </button>
      ))}
    </div>
  )
}
