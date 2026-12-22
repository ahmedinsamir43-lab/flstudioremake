import { gainToDb, dbToGain } from '../core/gain'
import { inOrderOfFlow, MASTER, openPaths } from '../core/mixer'
import type { MixerChannel, Project } from '../core/schema'
import { isLive, stereo, type UnitContext } from './effects/unit'
import { Strip } from './strip'

export interface MeterReading {
  /** Peak since the last reading, in dB full scale. */
  left: number
  right: number
}

export const SILENT: MeterReading = { left: -Infinity, right: -Infinity }

/** The way from one strip to another. Most are nothing but a connection, which is the cheapest. */
interface Path {
  target: AudioNode
  /** Only there once something other than all of it has to get through. */
  gain: GainNode | null
  /** Only there once one side of a mix would come too early. */
  wait: DelayNode | null
}

const LONGEST_WAIT = 0.25

/** Reads peaks from a node. Costs a little, so there are only as many as are looked at. */
export class Meter {
  private readonly split: ChannelSplitterNode
  private readonly sides: AnalyserNode[]
  private readonly scratch: Float32Array<ArrayBuffer>
  readAt = 0

  constructor(
    private readonly source: AudioNode,
    size: 1024 | 2048,
  ) {
    const ctx = source.context
    this.split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 })
    this.scratch = new Float32Array(size)
    source.connect(this.split)
    this.sides = [0, 1].map((side) => {
      const analyser = new AnalyserNode(ctx, { fftSize: size })
      this.split.connect(analyser, side)
      return analyser
    })
  }

  read(): MeterReading {
    const [left, right] = this.sides.map((analyser) => {
      analyser.getFloatTimeDomainData(this.scratch)
      let peak = 0
      for (const sample of this.scratch) peak = Math.max(peak, Math.abs(sample))
      return gainToDb(peak)
    }) as [number, number]
    return { left, right }
  }

  dispose(): void {
    this.source.disconnect(this.split)
    this.split.disconnect()
  }
}

/** Milliseconds after which nobody seems to look at a meter any more. */
const FORGOTTEN = 2000

/**
 * All strips and how they are connected. Rebuilds as little as possible when
 * the project changes, so that nothing clicks.
 */
export class MixerGraph {
  private readonly strips = new Map<string, Strip>()
  private readonly master: Strip
  private readonly paths = new Map<string, Map<string, Path>>()
  private readonly meters = new Map<string, Meter>()
  private readonly spectra = new Map<string, { node: AnalyserNode; source: AudioNode; readAt: number }>()
  private readonly reductions = new Map<string, { node: AnalyserNode; source: AudioNode }>()
  private last: Pick<Project, 'mixer' | 'master' | 'bpm'> | null = null
  private readonly scratch = new Float32Array(1024)

  constructor(private readonly context: UnitContext) {
    this.master = new Strip(context)
  }

  /** What leaves the mixer. */
  get output(): AudioNode {
    return this.master.output
  }

  /** Seconds between a note and its sound at the output, the same for every channel. */
  latency = 0

  /** Where a track or a recording goes in. Without a channel that is the master. */
  inputOf(channelId: string | null): AudioNode {
    return (channelId !== null && this.strips.get(channelId)?.input) || this.master.input
  }

  sync(project: Project): void {
    const { mixer, master, bpm } = project
    if (this.last?.mixer === mixer && this.last.master === master && this.last.bpm === bpm) return
    this.last = { mixer, master, bpm }

    const isOpen = openPaths(project)
    const targets = (channel: MixerChannel): [to: string | null, gainDb: number][] => [
      [channel.output, 0],
      ...Object.entries(channel.sends),
    ]
    for (const channel of mixer) {
      let strip = this.strips.get(channel.id)
      if (!strip) this.strips.set(channel.id, (strip = new Strip(this.context)))
      strip.sync(
        channel,
        bpm,
        targets(channel).some(([to]) => isOpen(channel, to)),
      )
    }
    this.master.sync({ ...master, pan: 0 }, bpm, true)

    // When the sound of each channel arrives at its output, and with it the
    // latest arrival at every strip that is fed by several.
    const arrival = new Map<string, number>()
    const order = inOrderOfFlow(project)
    const leaves = (id: string) => (arrival.get(id) ?? 0) + (this.strips.get(id)?.latency ?? 0)
    for (const channel of order) {
      for (const [to] of targets(channel)) {
        const target = to ?? MASTER
        arrival.set(target, Math.max(arrival.get(target) ?? 0, leaves(channel.id)))
      }
    }
    this.latency = (arrival.get(MASTER) ?? 0) + this.master.latency
    for (const channel of order) {
      const wanted = new Map(
        targets(channel).map(([to, gainDb]) => {
          const target = to ?? MASTER
          const wait = arrival.get(target)! - leaves(channel.id)
          return [target, { gain: isOpen(channel, to) ? dbToGain(gainDb) : 0, wait }] as const
        }),
      )
      this.connect(channel.id, wanted)
    }

    for (const [id, strip] of this.strips) {
      if (mixer.some((c) => c.id === id)) continue
      this.connect(id, new Map())
      this.forget(id)
      strip.dispose()
      this.strips.delete(id)
    }
    const tapOf = (id: string) => this.strips.get(id)?.tap ?? null
    for (const strip of this.strips.values()) strip.listen(tapOf)
    this.master.listen(tapOf)
  }

  private connect(id: string, wanted: ReadonlyMap<string, { gain: number; wait: number }>): void {
    const strip = this.strips.get(id)!
    let paths = this.paths.get(id)
    if (!paths) this.paths.set(id, (paths = new Map()))
    for (const [to, path] of paths) {
      if (wanted.has(to)) continue
      this.unlink(strip, path)
      paths.delete(to)
    }
    const { ctx, move } = this.context
    for (const [to, { gain, wait }] of wanted) {
      const target = to === MASTER ? this.master : this.strips.get(to)
      if (!target) continue
      const before = paths.get(to)
      const path = before ?? { target: target.input, gain: null, wait: null }
      const needsGain = !path.gain && gain !== 1
      const needsWait = !path.wait && wait > 1e-6
      if (before && (needsGain || needsWait)) this.unlink(strip, path)
      if (needsGain) {
        path.gain = stereo(ctx)
        // A new way opens gently, one that was there goes on from where it was.
        if (isLive(ctx) || before) move(path.gain.gain, before ? 1 : 0)
      }
      if (needsWait) path.wait = new DelayNode(ctx, { maxDelayTime: LONGEST_WAIT })
      if (path.gain) move(path.gain.gain, gain)
      if (path.wait) move(path.wait.delayTime, wait)
      if (before && !needsGain && !needsWait) continue
      paths.set(to, path)
      const nodes = [strip.output, path.gain, path.wait, path.target].filter((node) => node !== null)
      nodes.reduce((from, node) => from.connect(node))
    }
    if (!wanted.size) this.paths.delete(id)
  }

  private unlink(strip: Strip, { target, gain, wait }: Path): void {
    strip.output.disconnect(gain ?? wait ?? target)
    gain?.disconnect()
    wait?.disconnect()
  }

  // What the screen may look at. Made when somebody asks, and gone soon after nobody does.

  private stripOf(channelId: string): Strip | undefined {
    return channelId === MASTER ? this.master : this.strips.get(channelId)
  }

  readMeter(channelId: string): MeterReading {
    const strip = this.stripOf(channelId)
    if (!strip) return SILENT
    let meter = this.meters.get(channelId)
    if (!meter) this.meters.set(channelId, (meter = new Meter(strip.output, 1024)))
    meter.readAt = performance.now()
    return meter.read()
  }

  /** Fills `into` with decibels per frequency band behind the effects of a channel. */
  readSpectrum(channelId: string, into: Float32Array<ArrayBuffer>): boolean {
    const strip = this.stripOf(channelId)
    if (!strip) return false
    let spectrum = this.spectra.get(channelId)
    if (!spectrum) {
      const node = new AnalyserNode(this.context.ctx, {
        fftSize: into.length * 2,
        smoothingTimeConstant: 0.78,
        minDecibels: -100,
        maxDecibels: 0,
      })
      strip.tap.connect(node)
      spectrum = { node, source: strip.tap, readAt: 0 }
      this.spectra.set(channelId, spectrum)
    }
    spectrum.readAt = performance.now()
    spectrum.node.getFloatFrequencyData(into)
    return true
  }

  /** By how many decibels a compressor or limiter turns down right now. */
  readReduction(channelId: string, effectId: string): number {
    const reduction = this.stripOf(channelId)?.reductionOf(effectId)
    if (!reduction) return 0
    let tap = this.reductions.get(effectId)
    if (tap?.source !== reduction.node) {
      const node = new AnalyserNode(this.context.ctx, { fftSize: 1024 })
      reduction.node.connect(node, reduction.output)
      tap = { node, source: reduction.node }
      this.reductions.set(effectId, tap)
    }
    tap.node.getFloatTimeDomainData(this.scratch)
    let lowest = 1
    for (const gain of this.scratch) lowest = Math.min(lowest, gain)
    // Before the first block there are only zeros.
    return lowest <= 0 ? 0 : -gainToDb(lowest)
  }

  private forget(channelId: string): void {
    this.meters.get(channelId)?.dispose()
    this.meters.delete(channelId)
    const spectrum = this.spectra.get(channelId)
    spectrum?.source.disconnect(spectrum.node)
    this.spectra.delete(channelId)
  }

  /** Takes away meters that nobody has read for a while. */
  tidy(): void {
    const now = performance.now()
    for (const [id, meter] of this.meters) {
      if (now - meter.readAt < FORGOTTEN) continue
      meter.dispose()
      this.meters.delete(id)
    }
    for (const [id, { node, source, readAt }] of this.spectra) {
      if (now - readAt < FORGOTTEN) continue
      source.disconnect(node)
      this.spectra.delete(id)
    }
  }
}
