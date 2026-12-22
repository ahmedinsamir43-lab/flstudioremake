import { expect, test, type Page } from '@playwright/test'
import { createProject, isOn, pad } from './helpers'

/**
 * These tests listen. The first group renders through the real graph with an
 * OfflineAudioContext and looks at samples, the second one watches the live
 * engine hand sources to the audio thread.
 */

interface Spec {
  bpm?: number
  swing?: number
  tracks: { sound: string; hits: string; pan?: number; mute?: boolean; solo?: boolean; choke?: string; gainDb?: number }[]
}

/** Renders one bar and returns loud onsets in seconds, and levels per side. */
const render = (page: Page, spec: Spec) =>
  page.evaluate(async (spec) => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    const { renderPattern } = await load('/src/audio/renderOffline.ts')
    const { buildProject } = await load('/src/content/recipe.ts')
    const tracks = Object.fromEntries(
      spec.tracks.map((t, i) => [
        `t${i}`,
        { name: `t${i}`, sound: t.sound, pan: t.pan, chokeGroup: t.choke, gainDb: t.gainDb },
      ]),
    )
    const parts = Object.fromEntries(spec.tracks.map((t, i) => [`t${i}`, t.hits]))
    const project = buildProject({
      id: 'test',
      name: 'test',
      hint: '',
      bpm: spec.bpm ?? 120,
      swing: spec.swing,
      key: { root: 0, scale: 'minor' },
      tracks,
      patterns: [{ name: 'p', bars: 1, parts }],
    })
    spec.tracks.forEach((t, i) => {
      project.tracks[i].channel.mute = t.mute ?? false
      project.tracks[i].channel.solo = t.solo ?? false
    })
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
  }, spec)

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
        starts.push({ when, lead: when - this.context.currentTime })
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
        document.querySelector<HTMLButtonElement>(`footer button[aria-label="${name}"]`)!.click()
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
    await page.getByRole('button', { name: 'Loop' }).click()
    await starts(page)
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
