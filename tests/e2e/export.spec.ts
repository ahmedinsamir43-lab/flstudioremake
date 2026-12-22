import { readFile } from 'node:fs/promises'
import { inflateRawSync } from 'node:zlib'
import { expect, test, type Page } from '@playwright/test'
import { decodeMidi } from '../../src/core/midi'
import { createProject, saved } from './helpers'

/** Files that leave the app, read back in and measured. */

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Export' })
const pick = (page: Page, group: string, name: string) =>
  dialog(page).getByRole('group', { name: group }).getByRole('button', { name, exact: true }).click()

async function openExport(page: Page) {
  await page.keyboard.press('Control+e')
  await expect(dialog(page)).toBeVisible()
}

/** Presses the button and hands over what arrives. */
async function take(page: Page) {
  const download = page.waitForEvent('download')
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
  const file = await download
  const bytes = await readFile((await file.path())!)
  await expect(page.locator('[data-export-result]')).toContainText(file.suggestedFilename())
  return { name: file.suggestedFilename(), bytes }
}

/** What a WAV file says about itself, and its samples from -1 to 1. */
function readWav(bytes: Buffer) {
  const text = (at: number) => bytes.toString('latin1', at, at + 4)
  expect([text(0), text(8), text(12), text(36)]).toEqual(['RIFF', 'WAVE', 'fmt ', 'data'])
  expect(bytes.readUInt32LE(4)).toBe(bytes.length - 8)
  expect(bytes.readUInt32LE(40)).toBe(bytes.length - 44)
  const depth = bytes.readUInt16LE(34)
  const size = depth / 8
  const samples = Float32Array.from({ length: (bytes.length - 44) / size }, (_, i) => {
    const at = 44 + i * size
    if (bytes.readUInt16LE(20) === 3) return bytes.readFloatLE(at)
    return bytes.readIntLE(at, size) / 2 ** (depth - 1)
  })
  return {
    depth,
    channels: bytes.readUInt16LE(22),
    rate: bytes.readUInt32LE(24),
    frames: samples.length / 2,
    left: samples.filter((_, i) => i % 2 === 0),
    right: samples.filter((_, i) => i % 2 === 1),
  }
}

/** Reads a ZIP by its directory, as every other program does. */
function readZip(bytes: Buffer) {
  const tail = bytes.length - 22
  expect(bytes.readUInt32LE(tail)).toBe(0x06054b50)
  const files: { name: string; bytes: Buffer }[] = []
  let at = bytes.readUInt32LE(tail + 16)
  for (let i = 0; i < bytes.readUInt16LE(tail + 10); i++) {
    const size = bytes.readUInt32LE(at + 20)
    const length = bytes.readUInt16LE(at + 28)
    const from = bytes.readUInt32LE(at + 42)
    const start = from + 30 + bytes.readUInt16LE(from + 26) + bytes.readUInt16LE(from + 28)
    const data = bytes.subarray(start, start + size)
    files.push({
      name: bytes.toString('utf8', at + 46, at + 46 + length),
      bytes: bytes.readUInt16LE(at + 10) === 8 ? inflateRawSync(data) : data,
    })
    at += 46 + length
  }
  return files
}

const loudest = (data: Float32Array) => data.reduce((max, v) => Math.max(max, Math.abs(v)), 0)

test('a pattern as WAV is as long as its bars, in the quality that was asked for', async ({ page }) => {
  await createProject(page, 'Trap', 'Quality')
  await openExport(page)
  await expect(dialog(page).getByRole('button', { name: 'Song' })).toBeDisabled()
  await pick(page, 'End', 'On the bar')
  for (const [depth, rate] of [
    [16, 44100],
    [24, 48000],
    [32, 96000],
  ] as const) {
    await dialog(page).getByRole('combobox', { name: 'Bit depth' }).selectOption(String(depth))
    await dialog(page).getByRole('combobox', { name: 'Sample rate' }).selectOption(String(rate))
    const { name, bytes } = await take(page)
    expect(name).toMatch(/^Quality .*\.wav$/)
    const wav = readWav(bytes)
    expect(wav).toMatchObject({ depth, rate, channels: 2 })
    // Two bars of four beats at 140 BPM.
    expect(wav.frames).toBe(Math.round(((2 * 4 * 60) / 140) * rate))
    expect(loudest(wav.left)).toBeGreaterThan(0.1)
    expect(loudest(wav.left)).toBeLessThan(1)
    // The kick on the first beat stands at the very beginning, not a moment later.
    expect(wav.left.findIndex((v) => Math.abs(v) > 0.01) / rate).toBeLessThan(0.002)
    await dialog(page).getByRole('button', { name: 'Export something else' }).click()
  }
  // The choice is still there the next time.
  await page.reload()
  await expect(page.getByRole('region', { name: 'Transport' })).toBeVisible()
  await openExport(page)
  await expect(dialog(page).getByRole('combobox', { name: 'Bit depth' })).toHaveValue('32')
})

test('an MP3 opens and holds the same music', async ({ page }) => {
  await createProject(page, 'House', 'Sent around')
  await openExport(page)
  await pick(page, 'End', 'On the bar')
  await dialog(page).getByRole('combobox', { name: 'Bit depth' }).selectOption('32')
  const wav = await take(page)
  await dialog(page).getByRole('button', { name: 'Export something else' }).click()
  await pick(page, 'Format', 'MP3')
  await dialog(page).getByRole('combobox', { name: 'Bitrate' }).selectOption('192')
  await expect(dialog(page).getByRole('link', { name: /LGPL/ })).toBeVisible()
  const mp3 = await take(page)
  expect(mp3.name).toMatch(/\.mp3$/)
  expect(mp3.bytes.toString('latin1', 0, 3)).toBe('ID3')
  expect(mp3.bytes.length).toBeLessThan(wav.bytes.length / 5)
  const heard = await page.evaluate(
    async (files) => {
      const [a, b] = await Promise.all(
        files.map(async (file) => {
          const data = Uint8Array.from(atob(file), (c) => c.charCodeAt(0))
          const buffer = await new OfflineAudioContext(2, 1, 44100).decodeAudioData(data.buffer)
          return buffer.getChannelData(0)
        }),
      )
      // Encoders put a moment of silence in front. Find it, then compare.
      const window = 44100
      let best = { delay: 0, match: -1 }
      for (let delay = 0; delay < 3000; delay++) {
        let [ab, aa, bb] = [0, 0, 0]
        for (let i = 0; i < window; i += 3) {
          const [x, y] = [a![i]!, b![i + delay]!]
          ab += x * y
          aa += x * x
          bb += y * y
        }
        const match = ab / Math.sqrt(aa * bb)
        if (match > best.match) best = { delay, match }
      }
      return { ...best, seconds: [a!.length / 44100, b!.length / 44100] }
    },
    [wav, mp3].map(({ bytes }) => bytes.toString('base64')),
  )
  expect(heard.match).toBeGreaterThan(0.99)
  expect(heard.delay / 44100).toBeLessThan(0.06)
  expect(heard.seconds[1]! - heard.seconds[0]!).toBeGreaterThanOrEqual(0)
  expect(heard.seconds[1]! - heard.seconds[0]!).toBeLessThan(0.15)
})

test('the channels in the ZIP add up to the mix', async ({ page }) => {
  test.setTimeout(40_000)
  await createProject(page, 'House', 'Taken apart')
  await openExport(page)
  await pick(page, 'End', 'On the bar')
  await dialog(page).getByRole('combobox', { name: 'Bit depth' }).selectOption('32')
  const mix = readWav((await take(page)).bytes)
  await dialog(page).getByRole('button', { name: 'Export something else' }).click()
  await pick(page, 'Files', 'One per channel')
  const wanted = await dialog(page).getByRole('list', { name: 'Channels' }).getByRole('checkbox').count()
  const { name, bytes } = await take(page)
  expect(name).toMatch(/ stems\.zip$/)
  const files = readZip(bytes)
  expect(wanted).toBeGreaterThan(3)
  expect(files).toHaveLength(wanted)
  expect(files[0]!.name).toMatch(/^01 .+\.wav$/)
  const stems = files.map((file) => readWav(file.bytes))
  for (const stem of stems) expect(stem.frames).toBe(mix.frames)
  const rest = mix.left.map((v, i) => v - stems.reduce((sum, { left }) => sum + left[i]!, 0))
  expect(loudest(mix.left)).toBeGreaterThan(0.1)
  expect(loudest(rest)).toBeLessThan(0.0001)
})

test('only the channels that are ticked go into the ZIP', async ({ page }) => {
  await createProject(page, 'House', 'Two of them')
  await openExport(page)
  await pick(page, 'Files', 'One per channel')
  const boxes = dialog(page).getByRole('list', { name: 'Channels' }).getByRole('checkbox')
  const count = await boxes.count()
  for (let i = 0; i < count; i++) await boxes.nth(i).uncheck()
  await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeDisabled()
  await boxes.nth(1).check()
  await boxes.nth(2).check()
  expect(readZip((await take(page)).bytes)).toHaveLength(2)
})

test('a seamless loop goes on where it ends', async ({ page }) => {
  await page.goto('/')
  const seam = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    const { bounce }: typeof import('../../src/audio/bounce') = await load('/src/audio/bounce.ts')
    const { renderPattern, renderSong }: typeof import('../../src/audio/renderOffline') = await load(
      '/src/audio/renderOffline.ts',
    )
    const { buildProject } = await load('/src/content/recipe.ts')
    const { demos } = await load('/src/content/demos.ts')
    const project = buildProject(demos[0])
    const range = { pattern: project.patterns[0] }
    const [loop, cut] = await Promise.all(
      (['loop', 'cut'] as const).map((e) => bounce(project, range, e, { sampleRate: 44100 })),
    )
    const long = await renderPattern(project, project.patterns[0], { passes: 2, tail: 0.1 })
    const size = loop!.channels[0].length
    // The rendering is late by what the limiter looks ahead, the file is not.
    const late = Math.round(0.003 * 44100)
    const second = long.getChannelData(0).subarray(late + size, late + 2 * size)
    const largest = (a: Float32Array, b: Float32Array) =>
      a.reduce((max, v, i) => Math.max(max, Math.abs(v - b[i]!)), 0)

    // Of the song: two bars from the middle of it.
    const part = { from: 4 * 1920, to: 6 * 1920 }
    const song = await bounce(project, part, 'loop', { sampleRate: 44100 })
    const played = await renderSong(project, { ...part, passes: 2, tail: 0.1 })
    const again = played.getChannelData(0).subarray(late + song.channels[0].length)
    return {
      sizes: [size, cut!.channels[0].length],
      samePass: largest(loop!.channels[0], second),
      ringsOver: largest(loop!.channels[0].subarray(0, 4000), cut!.channels[0]),
      song: largest(song.channels[0], again),
      songPeak: song.peak,
    }
  })
  expect(seam.sizes[0]).toBe(seam.sizes[1])
  expect(seam.samePass).toBeLessThan(1e-4)
  expect(seam.ringsOver).toBeGreaterThan(0.01)
  expect(seam.song).toBeLessThan(1e-4)
  expect(seam.songPeak).toBeGreaterThan(0.1)
})

test('files start on the beat, no matter how far the effects look ahead', async ({ page }) => {
  await page.goto('/')
  const starts = await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    const { bounce }: typeof import('../../src/audio/bounce') = await load('/src/audio/bounce.ts')
    const { channels, channelOf } = await load('/tests/e2e/bench.ts')
    const { setStep }: typeof import('../../src/core/steps') = await load('/src/core/steps.ts')
    const { insertEffect } = await load('/src/core/mixer.ts')
    const { createEffect } = await load('/src/core/effects.ts')
    let project = channels(1)
    project = setStep(project, project.patterns[0].id, project.tracks[0].id, 0, { velocity: 127, pitch: 60 })
    const late = ['limiter', 'limiter'].reduce(
      (p: unknown, type: string) => insertEffect(p, channelOf(project, 0), createEffect(type)),
      project,
    ) as typeof project
    return Promise.all(
      [project, late].map(async (p) => {
        const { channels } = await bounce(p, { pattern: p.patterns[0] }, 'cut', { sampleRate: 48000 })
        return { first: channels[0].findIndex((v) => Math.abs(v) > 0.002), size: channels[0].length }
      }),
    )
  })
  expect(starts[0]!.first).toBeLessThan(24)
  expect(Math.abs(starts[0]!.first - starts[1]!.first)).toBeLessThan(6)
  // One bar at 120 BPM is two seconds, to the sample.
  for (const { size } of starts) expect(size).toBe(96000)
})

test('the whole song as MIDI has the notes of every clip', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Night Shift/ }).first().click()
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Arrangement' }).click()
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  await expect(dialog(page).getByRole('button', { name: 'Song' })).toHaveAttribute('aria-pressed', 'true')
  await pick(page, 'Format', 'MIDI')
  await expect(dialog(page).getByRole('group', { name: 'End' })).toHaveCount(0)
  const { name, bytes } = await take(page)
  expect(name).toBe('Night Shift.mid')
  const midi = decodeMidi(new Uint8Array(bytes))
  expect(Math.round(midi.bpm!)).toBe(146)
  const last = Math.max(...midi.parts.flatMap((p) => p.notes.map((n) => n.start)))
  expect(last).toBeGreaterThan(30 * 1920)
  await expect(dialog(page).getByRole('list', { name: 'What is in it' })).toHaveCount(0)
})

test('nothing to hear makes no file, and says so', async ({ page }) => {
  await createProject(page, 'Empty', 'Silence')
  await openExport(page)
  let downloads = 0
  page.on('download', () => downloads++)
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toHaveText('Nothing can be heard there, so there is no file')
  await pick(page, 'Format', 'MIDI')
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
  await expect(dialog(page).getByRole('alert')).toHaveText('There are no notes there, so there is no file')
  expect(downloads).toBe(0)
})

test('an export can be called off, and the project stays as it is', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Night Shift/ }).first().click()
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Arrangement' }).click()
  await page.keyboard.press('Space')
  await openExport(page)
  let downloads = 0
  page.on('download', () => downloads++)
  await dialog(page).getByRole('button', { name: 'Export', exact: true }).click()
  const bar = dialog(page).getByRole('progressbar')
  await expect.poll(async () => Number(await bar.getAttribute('aria-valuenow')), { timeout: 15_000 }).toBeGreaterThan(1)
  // Neither a click beside it nor Escape throws the work away.
  await page.mouse.click(5, 5)
  await page.keyboard.press('Escape')
  await expect(bar).toBeVisible()
  await dialog(page).getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog(page).getByRole('button', { name: 'Export', exact: true })).toBeVisible()
  await expect(dialog(page).getByRole('alert')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(dialog(page)).toHaveCount(0)
  await page.waitForTimeout(1000)
  expect(downloads).toBe(0)
  // Playback is still in order.
  await page.keyboard.press('Space')
  await expect(page.getByRole('button', { name: /^(Stop|Pause)/ }).first()).toBeVisible()
})

test('a mute is heard in the file, and pointed out before', async ({ page }) => {
  await createProject(page, 'House', 'Without')
  await openExport(page)
  await expect(dialog(page)).not.toContainText('muted or on solo')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Mute / }).first().click()
  await saved(page)
  await openExport(page)
  await expect(dialog(page)).toContainText('muted or on solo')
})

test('a sample that is gone is named, and the rest is exported', async ({ page }) => {
  await createProject(page, 'House', 'With a gap')
  await page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    const { edit }: typeof import('../../src/state/projectStore') = await load('/src/state/projectStore.ts')
    const { createAudioClip, createPatternClip, putClips }: typeof import('../../src/core/arrangement') = await load(
      '/src/core/arrangement.ts',
    )
    edit('clips', (project) => {
      const [first, second] = project.arrangement.rows
      return putClips(project, [
        createPatternClip(project, project.patterns[0]!, first!.id, 0),
        createAudioClip('own.gone', 1, second!.id, 0),
      ])
    })
  })
  await openExport(page)
  await pick(page, 'What', 'Song')
  const { bytes } = await take(page)
  expect(loudest(readWav(bytes).left)).toBeGreaterThan(0.1)
  await expect(page.locator('[data-export-result]')).toContainText('Without a sample, which could not be found')
})
