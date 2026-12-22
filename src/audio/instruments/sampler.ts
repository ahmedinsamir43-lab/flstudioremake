import { velocityToGain } from '../../core/gain'
import type { SamplerInstrument } from '../../core/schema'
import type { Zone } from '../sampleBank'
import { Fader, type Touch, type Voice } from './voice'

/** Fade after the key goes up, when the sampler follows note lengths. */
const RELEASE = 0.03

type Settings = Pick<SamplerInstrument, 'tune' | 'length' | 'gate'>

/** What the sound itself wants, whatever the knobs say. */
interface Nature {
  release?: number
  dynamic?: boolean
}

/** A soft note leaves the overtones out. At full force everything gets through. */
const brightness = (velocity: number) => 1100 * 2 ** ((velocity / 127) * 4.2)

/** Plays a recording at the speed that gives the wanted pitch. */
export function playSample(
  ctx: BaseAudioContext,
  { buffer, root, loop }: Zone,
  { tune, length, gate }: Settings,
  { release: tail = RELEASE, dynamic = false }: Nature,
  { pitch, velocity, at, seconds }: Touch,
  ended: () => void,
): Voice {
  const rate = 2 ** ((pitch - root + tune) / 12)
  const level = velocityToGain(velocity)
  const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate })
  // A shortened note never gets to the part that repeats.
  const holds = loop !== null && gate && length === 1
  if (holds) {
    source.loop = true
    source.loopStart = loop.start
    source.loopEnd = loop.end
  }
  const envelope = new GainNode(ctx, { gain: level })
  const natural = holds ? Infinity : (buffer.duration / rate) * length
  const fader = new Fader(ctx, [source], at + natural)
  if (dynamic) {
    const filter = new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0, frequency: brightness(velocity) })
    source.connect(filter).connect(envelope).connect(fader.node)
  } else source.connect(envelope).connect(fader.node)
  source.start(at)
  // A held sound that is not held has no end of its own, so it gets one.
  const fades = length < 1 || (loop !== null && !holds)
  if (fades) {
    const fadeFrom = at + natural * 0.6
    envelope.gain.setValueAtTime(level, fadeFrom)
    envelope.gain.setTargetAtTime(0, fadeFrom, natural * 0.1)
    source.stop(at + natural)
  }
  source.onended = ended
  const release = (time: number) => {
    if (gate) fader.fade(time, tail)
  }
  if (seconds !== null) release(at + seconds)
  return {
    output: fader.node,
    startsAt: at,
    get endsAt() {
      return fader.endsAt
    },
    release,
    cut: (time) => fader.cut(time),
  }
}
