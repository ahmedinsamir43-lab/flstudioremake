import { chooseKey } from '../../app/keyActions'
import { noteName, SCALES } from '../../core/music'
import {
  SCALE_IDS,
  type MusicalKey,
  type Project,
  type ScaleId,
  type TimeSignature,
} from '../../core/schema'
import { setView, useView } from '../../state/viewStore'
import { Select, Switch } from '../../ui/controls'

const SIGNATURES = ['4/4', '3/4', '5/4', '6/8', '7/8'] as const

export function KeyFields(props: { value: MusicalKey; onChange: (key: MusicalKey) => void }) {
  const { value, onChange } = props
  return (
    <div className="flex gap-1.5">
      <Select
        label="Key"
        className="w-16"
        value={value.root}
        onChange={(event) => onChange({ ...value, root: Number(event.target.value) })}
      >
        {Array.from({ length: 12 }, (_, root) => (
          <option key={root} value={root}>
            {noteName(root, { root, scale: value.scale })}
          </option>
        ))}
      </Select>
      <Select
        label="Scale"
        className="min-w-0 flex-1 basis-40"
        value={value.scale}
        onChange={(event) => onChange({ ...value, scale: event.target.value as ScaleId })}
      >
        {SCALE_IDS.map((id) => (
          <option key={id} value={id}>
            {SCALES[id].label}
          </option>
        ))}
      </Select>
    </div>
  )
}

/** The key of the open project, and whether its notes come along. */
export function ProjectKey({ project }: { project: Project }) {
  const follow = useView((s) => s.notesFollowKey)
  return (
    <div className="flex flex-col gap-1.5">
      <KeyFields value={project.key} onChange={chooseKey} />
      <Switch
        label="Move the notes along"
        hint="On: the whole song changes to the new key. Off: only the label changes, for notes that are right already"
        on={follow}
        onChange={(notesFollowKey) => setView({ notesFollowKey })}
      />
    </div>
  )
}

export function SignatureField(props: {
  value: TimeSignature
  onChange: (signature: TimeSignature) => void
}) {
  const { value, onChange } = props
  return (
    <Select
      label="Time signature"
      className="w-20"
      value={`${value.beats}/${value.unit}`}
      onChange={(event) => {
        const [beats, unit] = event.target.value.split('/').map(Number)
        if (beats && (unit === 4 || unit === 8)) onChange({ beats, unit })
      }}
    >
      {SIGNATURES.map((label) => (
        <option key={label}>{label}</option>
      ))}
    </Select>
  )
}

/** The year only shows when it is not this one. */
export const formatDate = (time: number) =>
  new Intl.DateTimeFormat('en', {
    month: 'short',
    day: 'numeric',
    year: new Date(time).getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
  }).format(time)
