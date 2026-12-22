import { selectActivePattern, useProject } from '../../state/projectStore'
import { useStageFocus } from '../../ui/stageFocus'
import { PatternBar } from '../sequencer/PatternBar'
import { Stage } from './Stage'
import { Toolbar } from './Toolbar'

/** Patterns and recordings along the time of the whole song. */
export function Arrangement() {
  const project = useProject((s) => s.project)
  const pattern = useProject(selectActivePattern)
  const focus = useStageFocus()
  if (!project || !pattern) return null
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" {...focus}>
      <PatternBar project={project} pattern={pattern} unit="bars" draggable />
      <Toolbar project={project} />
      <Stage project={project} pattern={pattern} />
    </div>
  )
}
