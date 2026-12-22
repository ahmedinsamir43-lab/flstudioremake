import { delaySeconds, type ParamsOf } from '../../core/effects'
import { impulse } from './impulse'
import { Blend, stereo, twoSided, type Unit, type UnitContext } from './unit'

/** Half notes at the slowest tempo. */
const LONGEST_DELAY = 3.1

/** Calculated rooms. Going back to a preset, or an export, does not have to do it again. */
const rooms = new Map<string, AudioBuffer>()
const ROOMS_MAX = 12

function roomBuffer(
  { sampleRate }: BaseAudioContext,
  { decay, size, damp, width }: ParamsOf<'reverb'>,
): AudioBuffer {
  const key = [sampleRate, decay, size, damp, width].join()
  const known = rooms.get(key)
  if (known) return known
  const sides = impulse(sampleRate, { decay, size, damp, width })
  const buffer = new AudioBuffer({ length: sides[0].length, numberOfChannels: 2, sampleRate })
  sides.forEach((side, i) => buffer.copyToChannel(side as Float32Array<ArrayBuffer>, i))
  if (rooms.size >= ROOMS_MAX) rooms.delete(rooms.keys().next().value!)
  rooms.set(key, buffer)
  return buffer
}

/** Brings a room to about the loudness of what goes into it. */
const ROOM_GAIN = 2

export function createReverb({ ctx, move }: UnitContext, params: ParamsOf<'reverb'>): Unit {
  const blend = new Blend(ctx)
  const pause = new DelayNode(ctx, { maxDelayTime: 0.3 })
  const lowCut = new BiquadFilterNode(ctx, { type: 'highpass', Q: -3 })
  const room = new ConvolverNode(ctx, { buffer: roomBuffer(ctx, params) })
  pause.connect(lowCut).connect(room)
  blend.around(pause, room)
  return {
    input: blend.input,
    output: blend.output,
    apply(next) {
      const { predelay, lowCut: cut, mix } = next as ParamsOf<'reverb'>
      move(pause.delayTime, predelay)
      move(lowCut.frequency, cut)
      blend.mix(move, mix, ROOM_GAIN)
    },
  }
}

/**
 * Echoes go round in a circle, and every round costs a little more time than the
 * DelayNode says. So the line is shorter by that much, and what is heard waits
 * for it. Otherwise the echoes would drift out of time.
 */
export function createDelay({ ctx, move, quirks }: UnitContext, { pingPong }: ParamsOf<'delay'>): Unit {
  const blend = new Blend(ctx)
  const loop = stereo(ctx)
  // Inside the circle, so every echo is a little thinner and darker than the one before.
  const lowCut = new BiquadFilterNode(ctx, { type: 'highpass', Q: -3, ...twoSided })
  const highCut = new BiquadFilterNode(ctx, { type: 'lowpass', Q: -3 })
  const line = new DelayNode(ctx, { maxDelayTime: LONGEST_DELAY })
  const back = stereo(ctx, 0)
  const wait = new DelayNode(ctx, { delayTime: quirks.loop, maxDelayTime: 0.1 })
  loop.connect(lowCut).connect(highCut).connect(line).connect(back)
  line.connect(wait)
  if (pingPong) {
    // All of it starts on the left, and every round swaps the sides.
    const mono = new GainNode(ctx, { channelCount: 1, channelCountMode: 'explicit' })
    const start = new ChannelMergerNode(ctx, { numberOfInputs: 2 })
    mono.connect(start, 0, 0)
    start.connect(loop)
    const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 })
    const swapped = new ChannelMergerNode(ctx, { numberOfInputs: 2 })
    back.connect(split)
    split.connect(swapped, 0, 1)
    split.connect(swapped, 1, 0)
    swapped.connect(loop)
    blend.around(mono, wait)
  } else {
    back.connect(loop)
    blend.around(loop, wait)
  }
  return {
    input: blend.input,
    output: blend.output,
    apply(next, bpm) {
      const settings = next as ParamsOf<'delay'>
      move(line.delayTime, Math.min(delaySeconds(settings, bpm), LONGEST_DELAY) - quirks.loop)
      move(back.gain, settings.feedback)
      move(lowCut.frequency, settings.lowCut)
      move(highCut.frequency, settings.highCut)
      blend.mix(move, settings.mix)
    },
  }
}

/** Seconds around which the copies drift, and how far they get. */
const CHORUS_CENTRE = 0.014
const CHORUS_REACH = 0.007

export function createChorus({ ctx, move }: UnitContext): Unit {
  const blend = new Blend(ctx)
  const entry = stereo(ctx)
  const sum = stereo(ctx)
  // A quarter of a turn apart, so the copies never meet.
  const waves = [
    [0, 1],
    [1, 0],
  ].map(
    ([cos, sin]) =>
      new PeriodicWave(ctx, { real: [0, cos!], imag: [0, sin!], disableNormalization: true }),
  )
  const voices = waves.map((periodicWave) => {
    const line = new DelayNode(ctx, { delayTime: CHORUS_CENTRE, maxDelayTime: 0.05 })
    const lfo = new OscillatorNode(ctx, { type: 'custom', periodicWave })
    const reach = new GainNode(ctx, { gain: 0 })
    const panner = new StereoPannerNode(ctx)
    lfo.connect(reach).connect(line.delayTime)
    entry.connect(line).connect(panner).connect(sum)
    lfo.start()
    return { lfo, reach, panner }
  })
  blend.around(entry, sum)
  return {
    input: blend.input,
    output: blend.output,
    apply(next) {
      const { rate, depth, spread, mix } = next as ParamsOf<'chorus'>
      voices.forEach(({ lfo, reach, panner }, i) => {
        move(lfo.frequency, rate)
        // Slow drift may go further, the bend in pitch stays the same.
        move(reach.gain, Math.min(CHORUS_REACH, (depth * 0.0032) / rate))
        move(panner.pan, i ? spread : -spread)
      })
      // Panned to one side, both sides of the sound add up there.
      blend.mix(move, mix, 0.35)
    },
    stop: () => voices.forEach(({ lfo }) => lfo.stop()),
  }
}

/** Turns left and right into middle and side, changes the side, and turns it back. */
export function createWidth({ ctx, move }: UnitContext): Unit {
  const input = stereo(ctx)
  const split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 })
  const output = new ChannelMergerNode(ctx, { numberOfInputs: 2 })
  const mono = { channelCount: 1, channelCountMode: 'explicit' } as const
  const half = (gain: number) => new GainNode(ctx, { gain, ...mono })
  const middle = half(1)
  const width = half(1)
  // What is below no longer has a side, so it is in the middle.
  const bass = new BiquadFilterNode(ctx, { type: 'highpass', Q: -3, frequency: 0, ...mono })
  const back = half(-1)
  input.connect(split)
  for (const [side, sign] of [
    [0, 1],
    [1, -1],
  ] as const) {
    split.connect(half(0.5), side).connect(middle)
    split.connect(half(0.5 * sign), side).connect(bass)
  }
  bass.connect(width).connect(back)
  middle.connect(output, 0, 0)
  middle.connect(output, 0, 1)
  width.connect(output, 0, 0)
  back.connect(output, 0, 1)
  return {
    input,
    output,
    apply(next) {
      const settings = next as ParamsOf<'width'>
      move(width.gain, settings.width)
      move(bass.frequency, settings.monoBelow)
    },
  }
}
