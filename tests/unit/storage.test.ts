import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPatternClip } from '../../src/core/arrangement'
import { addPattern, updateProject } from '../../src/core/commands'
import { setStep } from '../../src/core/steps'
import { parseProject, ProjectFormatError } from '../../src/core/migrations'
import { setDivision } from '../../src/core/steps'
import { startAutosave } from '../../src/state/autosave'
import { closeProject, edit, openProject, redo, undo, useProject } from '../../src/state/projectStore'
import { once, openDatabase } from '../../src/storage/database'
import { readProjectFile, projectFileName, serializeProject } from '../../src/storage/projectFile'
import { LocalProjectRepository } from '../../src/storage/projectRepository'
import { LocalSampleRepository, SampleMissingError } from '../../src/storage/sampleRepository'
import { drumProject, emptyProject, sampleInfo } from './helpers'

let dbCount = 0
const freshRepository = () => {
  const name = `test-${++dbCount}`
  return { repository: new LocalProjectRepository(() => openDatabase(name)), name }
}
const SESSION = { patternId: null, trackId: null }

describe('parseProject', () => {
  it('accepts what we write', () => {
    const { project } = drumProject([0, 5])
    expect(parseProject(JSON.parse(JSON.stringify(project)))).toEqual(project)
  })

  it.each([
    ['nothing', null],
    ['a foreign file', { hello: 1 }],
    ['a newer version', { ...emptyProject(), schemaVersion: 99 }],
    ['a broken tempo', { ...emptyProject(), bpm: 'fast' }],
    ['a project without patterns', { ...emptyProject(), patterns: [] }],
  ])('rejects %s with a readable message', (_label, raw) => {
    expect(() => parseProject(raw)).toThrow(ProjectFormatError)
  })

  it('opens a project from version 3 and its samplers sound as before', () => {
    const { project } = drumProject([0])
    const old = JSON.parse(JSON.stringify(project))
    old.schemaVersion = 3
    const plain = { type: 'sampler', tune: 2, length: 0.5, mono: false, gate: true }
    old.tracks = ['factory.kick.anvil', 'factory.guitar.steel'].map((soundId, i) => ({
      ...old.tracks[0],
      id: `t${i}`,
      instrument: { ...plain, soundId },
    }))
    old.patterns[0].lanes = {}
    const [kick, guitar] = parseProject(old).tracks.map((track) => track.instrument)
    expect(kick).toMatchObject({
      ...plain,
      region: { start: 0, end: 1 },
      loop: null,
      reverse: false,
      gainDb: 0,
      glide: 0,
      envelope: { sustain: 1, release: 0.12 },
    })
    // Held instruments always rang on for longer.
    expect(guitar).toMatchObject({ envelope: { release: 0.3 } })
  })

  it('gives a project from version 4 an empty arrangement and its patterns a colour each', () => {
    const { project } = drumProject([0])
    const old = JSON.parse(JSON.stringify(addPattern(project).project))
    old.schemaVersion = 4
    delete old.arrangement
    for (const pattern of old.patterns) delete pattern.color
    const { patterns, arrangement } = parseProject(old)
    expect(patterns.map((p) => p.color)).toEqual(['cobalt', 'brass'])
    expect(arrangement.rows.map((r) => r.name)).toEqual([1, 2, 3, 4, 5, 6].map((n) => `Row ${n}`))
    expect(arrangement).toMatchObject({ clips: [], sections: [], groups: [], loop: null })
  })

  it('drops clips of patterns and rows that are gone', () => {
    const { project } = drumProject([0])
    const [row, other] = project.arrangement.rows
    const clip = createPatternClip(project, project.patterns[0]!, row!.id, 0)
    const broken = {
      ...project,
      arrangement: {
        ...project.arrangement,
        rows: [row, { ...other, groupId: 'gone' }],
        clips: [clip, { ...clip, id: 'b', patternId: 'gone' }, { ...clip, id: 'c', rowId: 'gone' }],
      },
    }
    const { arrangement } = parseProject(broken)
    expect(arrangement.clips).toEqual([clip])
    expect(arrangement.rows[1]).toEqual({ ...other, groupId: null })
  })

  it('drops notes and grids of tracks that are gone', () => {
    const { project, patternId, trackId } = drumProject([0])
    const parsed = parseProject({ ...setDivision(project, patternId, trackId, '1/32'), tracks: [] })
    expect(parsed.patterns[0]).toMatchObject({ lanes: {}, divisions: {} })
  })

  it('opens a project from version 1 and keeps every note', () => {
    const { project } = drumProject([0, 5])
    // What the first release wrote: no rolls, no chance, no grids.
    const old = JSON.parse(JSON.stringify(project))
    old.schemaVersion = 1
    delete old.arrangement
    delete old.mixer
    old.master = { gainDb: 0 }
    for (const pattern of old.patterns) {
      delete pattern.color
      delete pattern.divisions
      for (const note of Object.values<Record<string, unknown>[]>(pattern.lanes).flat()) {
        delete note.repeat
        delete note.chance
      }
    }
    for (const track of old.tracks) {
      track.instrument.soundId = 'factory.kick.anvil'
      delete track.color
      delete track.channelId
      delete track.instrument.gate
    }
    expect(JSON.stringify(old)).not.toMatch(/chance|color|gate/)
    const opened = parseProject(old)
    expect(opened.patterns).toEqual(project.patterns)
    expect(opened.tracks).toEqual([
      {
        ...project.tracks[0],
        channelId: `mix-${project.tracks[0]!.id}`,
        instrument: { ...project.tracks[0]!.instrument, soundId: 'factory.kick.anvil' },
      },
    ])
  })

  it('gives tracks from version 2 a colour and lets their sounds ring out as before', () => {
    const { project } = drumProject([0])
    const old = JSON.parse(JSON.stringify(project))
    old.schemaVersion = 2
    const [track] = old.tracks
    delete track.color
    delete track.instrument.gate
    old.tracks = ['factory.808.core', 'factory.bell.struck', 'somebody.else'].map((soundId, i) => ({
      ...track,
      id: `t${i}`,
      instrument: { ...track.instrument, soundId },
    }))
    const { tracks } = parseProject(old)
    expect(tracks.map((t) => t.color)).toEqual(['cobalt', 'indigo', 'violet'])
    expect(tracks.every((t) => t.instrument.type === 'sampler' && !t.instrument.gate)).toBe(true)
  })

  it('does not trip over a damaged project from version 1', () => {
    for (const patterns of [undefined, [null], [{ lanes: null }], [{ lanes: { a: [3] } }]]) {
      expect(() => parseProject({ ...emptyProject(), schemaVersion: 1, patterns })).toThrow(
        ProjectFormatError,
      )
    }
  })
})

describe('project files', () => {
  it('round-trips under a new id', () => {
    const { project } = drumProject([0, 3, 9])
    const { project: loaded, samples } = readProjectFile(serializeProject(project))
    expect(samples).toEqual([])
    expect(loaded.id).not.toBe(project.id)
    expect({ ...loaded, id: project.id }).toEqual(project)
  })

  it('carries the samples of the user along', () => {
    const data = Uint8Array.from({ length: 70_000 }, (_, i) => (i * 7) % 256).buffer
    const sample = { info: sampleInfo(), data }
    const text = serializeProject(emptyProject(), [sample])
    expect(readProjectFile(text).samples).toEqual([sample])
    // One that is damaged is left out, the project still opens.
    const broken = JSON.parse(text)
    broken.samples = [{ info: { id: 'own.x' }, data: '' }, null, { info: sampleInfo(), data: '%%%' }]
    expect(readProjectFile(JSON.stringify(broken)).samples).toEqual([])
  })

  it('refuses other JSON and makes safe file names', () => {
    expect(() => readProjectFile('{"a":1}')).toThrow(ProjectFormatError)
    expect(() => readProjectFile('not json')).toThrow(ProjectFormatError)
    expect(projectFileName(emptyProject({ name: 'a/b: "c"' }))).toBe('a b c.beatforge')
  })
})

describe('LocalProjectRepository', () => {
  it('saves, lists newest first, and removes', async () => {
    const { repository } = freshRepository()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(1000)
    await repository.save(emptyProject({ id: 'old' }), SESSION)
    vi.setSystemTime(2000)
    await repository.save(emptyProject({ id: 'new' }), { patternId: 'x', trackId: 'y' })
    vi.useRealTimers()
    expect((await repository.list()).map((e) => e.project.id)).toEqual(['new', 'old'])
    expect((await repository.get('new'))?.session).toEqual({ patternId: 'x', trackId: 'y' })
    await repository.remove('new')
    expect(await repository.get('new')).toBeNull()
  })

  it('still lists the others when one project is damaged', async () => {
    const { repository, name } = freshRepository()
    await repository.save(emptyProject({ id: 'good' }), SESSION)
    const db = await openDatabase(name)
    await db.put('projects', { id: 'bad', updatedAt: 1, doc: { schemaVersion: 1 }, session: SESSION })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await repository.list()).map((e) => e.project.id)).toEqual(['good'])
    log.mockRestore()
  })
})

describe('LocalSampleRepository', () => {
  const bytes = (...values: number[]) => Uint8Array.from(values).buffer

  it('keeps samples and their audio apart, and removes both', async () => {
    const samples = new LocalSampleRepository(() => openDatabase(`test-${++dbCount}`))
    const [snare, kick] = [sampleInfo(), sampleInfo({ id: 'own.b2', name: 'Attic Kick' })]
    await samples.add([
      { info: snare, data: bytes(1, 2, 3) },
      { info: kick, data: bytes(4) },
    ])
    expect(await samples.list()).toEqual([snare, kick])
    expect(await samples.read('own.a1')).toEqual(bytes(1, 2, 3))

    await samples.update({ ...snare, name: 'Cellar Snare' })
    expect((await samples.list())[0]!.name).toBe('Cellar Snare')
    expect(await samples.read('own.a1')).toEqual(bytes(1, 2, 3))

    await samples.remove(['own.a1'])
    expect(await samples.list()).toEqual([kick])
    await expect(samples.read('own.a1')).rejects.toThrow(SampleMissingError)
  })
})

describe('database', () => {
  it('gains the kits without losing projects from the first release', async () => {
    const name = `test-${++dbCount}`
    const old = await openDB(name, 1, {
      upgrade(db) {
        db.createObjectStore('projects', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt')
      },
    })
    await old.put('projects', { id: 'p1', updatedAt: 1, doc: emptyProject(), session: SESSION })
    old.close()

    const open = once(() => openDatabase(name))
    const projects = new LocalProjectRepository(open)
    const kits = new LocalProjectRepository(open, 'kits')
    await kits.save(emptyProject({ id: 'k1' }), SESSION)
    expect((await projects.list()).map((e) => e.project.id)).toEqual(['p1'])
    expect((await kits.list()).map((e) => e.project.id)).toEqual(['k1'])
    expect(await new LocalSampleRepository(open).list()).toEqual([])
  })
})

describe('history', () => {
  beforeEach(() => openProject(emptyProject()))
  afterEach(closeProject)
  const bpm = () => useProject.getState().project?.bpm
  const setBpm = (value: number, key?: string) =>
    edit('tempo', (p) => updateProject(p, { bpm: value }), key)

  it('undoes and redoes', () => {
    setBpm(130)
    setBpm(140)
    expect(undo()).toBe('tempo')
    expect(bpm()).toBe(130)
    undo()
    expect(bpm()).toBe(120)
    expect(undo()).toBeNull()
    redo()
    redo()
    expect(bpm()).toBe(140)
    expect(redo()).toBeNull()
  })

  it('treats one drag as one step', () => {
    for (let value = 121; value <= 150; value++) setBpm(value, 'drag-1')
    setBpm(151, 'drag-2')
    undo()
    expect(bpm()).toBe(150)
    undo()
    expect(bpm()).toBe(120)
  })

  it('does not merge into a gesture that was undone', () => {
    setBpm(130, 'drag')
    undo()
    setBpm(135, 'drag')
    undo()
    expect(bpm()).toBe(120)
  })

  it('ignores edits that change nothing', () => {
    edit('nothing', (p) => p)
    expect(useProject.getState().past).toHaveLength(0)
  })
})

describe('autosave', () => {
  it('writes changes shortly after the last edit and reports the state', async () => {
    const { repository } = freshRepository()
    const { project, patternId, trackId } = drumProject([0])
    openProject(project)
    const autosave = startAutosave(repository, (error) => {
      throw error
    })
    for (const step of [1, 2, 3]) {
      edit('step', (p) => setStep(p, patternId, trackId, step, { velocity: 100, pitch: 60 }))
    }
    expect(useProject.getState().saveStatus).toBe('dirty')
    await autosave.flush()
    expect(useProject.getState().saveStatus).toBe('saved')
    const stored = await repository.get(project.id)
    expect(stored?.project).toEqual(useProject.getState().project)
    autosave.dispose()
    closeProject()
  })

  it('saves again when an edit arrives during a write', async () => {
    const { repository } = freshRepository()
    openProject(emptyProject())
    const autosave = startAutosave(repository, () => {})
    edit('tempo', (p) => updateProject(p, { bpm: 130 }))
    const first = autosave.flush()
    edit('tempo', (p) => updateProject(p, { bpm: 140 }))
    await first
    expect(useProject.getState().saveStatus).toBe('dirty')
    await autosave.flush()
    expect((await repository.get('p1'))?.project.bpm).toBe(140)
    autosave.dispose()
    closeProject()
  })

  it('says so when storage fails', async () => {
    const { repository } = freshRepository()
    vi.spyOn(repository, 'save').mockRejectedValue(new Error('quota'))
    const onError = vi.fn()
    openProject(emptyProject())
    const autosave = startAutosave(repository, onError)
    edit('tempo', (p) => updateProject(p, { bpm: 130 }))
    await autosave.flush()
    expect(onError).toHaveBeenCalledOnce()
    expect(useProject.getState().saveStatus).toBe('failed')
    autosave.dispose()
    closeProject()
  })
})
