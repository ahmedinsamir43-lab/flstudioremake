/** Has to run before Tone.js is evaluated, so it is imported first. */
declare global {
  var TONE_SILENCE_LOGGING: boolean | undefined
}
globalThis.TONE_SILENCE_LOGGING = true
export {}
