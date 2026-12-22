import { hasKnob } from './automation'
import { repairMixer } from './mixer'
import { projectSchema, SCHEMA_VERSION, type Clip, type Project, type Row } from './schema'

/** A message that can be shown to the user as it is. */
export class ProjectFormatError extends Error {
  override name = 'ProjectFormatError'
}

type Raw = Record<string, unknown>

const isRecord = (value: unknown): value is Raw =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const mapRecords = (value: unknown, fn: (item: Raw) => Raw): unknown =>
  Array.isArray(value) ? value.map((item: unknown) => (isRecord(item) ? fn(item) : item)) : value

/** migrations[n] lifts a document from version n to n + 1. Never edit old ones. */
const migrations: Record<number, (doc: Raw) => Raw> = {
  // Rolls, chance and a grid per lane.
  1: (doc) => ({
    ...doc,
    schemaVersion: 2,
    patterns: mapRecords(doc.patterns, (pattern) => ({
      ...pattern,
      divisions: {},
      lanes: isRecord(pattern.lanes)
        ? Object.fromEntries(
            Object.entries(pattern.lanes).map(([trackId, notes]) => [
              trackId,
              mapRecords(notes, (note) => ({ ...note, repeat: 1, chance: 100 })),
            ]),
          )
        : pattern.lanes,
    })),
  }),
  // A colour per track, and samplers that can follow the length of notes.
  2: (doc) => ({
    ...doc,
    schemaVersion: 3,
    tracks: mapRecords(doc.tracks, (track) => {
      const { instrument } = track
      const soundId = isRecord(instrument) ? String(instrument.soundId) : ''
      return {
        ...track,
        color: COLORS_IN_2.find(([start]) => soundId.startsWith(`factory.${start}`))?.[1] ?? 'violet',
        instrument: isRecord(instrument) ? { ...instrument, gate: false } : instrument,
      }
    }),
  }),
  // Samplers got a region, a loop, fades, an envelope and glide.
  3: (doc) => ({
    ...doc,
    schemaVersion: 4,
    tracks: mapRecords(doc.tracks, (track) => {
      const { instrument } = track
      if (!isRecord(instrument) || instrument.type !== 'sampler') return track
      const isHeld = HELD_IN_3.test(String(instrument.soundId))
      return {
        ...track,
        instrument: {
          ...instrument,
          region: { start: 0, end: 1 },
          loop: null,
          reverse: false,
          gainDb: 0,
          fadeIn: 0,
          fadeOut: 0,
          envelope: { attack: 0.001, decay: 0.3, sustain: 1, release: isHeld ? 0.3 : 0.12 },
          glide: 0,
        },
      }
    }),
  }),
  // The arrangement, and a colour per pattern for its clips.
  4: (doc) => ({
    ...doc,
    schemaVersion: 5,
    patterns: Array.isArray(doc.patterns)
      ? doc.patterns.map((pattern: unknown, i) =>
          isRecord(pattern) ? { ...pattern, color: PATTERN_COLORS_IN_5[i % 10] } : pattern,
        )
      : doc.patterns,
    arrangement: {
      rows: Array.from({ length: 6 }, (_, i) => ({
        id: `row-${i + 1}`,
        name: `Row ${i + 1}`,
        groupId: null,
        mute: false,
        solo: false,
      })),
      groups: [],
      clips: [],
      sections: [],
      loop: null,
    },
  }),
  // The mixer: an insert per track and per row with recordings, and two returns.
  5: (doc) => {
    const insert = (id: string) => ({ ...CHANNEL_IN_6, id, kind: 'insert' })
    const inserts: Raw[] = []
    const arrangement = isRecord(doc.arrangement) ? doc.arrangement : {}
    const clips = Array.isArray(arrangement.clips) ? arrangement.clips.filter(isRecord) : []
    const withAudio = new Set(clips.filter((c) => c.type === 'audio').map((c) => c.rowId))
    return {
      ...doc,
      schemaVersion: 6,
      tracks: mapRecords(doc.tracks, (track) => {
        const channelId = `mix-${String(track.id)}`.slice(0, 64)
        inserts.push(insert(channelId))
        return { ...track, channelId }
      }),
      arrangement: {
        ...arrangement,
        rows: mapRecords(arrangement.rows, (row) => {
          if (!withAudio.has(row.id)) return { ...row, channelId: null }
          const channelId = `mix-${String(row.id)}`.slice(0, 64)
          inserts.push(insert(channelId))
          return { ...row, channelId }
        }),
      },
      mixer: [...inserts, ...RETURNS_IN_6],
      master: { ...(isRecord(doc.master) ? doc.master : {}), effects: [] },
    }
  },
  // Automation is a new kind of clip. What was there before stays as it is.
  6: (doc) => ({ ...doc, schemaVersion: 7 }),
}

const CHANNEL_IN_6 = {
  name: null,
  color: null,
  gainDb: 0,
  pan: 0,
  mute: false,
  solo: false,
  output: null,
  sends: {},
  effects: [],
}

const RETURNS_IN_6 = [
  {
    ...CHANNEL_IN_6,
    id: 'return-reverb',
    kind: 'return',
    name: 'Reverb',
    color: 'violet',
    effects: [
      {
        id: 'fx-reverb',
        type: 'reverb',
        enabled: true,
        params: { decay: 2.2, size: 0.6, damp: 7000, predelay: 0.02, lowCut: 180, width: 1, mix: 1 },
      },
    ],
  },
  {
    ...CHANNEL_IN_6,
    id: 'return-delay',
    kind: 'return',
    name: 'Delay',
    color: 'verdigris',
    effects: [
      {
        id: 'fx-delay',
        type: 'delay',
        enabled: true,
        params: { time: 6, free: 0.35, feedback: 0.4, pingPong: 1, lowCut: 200, highCut: 6000, mix: 1 },
      },
    ],
  },
]

const PATTERN_COLORS_IN_5 = [
  'cobalt',
  'brass',
  'plum',
  'moss',
  'ember',
  'indigo',
  'verdigris',
  'rust',
  'violet',
  'ash',
] as const

/** Instruments of version 3 that die away slowly once their key goes up. */
const HELD_IN_3 = /^factory\.(piano|guitar|strings|brass|wood|organ|voice)\./

/** What the sounds that existed in version 2 look like. */
const COLORS_IN_2 = [
  ['kick', 'ember'],
  ['snare', 'brass'],
  ['clap', 'brass'],
  ['hat', 'verdigris'],
  ['cymbal', 'verdigris'],
  ['perc', 'moss'],
  ['rim', 'moss'],
  ['808', 'cobalt'],
  ['sub', 'cobalt'],
  ['bass', 'cobalt'],
  ['bell', 'indigo'],
  ['pluck', 'plum'],
  ['fx', 'ash'],
] as const

/** Turns untrusted data (a file, an old database entry) into a valid project. */
export function parseProject(raw: unknown): Project {
  if (!isRecord(raw) || typeof raw.schemaVersion !== 'number') {
    throw new ProjectFormatError('This is not a BEATFORGE project')
  }
  if (raw.schemaVersion > SCHEMA_VERSION) {
    throw new ProjectFormatError('This project was made with a newer version of BEATFORGE')
  }
  let doc = raw
  for (let version = raw.schemaVersion; version < SCHEMA_VERSION; version++) {
    const migrate = migrations[version]
    if (!migrate) throw new ProjectFormatError('This project version is no longer supported')
    doc = migrate(doc)
  }
  const result = projectSchema.safeParse(doc)
  if (!result.success) {
    const where = result.error.issues[0]?.path.join('.') || 'project'
    throw new ProjectFormatError(`The project is damaged and cannot be opened (${where})`)
  }
  return dropOrphans(result.data)
}

/** Leftovers of things that no longer exist would be invisible and undeletable. */
const dropOrphans = (project: Project): Project =>
  dropLostAutomation(repairMixer(dropLostClips(dropLostNotes(project))))

function dropLostClips(project: Project): Project {
  const { arrangement, patterns } = project
  const rows = new Set(arrangement.rows.map((r) => r.id))
  const groups = new Set(arrangement.groups.map((g) => g.id))
  const known = new Set(patterns.map((p) => p.id))
  const isFine = (clip: Clip) =>
    rows.has(clip.rowId) && (clip.type !== 'pattern' || known.has(clip.patternId))
  const isLost = ({ groupId }: Row) => groupId !== null && !groups.has(groupId)
  if (arrangement.clips.every(isFine) && !arrangement.rows.some(isLost)) return project
  return {
    ...project,
    arrangement: {
      ...arrangement,
      rows: arrangement.rows.map((row) => (isLost(row) ? { ...row, groupId: null } : row)),
      clips: arrangement.clips.filter(isFine),
    },
  }
}

function dropLostAutomation(project: Project): Project {
  const { arrangement } = project
  const clips = arrangement.clips.filter((c) => c.type !== 'automation' || hasKnob(project, c))
  return clips.length === arrangement.clips.length
    ? project
    : { ...project, arrangement: { ...arrangement, clips } }
}

function dropLostNotes(project: Project): Project {
  const known = new Set(project.tracks.map((t) => t.id))
  const isClean = project.patterns.every((p) =>
    [p.lanes, p.divisions].every((entries) => Object.keys(entries).every((k) => known.has(k))),
  )
  if (isClean) return project
  return {
    ...project,
    patterns: project.patterns.map((pattern) => ({
      ...pattern,
      lanes: Object.fromEntries(Object.entries(pattern.lanes).filter(([k]) => known.has(k))),
      divisions: Object.fromEntries(
        Object.entries(pattern.divisions).filter(([k]) => known.has(k)),
      ),
    })),
  }
}
