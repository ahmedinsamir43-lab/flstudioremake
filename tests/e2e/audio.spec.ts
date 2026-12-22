import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { createProject, isOn, pad, saved, setLane } from './helpers'

/**
 * These tests listen. The first group renders through the real graph with an
 * OfflineAudioContext and looks at samples, the second one watches the live
 * engine hand sources to the audio thread.
 */

interface Spec {
  bpm?: number
  swing?: number
  bars?: number
  tracks: { sound: string; grid?: string; hits: string; pan?: number; mute?: boolean; solo?: boolean; choke?: string; gainDb?: number }[]
}

/** Renders one bar and returns loud onsets in seconds, and levels per side. */
const render = (page: Page, spec: Spec, shift = 0) =>
  page.evaluate(async ({ spec, shift }) => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    const { renderPattern } = await load('/src/audio/renderOffline.ts')
    const { buildProject } = await load('/src/content/recipe.ts')
    const tracks = Object.fromEntries(
      spec.tracks.map((t, i) => [
        `t${i}`,
        { name: `t${i}`, sound: t.sound, pan: t.pan, chokeGroup: t.choke, gainDb: t.gainDb },
      ]),
    )
    const parts = Object.fromEntries(spec.tracks.map((t, i) => [`t${i}`, { grid: t.grid ?? '1/16', steps: t.hits }]),
    )
    const project = buildProject({
      id: 'test',
      name: 'test',
      hint: '',
      bpm: spec.bpm ?? 120,
      swing: spec.swing,
      key: { root: 0, scale: 'minor' },
      tracks,
      patterns: [{ name: 'p', bars: spec.bars ?? 1, parts }],
    })
    spec.tracks.forEach((t, i) => {
      project.tracks[i].channel.mute = t.mute ?? false
      project.tracks[i].channel.solo = t.solo ?? false
    })
    for (const notes of Object.values<{ start: number }[]>(project.patterns[0].lanes)) {
      for (const note of notes) note.start += shift
    }
    const buffer: AudioBuffer = await renderPattern(project, project.patterns[0], { tail: 1 })
    const left = buffer.getChannelData(0)
    const right = buffer.getChannelData(1)
    const onsets: number[] = []
    let quiet = 0
    for (let i = 0; i < left.length; i++) {
      const level = Math.max(Math.abs(left[i]!), Math.abs(right[i]!))
      if (level < 0.02) quiet++
      else {
        if (quiet > 500 || (i < 2000 && !onsets.length)) onsets.push(i / buffer.sampleRate)
        quiet = 0
      }
    }
    const peak = (data: Float32Array) => data.reduce((max, v) => Math.max(max, Math.abs(v)), 0)
    const energy = (from: number, to: number) => {
      let sum = 0
      const [a, b] = [from, to].map((s) => Math.round(s * buffer.sampleRate)) as [number, number]
      for (let i = a; i < b; i++) sum += left[i]! ** 2
      return Math.sqrt(sum / (b - a))
    }
    return {
      onsets,
      left: peak(left),
      right: peak(right),
      after: energy(0.27, 0.35),
      duration: buffer.duration,
    }
  }, { spec, shift })

test.describe('rendered audio', () => {
  test.beforeEach(({ page }) => page.goto('/'))
  const NAIL = 'factory.rim.nail'

  test('hits land on the grid to the sample', async ({ page }) => {
    const { onsets } = await render(page, { bpm: 140, tracks: [{ sound: NAIL, hits: '9...9...9...9.9.' }] })
    const step = 60 / 140 / 4
    const expected = [0, 4, 8, 12, 14].map((s) => s * step)
    expect(onsets).toHaveLength(5)
    // The limiter delays by three milliseconds, the same for every note.
    expect(onsets[0]).toBeLessThan(0.004)
    onsets.forEach((t, i) => expect(Math.abs(t - onsets[0]! - expected[i]!)).toBeLessThan(0.0002))
  })

  test('swing moves the off-beat', async ({ page }) => {
    const { onsets } = await render(page, { swing: 75, tracks: [{ sound: NAIL, hits: '99..99..........' }] })
    expect(onsets[1]! - onsets[0]!).toBeCloseTo(0.1875, 3)
    expect(onsets[2]! - onsets[0]!).toBeCloseTo(0.5, 3)
  })

  test('rolls divide a step evenly', async ({ page }) => {
    const { onsets } = await render(page, { bpm: 60, tracks: [{ sound: NAIL, hits: "9'...9''......9'''..." }] })
    // A step is a quarter of a second at 60 BPM.
    const expected = [0, 0.125, 1, 1.0833, 1.1667, 2.75, 2.8125, 2.875, 2.9375]
    expect(onsets).toHaveLength(expected.length)
    onsets.forEach((t, i) => expect(Math.abs(t - onsets[0]! - expected[i]!)).toBeLessThan(0.0005))
  })

  test('triplets divide a beat by three and ignore the swing', async ({ page }) => {
    const tracks = [{ sound: NAIL, grid: '1/8T', hits: '999 9.. ... ...' }]
    const { onsets } = await render(page, { swing: 70, tracks })
    const expected = [0, 1 / 6, 2 / 6, 0.5]
    expect(onsets).toHaveLength(4)
    onsets.forEach((t, i) => expect(Math.abs(t - onsets[0]! - expected[i]!)).toBeLessThan(0.0002))
  })

  test('a hit off the grid sounds off the grid', async ({ page }) => {
    const tracks = [{ sound: NAIL, hits: '9...............' }]
    const [on] = (await render(page, { tracks })).onsets
    const [late] = (await render(page, { tracks }, 24)).onsets
    // 24 of 480 ticks a beat, at half a second a beat.
    expect(late! - on!).toBeCloseTo(0.025, 3)
  })

  test('mute, solo and pan reach the signal', async ({ page }) => {
    const hits = '9...............'
    const muted = await render(page, { tracks: [{ sound: NAIL, hits, mute: true }] })
    expect(muted.left + muted.right).toBe(0)
    const solo = await render(page, {
      tracks: [
        { sound: NAIL, hits: '9.......9.......' },
        { sound: NAIL, hits: '....9...........', solo: true },
      ],
    })
    expect(solo.onsets).toHaveLength(1)
    expect(solo.onsets[0]).toBeGreaterThan(0.49)
    const panned = await render(page, { tracks: [{ sound: NAIL, hits, pan: 1 }] })
    expect(panned.left).toBeLessThan(0.001)
    // The very first sample of a render is as loud as any other.
    expect(panned.right).toBeCloseTo(0.8, 1)
  })

  test('a closed hi-hat chokes the open one', async ({ page }) => {
    const hats = (choke?: string) => ({
      tracks: [
        { sound: 'factory.hat.furnace', hits: '9...............', choke },
        // Almost silent, so what is left in the measurement is the open hat.
        { sound: 'factory.hat.needle', hits: '..1.............', choke, gainDb: -50 },
      ],
    })
    const free = await render(page, hats())
    const choked = await render(page, hats('hats'))
    expect(free.after).toBeGreaterThan(0.004)
    expect(choked.after).toBeLessThan(free.after / 50)
  })

  test('stacked 808s stay below full scale', async ({ page }) => {
    const { left, right } = await render(page, {
      tracks: Array.from({ length: 6 }, () => ({
        sound: 'factory.808.scorch',
        hits: '9.....9...9.....',
        gainDb: 6,
      })),
    })
    expect(Math.max(left, right)).toBeGreaterThan(0.5)
    expect(Math.max(left, right)).toBeLessThanOrEqual(0.967)
  })
})

test.describe('held notes', () => {
  test.beforeEach(({ page }) => page.goto('/'))

  interface Held {
    sound: string
    /** `[step, interval, force, length in steps]` */
    notes: [number, number, number, number][]
    /** Changes to the instrument, like `{ gate: true }`. */
    settings?: Record<string, unknown>
  }
  /** Renders two bars at 120 BPM, so a step is 125 ms, and measures the level every 25 ms and the pitch. */
  const listen = (page: Page, held: Held, pitchAt = 0.25, longest = 600) =>
    page.evaluate(async ({ held, pitchAt, longest }) => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { renderPattern } = await load('/src/audio/renderOffline.ts')
      const { buildProject } = await load('/src/content/recipe.ts')
      const project = buildProject({
        id: 'test',
        name: 'test',
        hint: '',
        bpm: 120,
        key: { root: 9, scale: 'minor' },
        tracks: { a: { name: 'a', sound: held.sound } },
        patterns: [{ name: 'p', bars: 2, parts: { a: held.notes } }],
      })
      Object.assign(project.tracks[0].instrument, held.settings)
      const buffer: AudioBuffer = await renderPattern(project, project.patterns[0], { tail: 1 })
      const [left, right] = [buffer.getChannelData(0), buffer.getChannelData(1)]
      const rate = buffer.sampleRate
      const window = Math.round(rate * 0.025)
      const levels = Array.from({ length: Math.floor(left.length / window) }, (_, i) => {
        let sum = 0
        for (let j = i * window; j < (i + 1) * window; j++) sum += left[j]! ** 2 + right[j]! ** 2
        return Math.sqrt(sum / window / 2)
      })
      const from = Math.round(pitchAt * rate)
      const match = (lag: number) => {
        let [sum, a, b] = [0, 0, 0]
        for (let i = from; i < from + 4000; i++) {
          sum += left[i]! * left[i + lag]!
          a += left[i]! ** 2
          b += left[i + lag]! ** 2
        }
        return sum / Math.sqrt(a * b)
      }
      let best = 40
      for (let lag = 40; lag < longest; lag++) if (match(lag) > match(best) + 0.002) best = lag
      return { levels, hz: rate / best, first: project.patterns[0].lanes[project.tracks[0].id][0].pitch }
    }, { held, pitchAt, longest })
  const at = (levels: number[], seconds: number) => levels[Math.round(seconds / 0.025)]!
  const hzOf = (pitch: number) => 440 * 2 ** ((pitch - 69) / 12)

  test('the synthesizer holds a note exactly as long as it is drawn', async ({ page }) => {
    const { levels, hz, first } = await listen(page, {
      sound: 'factory.synth.bellows-organ',
      notes: [[0, 0, 7, 4], [16, 0, 7, 8]],
    })
    expect(Math.abs(1200 * Math.log2(hz / hzOf(first)))).toBeLessThan(25)
    // Four steps are half a second, eight steps a whole one.
    expect(at(levels, 0.45)).toBeGreaterThan(0.03)
    expect(at(levels, 0.9)).toBeLessThan(0.001)
    expect(at(levels, 2.9)).toBeGreaterThan(0.03)
    expect(at(levels, 3.4)).toBeLessThan(0.001)
  })

  test('chords sound together, and one voice plays only the last note', async ({ page }) => {
    const notes: Held['notes'] = [[0, 0, 7, 8], [0, 3, 7, 8], [0, 7, 7, 8]]
    const chord = await listen(page, { sound: 'factory.synth.bellows-organ', notes })
    const one = await listen(page, { sound: 'factory.synth.bellows-organ', notes: notes.slice(0, 1) })
    expect(at(chord.levels, 0.5) / at(one.levels, 0.5)).toBeGreaterThan(1.4)
    const line = await listen(page, {
      sound: 'factory.synth.bellows-organ',
      notes: [[0, 0, 7, 16], [4, 12, 7, 4]],
      settings: { mono: true },
    }, 0.75)
    expect(Math.abs(1200 * Math.log2(line.hz / hzOf(line.first + 12)))).toBeLessThan(25)
  })

  test('a bowed note lasts as long as it is drawn, and a guitar chord rings together', async ({ page }) => {
    const violin = await listen(page, { sound: 'factory.strings.violin', notes: [[0, 0, 9, 28]] })
    // Longer than the recording, so it has gone round its loop.
    expect(Math.abs(1200 * Math.log2(violin.hz / hzOf(violin.first)))).toBeLessThan(25)
    expect(at(violin.levels, 3.4)).toBeGreaterThan(at(violin.levels, 1) * 0.6)
    expect(at(violin.levels, 4.3)).toBeLessThan(0.001)
    const strum: Held['notes'] = [[0, 0, 9, 8], [1, 3, 9, 7], [2, 7, 9, 6]]
    const guitar = await listen(page, { sound: 'factory.guitar.steel', notes: strum })
    const cut = await listen(page, {
      sound: 'factory.guitar.steel',
      notes: strum,
      settings: { mono: true },
    })
    expect(at(guitar.levels, 0.7)).toBeGreaterThan(at(cut.levels, 0.7) * 1.1)
    expect(at(guitar.levels, 1.9)).toBeLessThan(0.002)
  })

  test('a sample rings out, or stops with the note when Hold is on', async ({ page }) => {
    const notes: Held['notes'] = [[0, 0, 9, 2]]
    const free = await listen(page, { sound: 'factory.808.core', notes, settings: { gate: false } })
    const held = await listen(page, { sound: 'factory.808.core', notes, settings: { gate: true } })
    expect(at(free.levels, 0.2)).toBeCloseTo(at(held.levels, 0.2), 3)
    expect(at(free.levels, 0.5)).toBeGreaterThan(0.05)
    expect(at(held.levels, 0.5)).toBeLessThan(0.001)
  })

  test('an 808 falls onto its note, and slides where two notes touch', async ({ page }) => {
    const notes: Held['notes'] = [[0, 0, 9, 8], [8, 12, 9, 8]]
    const settings = { glide: 0.3, drive: 0.1 }
    const LOW = 1100
    const start = await listen(page, { sound: 'factory.808.slide', notes, settings }, 0.5, LOW)
    expect(Math.abs(1200 * Math.log2(start.hz / hzOf(start.first)))).toBeLessThan(25)
    const middle = await listen(page, { sound: 'factory.808.slide', notes, settings }, 1.1, LOW)
    const semitones = 12 * Math.log2(middle.hz / hzOf(middle.first))
    expect(semitones).toBeGreaterThan(2)
    expect(semitones).toBeLessThan(10)
    const end = await listen(page, { sound: 'factory.808.slide', notes, settings }, 1.5, LOW)
    expect(Math.abs(1200 * Math.log2(end.hz / hzOf(end.first + 12)))).toBeLessThan(25)
    // Alone, a note has nothing to slide from.
    const alone = await listen(page, { sound: 'factory.808.slide', notes: [notes[1]!], settings }, 1.2, LOW)
    expect(Math.abs(1200 * Math.log2(alone.hz / hzOf(alone.first)))).toBeLessThan(25)
  })

  test('drive changes the tone of an 808 and hardly its loudness', async ({ page }) => {
    const notes: Held['notes'] = [[0, 0, 9, 8]]
    const clean = await listen(page, { sound: 'factory.808.hammer', notes, settings: { drive: 0 } })
    const dirty = await listen(page, { sound: 'factory.808.hammer', notes, settings: { drive: 1 } })
    const ratio = at(dirty.levels, 0.1) / at(clean.levels, 0.1)
    expect(ratio).toBeGreaterThan(0.7)
    expect(ratio).toBeLessThan(1.5)
  })

  test('an 808 rings through its short steps, and ends with them when Hold is on', async ({ page }) => {
    const notes: Held['notes'] = [[0, 0, 9, 1]]
    const free = await listen(page, { sound: 'factory.808.hammer', notes })
    const held = await listen(page, { sound: 'factory.808.hammer', notes, settings: { gate: true } })
    expect(at(free.levels, 0.6)).toBeGreaterThan(0.05)
    expect(at(held.levels, 0.6)).toBeLessThan(0.001)
    // It may have a sustain level, but without a key to hold it dies away all the same.
    const settings = { envelope: { attack: 0.001, decay: 0.4, sustain: 0.9, release: 0.1 } }
    expect(at((await listen(page, { sound: 'factory.808.hammer', notes, settings })).levels, 2)).toBeLessThan(0.001)
  })
})

test.describe('own samples', () => {
  /** Half a second of a low note, then half a second of a high one, played through the real graph. */
  const play = (page: Page, settings: object, note = { pitch: 57, seconds: 2 }) =>
    page.evaluate(async ({ settings, note }) => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { renderPattern } = await load('/src/audio/renderOffline.ts')
      const { encodeWav } = await load('/src/core/wav.ts')
      const { setOwnSounds } = await load('/src/library/catalog.ts')
      const { soundOf } = await load('/src/library/ownSounds.ts')
      const commands = await load('/src/core/commands.ts')
      const { createNote, putNotes } = await load('/src/core/notes.ts')
      const { buildProject } = await load('/src/content/recipe.ts')
      const rate = 44100
      const wave = Float32Array.from({ length: rate }, (_, i) =>
        Math.sin((2 * Math.PI * (i < rate / 2 ? 220 : 880) * i) / rate) * 0.5)
      const file: Uint8Array<ArrayBuffer> = encodeWav([wave], rate, 24)
      const sound = soundOf({
        id: 'own.test', name: 'Two tones', category: 'Keys', pack: '', tags: [], license: '',
        pitched: true, root: 57, key: null, bpm: null, seconds: 1, peaks: [1], addedAt: 0,
      })
      // The app reads its own list at the start, and would put that in place of this one.
      await (await load('/src/app/samples.ts')).samplesReady
      setOwnSounds([sound])
      let project = buildProject({
        id: 'own', name: 'own', hint: '', bpm: 120, key: { root: 9, scale: 'minor' }, tracks: {},
        patterns: [{ name: 'p', bars: 2, parts: {} }],
      })
      const track = commands.createTrack(sound)
      Object.assign(track.instrument, { gate: true }, settings)
      project = commands.addTrack(project, track)
      const pattern = project.patterns[0].id
      // At 120 BPM a second has 960 ticks.
      project = putNotes(project, pattern, track.id, [
        createNote({ start: 0, duration: note.seconds * 960, velocity: 120, pitch: note.pitch }),
      ])
      const read = () => Promise.resolve(file.buffer)
      const buffer: AudioBuffer = await renderPattern(project, project.patterns[0], { tail: 1, read })
      const data = buffer.getChannelData(0)
      /** Loudness and pitch in the tenth of a second after a moment. */
      const at = (seconds: number) => {
        const part = data.subarray(Math.round(seconds * rate), Math.round((seconds + 0.1) * rate))
        let [crossings, sum] = [0, 0]
        for (let i = 1; i < part.length; i++) {
          if (part[i - 1]! < 0 !== part[i]! < 0) crossings++
          sum += part[i]! ** 2
        }
        const level = Math.sqrt(sum / part.length)
        return { level, hz: level > 0.001 ? Math.round(crossings * 5) : 0 }
      }
      return { early: at(0.1), late: at(0.7), after: at(1.3), end: at(1.8), over: at(2.4) }
    }, { settings, note })
  test.beforeEach(({ page }) => page.goto('/'))
  const near = (value: number, wanted: number) => {
    expect(value).toBeGreaterThan(wanted * 0.94)
    expect(value).toBeLessThan(wanted * 1.06)
  }

  test('play forwards, backwards and as notes', async ({ page }) => {
    const plain = await play(page, {})
    near(plain.early.hz, 220)
    near(plain.late.hz, 880)
    expect(plain.after.level).toBeLessThan(0.001)
    const back = await play(page, { reverse: true })
    near(back.early.hz, 880)
    near(back.late.hz, 220)
    // An octave up, everything takes half the time.
    const high = await play(page, {}, { pitch: 69, seconds: 2 })
    near(high.early.hz, 440)
    expect(high.late.level).toBeLessThan(0.001)
  })

  test('play only their region, and repeat their loop until the note ends', async ({ page }) => {
    const cut = await play(page, { region: { start: 0.5, end: 1 } })
    near(cut.early.hz, 880)
    expect(cut.late.level).toBeLessThan(0.001)
    const loop = await play(page, { loop: { start: 0.6, end: 0.9 } })
    near(loop.early.hz, 220)
    near(loop.after.hz, 880)
    near(loop.end.hz, 880)
    expect(loop.over.level).toBeLessThan(0.001)
    const back = await play(page, { reverse: true, loop: { start: 0.1, end: 0.4 } })
    near(back.early.hz, 880)
    near(back.end.hz, 220)
  })

  test('follow gain, fades and the envelope', async ({ page }) => {
    const plain = await play(page, {})
    const quiet = await play(page, { gainDb: -12 })
    expect(quiet.early.level / plain.early.level).toBeCloseTo(0.251, 1)
    const faded = await play(page, { fadeIn: 0.8, fadeOut: 0.1 })
    expect(faded.early.level).toBeLessThan(plain.early.level * 0.5)
    const falling = await play(page, { envelope: { attack: 0.001, decay: 0.3, sustain: 0.1, release: 0.05 } })
    expect(falling.late.level).toBeLessThan(plain.late.level * 0.25)
  })
})

test('a beat with rolls and chance sounds the same after a reload', async ({ page }) => {
  /** Takes what the app has open, renders four passes and returns the peak of every 5 ms. */
  const listen = async () => {
    await page.getByRole('button', { name: 'File', exact: true }).click()
    const download = page.waitForEvent('download')
    await page.getByRole('menuitem', { name: 'Save to a file' }).click()
    const file = await readFile(await (await download).path(), 'utf8')
    return page.evaluate(async (file) => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { renderPattern } = await load('/src/audio/renderOffline.ts')
      const { readProjectFile } = await load('/src/storage/projectFile.ts')
      const { project } = readProjectFile(file)
      const buffer: AudioBuffer = await renderPattern(project, project.patterns[0], { passes: 4 })
      const data = buffer.getChannelData(0)
      const block = buffer.sampleRate / 200
      return Array.from({ length: Math.floor(data.length / block) }, (_, i) =>
        data.subarray(i * block, (i + 1) * block).reduce((max, v) => Math.max(max, Math.abs(v)), 0),
      )
    }, file)
  }
  // Not bit by bit, because browsers add up their nodes in any order.
  const difference = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)))
  await createProject(page, 'Trap', 'Same again')
  const before = await listen()
  await pad(page, 'Closed Hi-Hat', 16).click({ modifiers: ['Alt'] })
  await page.getByRole('button', { name: 'Chance', exact: true }).click()
  await setLane(page, 1, 0.5)
  await saved(page)
  const edited = await listen()
  expect(difference(before, edited)).toBeGreaterThan(0.05)
  await page.reload()
  await expect(pad(page, 'Closed Hi-Hat', 16)).toHaveAccessibleName(/roll of 2$/)
  expect(difference(edited, await listen())).toBeLessThan(0.0001)
})

test('the clock runs in browsers whose audio listener has no parameters', async ({ page }) => {
  // Like Firefox, where Tone.js refuses to start without some help.
  await page.addInitScript(() => {
    for (const name of Object.getOwnPropertyNames(AudioListener.prototype)) {
      if (/[XYZ]$/.test(name)) delete AudioListener.prototype[name as keyof AudioListener]
    }
  })
  await createProject(page, 'Empty', 'Like Firefox')
  expect(await page.evaluate(() => 'positionX' in new AudioContext().listener)).toBe(false)
  await page.keyboard.press('Space')
  await expect(page.locator('[data-position]')).not.toHaveText('1.1.1')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('a missing output device is reported instead of nothing happening', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(AudioContext.prototype, 'state', { get: () => 'suspended' })
    AudioContext.prototype.resume = () => new Promise(() => {})
  })
  await createProject(page, 'Empty', 'No device')
  await page.keyboard.press('Space')
  await expect(page.getByRole('alert')).toContainText('Audio could not be started')
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
})

interface Start {
  when: number
  lead: number
}

test.describe('live playback', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const starts: { when: number; lead: number }[] = []
      Object.assign(window, { starts })
      const original = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
        // The engine also measures the browser in contexts that nobody hears.
        if (this.context instanceof AudioContext) starts.push({ when, lead: when - this.context.currentTime })
        return original.call(this, when, ...rest)
      }
    })
  })
  const starts = (page: Page) =>
    page.evaluate(() => (window as unknown as { starts: Start[] }).starts.splice(0))

  test('notes are scheduled ahead and evenly, also while the page is busy', async ({ page }) => {
    await createProject(page, 'Empty', 'Timing')
    for (let step = 1; step <= 16; step += 2) await pad(page, 'Kick', step).click()
    await starts(page)
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    // Edits and short blocks of the main thread must not be audible.
    for (let i = 0; i < 6; i++) {
      await pad(page, 'Clap', i + 1).click()
      await page.evaluate(() => {
        const until = performance.now() + 40
        while (performance.now() < until);
      })
      await page.waitForTimeout(250)
    }
    await page.getByRole('button', { name: 'Stop' }).click()
    const events = await starts(page)
    expect(events.length).toBeGreaterThan(8)
    expect(Math.min(...events.map((e) => e.lead))).toBeGreaterThan(0)
    const step = 60 / 120 / 4
    for (const { when } of events) {
      const position = (when - events[0]!.when) / step
      expect(Math.abs(position - Math.round(position))).toBeLessThan(0.001)
    }
  })

  test('every start plays the first beat, also after stop and pause', async ({ page }) => {
    await createProject(page, 'Empty', 'Restart')
    await pad(page, 'Kick', 1).click()
    // Placing a hit previews it, as soon as the audio context is up.
    await expect.poll(async () => (await starts(page)).length).toBe(1)
    for (let i = 0; i < 3; i++) {
      await page.keyboard.press('Space')
      await expect(page.locator('[data-position]')).not.toHaveText('1.1.1')
      expect(await starts(page)).toHaveLength(1)
      await page.keyboard.press('Space')
      // The display follows a frame later. Without this the next round reads the old position.
      await expect(page.locator('[data-position]')).toHaveText('1.1.1')
    }
    // Pausing in the first beat and going on must not play it a second time.
    await page.keyboard.press('Space')
    await expect(page.locator('[data-position]')).not.toHaveText('1.1.1')
    await page.getByRole('button', { name: 'Pause' }).click()
    await starts(page)
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await page.waitForTimeout(400)
    expect(await starts(page)).toHaveLength(0)
    await page.waitForTimeout(1700)
    expect(await starts(page)).toHaveLength(1)
  })

  test('stop calls off a start that is still loading', async ({ page }) => {
    await createProject(page, 'Trap', 'Early stop')
    await page.evaluate(() => {
      const press = (name: string) =>
        document.querySelector<HTMLButtonElement>(`[aria-label="Transport"] button[aria-label="${name}"]`)!.click()
      press('Play')
      press('Stop')
    })
    await page.waitForTimeout(800)
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    expect(await starts(page)).toHaveLength(0)
  })

  test('sound comes out, the playhead moves, stop returns to the start', async ({ page }) => {
    await createProject(page, 'House', 'Meter')
    await page.keyboard.press('Space')
    const position = page.locator('[data-position]')
    await expect(position).not.toHaveText('1.1.1')
    const peak = page.getByRole('img', { name: 'Output level' })
    await expect(peak).toHaveText(/-\d+\.\d/)
    await expect(page.locator('[data-rows] [data-playhead]')).toHaveCSS('opacity', '1')

    await page.getByRole('button', { name: 'Pause' }).click()
    // The display is drawn once more in the frame after the click.
    await page.waitForTimeout(50)
    const paused = await position.textContent()
    await page.waitForTimeout(150)
    expect(await position.textContent()).toBe(paused)

    await page.getByRole('button', { name: 'Stop' }).click()
    await expect(position).toHaveText('1.1.1')
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
  })

  test('without loop the pattern plays once', async ({ page }) => {
    await createProject(page, 'Empty', 'Once')
    await page.getByRole('textbox', { name: 'Tempo' }).click()
    await page.keyboard.type('240')
    await page.keyboard.press('Enter')
    await pad(page, 'Kick', 1).click()
    // Placing a hit previews it, as soon as the audio context is up.
    await expect.poll(async () => (await starts(page)).length).toBe(1)
    await page.getByRole('button', { name: 'Loop' }).click()
    await page.keyboard.press('Space')
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 3000 })
    expect(await starts(page)).toHaveLength(1)
  })

  test('recording writes hits to the pattern without doubling them', async ({ page }) => {
    await createProject(page, 'Empty', 'Record')
    await starts(page)
    await page.keyboard.press('r')
    await expect(page.getByRole('button', { name: 'Record' })).toHaveAttribute('aria-pressed', 'true')
    await page.waitForTimeout(300)
    await page.keyboard.press('2')
    await page.waitForTimeout(400)
    expect(await starts(page)).toHaveLength(1)
    await page.keyboard.press('Space')
    const lit = page.locator('[data-track="Snare"] [data-pads] [aria-pressed="true"]')
    await expect(lit).toHaveCount(1)
    const step = Number(await lit.getAttribute('data-step'))
    expect(step).toBeGreaterThan(0)
    expect(step).toBeLessThan(10)
  })

  test('a roll plays all its hits in time, live as well', async ({ page }) => {
    await createProject(page, 'Empty', 'Live roll')
    for (let i = 0; i < 2; i++) await pad(page, 'Closed Hi-Hat', 5).click({ modifiers: ['Alt'] })
    await page.waitForTimeout(300)
    await starts(page)
    await page.keyboard.press('Space')
    await expect(page.locator('[data-position]')).not.toHaveText('1.1.1')
    // The second beat comes after half a second, the loop starts over after two.
    await page.waitForTimeout(900)
    await page.keyboard.press('Space')
    const events = await starts(page)
    expect(events).toHaveLength(3)
    // A third of a 16th at 120 BPM.
    for (const i of [1, 2]) expect(events[i]!.when - events[i - 1]!.when).toBeCloseTo(0.125 / 3, 4)
  })

  test('hits are recorded as played when the settings say so', async ({ page }) => {
    await createProject(page, 'Empty', 'Free')
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: 'As played' }).click()
    await page.keyboard.press('Escape')
    await page.keyboard.press('r')
    await expect(page.getByRole('button', { name: 'Record' })).toHaveAttribute('aria-pressed', 'true')
    // Three hits, so that one of them is off the grid for sure.
    for (const wait of [210, 260, 290]) {
      await page.waitForTimeout(wait)
      await page.keyboard.press('2')
    }
    await page.keyboard.press('Space')
    await expect(page.getByRole('button', { name: 'Quantize' })).toBeVisible()
    await page.keyboard.press('q')
    await expect(page.getByRole('button', { name: 'Quantize' })).toHaveCount(0)
  })

  test('there is one transport for the whole app', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Listen' }).click()
    await expect(page.getByRole('button', { name: 'Stop' })).toBeVisible()
    await page.getByRole('button', { name: 'Create project' }).click()
    // Opening a project ends the preview, and the new screen agrees.
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await isOn(pad(page, 'Kick', 1), true)
    await page.keyboard.press('Space')
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
    await page.getByRole('button', { name: 'All projects' }).click()
    await expect(page.getByRole('button', { name: 'Listen' })).toBeVisible()
    await starts(page)
    await page.waitForTimeout(400)
    expect(await starts(page)).toHaveLength(0)
  })
})
