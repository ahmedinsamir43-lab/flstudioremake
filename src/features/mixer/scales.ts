/** Units of the drawing. The rack is as wide as this, so they are pixels as well. */
export const PICTURE = { width: 312, height: 140 } as const

const LOWEST = 20
const HIGHEST = 20000

/** Every octave gets the same room, as the ear hears it. */
export const xOf = (hertz: number) => (Math.log(hertz / LOWEST) / Math.log(HIGHEST / LOWEST)) * PICTURE.width
export const hertzAt = (x: number) => LOWEST * (HIGHEST / LOWEST) ** (x / PICTURE.width)

/** Frequencies at which curves are drawn, close enough to look round. */
export const HERTZ = Float32Array.from({ length: PICTURE.width / 2 + 1 }, (_, i) => hertzAt(i * 2))
