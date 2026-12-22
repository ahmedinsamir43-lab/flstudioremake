import type { SynthInstrument } from '../../core/schema'

const WIDTH = 240
const HEIGHT = 44

/** Time runs in roots, so 5 ms and 5 s can be told apart in one picture. */
const span = (seconds: number) => Math.sqrt(seconds / 8) * 74

/** Loudness of a note from the moment it is struck until it is gone. */
export function EnvelopeCurve({ envelope }: { envelope: SynthInstrument['envelope'] }) {
  const { attack, decay, sustain, release } = envelope
  const top = 3
  const floor = HEIGHT - 1
  const level = floor - sustain * (floor - top)
  const peak = 2 + span(attack)
  const held = peak + span(decay)
  const off = Math.max(held + 12, 160)
  const end = off + span(release)
  const curve = [
    `M2 ${floor} L${peak} ${top}`,
    `Q${peak + (held - peak) * 0.25} ${level} ${held} ${level}`,
    `H${off}`,
    `Q${off + (end - off) * 0.25} ${floor} ${end} ${floor}`,
  ].join(' ')
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="none"
      className="mb-2 h-11 w-full rounded-sm bg-well"
      aria-hidden
    >
      <path d={`${curve} Z`} fill="var(--track)" opacity="0.28" />
      <path
        d={curve}
        fill="none"
        stroke="var(--track)"
        strokeWidth="2"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
