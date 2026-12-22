import type { Ending } from '../core/exportSettings'
import type { Project } from '../core/schema'
import type { Range } from '../core/stems'
import { patternTicks, secondsPerTick } from '../core/timing'
import { renderPattern, renderSong, type RenderOptions } from './renderOffline'

/** Renders what goes into a file: exactly as long as it should be, and exactly on the beat. */

export interface Take {
  channels: [left: Float32Array, right: Float32Array]
  sampleRate: number
  /** The loudest sample, 1 is as loud as a file can be. */
  peak: number
}

/** Seconds that echoes and rooms get to ring out. */
const RING = 12
/** Below this nobody hears anything any more, also with everything turned up. */
const SILENCE = 10 ** (-84 / 20)
/** A sound that stops at once would click. */
const FADE = 0.005

export async function bounce(
  project: Project,
  range: Range,
  ending: Ending,
  options: Omit<RenderOptions, 'tail' | 'passes'> & { sampleRate: number },
): Promise<Take> {
  const isPattern = 'pattern' in range
  const ticks = isPattern ? patternTicks(range.pattern, project.timeSignature) : range.to - range.from
  const { sampleRate } = options
  const length = Math.round(ticks * secondsPerTick(project.bpm) * sampleRate)
  let latency = 0
  const settings: RenderOptions = {
    ...options,
    // The first pass is only there to ring into the second.
    passes: ending === 'loop' ? 2 : 1,
    tail: ending === 'ring' ? RING : 0.1,
    onLatency: (seconds) => (latency = Math.round(seconds * sampleRate)),
  }
  const buffer = isPattern
    ? await renderPattern(project, range.pattern, settings)
    : await renderSong(project, { ...range, ...settings })

  const from = latency + (ending === 'loop' ? length : 0)
  const channels = [0, 1].map((side) => buffer.getChannelData(side).subarray(from)) as Take['channels']
  let end = length
  if (ending === 'ring') {
    end = channels[0].length
    while (end > length && Math.abs(channels[0][end - 1]!) < SILENCE && Math.abs(channels[1][end - 1]!) < SILENCE) end--
  }
  const cut = channels.map((data) => data.subarray(0, end)) as Take['channels']
  let peak = 0
  for (const data of cut) {
    if (ending !== 'loop') {
      const fade = Math.min(end, Math.round(FADE * sampleRate))
      for (let i = 0; i < fade; i++) data[end - 1 - i]! *= i / fade
    }
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]!))
  }
  return { channels: cut, sampleRate, peak }
}
