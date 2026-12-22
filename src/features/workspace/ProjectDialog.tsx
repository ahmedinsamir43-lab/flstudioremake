import { updateProject } from '../../core/commands'
import type { Project } from '../../core/schema'
import { edit } from '../../state/projectStore'
import { inputClass } from '../../ui/controls'
import { Dialog } from '../../ui/Dialog'
import { formatDate, KeyFields, SignatureField } from './ProjectFields'

export function ProjectDialog({ project, onClose }: { project: Project; onClose: () => void }) {
  return (
    <Dialog title="Project details" onClose={onClose}>
      <dl className="grid grid-cols-[7rem_1fr] items-center gap-x-4 gap-y-4 px-5 py-5 text-sm">
        <dt className="text-ink-2">Name</dt>
        <dd>
          <input
            aria-label="Project name"
            className={inputClass}
            defaultValue={project.name}
            maxLength={80}
            onChange={(event) => {
              const name = event.target.value.trim()
              if (name) edit('project name', (p) => updateProject(p, { name }), 'details-name')
            }}
          />
        </dd>
        <dt className="text-ink-2">Key</dt>
        <dd>
          <KeyFields
            value={project.key}
            onChange={(key) => edit('key', (p) => updateProject(p, { key }))}
          />
        </dd>
        <dt className="text-ink-2">Time signature</dt>
        <dd>
          <SignatureField
            value={project.timeSignature}
            onChange={(timeSignature) =>
              edit('time signature', (p) => updateProject(p, { timeSignature }))
            }
          />
        </dd>
        <dt className="text-ink-2">Created</dt>
        <dd className="text-ink">{formatDate(project.createdAt)}</dd>
      </dl>
      <p className="border-t border-line px-5 py-4 text-sm text-ink-3">
        The key guides new notes and the pitch lane. Notes that are already there stay as they are
      </p>
    </Dialog>
  )
}
