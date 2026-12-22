import type { KnobSpec } from '../../core/automation'
import type { ParamSpec } from '../../core/effects'
import { formatHertz, formatPan, formatShare, formatTime } from '../instrument/knobs'

/** The same for every knob that the song can move. */
export const formatKnob = (spec: KnobSpec, param: string, value: number): string =>
  param === 'pan' ? formatPan(value) : formatParam(spec, value)

/** What a value of an effect looks like in words. */
export function formatParam({ unit, choices, max }: Pick<ParamSpec, 'unit' | 'choices' | 'max'>, value: number): string {
  switch (unit) {
    case 'db':
      return `${value > 0 ? '+' : ''}${value.toFixed(1)} dB`
    case 'hertz':
      if (value === 0) return 'Off'
      return value < 20 ? `${value.toFixed(2)} Hz` : formatHertz(value)
    case 'seconds':
      return value < 0.01 ? `${(value * 1000).toFixed(1)} ms` : formatTime(value)
    case 'share':
      return formatShare(value)
    case 'ratio':
      // The Q of a filter and the ratio of a compressor.
      return max === 20 ? `${value.toFixed(1)} : 1` : value.toFixed(2)
    case 'octaves':
      return `${value.toFixed(1)} oct`
    case 'choice':
      return choices?.[value] ?? String(value)
    case 'switch':
      return value ? 'On' : 'Off'
  }
}

/** The marks beside a fader, in decibels. */
export const MARKS = [6, 0, -6, -12, -24, -48] as const
