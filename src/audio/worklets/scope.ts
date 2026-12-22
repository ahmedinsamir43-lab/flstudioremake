/** The parts of AudioWorkletGlobalScope that TypeScript's DOM library leaves out. */
interface WorkletScope {
  sampleRate: number
  AudioWorkletProcessor: new () => { readonly port: MessagePort }
  registerProcessor: (name: string, processor: new () => object) => void
}

export const { sampleRate, AudioWorkletProcessor, registerProcessor } =
  globalThis as unknown as WorkletScope

export interface ParamDescriptor {
  name: string
  defaultValue: number
  minValue: number
  maxValue: number
  automationRate: 'k-rate'
}

export const param = (
  name: string,
  defaultValue: number,
  minValue: number,
  maxValue: number,
): ParamDescriptor => ({
  name,
  defaultValue,
  minValue,
  maxValue,
  automationRate: 'k-rate',
})

const silence = new Float32Array(1024)

/** Both sides of an input. Without anything connected there are none, and mono is one. */
export function sidesOf(
  input: readonly Float32Array[] | undefined,
  size: number,
): [Float32Array, Float32Array] {
  const left = input?.[0] ?? silence.subarray(0, size)
  return [left, input?.[1] ?? left]
}
