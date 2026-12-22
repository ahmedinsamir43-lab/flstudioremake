import { velocityToGain } from '../../core/gain'
import type { SamplerInstrument } from '../../core/schema'
import { Fader, type Touch, type Voice } from './voice'

/** Fade after the key goes up, when the sampler follows note lengths. */
const RELEASE = 0.03

type Settings = Pick<SamplerInstrument, 'tune' | 'length' | 'gate'>

/** Plays a buffer at the speed that gives the wanted pitch. */
export function playSample(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  rootPitch: number,
  { tune, length, gate }: Settings,
  { pitch, velocity, at, seconds }: Touch,
  ended: () => void,
): Voice {
  const rate = 2 ** ((pitch - rootPitch + tune) / 12)
  const level = velocityToGain(velocity)
  const source = new AudioBufferSourceNode(ctx, { buffer, playbackRate: rate })
  const envelope = new GainNode(ctx, { gain: level })
  const natural = (buffer.duration / rate) * length
  const fader = new Fader(ctx, [source], at + natural)
  source.connect(envelope).connect(fader.node)
  source.start(at)
  if (length < 1) {
    const fadeFrom = at + natural * 0.6
    envelope.gain.setValueAtTime(level, fadeFrom)
    envelope.gain.setTargetAtTime(0, fadeFrom, natural * 0.1)
    source.stop(at + natural)
  }
  source.onended = ended
  const release = (time: number) => {
    if (gate) fader.fade(time, RELEASE)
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
