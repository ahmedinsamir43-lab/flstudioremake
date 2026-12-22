import type { DragEvent } from 'react'

const TYPE = 'application/x-beatforge-pattern'

/** What is being dragged. A browser only tells its data when it is dropped. */
let dragged: string | null = null

export function startPatternDrag(event: DragEvent, patternId: string, name: string): void {
  event.dataTransfer.setData(TYPE, patternId)
  event.dataTransfer.setData('text/plain', name)
  event.dataTransfer.effectAllowed = 'copy'
  dragged = patternId
}

export const holdsPattern = ({ types }: DataTransfer) => types.includes(TYPE)
export const patternIn = (data: DataTransfer) => data.getData(TYPE) || dragged
export const draggedPattern = () => dragged
