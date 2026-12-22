import { Volume2 } from 'lucide-react'
import { updateProject } from '../../core/commands'
import { formatDb } from '../../core/gain'
import { GAIN_MAX_DB, GAIN_MIN_DB, type Project } from '../../core/schema'
import { edit } from '../../state/projectStore'
import { Fader } from '../../ui/controls'
import { OutputStrip } from './OutputStrip'

/** What leaves the speakers, and how loud. */
export function MasterOutput({ project }: { project: Project }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <OutputStrip />
      <label className="flex items-center gap-2 text-ink-3 max-sm:hidden">
        <Volume2 size={16} strokeWidth={1.75} aria-hidden />
        <Fader
          label="Master volume"
          hint={`Master volume: ${formatDb(project.master.gainDb)}`}
          className="w-24"
          value={project.master.gainDb}
          min={GAIN_MIN_DB}
          max={GAIN_MAX_DB}
          step={0.5}
          onChange={(gainDb) =>
            edit('master volume', (p) => updateProject(p, { master: { gainDb } }), 'master')
          }
        />
      </label>
    </div>
  )
}
