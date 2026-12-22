import { CEILING_DB, Limiter, RELEASE } from './limiter'
import { AudioWorkletProcessor, param, registerProcessor, sampleRate, sidesOf } from './scope'

registerProcessor(
  'beatforge-limiter',
  class extends AudioWorkletProcessor {
    static readonly parameterDescriptors = [
      param('ceiling', CEILING_DB, -60, 0),
      param('release', RELEASE, 0.001, 2),
    ]
    private readonly limiter = new Limiter(sampleRate)

    process(
      [input]: Float32Array[][],
      [output, reduction]: Float32Array[][],
      params: Record<string, Float32Array>,
    ): boolean {
      const [left, right] = output ?? []
      if (!left || !right) return true
      this.limiter.set(params.ceiling![0]!, params.release![0]!)
      // Without any source connected there is no input. The delay still has to empty.
      const [inLeft, inRight] = sidesOf(input, left.length)
      this.limiter.process(inLeft, inRight, left, right, reduction?.[0])
      return true
    }
  },
)
