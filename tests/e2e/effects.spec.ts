import { expect, test, type Page } from '@playwright/test'

/**
 * Sends test signals through the real mixer and measures what comes out. The
 * bench itself is in bench.ts and runs in the browser.
 */
type Bench = typeof import('./bench')
type Mixer = typeof import('../../src/core/mixer')
type Effects = typeof import('../../src/core/effects')

interface Tools {
  B: Bench
  M: Mixer
  E: Effects
}

declare global {
  var tools: Tools
}

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    globalThis.tools = {
      B: await load('/tests/e2e/bench.ts'),
      M: await load('/src/core/mixer.ts'),
      E: await load('/src/core/effects.ts'),
    }
  })
})

/** How much louder a sine comes out of an effect, in decibels. */
const gainAt = (page: Page, type: Parameters<Bench['withEffect']>[0], params: Record<string, number>, hertz: number[], level = 0.1) =>
  page.evaluate(
    async ({ type, params, hertz, level }) => {
      const { B } = tools
      const project = B.withEffect(type, params)
      return Promise.all(
        hertz.map(async (hertz) => {
          const [left] = await B.run(project, [{ track: 0, wave: 'sine', hertz, level }], 0.5)
          return B.db(B.tone(left!, hertz, 0.3, 0.5) / level)
        }),
      )
    },
    { type, params, hertz, level },
  )

test.describe('effects', () => {
  test('that are switched off or neutral change nothing', async ({ page }) => {
    const differences = await page.evaluate(async () => {
      const { B, M, E } = tools
      const noise = [{ track: 0, wave: 'noise', to: 0.2 } as const]
      const [plain] = await B.run(B.channels(1), noise, 0.4)
      const result: Record<string, number> = {}
      for (const type of E.EFFECT_TYPES) {
        const project = B.withEffect(type)
        const [effect] = project.mixer.find((c) => c.effects.length && c.kind === 'insert')!.effects
        const off = M.enableEffect(project, B.channelOf(project, 0), effect!.id, false)
        result[type] = B.difference((await B.run(off, noise, 0.4))[0]!, plain!)
      }
      result.flat = B.difference((await B.run(B.withEffect('eq'), noise, 0.4))[0]!, plain!)
      result.untouched = B.difference((await B.run(B.withEffect('width'), noise, 0.4))[0]!, plain!)
      return result
    })
    expect(Object.keys(differences)).toHaveLength(11)
    for (const [name, difference] of Object.entries(differences)) expect(difference, name).toBeLessThan(1e-6)
  })

  test('the equalizer lifts and cuts where it says', async ({ page }) => {
    const [at, away] = await gainAt(page, 'eq', { lowMid: 1000, lowMidGain: 9, lowMidQ: 2 }, [1000, 60])
    expect(at).toBeCloseTo(9, 1)
    expect(away).toBeCloseTo(0, 1)
    const [low, high] = await gainAt(page, 'eq', { low: 200, lowGain: -12 }, [40, 4000])
    expect(low).toBeCloseTo(-12, 0)
    expect(high).toBeCloseTo(0, 1)
    const [below, above] = await gainAt(page, 'eq', { lowCutOn: 1, lowCut: 400 }, [100, 4000])
    expect(below).toBeLessThan(-22)
    expect(above).toBeCloseTo(0, 1)
  })

  test('the equalizer draws the curve that is heard', async ({ page }) => {
    const params = { lowCutOn: 1, lowCut: 80, low: 150, lowGain: 4, highMid: 3000, highMidGain: -8, highGain: 6 }
    const hertz = [50, 150, 700, 3000, 12000]
    const heard = await gainAt(page, 'eq', params, hertz)
    const drawn = await page.evaluate(
      async ({ params, hertz }) => {
        const { eqResponse } = await import(/* @vite-ignore */ '/src/audio/effects/filters.ts' as string)
        return [...eqResponse({ ...tools.E.initialParams('eq'), ...params }, new Float32Array(hertz))] as number[]
      },
      { params, hertz },
    )
    heard.forEach((gain, i) => expect(gain).toBeCloseTo(drawn[i]!, 0))
  })

  test('the filter takes away highs, and its resonance lifts the cutoff', async ({ page }) => {
    const [low, high] = await gainAt(page, 'filter', { cutoff: 500, resonance: 0 }, [60, 4000])
    expect(low).toBeCloseTo(0, 0)
    expect(high).toBeLessThan(-60)
    const [at] = await gainAt(page, 'filter', { cutoff: 1000, resonance: 0.6 }, [1000], 0.01)
    expect(at).toBeGreaterThan(8)
    const [under, over] = await gainAt(page, 'filter', { shape: 1, cutoff: 2000, resonance: 0, steep: 0 }, [200, 9000])
    expect(under).toBeLessThan(-35)
    expect(over).toBeCloseTo(0, 0)
  })

  test('the compressor turns loud sound down, not quiet sound', async ({ page }) => {
    const params = { threshold: -20, ratio: 4, knee: 0, attack: 0.001 }
    const [quiet] = await gainAt(page, 'compressor', params, [1000], 0.05)
    const [loud] = await gainAt(page, 'compressor', params, [1000], 1)
    expect(quiet).toBeCloseTo(0, 1)
    expect(loud).toBeCloseTo(-15, 0)
  })

  test('a kick ducks a pad, even with its own fader down', async ({ page }) => {
    const levels = await page.evaluate(async () => {
      const { B, M } = tools
      let project = B.channels(2)
      const [kick, pad] = [0, 1].map((i) => B.channelOf(project, i)) as [string, string]
      project = M.duckUnder(project, pad, kick)
      project = M.updateMixerChannel(project, kick, { gainDb: -60 })
      const [left] = await B.run(
        project,
        [
          { track: 0, wave: 'sine', hertz: 60, level: 0.9, from: 0.4, to: 0.6 },
          { track: 1, wave: 'sine', hertz: 500, level: 0.2 },
        ],
        1.6,
      )
      return [0.2, 0.5, 1.4].map((t) => B.db(B.tone(left!, 500, t, t + 0.1) / 0.2))
    })
    expect(levels[0]).toBeCloseTo(0, 1)
    expect(levels[1]).toBeLessThan(-15)
    expect(levels[2]).toBeGreaterThan(-0.5)
  })

  test('a limiter holds its ceiling', async ({ page }) => {
    const peaks = await page.evaluate(async () => {
      const { B } = tools
      const noise = [{ track: 0, wave: 'noise', level: 0.9 } as const]
      const [left] = await B.run(B.withEffect('limiter', { gain: 12, ceiling: -6 }), noise)
      return [B.db(B.peak(left!)), B.db(B.peak(left!, 0.5, 0.6))]
    })
    expect(peaks[0]).toBeLessThanOrEqual(-5.99)
    expect(peaks[1]).toBeGreaterThan(-6.5)
  })

  test('echoes come in time with the song, from side to side', async ({ page }) => {
    const { left, right, straight, levels } = await page.evaluate(async () => {
      const { B } = tools
      const click = [{ track: 0, wave: 'click', level: 0.8 } as const]
      const open = { time: 4, feedback: 0.5, lowCut: 20, highCut: 18000 }
      const pong = await B.run(B.withEffect('delay', { ...open, mix: 1 }), click, 1.6)
      const [plain] = await B.run(B.withEffect('delay', { ...open, mix: 0.5, pingPong: 0 }), click, 1.6)
      return {
        left: B.onsets(pong[0]!, 0.01),
        right: B.onsets(pong[1]!, 0.01),
        straight: B.onsets(plain!, 0.01),
        levels: [0, 0.25, 0.5].map((t) => B.peak(plain!, Math.max(0, t - 0.001), t + 0.02)),
      }
    })
    // Eighth notes at 120 BPM. To the sample, also after several rounds.
    const near = (found: number[], expected: number[]) =>
      expected.forEach((t, i) => expect(Math.abs(found[i]! - t)).toBeLessThan(0.0002))
    near(left, [0.25, 0.75, 1.25])
    near(right, [0.5, 1, 1.5])
    near(straight, [0, 0.25, 0.5, 0.75, 1])
    expect(levels[0]).toBeCloseTo(0.8, 2)
    expect(levels[2]! / levels[1]!).toBeCloseTo(0.55, 1)
  })

  test('a room rings as long as it is set to', async ({ page }) => {
    const { long, short, spread } = await page.evaluate(async () => {
      const { B } = tools
      const burst = [{ track: 0, wave: 'noise', to: 0.05 } as const]
      const tail = async (decay: number) => {
        const [left, right] = await B.run(B.withEffect('reverb', { decay, damp: 18000, mix: 1 }), burst, 2)
        return { left: left!, right: right!, fall: B.db(B.rms(left!, 0.4, 0.5) / B.rms(left!, 0.9, 1)) * 2 }
      }
      const [a, b] = [await tail(3), await tail(1)]
      return { long: a.fall, short: b.fall, spread: B.difference(a.left, a.right) }
    })
    // Decibels a second. 60 of them make the tail inaudible.
    expect(long).toBeGreaterThan(17)
    expect(long).toBeLessThan(28)
    expect(short).toBeGreaterThan(52)
    expect(spread).toBeGreaterThan(0.01)
  })

  test('distortion adds overtones, and half of it does not hollow out the sound', async ({ page }) => {
    const { clean, dirty, half } = await page.evaluate(async () => {
      const { B } = tools
      const sine = [{ track: 0, wave: 'sine', hertz: 200, level: 0.5 } as const]
      const third = async (drive: number) => {
        const [left] = await B.run(B.withEffect('distortion', { shape: 1, drive }), sine)
        return B.db(B.tone(left!, 600, 0.3, 0.9) / B.tone(left!, 200, 0.3, 0.9))
      }
      const [left] = await B.run(B.withEffect('distortion', { shape: 1, drive: 0, tone: 20000, mix: 0.5 }), [
        { track: 0, wave: 'sine', hertz: 2600, level: 0.2 },
      ])
      return { clean: await third(0), dirty: await third(24), half: B.db(B.tone(left!, 2600, 0.3, 0.9) / 0.2) }
    })
    expect(clean).toBeLessThan(-60)
    expect(dirty).toBeGreaterThan(-13)
    expect(half).toBeCloseTo(0, 0)
  })

  test('width goes from mono to wide, and chorus spreads', async ({ page }) => {
    const { mono, wide, bass, chorus } = await page.evaluate(async () => {
      const { B } = tools
      const left = (hertz: number) => [{ track: 0, wave: 'sine', hertz, level: 0.4, side: 0 } as const]
      const sides = async (params: Record<string, number>, hertz: number) =>
        (await B.run(B.withEffect('width', params), left(hertz))).map((data) => B.tone(data, hertz, 0.4, 1))
      const both = await B.run(B.withEffect('chorus'), [{ track: 0, wave: 'sine', hertz: 500, level: 0.3 }])
      return {
        mono: await sides({ width: 0 }, 1000),
        wide: await sides({ width: 2 }, 1000),
        bass: await sides({ monoBelow: 400 }, 50),
        chorus: B.difference(both[0]!, both[1]!),
      }
    })
    expect(mono[0]).toBeCloseTo(0.2, 2)
    expect(mono[1]).toBeCloseTo(0.2, 2)
    expect(wide[0]).toBeCloseTo(0.6, 2)
    expect(wide[1]).toBeCloseTo(0.2, 2)
    expect(bass[0]! / bass[1]!).toBeLessThan(1.1)
    expect(chorus).toBeGreaterThan(0.05)
  })
})

test.describe('channels', () => {
  test('fader, pan and mute act on what a channel carries', async ({ page }) => {
    const levels = await page.evaluate(async () => {
      const { B, M } = tools
      const project = B.channels(1)
      const sine = [{ track: 0, wave: 'sine', level: 0.5 } as const]
      const level = async (patch: Parameters<Mixer['updateMixerChannel']>[2]) =>
        (await B.run(M.updateMixerChannel(project, B.channelOf(project, 0), patch), sine)).map((data) => B.peak(data, 0.2, 1))
      return { half: await level({ gainDb: -6 }), left: await level({ pan: -1 }), mute: await level({ mute: true }) }
    })
    expect(levels.half[0]).toBeCloseTo(0.25, 2)
    expect(levels.left[1]).toBeLessThan(1e-6)
    expect(levels.mute).toEqual([0, 0])
  })

  test('sends feed returns behind the fader, groups carry their members', async ({ page }) => {
    const levels = await page.evaluate(async () => {
      const { B, M } = tools
      let project = B.channels(2)
      const [a, b] = [0, 1].map((i) => B.channelOf(project, i)) as [string, string]
      const back = M.addChannel(project, 'return')!
      const group = M.addChannel(back.project, 'group')!
      // The return comes out only on the right, so the two can be told apart.
      project = M.updateMixerChannel(group.project, back.channel.id, { pan: 1 })
      project = M.updateMixerChannel(project, a, { gainDb: -6, pan: -1 })
      project = M.setSend(project, a, back.channel.id, -6)
      project = M.routeChannel(project, b, group.channel.id)
      project = M.updateMixerChannel(project, group.channel.id, { gainDb: -12 })
      const [left, right] = await B.run(project, [
        { track: 0, wave: 'sine', hertz: 400, level: 0.4, side: 0 },
        { track: 1, wave: 'sine', hertz: 900, level: 0.4 },
      ])
      return [B.tone(left!, 400, 0.2, 1), B.tone(right!, 400, 0.2, 1), B.tone(left!, 900, 0.2, 1)].map((v) => B.db(v / 0.4))
    })
    expect(levels[0]).toBeCloseTo(-6, 1)
    expect(levels[1]).toBeCloseTo(-12, 1)
    expect(levels[2]).toBeCloseTo(-12, 1)
  })

  test('solo keeps the reverb of a channel and mutes that of others', async ({ page }) => {
    const levels = await page.evaluate(async () => {
      const { B, M } = tools
      let project = B.channels(2)
      const [a, b] = [0, 1].map((i) => B.channelOf(project, i)) as [string, string]
      const back = M.addChannel(project, 'return')!
      project = M.setSend(M.setSend(back.project, a, back.channel.id, 0), b, back.channel.id, 0)
      project = M.updateMixerChannel(project, a, { solo: true })
      const [left] = await B.run(project, [
        { track: 0, wave: 'sine', hertz: 400, level: 0.2 },
        { track: 1, wave: 'sine', hertz: 900, level: 0.2 },
      ])
      return [B.tone(left!, 400, 0.2, 1) / 0.2, B.tone(left!, 900, 0.2, 1) / 0.2]
    })
    // Itself and the return, which has no effect in it.
    expect(levels[0]).toBeCloseTo(2, 2)
    expect(levels[1]).toBeLessThan(1e-4)
  })

  test('stay together in time when an effect takes longer', async ({ page }) => {
    const times = await page.evaluate(async () => {
      const { B, M, E } = tools
      let project = B.channels(3)
      const [a, b] = [0, 1].map((i) => B.channelOf(project, i)) as [string, string]
      const group = M.addChannel(project, 'group')!
      project = M.insertEffect(group.project, a, E.createEffect('limiter'))
      project = M.insertEffect(project, a, E.createEffect('distortion', { mix: 0 }))
      project = M.insertEffect(project, group.channel.id, E.createEffect('limiter'))
      project = M.routeChannel(M.routeChannel(project, a, group.channel.id), b, group.channel.id)
      const one = async (track: number) =>
        B.onsets((await B.run(project, [{ track, wave: 'click', level: 0.5 }], 0.2))[0]!, 0.4)[0]!
      return [await one(0), await one(1), await one(2)]
    })
    // Two limiters and an oversampled shaper take about ten milliseconds.
    expect(times[0]).toBeGreaterThan(0.006)
    for (const time of times) expect(Math.abs(time - times[0]!)).toBeLessThan(0.00003)
  })

  test('effects on the master reach everything', async ({ page }) => {
    const level = await page.evaluate(async () => {
      const { B, M, E } = tools
      const project = M.insertEffect(B.channels(2), M.MASTER, E.createEffect('filter', { cutoff: 200 }))
      const [left] = await B.run(project, [{ track: 1, wave: 'sine', hertz: 5000, level: 0.5 }])
      return B.db(B.tone(left!, 5000, 0.2, 1) / 0.5)
    })
    expect(level).toBeLessThan(-60)
  })
})
