import { expect, test, type Page } from '@playwright/test'
import { createProject, pad } from './helpers'

/** Listens to the arrangement, rendered and live. The counterpart to audio.spec.ts for one pattern. */

interface PatternPart {
  /** In bars, from the start. At 120 BPM a bar takes two seconds. */
  at: number
  bars: number
  offset?: number
}
interface AudioPart {
  at: number
  offset?: number
  seconds?: number
  gainDb?: number
  fadeIn?: number
  fadeOut?: number
}
interface Spec {
  /** Clips of a pattern with one tick on the first beat. */
  ticks?: PatternPart[]
  /** Clips of a recording: half a second at 220 Hz, then half a second at 880 Hz. */
  tones?: AudioPart[]
  /** Clips of a pattern with a synthesizer note that lasts the whole bar. */
  notes?: PatternPart[]
  mute?: 'ticks' | 'tones' | 'notes'
  from?: number
  to?: number
}

/** Renders the song and returns when something begins to sound, and what a moment sounds like. */
const render = (page: Page, spec: Spec, moments: number[] = []) =>
  page.evaluate(
    async ({ spec, moments }) => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { renderSong } = await load('/src/audio/renderOffline.ts')
      const { encodeWav } = await load('/src/core/wav.ts')
      const { setOwnSounds } = await load('/src/library/catalog.ts')
      const { soundOf } = await load('/src/library/ownSounds.ts')
      const { buildProject } = await load('/src/content/recipe.ts')
      const { createAudioClip, createPatternClip, putClips, updateRow } =
        await load('/src/core/arrangement.ts')
      const rate = 44100
      const BAR = 1920
      const wave = Float32Array.from(
        { length: rate },
        (_, i) => Math.sin((2 * Math.PI * (i < rate / 2 ? 220 : 880) * i) / rate) * 0.5,
      )
      const file: Uint8Array<ArrayBuffer> = encodeWav([wave], rate, 24)
      setOwnSounds([
        soundOf({
          id: 'own.tones',
          name: 'Two tones',
          category: 'Loops',
          pack: '',
          tags: [],
          license: '',
          pitched: false,
          root: 60,
          key: null,
          bpm: null,
          seconds: 1,
          peaks: [1],
          addedAt: 0,
        }),
      ])
      let project = buildProject({
        id: 'song',
        name: 'song',
        hint: '',
        bpm: 120,
        key: { root: 9, scale: 'minor' },
        tracks: {
          nail: { name: 'Nail', sound: 'factory.rim.nail' },
          lead: { name: 'Lead', sound: 'factory.synth.hearth' },
        },
        patterns: [
          { name: 'Tick', bars: 1, parts: { nail: '9... .... .... ....' } },
          { name: 'Note', bars: 1, parts: { lead: [[0, 0, 9, 16]] } },
        ],
      })
      const rows = project.arrangement.rows.map((r: { id: string }) => r.id)
      const patternClip = (index: number, part: { at: number; bars: number; offset?: number }) => ({
        ...createPatternClip(project, project.patterns[index], rows[index], part.at * BAR),
        length: part.bars * BAR,
        offset: (part.offset ?? 0) * BAR,
      })
      const clips = [
        ...(spec.ticks ?? []).map((part) => patternClip(0, part)),
        ...(spec.notes ?? []).map((part) => patternClip(1, part)),
        ...(spec.tones ?? []).map(({ at, ...part }) => ({
          ...createAudioClip('own.tones', 1, rows[2], at * BAR),
          ...part,
        })),
      ]
      project = putClips(project, clips)
      if (spec.mute) {
        const row = rows[['ticks', 'notes', 'tones'].indexOf(spec.mute)]
        project = updateRow(project, row, { mute: true })
      }
      const buffer: AudioBuffer = await renderSong(project, {
        tail: 0.5,
        read: () => Promise.resolve(file.buffer),
        ...(spec.from !== undefined && { from: spec.from * BAR }),
        ...(spec.to !== undefined && { to: spec.to * BAR }),
      })
      const data = buffer.getChannelData(0)
      const onsets: number[] = []
      let quiet = 1000
      for (let i = 0; i < data.length; i++) {
        if (Math.abs(data[i]!) < 0.02) quiet++
        else {
          if (quiet > 900) onsets.push(i / rate)
          quiet = 0
        }
      }
      const at = (seconds: number) => {
        const part = data.subarray(Math.round(seconds * rate), Math.round((seconds + 0.05) * rate))
        let [crossings, sum] = [0, 0]
        for (let i = 1; i < part.length; i++) {
          if (part[i - 1]! < 0 !== part[i]! < 0) crossings++
          sum += part[i]! ** 2
        }
        const level = Math.sqrt(sum / part.length)
        return { level, hz: level > 0.001 ? Math.round(crossings * 10) : 0 }
      }
      return { onsets, moments: moments.map(at), duration: buffer.duration }
    },
    { spec, moments },
  )

const near = (value: number, wanted: number, share = 0.08) => {
  expect(value).toBeGreaterThan(wanted * (1 - share))
  expect(value).toBeLessThan(wanted * (1 + share))
}

test.describe('rendered song', () => {
  test.beforeEach(({ page }) => page.goto('/'))

  test('clips play their pattern to the sample, from the first bar to the last', async ({ page }) => {
    // Long enough to be handed over in pieces. The second clip starts in the middle of the pattern.
    const { onsets, duration } = await render(page, {
      ticks: [
        { at: 0, bars: 3 },
        { at: 4, bars: 2, offset: 0.5 },
        { at: 8, bars: 1 },
      ],
    })
    const expected = [0, 2, 4, 9, 11, 16]
    expect(onsets).toHaveLength(expected.length)
    onsets.forEach((t, i) => expect(Math.abs(t - onsets[0]! - expected[i]!)).toBeLessThan(0.0002))
    expect(duration).toBeCloseTo(18.5, 2)
  })

  test('a recording plays its piece with gain and fades, at the right place', async ({ page }) => {
    const plain = await render(page, { tones: [{ at: 1 }] }, [1.9, 2.1, 2.7, 3.1])
    const [before, low, high, after] = plain.moments
    expect(before!.level).toBeLessThan(0.0001)
    near(low!.hz, 220)
    near(high!.hz, 880)
    expect(after!.level).toBeLessThan(0.0001)
    expect(plain.onsets[0]).toBeCloseTo(2.003, 2)

    // Only the middle: a quarter of a second of each tone.
    const piece = await render(
      page,
      { tones: [{ at: 1, offset: 0.25, seconds: 0.5 }] },
      [2.1, 2.35, 2.6],
    )
    near(piece.moments[0]!.hz, 220)
    near(piece.moments[1]!.hz, 880)
    expect(piece.moments[2]!.level).toBeLessThan(0.001)

    const quiet = await render(
      page,
      { tones: [{ at: 1, gainDb: -12, fadeIn: 0.4, fadeOut: 0.4 }] },
      [2.02, 2.45, 2.9],
    )
    near(quiet.moments[1]!.level, low!.level * 0.251, 0.12)
    expect(quiet.moments[0]!.level).toBeLessThan(quiet.moments[1]!.level * 0.4)
    expect(quiet.moments[2]!.level).toBeLessThan(quiet.moments[1]!.level * 0.5)
  })

  test('a part of the song begins with what already sounds there', async ({ page }) => {
    const { moments, duration } = await render(
      page,
      { notes: [{ at: 0, bars: 1 }], tones: [{ at: 0.25 }], from: 0.5, to: 1 },
      [0.1, 0.45, 0.8],
    )
    expect(duration).toBeCloseTo(1.5, 2)
    // Half of the recording is over by then. The held note is still there.
    expect(moments[0]!.level).toBeGreaterThan(0.05)
    expect(moments[2]!.level).toBeGreaterThan(0.01)
    const lone = await render(page, { tones: [{ at: 0.25 }], from: 0.5, to: 1 }, [0.1, 0.45, 0.8])
    near(lone.moments[0]!.hz, 880)
    expect(lone.moments[2]!.level).toBeLessThan(0.001)
  })

  test('a muted row is silent, notes end with their clip', async ({ page }) => {
    const both: Spec = { ticks: [{ at: 0, bars: 1 }], tones: [{ at: 1 }] }
    expect((await render(page, { ...both, mute: 'tones' })).onsets).toHaveLength(1)
    const rest = await render(page, { ...both, mute: 'ticks' })
    expect(rest.onsets[0]).toBeGreaterThan(1.9)
    // The note would last two seconds, its clip ends after one.
    const cut = await render(page, { notes: [{ at: 0, bars: 0.5 }] }, [0.8, 1.9])
    expect(cut.moments[0]!.level).toBeGreaterThan(0.01)
    expect(cut.moments[1]!.level).toBeLessThan(cut.moments[0]!.level * 0.05)
  })
})

interface Start {
  when: number
  offset: number
}

test.describe('live song', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const starts: { when: number; offset: number }[] = []
      Object.assign(window, { starts })
      const original = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (when = 0, ...rest) {
        // The engine also measures the browser in contexts that nobody hears.
        if (this.context instanceof AudioContext) starts.push({ when, offset: rest[0] ?? 0 })
        return original.call(this, when, ...rest)
      }
    })
  })
  const starts = (page: Page) =>
    page.evaluate(() => (window as unknown as { starts: Start[] }).starts.splice(0))
  const position = (page: Page) => page.locator('[data-position]')
  const press = (page: Page, name: string) =>
    page.getByRole('region', { name: 'Transport' }).getByRole('button', { name, exact: true }).click()

  /** One kick on the first beat at 240 BPM, so a bar takes a second. */
  async function fastKick(page: Page, name: string) {
    await createProject(page, 'Empty', name)
    await page.getByRole('textbox', { name: 'Tempo' }).click()
    await page.keyboard.type('240')
    await page.keyboard.press('Enter')
    await pad(page, 'Kick', 1).click()
    // Placing a hit previews it, as soon as the audio context is up.
    await expect.poll(async () => (await starts(page)).length).toBe(1)
    await page.getByRole('button', { name: 'Arrangement', exact: true }).click()
  }

  test('the view decides what plays, and an empty song says so', async ({ page }) => {
    await fastKick(page, 'Modes')
    const mode = (name: string) =>
      page.getByRole('group', { name: 'Playback mode' }).getByRole('button', { name })
    await expect(mode('Song')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Space')
    await expect(page.getByText('The arrangement is empty')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Beat', exact: true }).click()
    await expect(mode('Pattern')).toHaveAttribute('aria-pressed', 'true')
    await page.keyboard.press('Space')
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
    // What plays goes on playing while somebody looks around.
    await page.getByRole('button', { name: 'Arrangement', exact: true }).click()
    await expect(mode('Pattern')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
  })

  test('the song repeats without a gap', async ({ page }) => {
    await fastKick(page, 'Loop')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Home')
    await starts(page)
    await page.keyboard.press('Space')
    await page.waitForTimeout(3600)
    await press(page, 'Stop')
    const events = await starts(page)
    expect(events.length).toBeGreaterThanOrEqual(4)
    events.forEach(({ when }, i) => expect(Math.abs(when - events[0]!.when - i)).toBeLessThan(0.001))
  })

  test('it starts at the playhead, jumps while it plays and goes back with Stop', async ({ page }) => {
    await fastKick(page, 'Seek')
    for (let i = 0; i < 8; i++) await page.keyboard.press('Enter')
    const ruler = (await page.locator('[data-song-ruler]').boundingBox())!
    const scale = Number(await page.locator('[data-song]').getAttribute('data-scale'))
    const go = (bar: number) => page.mouse.click(ruler.x + (bar - 1) * 1920 * scale + 2, ruler.y + 10)
    await go(3)
    await expect(position(page)).toHaveText('3.1.1')
    await page.keyboard.press('Space')
    await expect(position(page)).toHaveText(/^3\.[234]/)
    await go(7)
    await expect(position(page)).toHaveText(/^7\./)
    await page.keyboard.press('Space')
    await expect(position(page)).toHaveText('7.1.1')
    await press(page, 'Stop')
    await expect(position(page)).toHaveText('1.1.1')
  })

  test('without loop the song plays once', async ({ page }) => {
    await fastKick(page, 'Once')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Home')
    await page.keyboard.press('l')
    await starts(page)
    await page.keyboard.press('Space')
    await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible({ timeout: 4000 })
    expect(await starts(page)).toHaveLength(1)
  })

  test('a recording joins in the middle, and a muted row cuts it', async ({ page }) => {
    await fastKick(page, 'Audio')
    await page.getByRole('textbox', { name: 'Search sounds' }).fill('Bellows')
    await page.getByRole('button', { name: /^Bellows 2/ }).dragTo(page.locator('[data-song]'), {
      targetPosition: { x: 10, y: 20 },
    })
    await expect(page.locator('[data-clip]')).toHaveCount(1)
    await page.locator('[data-song]').focus()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Home')
    await starts(page)
    await page.keyboard.press('Space')
    await expect.poll(async () => (await starts(page)).map((s) => s.offset)).toEqual([0])
    // Off and on again: it comes back where it would be by now, not from its start.
    await page.waitForTimeout(500)
    await page.getByRole('button', { name: 'Mute Row 1' }).click()
    await page.waitForTimeout(150)
    await page.getByRole('button', { name: 'Mute Row 1' }).click()
    let again: number[] = []
    await expect.poll(async () => (again = (await starts(page)).map((s) => s.offset)).length).toBe(1)
    expect(again[0]).toBeGreaterThan(0.5)
    expect(again[0]).toBeLessThan(1.9)
  })
})
