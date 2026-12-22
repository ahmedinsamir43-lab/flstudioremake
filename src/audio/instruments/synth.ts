import { velocityToGain } from '../../core/gain'
import type { Instrument, SynthPatch, Wave } from '../../core/schema'
import { clamp } from '../../core/timing'
import { noiseSource } from '../../library/dsp/primitives'
import { Fader, type Touch, type Voice } from './voice'

/** Level of one voice at full force. A chord of four still leaves headroom. */
const VOICE_LEVEL = 0.45
/** Loudness of the waves next to a sine. A square is much louder at the same height. */
const WAVE_LEVEL: Record<Wave, number> = { sine: 1, triangle: 1.1, saw: 0.72, square: 0.52 }
/** How far the filter follows the keyboard. 1 would keep the same overtones on every key. */
const KEY_TRACKING = 0.35
/** A band pass lets so little through that it needs some help. */
const FILTER_LEVEL = { low: 1, band: 2.4, high: 1 } as const
const HARMONICS = 2048
const NOISE_SECONDS = 2

/** An envelope stage is through after four time constants. */
const constant = (seconds: number) => seconds / 4

interface Shared {
  waves: Map<string, PeriodicWave>
  noise: AudioBuffer | null
}
const shared = new WeakMap<BaseAudioContext, Shared>()

function sharedBy(ctx: BaseAudioContext): Shared {
  let entry = shared.get(ctx)
  if (!entry) shared.set(ctx, (entry = { waves: new Map(), noise: null }))
  return entry
}

/** Height of the n-th sine in a wave. */
const HARMONIC: Record<Wave, (n: number) => number> = {
  sine: (n) => (n === 1 ? 1 : 0),
  triangle: (n) => (n % 2 ? (n % 4 === 1 ? 1 : -1) / n ** 2 : 0),
  saw: (n) => (n % 2 ? 1 : -1) / n,
  square: (n) => (n % 2 ? 1 / n : 0),
}

/**
 * A wave that starts at a given point of its cycle. The built-in ones all start
 * at zero, which makes a stack of detuned copies begin with a loud thud.
 */
function waveOf(ctx: BaseAudioContext, wave: Wave, copy: number): PeriodicWave {
  const { waves } = sharedBy(ctx)
  const key = `${wave}${copy}`
  let found = waves.get(key)
  if (!found) {
    const phase = Math.PI * 2 * ((copy * 0.618) % 1)
    const real = new Float32Array(HARMONICS)
    const imag = new Float32Array(HARMONICS)
    for (let n = 1; n < HARMONICS; n++) {
      const height = HARMONIC[wave](n)
      real[n] = height * Math.sin(n * phase)
      imag[n] = height * Math.cos(n * phase)
    }
    found = ctx.createPeriodicWave(real, imag)
    waves.set(key, found)
  }
  return found
}

/** Calculates what a patch needs ahead of time, a millisecond per wave, so its first note is not late. */
export function prepareSynth(ctx: BaseAudioContext, { oscillators, unison, noise }: SynthPatch): void {
  for (const { wave, level } of oscillators) {
    if (level > 0) for (let copy = 0; copy < unison; copy++) waveOf(ctx, wave, copy)
  }
  if (noise > 0) noiseOf(ctx)
}

function noiseOf(ctx: BaseAudioContext): AudioBuffer {
  const entry = sharedBy(ctx)
  if (!entry.noise) {
    const next = noiseSource(131)
    const data = Float32Array.from({ length: NOISE_SECONDS * ctx.sampleRate }, next)
    entry.noise = new AudioBuffer({ length: data.length, sampleRate: ctx.sampleRate })
    entry.noise.copyToChannel(data, 0)
  }
  return entry.noise
}

const cutoffFor = (patch: SynthPatch, pitch: number, ctx: BaseAudioContext) =>
  clamp(patch.filter.cutoff * 2 ** (((pitch - 60) / 12) * KEY_TRACKING), 20, ctx.sampleRate * 0.45)

/** Low and high pass take their resonance in decibels, the band pass does not. */
const resonanceFor = ({ filter }: SynthPatch, stage: 0 | 1) =>
  filter.type === 'band' ? 0.7 + filter.resonance * 7 : stage === 0 ? -5.3 : 2.3 + filter.resonance * 22

const FILTERS = { low: 'lowpass', band: 'bandpass', high: 'highpass' } as const

/** LFO reach at full depth: two semitones, or three octaves of the filter. */
const PITCH_REACH = 200
const FILTER_REACH = 3600

/**
 * One note of the synthesizer:
 *
 *   oscillators, unison and noise -> two filters in a row -> envelope -> end
 *
 * Everything is scheduled when the note starts, so a note is as exact as a
 * sample and sounds the same in an export.
 *
 * @param from Pitch to glide from, if there is one.
 */
export function playSynth(
  ctx: BaseAudioContext,
  patch: SynthPatch,
  { pitch, velocity, at, seconds }: Touch,
  ended: () => void,
  from: number | null = null,
): Voice {
  const { envelope, lfo } = patch
  const sources: AudioScheduledSourceNode[] = []
  const pitchParams: AudioParam[] = []

  const filters = ([0, 1] as const).map(
    (stage) =>
      new BiquadFilterNode(ctx, {
        type: FILTERS[patch.filter.type],
        frequency: cutoffFor(patch, pitch, ctx),
        Q: resonanceFor(patch, stage),
      }),
  ) as [BiquadFilterNode, BiquadFilterNode]
  const [input, second] = filters
  if (patch.filter.sweep) {
    for (const { detune } of filters) {
      detune.setValueAtTime(patch.filter.sweep * 1200, at)
      detune.setTargetAtTime(0, at, constant(patch.filter.decay))
    }
  }

  // Copies share the level, so unison gets wider and not louder.
  const copies = Array.from({ length: patch.unison }, (_, i) => {
    if (patch.unison === 1) return { spread: 0, target: input as AudioNode }
    const spread = (i / (patch.unison - 1)) * 2 - 1
    const panner = new StereoPannerNode(ctx, { pan: spread * 0.75 * (i % 2 ? -1 : 1) })
    panner.connect(input)
    return { spread, target: panner as AudioNode }
  })
  const oscillatorLevel = (index: 0 | 1, p: SynthPatch) => {
    const { wave, level } = p.oscillators[index]
    return (level * WAVE_LEVEL[wave]) / Math.sqrt(p.unison)
  }
  const mixers = ([0, 1] as const).map((index) => {
    const { wave, octave, tune, level } = patch.oscillators[index]
    if (level === 0) return []
    const semitones = octave * 12 + tune
    return copies.map(({ spread, target }, copy) => {
      const node = new OscillatorNode(ctx, {
        frequency: 440 * 2 ** ((pitch - 69 + semitones) / 12),
        detune: spread * patch.detune,
        periodicWave: waveOf(ctx, wave, copy),
      })
      if (from !== null && patch.glide > 0) {
        node.detune.setValueAtTime(spread * patch.detune + (from - pitch) * 100, at)
        node.detune.linearRampToValueAtTime(spread * patch.detune, at + patch.glide)
      }
      const gain = new GainNode(ctx, { gain: oscillatorLevel(index, patch) })
      node.connect(gain).connect(target)
      sources.push(node)
      pitchParams.push(node.detune)
      return gain
    })
  })
  let noise: GainNode | null = null
  if (patch.noise > 0) {
    const source = new AudioBufferSourceNode(ctx, { buffer: noiseOf(ctx), loop: true })
    noise = new GainNode(ctx, { gain: patch.noise * 0.6 })
    source.connect(noise).connect(input)
    sources.push(source)
  }

  const amp = new GainNode(ctx, { gain: 0 })
  const peak = velocityToGain(velocity) * VOICE_LEVEL * FILTER_LEVEL[patch.filter.type]
  amp.gain.setValueAtTime(0, at)
  amp.gain.linearRampToValueAtTime(peak, at + envelope.attack)
  amp.gain.setTargetAtTime(peak * envelope.sustain, at + envelope.attack, constant(envelope.decay))
  input.connect(second).connect(amp)

  let last: AudioNode = amp
  let vibrato: { source: OscillatorNode; reach: (p: SynthPatch) => number; depth: GainNode } | null =
    null
  if (lfo.depth > 0) {
    const source = new OscillatorNode(ctx, { frequency: lfo.rate })
    const reach = (p: SynthPatch) =>
      lfo.target === 'pitch'
        ? p.lfo.depth ** 2 * PITCH_REACH
        : lfo.target === 'filter'
          ? p.lfo.depth * FILTER_REACH
          : p.lfo.depth / 2
    const depth = new GainNode(ctx, { gain: reach(patch) })
    source.connect(depth)
    if (lfo.target === 'pitch') for (const param of pitchParams) depth.connect(param)
    if (lfo.target === 'filter') for (const { detune } of filters) depth.connect(detune)
    if (lfo.target === 'level') {
      const tremolo = new GainNode(ctx, { gain: 1 - lfo.depth / 2 })
      depth.connect(tremolo.gain)
      last = amp.connect(tremolo)
    }
    sources.push(source)
    vibrato = { source, reach, depth }
  }

  // With both oscillators and the noise turned down nothing would ever end the voice.
  if (!sources.length) sources.push(new ConstantSourceNode(ctx, { offset: 0 }))
  const fader = new Fader(ctx, sources)
  last.connect(fader.node)
  for (const source of sources) source.start(at)
  sources[0]!.onended = ended

  const release = (time: number) => fader.fade(time, constant(envelope.release) * 0.8)
  if (seconds !== null) release(at + seconds)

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
      if (instrument.type !== 'synth') return
      filters.forEach((filter, stage) => {
        filter.type = FILTERS[instrument.filter.type]
        move(filter.frequency, cutoffFor(instrument, pitch, ctx))
        move(filter.Q, resonanceFor(instrument, stage as 0 | 1))
      })
      mixers.forEach((gains, index) => {
        for (const gain of gains) move(gain.gain, oscillatorLevel(index as 0 | 1, instrument))
      })
      if (noise) move(noise.gain, instrument.noise * 0.6)
      if (vibrato && instrument.lfo.target === lfo.target) {
        move(vibrato.source.frequency, instrument.lfo.rate)
        move(vibrato.depth.gain, vibrato.reach(instrument))
      }
    },
  }
}
