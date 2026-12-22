import { velocityToGain } from '../../core/gain'
import type { BassInstrument, Instrument } from '../../core/schema'
import { noiseSource } from '../../library/dsp/primitives'
import { constant, releaseConstant, shape } from './envelope'
import { Fader, type Touch, type Voice } from './voice'

/** As loud as the 808s in the library. */
const LEVEL = 0.8
/** How far a note starts above its pitch with all the punch there is, in cents. */
const PUNCH_REACH = 3600
const CLICK_SECONDS = 0.02

const HARDEST = 22

/** How hard the sine is pushed into the bend, and what brings it back to about the same loudness. */
export function driveOf(drive: number): { push: number; level: number } {
  const push = 0.02 + drive ** 2 * (HARDEST - 0.02)
  return { push, level: (1 / Math.tanh(push)) * (1 - 0.38 * Math.sqrt(drive)) }
}

/** One bend for all, because a shaper cannot get another one while it sounds. The push before it varies. */
const BEND = Float32Array.from({ length: 4097 }, (_, i) => Math.tanh((i / 2048 - 1) * HARDEST))

const ticks = new WeakMap<BaseAudioContext, AudioBuffer>()
function tickOf(ctx: BaseAudioContext): AudioBuffer {
  let buffer = ticks.get(ctx)
  if (!buffer) {
    const next = noiseSource(808)
    const length = Math.round(CLICK_SECONDS * ctx.sampleRate)
    buffer = new AudioBuffer({ length, sampleRate: ctx.sampleRate })
    const fall = ctx.sampleRate * 0.003
    buffer.copyToChannel(
      Float32Array.from({ length }, (_, i) => next() * Math.exp(-i / fall)),
      0,
    )
    ticks.set(ctx, buffer)
  }
  return buffer
}

/**
 * One note of the 808:
 *
 *   sine -> envelope -> drive -> tone -> force -> end
 *
 * The envelope comes before the drive, as in the real thing: a loud note
 * growls, and gets cleaner while it dies away.
 *
 * @param from Pitch to glide from, if there is one.
 */
export function playBass(
  ctx: BaseAudioContext,
  bass: BassInstrument,
  { pitch, velocity, at, seconds }: Touch,
  ended: () => void,
  from: number | null = null,
): Voice {
  // Without a key to hold it, a note has to die away, or it would never end.
  const envelope = bass.gate ? bass.envelope : { ...bass.envelope, sustain: 0 }
  const hertz = (p: BassInstrument) => 440 * 2 ** ((pitch - 69 + p.tune) / 12)
  const sine = new OscillatorNode(ctx, { frequency: hertz(bass) })
  const glides = from !== null && bass.glide > 0
  if (glides) {
    sine.detune.setValueAtTime((from - pitch) * 100, at)
    sine.detune.linearRampToValueAtTime(0, at + bass.glide)
  } else if (bass.punch > 0) {
    // A slide has no second attack, only a fresh note gets the punch.
    sine.detune.setValueAtTime(bass.punch * PUNCH_REACH, at)
    sine.detune.setTargetAtTime(0, at, constant(bass.drop))
  }
  const amp = new GainNode(ctx, { gain: 0 })
  shape(amp.gain, envelope, 1, at)
  const { push, level } = driveOf(bass.drive)
  const before = new GainNode(ctx, { gain: push / HARDEST })
  const after = new GainNode(ctx, { gain: level })
  const tone = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0, frequency: bass.tone })
  const force = new GainNode(ctx, { gain: velocityToGain(velocity) * LEVEL })
  sine
    .connect(amp)
    .connect(before)
    .connect(new WaveShaperNode(ctx, { curve: BEND }))
    .connect(after)
    .connect(tone)
    .connect(force)

  const sources: AudioScheduledSourceNode[] = [sine]
  if (bass.click > 0 && !glides) {
    const tick = new AudioBufferSourceNode(ctx, { buffer: tickOf(ctx) })
    const filter = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 2600, Q: 0.7 })
    tick
      .connect(filter)
      .connect(new GainNode(ctx, { gain: bass.click * 0.9 }))
      .connect(force)
    sources.push(tick)
  }
  const fader = new Fader(ctx, sources)
  force.connect(fader.node)
  for (const source of sources) source.start(at)
  sine.onended = ended

  const release = (time: number) => {
    if (bass.gate) fader.fade(time, releaseConstant(envelope.release))
  }
  if (seconds !== null) release(at + seconds)
  // Nothing is left of a note without sustain once it has decayed, however long the key is down.
  if (envelope.sustain === 0) {
    fader.fade(at + envelope.attack + envelope.decay * 2.2, 0.02)
  }

  const move = (param: AudioParam, value: number) => param.setTargetAtTime(value, ctx.currentTime, 0.015)
  return {
    output: fader.node,
    startsAt: at,
    get endsAt() {
      return fader.endsAt
    },
    release,
    cut: (time) => fader.cut(time),
    update(instrument: Instrument) {
      if (instrument.type !== 'bass808') return
      move(sine.frequency, hertz(instrument))
      move(tone.frequency, instrument.tone)
      const next = driveOf(instrument.drive)
      move(before.gain, next.push / HARDEST)
      move(after.gain, next.level)
    },
  }
}
