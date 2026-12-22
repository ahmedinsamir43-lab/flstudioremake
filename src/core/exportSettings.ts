import { BIT_DEPTHS, type BitDepth } from './wav'

/** What a file can be, and what was chosen last. */

export const FORMATS = ['wav', 'mp3', 'midi'] as const
export type Format = (typeof FORMATS)[number]

export const SAMPLE_RATES = [44100, 48000, 96000] as const
/** Kilobits per second. */
export const BITRATES = [128, 192, 256, 320] as const

/**
 * What happens at the end. `ring` waits until it is quiet, `cut` stops at the bar
 * line, and `loop` stops there as well, but begins with what rings over from its
 * end, as it sounds while a loop goes round.
 */
export const ENDINGS = ['ring', 'cut', 'loop'] as const
export type Ending = (typeof ENDINGS)[number]

export interface ExportSettings {
  format: Format
  depth: BitDepth
  sampleRate: (typeof SAMPLE_RATES)[number]
  kbps: (typeof BITRATES)[number]
  ending: Ending
}

export const EXPORT_DEFAULTS: ExportSettings = {
  format: 'wav',
  depth: 24,
  sampleRate: 44100,
  kbps: 320,
  ending: 'ring',
}

const oneOf = <T>(all: readonly T[], value: unknown, fallback: T): T =>
  all.includes(value as T) ? (value as T) : fallback

/** Whatever was stored, only choices that still exist come out. */
export function readExportSettings(raw: unknown): ExportSettings {
  const saved = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<keyof ExportSettings, unknown>
  return {
    format: oneOf(FORMATS, saved.format, EXPORT_DEFAULTS.format),
    depth: oneOf(BIT_DEPTHS, saved.depth, EXPORT_DEFAULTS.depth),
    sampleRate: oneOf(SAMPLE_RATES, saved.sampleRate, EXPORT_DEFAULTS.sampleRate),
    kbps: oneOf(BITRATES, saved.kbps, EXPORT_DEFAULTS.kbps),
    ending: oneOf(ENDINGS, saved.ending, EXPORT_DEFAULTS.ending),
  }
}

/** MP3 knows no rate above 48 kHz. */
export const rateOf = ({ format, sampleRate }: ExportSettings) =>
  format === 'mp3' ? Math.min(sampleRate, 48000) : sampleRate

/** Bytes of one stereo file, without what rings out. */
export function estimateSize(settings: ExportSettings, seconds: number): number {
  if (settings.format === 'mp3') return (settings.kbps * 1000 * seconds) / 8
  return 44 + rateOf(settings) * seconds * 2 * (settings.depth / 8)
}
