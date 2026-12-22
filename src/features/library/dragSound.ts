import { useState, type DragEvent } from 'react'
import { findSound, type Sound } from '../../library/catalog'

const TYPE = 'application/x-beatforge-sound'

export function startSoundDrag(event: DragEvent, sound: Sound): void {
  event.dataTransfer.setData(TYPE, sound.id)
  event.dataTransfer.setData('text/plain', sound.name)
  event.dataTransfer.effectAllowed = 'copy'
}

/** Makes an element accept sounds from the library. */
export function useSoundDrop(onDrop: (sound: Sound) => void) {
  const [over, setOver] = useState(false)
  return {
    over,
    handlers: {
      onDragOver(event: DragEvent) {
        if (!event.dataTransfer.types.includes(TYPE)) return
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
        if (!sound) return
        event.preventDefault()
        event.stopPropagation()
        onDrop(sound)
      },
    },
  }
}
