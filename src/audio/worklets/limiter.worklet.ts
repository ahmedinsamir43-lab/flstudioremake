import { Limiter } from './limiter'

/** The parts of AudioWorkletGlobalScope that TypeScript's DOM library leaves out. */
declare const sampleRate: number
declare class AudioWorkletProcessor {
  readonly port: MessagePort
}
declare function registerProcessor(name: string, processor: new () => AudioWorkletProcessor): void

registerProcessor(
  'beatforge-limiter',
  class extends AudioWorkletProcessor {
    private readonly limiter = new Limiter(sampleRate)

    process([input]: Float32Array[][], [output]: Float32Array[][]): boolean {
      const [outLeft, outRight] = output ?? []
      if (!outLeft || !outRight) return true
      // Without any source connected there is no input. The delay still has to empty.
      const inLeft = input?.[0] ?? new Float32Array(outLeft.length)
      this.limiter.process(inLeft, input?.[1] ?? inLeft, outLeft, outRight)
      return true
    }
  },
)
