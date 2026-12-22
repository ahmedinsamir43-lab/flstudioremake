import type { ParamsOf } from '../../core/effects'
import { dbToGain } from '../../core/gain'
import compressorUrl from '../worklets/compressor.worklet.ts?worker&url'
import { lookAheadSamples } from '../worklets/limiter'
import limiterUrl from '../worklets/limiter.worklet.ts?worker&url'
import { stereo, twoSided, type Unit, type UnitContext } from './unit'

/** Loads what runs in the audio thread. False where the browser does not allow it. */
export async function loadWorklets(ctx: BaseAudioContext): Promise<boolean> {
  // Worklets need a secure context. On plain http in a local network there are none.
  if (!('audioWorklet' in ctx) || !ctx.audioWorklet) return false
  await Promise.all([ctx.audioWorklet.addModule(limiterUrl), ctx.audioWorklet.addModule(compressorUrl)])
  return true
}

/** The second output carries how far it turns down. */
const limiterNode = (ctx: BaseAudioContext) =>
  new AudioWorkletNode(ctx, 'beatforge-limiter', {
    numberOfOutputs: 2,
    outputChannelCount: [2, 1],
    ...twoSided,
  })

/** The last thing before the speakers. Its settings are not up for debate. */
export const createSafety = (ctx: BaseAudioContext): AudioNode => limiterNode(ctx)

/** Lets everything through as it is, where worklets are not allowed. */
function untouched(ctx: BaseAudioContext): Unit {
  const node = stereo(ctx)
  return { input: node, output: node, apply: () => {} }
}

export function createLimiter({ ctx, move, hasWorklets }: UnitContext): Unit {
  if (!hasWorklets) return untouched(ctx)
  const push = stereo(ctx)
  const node = limiterNode(ctx)
  push.connect(node)
  const ceiling = node.parameters.get('ceiling')!
  const release = node.parameters.get('release')!
  return {
    input: push,
    output: node,
    latency: lookAheadSamples(ctx.sampleRate) / ctx.sampleRate,
    reduction: { node, output: 1 },
    apply(next) {
      const settings = next as ParamsOf<'limiter'>
      move(push.gain, dbToGain(settings.gain))
      move(ceiling, settings.ceiling)
      move(release, settings.release)
    },
  }
}

export function createCompressor({ ctx, move, hasWorklets }: UnitContext): Unit {
  if (!hasWorklets) return untouched(ctx)
  const node = new AudioWorkletNode(ctx, 'beatforge-compressor', {
    numberOfInputs: 2,
    numberOfOutputs: 2,
    outputChannelCount: [2, 1],
    ...twoSided,
  })
  return {
    input: node,
    output: node,
    key: { node, input: 1 },
    reduction: { node, output: 1 },
    apply(params, _bpm, keyed) {
      for (const [name, value] of Object.entries(params)) move(node.parameters.get(name)!, value)
      move(node.parameters.get('keyed')!, keyed ? 1 : 0)
    },
  }
}
