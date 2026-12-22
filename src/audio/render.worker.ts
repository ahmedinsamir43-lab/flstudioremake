import { findSound, type Rendered } from '../library/catalog'

/** Calculates the audio of sounds, so that neither the screen nor the clock has to wait for it. */

export interface RenderJob {
  id: number
  soundId: string
  root: number
  sampleRate: number
}

export type RenderAnswer = { id: number } & ({ rendered: Rendered } | { error: string })

/** Only what is used of it. The types of the page and of workers do not go together. */
const scope = self as unknown as {
  onmessage: ((event: MessageEvent<RenderJob>) => void) | null
  postMessage: (answer: RenderAnswer, transfer?: Transferable[]) => void
}

scope.onmessage = ({ data: { id, soundId, root, sampleRate } }) => {
  const source = findSound(soundId)?.source
  if (source?.kind !== 'code') {
    scope.postMessage({ id, error: `${soundId} is not rendered from code` })
    return
  }
  try {
    const rendered = source.render(sampleRate, root)
    scope.postMessage({ id, rendered }, [rendered.data.buffer])
  } catch (error) {
    scope.postMessage({ id, error: String(error) })
  }
}
