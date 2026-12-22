import type { ParamsOf } from '../../core/effects'
import { resonanceDb, twoSided, type Unit, type UnitContext } from './unit'

/** The bands of the equalizer from left to right, and which knobs belong to them. */
export const EQ_BANDS = [
  { type: 'highpass', on: 'lowCutOn', frequency: 'lowCut', q: 'lowCutQ', gain: null },
  { type: 'lowshelf', on: null, frequency: 'low', q: null, gain: 'lowGain' },
  { type: 'peaking', on: null, frequency: 'lowMid', q: 'lowMidQ', gain: 'lowMidGain' },
  { type: 'peaking', on: null, frequency: 'highMid', q: 'highMidQ', gain: 'highMidGain' },
  { type: 'highshelf', on: null, frequency: 'high', q: null, gain: 'highGain' },
  { type: 'lowpass', on: 'highCutOn', frequency: 'highCut', q: 'highCutQ', gain: null },
] as const satisfies readonly {
  type: BiquadFilterType
  on: keyof ParamsOf<'eq'> | null
  frequency: keyof ParamsOf<'eq'>
  q: keyof ParamsOf<'eq'> | null
  gain: keyof ParamsOf<'eq'> | null
}[]

export type EqBand = (typeof EQ_BANDS)[number]

/** What a band is set to. A cut that is off lets everything through, to the last bit. */
function settingsOf(band: EqBand, params: ParamsOf<'eq'>, sampleRate: number) {
  const nyquist = sampleRate / 2
  if (band.on && !params[band.on]) {
    return { frequency: band.type === 'highpass' ? 0 : nyquist, Q: 0, gain: 0 }
  }
  const q = band.q ? params[band.q] : 1
  return {
    frequency: Math.min(params[band.frequency], nyquist),
    Q: band.type === 'peaking' ? q : resonanceDb(q),
    gain: band.gain ? params[band.gain] : 0,
  }
}

function inRow(nodes: readonly AudioNode[]): [first: AudioNode, last: AudioNode] {
  nodes.reduce((from, to) => from.connect(to))
  return [nodes[0]!, nodes.at(-1)!]
}

export function createEq({ ctx, move }: UnitContext): Unit {
  const bands = EQ_BANDS.map(({ type }) => new BiquadFilterNode(ctx, { type, ...twoSided }))
  const [input, output] = inRow(bands)
  return {
    input,
    output,
    apply(params) {
      EQ_BANDS.forEach((band, i) => {
        const { frequency, Q, gain } = settingsOf(band, params as ParamsOf<'eq'>, ctx.sampleRate)
        move(bands[i]!.frequency, frequency)
        move(bands[i]!.Q, Q)
        move(bands[i]!.gain, gain)
      })
    },
  }
}

const SHAPES = [
  'lowpass',
  'highpass',
  'bandpass',
  'notch',
] as const satisfies readonly BiquadFilterType[]

/** One or two filters in a row. Two are twice as steep, and only the second one rings. */
function stagesOf({
  shape,
  steep,
  resonance,
}: ParamsOf<'filter'>): { type: BiquadFilterType; Q: number }[] {
  const type = SHAPES[shape] ?? 'lowpass'
  if (shape >= 2) {
    const Q = 0.5 + resonance ** 2 * 14
    return steep
      ? [
          { type, Q },
          { type, Q },
        ]
      : [{ type, Q }]
  }
  if (!steep) return [{ type, Q: -3 + resonance * 26 }]
  // Without resonance these two add up to a flat, steep filter.
  return [
    { type, Q: resonanceDb(0.541) },
    { type, Q: resonanceDb(1.307) + resonance * 22 },
  ]
}

export function createFilter({ ctx, move }: UnitContext, params: ParamsOf<'filter'>): Unit {
  const filters = stagesOf(params).map(({ type }) => new BiquadFilterNode(ctx, { type, ...twoSided }))
  const [input, output] = inRow(filters)
  const lfo = new OscillatorNode(ctx, { frequency: params.rate })
  const swing = new GainNode(ctx, { gain: 0 })
  lfo.connect(swing)
  for (const filter of filters) swing.connect(filter.detune)
  lfo.start()
  return {
    input,
    output,
    apply(next) {
      const settings = next as ParamsOf<'filter'>
      stagesOf(settings).forEach(({ Q }, i) => {
        const filter = filters[i]
        if (!filter) return
        move(filter.frequency, Math.min(settings.cutoff, ctx.sampleRate / 2))
        move(filter.Q, Q)
      })
      move(lfo.frequency, settings.rate)
      move(swing.gain, settings.depth * 1200)
    },
    stop: () => lfo.stop(),
  }
}

let drawing: OfflineAudioContext | null = null

/** Decibels at each of the frequencies, for pictures. The nodes themselves say what they do. */
function response(
  filters: readonly { type: BiquadFilterType; frequency: number; Q: number; gain?: number }[],
  hertz: Float32Array<ArrayBuffer>,
): Float32Array {
  drawing ??= new OfflineAudioContext(1, 1, 48000)
  const total = new Float32Array(hertz.length)
  const magnitude = new Float32Array(hertz.length)
  const phase = new Float32Array(hertz.length)
  for (const options of filters) {
    new BiquadFilterNode(drawing, options).getFrequencyResponse(hertz, magnitude, phase)
    for (let i = 0; i < total.length; i++) total[i]! += 20 * Math.log10(Math.max(1e-6, magnitude[i]!))
  }
  return total
}

export const eqResponse = (params: ParamsOf<'eq'>, hertz: Float32Array<ArrayBuffer>): Float32Array =>
  response(
    EQ_BANDS.map((band) => ({ type: band.type, ...settingsOf(band, params, 48000) })),
    hertz,
  )

export const filterResponse = (
  params: ParamsOf<'filter'>,
  hertz: Float32Array<ArrayBuffer>,
): Float32Array =>
  response(
    stagesOf(params).map((stage) => ({ ...stage, frequency: params.cutoff })),
    hertz,
  )
