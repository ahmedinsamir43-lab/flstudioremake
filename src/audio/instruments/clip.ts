import { dbToGain } from '../../core/gain'
import type { AudioClip } from '../../core/schema'
import { Fader, type Voice } from './voice'

/** Seconds that take the click out of a cut through the middle of a wave. */
const SOFT = 0.003
/** Time constant for a turn of the gain knob. */
const SMOOTH = 0.01

export interface ClipVoice extends Voice {
  setGain(db: number): void
}

/**
 * Plays the part of a recording that a clip shows, at its own speed.
 *
 * @param into Seconds of the clip that are over already, for a start in the middle.
 */
export function playClip(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  clip: AudioClip,
  at: number,
  into: number,
  ended: () => void,
): ClipVoice {
  const { offset, fadeIn, fadeOut } = clip
  const seconds = Math.max(0.001, Math.min(clip.seconds, buffer.duration - offset))
  const left = Math.max(0.001, seconds - into)
  const end = at + left
  const source = new AudioBufferSourceNode(ctx, { buffer })

  const edges = new GainNode(ctx, { gain: 0 })
  const isWhole = offset === 0 && into === 0
  const rise = Math.max(fadeIn - into, isWhole ? 0 : Math.min(SOFT, left / 4))
  const level = into < fadeIn ? into / fadeIn : isWhole ? 1 : 0
  edges.gain.setValueAtTime(level, at)
  if (rise > 0) edges.gain.linearRampToValueAtTime(1, at + rise)
  const isTrimmed = offset + seconds < buffer.duration - 0.001
  const fall = Math.min(left, fadeOut || (isTrimmed ? Math.min(SOFT, left / 4) : 0))
  if (fall > 0) {
    const from = Math.max(at + rise, end - fall)
    // A start within the fade is already on its way down.
    edges.gain.setValueAtTime(fadeOut > left ? left / fadeOut : 1, from)
    edges.gain.linearRampToValueAtTime(0, Math.max(end, from + 0.0005))
  }

  const amp = new GainNode(ctx, { gain: dbToGain(clip.gainDb) })
  let gain = clip.gainDb
  const fader = new Fader(ctx, [source], end)
  source.connect(edges).connect(amp).connect(fader.node)
  source.start(at, offset + into, left)
  source.onended = ended
  return {
    output: fader.node,
    startsAt: at,
    get endsAt() {
      return fader.endsAt
    },
    release: (time) => fader.cut(time),
    cut: (time) => fader.cut(time),
    setGain(db) {
      if (db !== gain) amp.gain.setTargetAtTime(dbToGain(db), ctx.currentTime, SMOOTH)
      gain = db
    },
  }
}
