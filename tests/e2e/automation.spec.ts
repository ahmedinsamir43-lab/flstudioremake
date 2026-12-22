import { expect, test, type Page } from '@playwright/test'
import { createProject, drag, saved } from './helpers'

/** Knobs that move with the song: what is heard, and how a curve is drawn. */

type Core = typeof import('../../src/core/automation')
type Point = [bar: number, value: number, bend?: number]

interface Curve {
  /** `gainDb`, `pan`, `send` to the reverb, or a knob of the filter on the channel. */
  param: string
  /** Of the filter if it has one, otherwise of the channel. */
  filter?: boolean
  at?: number
  bars: number
  points: Point[]
  /** On a row that is muted. */
  muted?: boolean
}
interface Spec {
  curves: Curve[]
  hertz?: number
  bars?: number
  from?: number
  /** What the mixer says, for comparison. */
  gainDb?: number
}

/** Renders a sine that lasts the whole song, at 120 BPM, and returns the level of short moments in dB. */
const levels = (page: Page, spec: Spec, seconds: number[]) =>
  page.evaluate(
    async ({ spec, seconds }) => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { renderSong } = await load('/src/audio/renderOffline.ts')
      const { encodeWav } = await load('/src/core/wav.ts')
      const { setOwnSounds } = await load('/src/library/catalog.ts')
      const { soundOf } = await load('/src/library/ownSounds.ts')
      const { createAudioClip, putClips, updateRow } = await load('/src/core/arrangement.ts')
      const { createEffect } = await load('/src/core/effects.ts')
      const { insertEffect, updateMixerChannel, channelLabel } = await load('/src/core/mixer.ts')
      const { channels } = await load('/tests/e2e/bench.ts')
      const { createAutomationClip }: Core = await load('/src/core/automation.ts')
      const rate = 44100
      const BAR = 1920
      const length = (spec.bars ?? 4) * 2
      const wave = Float32Array.from(
        { length: rate * length },
        (_, i) => Math.sin((2 * Math.PI * (spec.hertz ?? 1000) * i) / rate) * 0.25,
      )
      const file: Uint8Array<ArrayBuffer> = encodeWav([wave], rate, 24)
      // The app reads its own list at the start, and would put that in place of this one.
      await (await load('/src/app/samples.ts')).samplesReady
      setOwnSounds([
        soundOf({
          ...{ id: 'own.sine', name: 'Sine', category: 'Loops', pack: '', tags: [], license: '' },
          ...{ pitched: false, root: 60, key: null, bpm: null, seconds: length, peaks: [1], addedAt: 0 },
        }),
      ])
      let project = channels(0)
      const rows = project.arrangement.rows.map((r: { id: string }) => r.id)
      project = putClips(project, [createAudioClip('own.sine', length, rows[0], 0)])
      const channelId = project.arrangement.rows[0].channelId
      const filter = createEffect('filter', { cutoff: 18000 })
      project = insertEffect(project, channelId, filter)
      if (spec.gainDb !== undefined) project = updateMixerChannel(project, channelId, { gainDb: spec.gainDb })
      const reverb = project.mixer.find((c: { id: string }) => channelLabel(project, c.id) === 'Reverb').id
      spec.curves.forEach((curve, i) => {
        const param = curve.param === 'send' ? reverb : curve.param
        const target = { channelId, effectId: curve.filter ? filter.id : null, param }
        const clip = createAutomationClip(project, target, rows[i + 1], (curve.at ?? 0) * BAR, curve.bars * BAR)
        const points = curve.points.map(([bar, value, bend = 0]) => ({ at: bar * BAR, value, bend }))
        project = putClips(project, [{ ...clip, points }])
        if (curve.muted) project = updateRow(project, rows[i + 1], { mute: true })
      })
      const buffer: AudioBuffer = await renderSong(project, {
        tail: 0.5,
        read: () => Promise.resolve(file.buffer),
        ...(spec.from !== undefined && { from: spec.from * BAR }),
      })
      return seconds.map((second) => {
        const from = Math.round(second * rate)
        const [left, right] = [0, 1].map((side) => {
          const part = buffer.getChannelData(side).subarray(from, from + Math.round(0.02 * rate))
          return 10 * Math.log10(part.reduce((sum, v) => sum + v * v, 0) / part.length + 1e-12)
        })
        return { left: left!, right: right! }
      })
    },
    { spec, seconds },
  )

const near = (value: number, wanted: number, by = 0.25) =>
  expect(Math.abs(value - wanted), `${value} is not ${wanted}`).toBeLessThan(by)

test.describe('heard', () => {
  test.beforeEach(({ page }) => page.goto('/'))

  test('a fader follows its curve, and stays where the curve ends', async ({ page }) => {
    const moments = [0.2, 1.99, 2.99, 3.99, 5, 7]
    const [plain, moved, still] = await Promise.all([
      levels(page, { curves: [] }, moments),
      // Two bars are four seconds. A step in the middle of the curve, then down to -20 dB.
      levels(page, { curves: [{ param: 'gainDb', bars: 2, points: [[0, 0], [1, 0], [1, -6], [2, -20]] }] }, moments),
      levels(
        page,
        { curves: [{ param: 'gainDb', bars: 2, points: [[0, -30]], muted: true }] },
        moments,
      ),
    ])
    const change = moved.map(({ left }, i) => left - plain[i]!.left)
    near(change[0]!, 0)
    near(change[3]!, -20, 0.6)
    near(change[4]!, -20)
    near(change[5]!, -20)
    expect(change[2]!).toBeLessThan(-9)
    expect(change[2]!).toBeGreaterThan(-15)
    // A muted row moves nothing.
    still.forEach(({ left }, i) => near(left, plain[i]!.left, 0.05))
  })

  test('before its first clip the knob stands where the mixer has it', async ({ page }) => {
    const curves = [{ param: 'gainDb', at: 2, bars: 1, points: [[0, 0]] as Point[] }]
    const [plain, moved] = await Promise.all([
      levels(page, { curves: [] }, [1, 3.95, 4.1, 7]),
      levels(page, { curves, gainDb: -12 }, [1, 3.95, 4.1, 7]),
    ])
    const change = moved.map(({ left }, i) => left - plain[i]!.left)
    ;[-12, -12, 0, 0].forEach((wanted, i) => near(change[i]!, wanted))
  })

  test('a render from the middle starts with the knobs where they are by then', async ({ page }) => {
    const curves = [{ param: 'gainDb', bars: 1, points: [[0, 0], [1, -24]] as Point[] }]
    const [whole, part] = await Promise.all([
      levels(page, { curves }, [4.01, 5]),
      levels(page, { curves, from: 2 }, [0.01, 1]),
    ])
    whole.forEach(({ left }, i) => near(part[i]!.left, left, 0.3))
  })

  test('pan, send and an effect move as well', async ({ page }) => {
    const pan = await levels(page, { curves: [{ param: 'pan', bars: 2, points: [[0, -1], [2, 1]] }] }, [0.1, 2, 4.5])
    expect(pan[0]!.left - pan[0]!.right).toBeGreaterThan(25)
    near(pan[1]!.left, pan[1]!.right, 1)
    expect(pan[2]!.right - pan[2]!.left).toBeGreaterThan(60)

    // An octave below 1 kHz every half second: the filter closes smoothly and keeps closing.
    const cutoff = await levels(
      page,
      { curves: [{ param: 'cutoff', filter: true, bars: 2, points: [[0, 16000], [2, 125]] }] },
      [0.1, 1.5, 2.5, 3, 3.5, 4.5],
    )
    for (let i = 2; i < 6; i++) expect(cutoff[i]!.left).toBeLessThan(cutoff[i - 1]!.left - 3)

    // The reverb opens after a bar and is still there when the song is over.
    const [dry, wet] = await Promise.all([
      levels(page, { curves: [], bars: 2 }, [4.2]),
      levels(page, { curves: [{ param: 'send', at: 1, bars: 1, points: [[0, -60], [1, 0]] }], bars: 2 }, [4.2]),
    ])
    expect(dry[0]!.left).toBeLessThan(-100)
    expect(wet[0]!.left).toBeGreaterThan(-55)
  })

  test('a slow fade has no steps', async ({ page }) => {
    // Every change of level between neighbouring moments is small and goes the same way.
    const moments = Array.from({ length: 60 }, (_, i) => 1 + i * 0.02)
    const fade = await levels(page, { curves: [{ param: 'gainDb', bars: 2, points: [[0, 0], [2, -30]] }] }, moments)
    for (let i = 1; i < fade.length; i++) {
      const change = fade[i]!.left - fade[i - 1]!.left
      expect(change).toBeLessThan(0.02)
      expect(change).toBeGreaterThan(-0.4)
    }
  })

  test('every knob that is offered arrives where the mixer would have it', async ({ page }) => {
    test.slow()
    const worst = await page.evaluate(async () => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const B: typeof import('./bench') = await load('/tests/e2e/bench.ts')
      const E: typeof import('../../src/core/effects') = await load('/src/core/effects.ts')
      const A: Core = await load('/src/core/automation.ts')
      const { PlaybackGraph }: typeof import('../../src/audio/graph') = await load('/src/audio/graph.ts')
      const { SampleBank }: typeof import('../../src/audio/sampleBank') = await load('/src/audio/sampleBank.ts')
      const { putClips }: typeof import('../../src/core/arrangement') = await load('/src/core/arrangement.ts')
      const rate = 48000
      const noise = new AudioBuffer({ length: rate * 2, numberOfChannels: 2, sampleRate: rate })
      for (const side of [0, 1]) {
        let state = 7 + side
        noise.copyToChannel(
          Float32Array.from({ length: rate * 2 }, () => {
            state = (Math.imul(state, 1664525) + 1013904223) | 0
            return (0.2 * state) / 2 ** 31
          }),
          side,
        )
      }
      /** The last fifth of two seconds, with the knob either set or moved there in the first half second. */
      const render = async (type: (typeof E.EFFECT_TYPES)[number], param: string, value: number, moves: boolean) => {
        const base = B.withEffect(type, moves ? {} : { [param]: value })
        const channelId = B.channelOf(base, 0)
        const effectId = base.mixer.find((c) => c.id === channelId)!.effects[0]!.id
        const target = { channelId, effectId, param }
        const clip = A.createAutomationClip(base, target, base.arrangement.rows[0]!.id, 0, 960)
        const spec = A.knobOf(base, target)!
        const start = { at: 0, value: spec.initial, bend: 0 }
        const project = moves
          ? putClips(base, [{ ...clip, points: [start, { at: 480, value, bend: 0 }] }])
          : base
        const ctx = new OfflineAudioContext(2, rate * 2, rate)
        const graph = await PlaybackGraph.create(ctx, new SampleBank(rate, () => Promise.reject(new Error())))
        graph.sync(A.withAutomation(project, 0))
        if (moves) for (let tick = 0; tick < 960; tick += 10) graph.automate(project, tick, tick / 960)
        const source = new AudioBufferSourceNode(ctx, { buffer: noise })
        source.connect(graph.mixer.inputOf(channelId))
        source.start()
        const result = await ctx.startRendering()
        return result.getChannelData(0).slice(rate * 1.6)
      }
      const jobs = E.EFFECT_TYPES.flatMap((type) =>
        Object.entries(E.specsOf(type))
          .filter(([, spec]) => A.canFollow(spec))
          .map(([param, spec]) => ({ type, param, spec })),
      )
      const found: { name: string; apart: number }[] = []
      const work = async () => {
        for (let job = jobs.shift(); job; job = jobs.shift()) {
          const { type, param, spec } = job
          const value = A.valueIn(spec, A.placeIn(spec, spec.initial) > 0.5 ? 0.25 : 0.8)
          const [set, moved] = await Promise.all([
            render(type, param, value, false),
            render(type, param, value, true),
          ])
          let [error, sum] = [0, 0]
          set.forEach((v, i) => {
            error += v ** 2 === 0 ? 0 : (Math.abs(v) - Math.abs(moved[i]!)) ** 2
            sum += v ** 2
          })
          found.push({ name: `${type} ${param}`, apart: 10 * Math.log10(error / sum + 1e-12) })
        }
      }
      await Promise.all([work(), work(), work()])
      return found.sort((a, b) => b.apart - a.apart)
    })
    expect(worst.length).toBeGreaterThan(40)
    // The chorus swings at the same speed, but it has come somewhere else by then.
    const [chorus, ...others] = worst
    expect(chorus!.name).toBe('chorus rate')
    for (const { name, apart } of others) expect(apart, name).toBeLessThan(-40)
  })
})

test.describe('drawn', () => {
  const view = (page: Page, name: string) =>
    page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name }).click()
  const curve = (page: Page) => page.locator('[data-automation]')
  const points = (page: Page) => page.locator('[data-point]')
  const fader = (page: Page, name: string) =>
    page.locator('[data-channel]').getByRole('slider', { name: `${name} volume` })
  const press = (page: Page, name: string) =>
    page.getByRole('region', { name: 'Transport' }).getByRole('button', { name, exact: true }).click()

  /** The middle of the clip, on its line. All lines here are flat. */
  async function onLine(page: Page, share: number) {
    const clip = (await curve(page).boundingBox())!
    const line = (await page.locator('[data-line]').boundingBox())!
    return { x: clip.x + clip.width * share, y: line.y + line.height / 2 }
  }
  async function pullLine(page: Page, share: number, dy: number, key?: string) {
    const { x, y } = await onLine(page, share)
    await page.mouse.move(x, y)
    if (key) await page.keyboard.down(key)
    await page.mouse.down()
    await page.mouse.move(x, y + dy, { steps: 6 })
    await page.mouse.up()
    if (key) await page.keyboard.up(key)
  }

  test('a right click on a knob gives it a curve, and the line gives out points', async ({ page }) => {
    await createProject(page, 'Trap', 'Curves')
    await view(page, 'Mixer')
    await page.getByRole('slider', { name: 'Snare pan' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Automate in the song' }).click()
    // An empty song gets eight bars to begin with.
    await expect(curve(page)).toHaveAttribute('aria-label', /^Snare pan on Row \d+, bars 1 to 8, selected$/)
    await expect(points(page)).toHaveCount(2)

    await pullLine(page, 0.5, -12)
    await expect(points(page)).toHaveCount(3)
    const box = (await points(page).nth(1).boundingBox())!
    // While it is held it says where it is.
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2, box.y - 60, { steps: 4 })
    await expect(points(page).nth(1)).toHaveText('100 R')
    await page.mouse.up()
    await expect(points(page).nth(1)).toHaveText('')
    await page.keyboard.press('Control+z')
    await page.keyboard.press('Control+z')
    await expect(points(page)).toHaveCount(2)
    await page.keyboard.press('Control+Shift+z')
    await page.keyboard.press('Control+Shift+z')
    await expect(points(page)).toHaveCount(3)

    // The knob knows its curve, and leads back to it.
    await view(page, 'Mixer')
    await page.getByRole('slider', { name: 'Snare pan' }).click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Show its curve in the song' }).click()
    await expect(curve(page)).toHaveCount(1)

    await saved(page)
    await page.reload()
    await view(page, 'Arrangement')
    await expect(points(page)).toHaveCount(3)
    await points(page).nth(1).click({ button: 'right' })
    await expect(points(page)).toHaveCount(2)
    await expect(curve(page)).toHaveCount(1)
    await curve(page).click({ button: 'right', position: { x: 100, y: 8 } })
    await expect(curve(page)).toHaveCount(0)
  })

  test('points come and go with a double-click, Alt bends, and the curve can change its knob', async ({
    page,
  }) => {
    await createProject(page, 'Trap', 'Points')
    await view(page, 'Arrangement')
    await page.getByRole('button', { name: 'Automation' }).click()
    await page.getByRole('menuitem', { name: 'Kick volume' }).click()
    const line = page.locator('[data-line]')
    const clip = (await curve(page).boundingBox())!
    await page.mouse.dblclick(clip.x + clip.width / 2, clip.y + clip.height - 12)
    await expect(points(page)).toHaveCount(3)
    const straight = await line.getAttribute('d')
    await page.keyboard.down('Alt')
    await page.mouse.move(clip.x + clip.width / 4, clip.y + clip.height / 2 + 4)
    const middle = await line.evaluate((el, x) => {
      const path = el as unknown as SVGPathElement
      const matrix = path.getScreenCTM()!
      const all = Array.from({ length: 200 }, (_, i) =>
        path.getPointAtLength((path.getTotalLength() * i) / 200).matrixTransform(matrix),
      )
      const best = all.reduce((a, b) => (Math.abs(b.x - x) < Math.abs(a.x - x) ? b : a))
      return { x: best.x, y: best.y }
    }, clip.x + clip.width / 4)
    await page.mouse.move(middle.x, middle.y)
    await page.mouse.down()
    await page.mouse.move(middle.x, middle.y - 20, { steps: 5 })
    await page.mouse.up()
    await page.keyboard.up('Alt')
    await expect(points(page)).toHaveCount(3)
    expect((await line.getAttribute('d'))!.length).toBeGreaterThan(straight!.length + 50)
    await points(page).nth(1).dblclick()
    await expect(points(page)).toHaveCount(2)

    await page.getByLabel('Moves', { exact: true }).selectOption({ label: 'Snare: Pan' })
    await expect(curve(page)).toHaveAttribute('aria-label', /^Snare pan/)
  })

  test('the fader on the screen moves with the song, and is back when it is over', async ({ page }) => {
    await createProject(page, 'Trap', 'Moving')
    await view(page, 'Mixer')
    const cap = (name: string) => page.locator(`[aria-label="${name} volume"] .fader-cap`)
    const height = (name: string) => cap(name).evaluate((el) => parseFloat((el as HTMLElement).style.bottom))
    const rest = await height('Master')
    await fader(page, 'Master').click({ button: 'right' })
    await page.getByRole('menuitem', { name: 'Automate in the song' }).click()
    // Down to silence over the whole clip: both points to the bottom.
    for (const index of [0, 1]) await drag(page, points(page).nth(index), 0, 60)
    const { x, y } = (await page.locator('[data-song]').boundingBox())!
    await page.mouse.click(x + 60, y + 30)
    await expect(page.locator('[data-clip]')).toHaveCount(2)

    await view(page, 'Mixer')
    // The hand may still move a fader. The song has the word while it plays.
    await press(page, 'Song')
    await press(page, 'Play')
    await expect.poll(() => height('Master')).toBeLessThan(1)
    const loudest = () =>
      page.evaluate(async () => {
        const path = '/src/app/services.ts'
        const { engine } = (await import(/* @vite-ignore */ path)) as typeof import('../../src/app/services')
        return new Promise<number>((done) => {
          let peak = -Infinity
          let frames = 0
          const stop = engine.onFrame(() => {
            const { left, right } = engine.readMeter()
            peak = Math.max(peak, left, right)
            if (++frames < 60) return
            stop()
            done(peak)
          })
        })
      })
    expect(await loudest()).toBeLessThan(-80)
    await press(page, 'Stop')
    await expect.poll(() => height('Master')).toBeCloseTo(rest)
    await page.waitForTimeout(500)
    // Silence must not stay behind. A pad is heard again.
    const heard = loudest()
    await view(page, 'Beat')
    await page.getByRole('button', { name: 'Play Kick', exact: true }).click()
    expect(await heard).toBeGreaterThan(-30)
  })
})
