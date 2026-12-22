import { dbToGain, velocityToGain } from '../../core/gain'
import type { SamplerInstrument, Span } from '../../core/schema'
import type { Zone } from '../sampleBank'
import { releaseConstant, shape } from './envelope'
import { Fader, type Touch, type Voice } from './voice'

/** Seconds that take the click out of a cut through the middle of a wave. */
const SOFT_START = 0.0015
const SOFT_END = 0.004

/** A soft note leaves the overtones out. At full force everything gets through. */
const brightness = (velocity: number) => 1100 * 2 ** ((velocity / 127) * 4.2)

const backwards = new WeakMap<AudioBuffer, AudioBuffer>()
function reversed(buffer: AudioBuffer): AudioBuffer {
  let copy = backwards.get(buffer)
  if (!copy) {
    const { length, numberOfChannels, sampleRate } = buffer
    copy = new AudioBuffer({ length, numberOfChannels, sampleRate })
    for (let channel = 0; channel < numberOfChannels; channel++) {
      copy.copyToChannel(buffer.getChannelData(channel).slice().reverse(), channel)
    }
    backwards.set(buffer, copy)
  }
  return copy
}

/** Seconds of playing it takes to get through a stretch while the speed glides from one rate to another. */
function playingTime(stretch: number, from: number, to: number, glide: number): number {
  if (!glide || from === to) return stretch / to
  const covered = (glide * (to - from)) / Math.log(to / from)
  if (covered < stretch) return glide + (stretch - covered) / to
  return (Math.log(1 + (stretch * Math.log(to / from)) / (glide * from)) * glide) / Math.log(to / from)
}

/**
 * Plays a recording at the speed that gives the wanted pitch.
 *
 * @param from Pitch to glide from, if there is one.
 */
export function playSample(
  ctx: BaseAudioContext,
  { buffer, root, loop: ownLoop }: Zone,
  settings: SamplerInstrument,
  isDynamic: boolean,
  { pitch, velocity, at, seconds }: Touch,
  ended: () => void,
  from: number | null = null,
): Voice {
  const { tune, length, gate, region, reverse, envelope, glide } = settings
  const whole = buffer.duration
  // In a reversed recording everything is measured from the other end.
  const inSeconds = ({ start, end }: Span): Span =>
    reverse ? { start: (1 - end) * whole, end: (1 - start) * whole } : { start: start * whole, end: end * whole }
  const cut = inSeconds(region)

  const repeats = settings.loop
    ? inSeconds(settings.loop)
    : ownLoop && inSeconds({ start: ownLoop.start / whole, end: ownLoop.end / whole })
  const loop = repeats && { start: Math.max(repeats.start, cut.start), end: Math.min(repeats.end, cut.end) }
  // A shortened note never gets to the part that repeats.
  const holds = loop !== null && loop.end - loop.start > 0.0005 && gate && length === 1

  const rateOf = (p: number) => 2 ** ((p - root + tune) / 12)
  const rate = rateOf(pitch)
  const first = from !== null && glide > 0 ? rateOf(from) : rate
  const source = new AudioBufferSourceNode(ctx, {
    buffer: reverse ? reversed(buffer) : buffer,
    playbackRate: rate,
  })
  if (first !== rate) {
    source.playbackRate.setValueAtTime(first, at)
    source.playbackRate.exponentialRampToValueAtTime(rate, at + glide)
  }
  if (holds) {
    source.loop = true
    source.loopStart = loop.start
    source.loopEnd = loop.end
  }

  const amp = new GainNode(ctx, { gain: 0 })
  shape(amp.gain, envelope, velocityToGain(velocity) * dbToGain(settings.gainDb), at, true)
  let last: AudioNode = source.connect(amp)
  if (isDynamic) {
    last = last.connect(
      new BiquadFilterNode(ctx, { type: 'lowpass', Q: 0, frequency: brightness(velocity) }),
    )
  }

  const full = playingTime(cut.end - cut.start, first, rate, glide)
  const natural = holds ? Infinity : full * length
  const fadeIn = Math.min(settings.fadeIn || (region.start > 0 || reverse ? SOFT_START : 0), full)
  const isTrimmed = region.end < 1 || reverse
  // A sound that could be held but is not has no end of its own.
  const fadeOut = settings.fadeOut || (isTrimmed ? SOFT_END : ownLoop ? full * 0.2 : 0)
  if (fadeIn || length < 1 || (!holds && fadeOut)) {
    const edges = new GainNode(ctx, { gain: fadeIn ? 0 : 1 })
    if (fadeIn) {
      edges.gain.setValueAtTime(0, at)
      edges.gain.linearRampToValueAtTime(1, at + fadeIn)
    }
    if (length < 1) {
      const fadeFrom = at + Math.max(fadeIn, natural * 0.6)
      edges.gain.setValueAtTime(1, fadeFrom)
      edges.gain.setTargetAtTime(0, fadeFrom, natural * 0.1)
    } else if (!holds && fadeOut) {
      const fadeFrom = at + Math.max(fadeIn, full - fadeOut)
      edges.gain.setValueAtTime(1, fadeFrom)
      edges.gain.linearRampToValueAtTime(0, Math.max(fadeFrom + 0.0005, at + full))
    }
    last = last.connect(edges)
  }

  const fader = new Fader(ctx, [source], at + natural)
  last.connect(fader.node)
  if (holds) source.start(at, cut.start)
  else source.start(at, cut.start, cut.end - cut.start)
  if (length < 1) source.stop(at + natural)
  source.onended = ended

  const release = (time: number) => {
    if (gate) fader.fade(time, releaseConstant(envelope.release))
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
