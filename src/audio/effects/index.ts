import { specsOf, type Effect } from '../../core/effects'
import { createDistortion } from './distortion'
import { createCompressor, createLimiter } from './dynamics'
import { createEq, createFilter } from './filters'
import { createChorus, createDelay, createReverb, createWidth } from './space'
import type { Unit, UnitContext } from './unit'

/** Builds the nodes of an effect. `apply` still has to set them. */
export function createUnit(context: UnitContext, effect: Effect): Unit {
  switch (effect.type) {
    case 'eq':
      return createEq(context)
    case 'compressor':
      return createCompressor(context)
    case 'reverb':
      return createReverb(context, effect.params)
    case 'delay':
      return createDelay(context, effect.params)
    case 'distortion':
      return createDistortion(context, effect.params)
    case 'filter':
      return createFilter(context, effect.params)
    case 'chorus':
      return createChorus(context)
    case 'width':
      return createWidth(context)
    case 'limiter':
      return createLimiter(context)
  }
}

/** Effects with the same shape can share their nodes. Another one needs new ones. */
export const shapeOf = ({ type, params }: Effect): string =>
  Object.entries(specsOf(type))
    .flatMap(([name, spec]) => (spec.rebuilds ? [(params as Record<string, number>)[name]] : []))
    .join()
