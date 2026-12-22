import { Compressor } from './compressor'
import { AudioWorkletProcessor, param, registerProcessor, sampleRate, sidesOf } from './scope'

registerProcessor(
  'beatforge-compressor',
  class extends AudioWorkletProcessor {
    static readonly parameterDescriptors = [
      param('threshold', -18, -60, 0),
      param('ratio', 4, 1, 20),
      param('knee', 6, 0, 24),
      param('attack', 0.01, 0.0001, 0.2),
      param('release', 0.15, 0.01, 2),
      param('gain', 0, -12, 24),
      param('mix', 1, 0, 1),
      // Above a half it listens to its second input.
      param('keyed', 0, 0, 1),
    ]
    private readonly compressor = new Compressor(sampleRate)

    process(
      [input, key]: Float32Array[][],
      [output, reduction]: Float32Array[][],
      params: Record<string, Float32Array>,
    ): boolean {
      const [left, right] = output ?? []
      if (!left || !right) return true
      const value = (name: string) => params[name]![0]!
      const sides = sidesOf(input, left.length)
      const heard = value('keyed') > 0.5 ? sidesOf(key, left.length) : sides
      this.compressor.process(sides, heard, [left, right], reduction?.[0], {
        threshold: value('threshold'),
        ratio: value('ratio'),
        knee: value('knee'),
        attack: value('attack'),
        release: value('release'),
        gain: value('gain'),
        mix: value('mix'),
      })
      return true
    }
  },
)
