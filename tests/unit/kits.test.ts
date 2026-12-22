import { describe, expect, it } from 'vitest'
import { emptyRecipe, kitTracks, templates } from '../../src/content/templates'
import { buildProject } from '../../src/content/recipe'
import { updateChannel } from '../../src/core/commands'
import { applyKit, kitFromProject, projectFromKit } from '../../src/core/kits'
import { parseProject } from '../../src/core/migrations'
import type { Project } from '../../src/core/schema'
import { findSound } from '../../src/library/catalog'

const template = (id: string) => buildProject(templates.find((t) => t.id === id)!)
const notesOf = (project: Project) => project.patterns.map((p) => p.lanes)
const soundOf = (project: Project, name: string) =>
  project.tracks.find((t) => t.name === name)?.instrument.soundId

describe('kits', () => {
  it('keep the tracks and leave notes, mute and solo behind', () => {
    const project = template('trap')
    const muted = updateChannel(project, project.tracks[0]!.id, { mute: true, gainDb: -9 })
    const kit = kitFromProject(muted, '  Mine ')
    expect(kit.name).toBe('Mine')
    expect(kit.id).not.toBe(project.id)
    expect(kit.tracks[0]!.channel).toMatchObject({ mute: false, gainDb: -9 })
    expect(kit.patterns).toHaveLength(1)
    expect(kit.patterns[0]!.lanes).toEqual({})
    // Stored and read like a project.
    expect(parseProject(JSON.parse(JSON.stringify(kit)))).toEqual(kit)
  })

  it('start projects that do not share ids', () => {
    const kit = kitFromProject(template('house'), 'House')
    const [a, b] = [projectFromKit(kit), projectFromKit(kit)]
    const ids = [kit, a, b].flatMap((p) => [p.id, ...p.tracks.map((t) => t.id)])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('change the sounds of a beat but not its rhythm', () => {
    const beat = template('trap')
    const kit = kitFromProject(template('house'), 'House')
    const next = applyKit(beat, kit, findSound)
    expect(soundOf(next, 'Kick')).toBe('factory.kick.piston')
    expect(soundOf(next, 'Bell')).toBe('factory.bell.music-box')
    // House calls it Bass and Trap calls it 808. Both are the low end.
    expect(next.tracks.slice(0, beat.tracks.length).map((t) => t.id)).toEqual(
      beat.tracks.map((t) => t.id),
    )
    const drums = beat.tracks.filter((t) => !findSound(t.instrument.soundId)?.pitched)
    for (const { id } of drums) expect(notesOf(next)[0]![id]).toEqual(notesOf(beat)[0]![id])
  })

  it('add what is missing, without doubling anything', () => {
    const start = { ...buildProject(emptyRecipe) }
    const small = { ...start, tracks: start.tracks.slice(0, 2) }
    const kit = kitFromProject(start, 'All')
    const next = applyKit(small, kit, findSound)
    expect(next.tracks.map((t) => t.name).sort()).toEqual(start.tracks.map((t) => t.name).sort())
    const again = applyKit(next, kit, findSound)
    expect(again.tracks).toHaveLength(start.tracks.length)
  })

  it('from templates hold the seven standard tracks', () => {
    for (const { tracks } of templates) expect(Object.keys(kitTracks(tracks))).toHaveLength(7)
  })
})
