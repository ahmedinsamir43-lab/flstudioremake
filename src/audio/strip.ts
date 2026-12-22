import type { Effect } from '../core/effects'
import { dbToGain } from '../core/gain'
import { createUnit, shapeOf } from './effects'
import { isLive, stereo, twoSided, type Unit, type UnitContext } from './effects/unit'

/** Milliseconds until something that was faded out can be taken away. */
const FADED = 80
/** Milliseconds a knob has to rest before nodes are built anew, which can take a while for a room. */
const SETTLED = 70

/**
 * One place in a chain. The sound goes past the effect or through it, and
 * fades from one to the other. So an effect can come, go, be switched off or be
 * swapped for another one while music plays.
 */
class Slot {
  readonly input: GainNode
  readonly output: GainNode
  private readonly around: GainNode
  private unit: { nodes: Unit; wet: GainNode; shape: string } | null = null
  private effect: Effect
  private bpm = 0
  private keySource: AudioNode | null = null
  private building: ReturnType<typeof setTimeout> | null = null
  private resting: ReturnType<typeof setTimeout> | null = null
  leaving: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly context: UnitContext,
    effect: Effect,
  ) {
    const { ctx } = context
    this.effect = effect
    this.input = stereo(ctx)
    this.output = stereo(ctx)
    this.around = stereo(ctx)
    this.input.connect(this.around).connect(this.output)
    // A new effect fades in, unless nothing can be heard yet.
    context.move(this.around.gain, isLive(ctx) ? 1 : 0)
  }

  get latency(): number {
    return this.effect.enabled && !this.leaving ? (this.unit?.nodes.latency ?? 0) : 0
  }

  get reduction(): Unit['reduction'] {
    return this.effect.enabled ? this.unit?.nodes.reduction : undefined
  }

  sync(effect: Effect, bpm: number): void {
    if (this.effect === effect && this.bpm === bpm && (this.unit || !effect.enabled)) return
    this.effect = effect
    this.bpm = bpm
    if (!effect.enabled) return this.bypass()
    if (!this.unit) this.build()
    else if (this.unit.shape !== shapeOf(effect)) {
      if (this.building) clearTimeout(this.building)
      this.building = setTimeout(() => this.build(), SETTLED)
    }
    this.wake()
    this.apply()
  }

  private apply(): void {
    if (!this.unit) return
    const { effect } = this
    const keyed = effect.type === 'compressor' && effect.key !== null
    this.unit.nodes.apply(effect.params, this.bpm, keyed)
  }

  private build(): void {
    this.building = null
    const { ctx, move } = this.context
    const old = this.unit
    const nodes = createUnit(this.context, this.effect)
    const wet = stereo(ctx)
    this.unit = { nodes, wet, shape: shapeOf(this.effect) }
    this.input.connect(nodes.input)
    nodes.output.connect(wet).connect(this.output)
    if (this.keySource && nodes.key) this.keySource.connect(nodes.key.node, 0, nodes.key.input)
    this.apply()
    if (isLive(ctx)) move(wet.gain, 0)
    move(wet.gain, 1)
    if (!old) return
    move(old.wet.gain, 0)
    setTimeout(() => this.scrap(old), FADED)
  }

  private scrap({ nodes, wet }: NonNullable<Slot['unit']>): void {
    this.input.disconnect(nodes.input)
    if (this.keySource && nodes.key) this.keySource.disconnect(nodes.key.node, 0, nodes.key.input)
    nodes.output.disconnect()
    wet.disconnect()
    nodes.stop?.()
  }

  /** The sound goes through the effect. */
  private wake(): void {
    if (this.resting) {
      clearTimeout(this.resting)
      this.resting = null
    }
    if (!this.unit) return
    this.context.move(this.around.gain, 0)
    this.context.move(this.unit.wet.gain, 1)
  }

  /** The sound goes past it. Nodes without work cost nothing, so they are taken away. */
  private bypass(): void {
    const { move } = this.context
    move(this.around.gain, 1)
    if (this.building) clearTimeout(this.building)
    this.building = null
    const { unit } = this
    if (!unit || this.resting) return
    move(unit.wet.gain, 0)
    this.resting = setTimeout(() => {
      this.resting = null
      this.unit = null
      this.scrap(unit)
    }, FADED)
  }

  /** Lets a compressor hear another channel. */
  listen(source: AudioNode | null): void {
    if (source === this.keySource) return
    const key = this.unit?.nodes.key
    if (key && this.keySource) this.keySource.disconnect(key.node, 0, key.input)
    if (key && source) source.connect(key.node, 0, key.input)
    this.keySource = source
  }

  get keyId(): string | null {
    return this.effect.type === 'compressor' ? this.effect.key : null
  }

  /** Fades out and then calls back, so that the chain can close the gap. */
  leave(gone: () => void): void {
    this.bypass()
    this.leaving = setTimeout(gone, FADED * 1.5)
  }

  /** Undo was faster. */
  stay(): void {
    if (this.leaving) clearTimeout(this.leaving)
    this.leaving = null
    this.effect = { ...this.effect }
  }

  dispose(): void {
    for (const timer of [this.building, this.resting, this.leaving]) if (timer) clearTimeout(timer)
    this.building = this.resting = this.leaving = null
    this.listen(null)
    if (this.unit) this.scrap(this.unit)
    this.unit = null
    this.input.disconnect()
    this.output.disconnect()
  }
}

/** What a strip has to be set to. The master is one as well. */
export interface StripSettings {
  gainDb: number
  pan: number
  effects: readonly Effect[]
}

/**
 * One channel of the mixer:
 *
 *   input -> effects -> tap -> pan -> fader
 *
 * What another channel listens to is taken at the tap, so a kick can make a bass
 * duck while its own fader is down.
 */
export class Strip {
  readonly input: GainNode
  readonly tap: GainNode
  /** The fader. Also closes the strip if it is muted. */
  readonly output: GainNode
  private readonly panner: StereoPannerNode
  private chain: { id: string; slot: Slot }[] = []

  constructor(private readonly context: UnitContext) {
    const { ctx } = context
    this.input = stereo(ctx)
    this.tap = stereo(ctx)
    this.panner = new StereoPannerNode(ctx, twoSided)
    this.output = stereo(ctx)
    this.input.connect(this.tap)
    this.tap.connect(this.panner).connect(this.output)
  }

  /** Seconds that the effects of this strip take. */
  get latency(): number {
    return this.chain.reduce((sum, { slot }) => sum + slot.latency, 0)
  }

  sync({ gainDb, pan, effects }: StripSettings, bpm: number, isOpen: boolean): void {
    const { move } = this.context
    move(this.panner.pan, pan)
    move(this.output.gain, isOpen ? dbToGain(gainDb) : 0)

    const before = new Map(this.chain.map((place) => [place.id, place.slot]))
    const next = effects.map((effect) => {
      const slot = before.get(effect.id) ?? new Slot(this.context, effect)
      if (slot.leaving) slot.stay()
      slot.sync(effect, bpm)
      return { id: effect.id, slot }
    })
    // Those that fade out stay where they are until they are silent.
    const wanted = new Set(effects.map((e) => e.id))
    this.chain.forEach((place, i) => {
      if (wanted.has(place.id)) return
      if (!place.slot.leaving) place.slot.leave(() => this.take(place.id))
      next.splice(Math.min(i, next.length), 0, place)
    })
    const isSame =
      next.length === this.chain.length && next.every((p, i) => p.slot === this.chain[i]!.slot)
    this.chain = next
    if (!isSame) this.wire()
  }

  private take(id: string): void {
    const place = this.chain.find((p) => p.id === id)
    this.chain = this.chain.filter((p) => p !== place)
    this.wire()
    place?.slot.dispose()
  }

  private wire(): void {
    this.input.disconnect()
    for (const { slot } of this.chain) slot.output.disconnect()
    this.chain
      .reduce<AudioNode>((from, { slot }) => {
        from.connect(slot.input)
        return slot.output
      }, this.input)
      .connect(this.tap)
  }

  /** Gives every compressor the channel it listens to. */
  listen(find: (channelId: string) => AudioNode | null): void {
    for (const { slot } of this.chain) slot.listen(slot.keyId === null ? null : find(slot.keyId))
  }

  reductionOf(effectId: string): Unit['reduction'] {
    return this.chain.find((p) => p.id === effectId)?.slot.reduction
  }

  dispose(): void {
    for (const { slot } of this.chain) slot.dispose()
    this.chain = []
    for (const node of [this.input, this.tap, this.panner, this.output]) node.disconnect()
  }
}
