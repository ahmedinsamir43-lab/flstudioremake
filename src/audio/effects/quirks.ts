/** Two delays that nobody asked for, and that every browser has its own amount of. In seconds. */
export interface Quirks {
  /** What a WaveShaper with oversampling costs. */
  shaper: number
  /** What a circle of nodes costs on top of the DelayNode in it. */
  loop: number
}

const measured = new Map<number, Promise<Quirks>>()

const last = (data: Float32Array, level: number) => data.findLastIndex((v) => Math.abs(v) > level)

/** Sends a click through and looks when it comes out. */
export function measureQuirks(sampleRate: number): Promise<Quirks> {
  const known = measured.get(sampleRate)
  if (known) return known
  const measure = async (build: (ctx: BaseAudioContext, click: AudioNode) => AudioNode) => {
    const ctx = new OfflineAudioContext(1, 4096, sampleRate)
    const buffer = new AudioBuffer({ length: 1, sampleRate })
    buffer.getChannelData(0)[0] = 1
    const click = new AudioBufferSourceNode(ctx, { buffer })
    build(ctx, click).connect(ctx.destination)
    click.start()
    return (await ctx.startRendering()).getChannelData(0)
  }
  const shaper = measure((ctx, click) =>
    click.connect(new WaveShaperNode(ctx, { curve: new Float32Array([-1, 0, 1]), oversample: '4x' })),
  )
  // Long enough for every browser, short enough for three rounds.
  const round = 1024
  const loop = measure((ctx, click) => {
    const line = new DelayNode(ctx, { delayTime: round / sampleRate })
    const back = new GainNode(ctx, { gain: 0.5 })
    click.connect(line).connect(back).connect(line)
    return line
  })
  const result = Promise.all([shaper, loop])
    .then(([shaped, echoes]) => ({
      shaper: Math.max(0, last(shaped, 0.5)) / sampleRate,
      loop: Math.max(0, last(echoes.subarray(0, round * 2.5), 0.2) - round * 2) / sampleRate,
    }))
    .catch(() => ({ shaper: 0, loop: 0 }))
  measured.set(sampleRate, result)
  return result
}
