import { useState, type DragEvent } from 'react'
import { filesIn, holdsOther, type Found } from '../../app/importSamples'
import { findSound, type Sound } from '../../library/catalog'

const TYPE = 'application/x-beatforge-sound'

export function startSoundDrag(event: DragEvent, sound: Sound): void {
  event.dataTransfer.setData(TYPE, sound.id)
  event.dataTransfer.setData('text/plain', sound.name)
  event.dataTransfer.effectAllowed = 'copy'
}

export const holdsSound = ({ types }: DataTransfer) => types.includes(TYPE)
export const soundIn = (data: DataTransfer) => findSound(data.getData(TYPE))

type FilesHandler = (files: Promise<readonly Found[]>) => void

/** Makes an element accept audio files from the disk. */
export const useFileDrop = (onFiles: FilesHandler) => useDrop(null, onFiles)
/** Makes an element accept sounds from the library, and audio files as well if it can. */
export const useSoundDrop = (onSound: (sound: Sound) => void, onFiles?: FilesHandler) =>
  useDrop(onSound, onFiles)

function useDrop(onSound: ((sound: Sound) => void) | null, onFiles?: FilesHandler) {
  const [over, setOver] = useState(false)
  const accepts = ({ types }: DataTransfer) =>
    (onSound !== null && types.includes(TYPE)) || (onFiles !== undefined && types.includes('Files'))
  return {
    over,
    handlers: {
      onDragOver(event: DragEvent) {
        if (!accepts(event.dataTransfer)) return
        event.preventDefault()
        event.stopPropagation()
        event.dataTransfer.dropEffect = 'copy'
        setOver(true)
      },
      onDragLeave(event: DragEvent) {
        const next = event.relatedTarget
        if (!(next instanceof Node && event.currentTarget.contains(next))) setOver(false)
      },
      onDrop(event: DragEvent) {
        setOver(false)
        const sound = findSound(event.dataTransfer.getData(TYPE))
        const isFiles = onFiles && event.dataTransfer.types.includes('Files')
        // MIDI and project files are for the window, wherever they land.
        if (!(sound && onSound) && !(isFiles && !holdsOther(event.dataTransfer))) return
        event.preventDefault()
        event.stopPropagation()
        if (sound && onSound) onSound(sound)
        else onFiles?.(filesIn(event.dataTransfer))
      },
    },
  }
}
