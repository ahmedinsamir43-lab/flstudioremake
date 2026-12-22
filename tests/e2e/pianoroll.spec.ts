import { readFile } from 'node:fs/promises'
import { expect, test, type Locator, type Page } from '@playwright/test'
import { decodeMidi, encodeMidi } from '../../src/core/midi'
import { createProject, isOn, pad, saved, select } from './helpers'

/** Same as in viewport.ts. */
const KEYS_WIDTH = 68
const RULER_HEIGHT = 24
const BEAT = 480

const roll = (page: Page): Locator => page.locator('canvas[data-roll]')
/** "A3, bar 1, beat 1, 1 beat, force 100" for every note, by time and pitch. */
const notes = (page: Page) => page.locator('#roll-notes li').allTextContents()
const pitches = async (page: Page) => (await notes(page)).map((text) => text.split(',')[0])

/** Where a note at this time and pitch is on the screen. */
async function spot(page: Page, tick: number, pitch: number) {
  const canvas = roll(page)
  const box = (await canvas.boundingBox())!
  const [scale, row, left, top] = await canvas.evaluate((el) =>
    ['scale', 'row', 'left', 'top'].map((name) => Number((el as HTMLElement).dataset[name])),
  )
  return {
    x: box.x + KEYS_WIDTH + (tick - left!) * scale!,
    y: box.y + RULER_HEIGHT + (127.5 - pitch) * row! - top!,
    scale: scale!,
    bottom: box.y + box.height,
  }
}

async function draw(
  page: Page,
  from: [number, number],
  to: [number, number],
  modifier?: 'Shift' | 'Alt' | 'Control',
) {
  const a = await spot(page, ...from)
  const b = await spot(page, ...to)
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 8 })
  await page.mouse.up()
  if (modifier) await page.keyboard.up(modifier)
}

/** An empty project in A minor with one synthesizer track, opened in the piano roll. */
async function openRoll(page: Page, name: string, sound = 'Hearth') {
  await createProject(page, 'Empty', name)
  await page.getByRole('textbox', { name: 'Search sounds' }).fill(sound)
  await page
    .getByRole('button', { name: new RegExp(`^${sound}`) })
    .first()
    .click()
  await page.getByRole('button', { name: 'Add track' }).click()
  await page.getByRole('button', { name: 'Piano roll', exact: true }).click()
  await expect(roll(page)).toBeVisible()
}

test('notes are drawn, pulled, moved, copied and deleted', async ({ page }) => {
  await openRoll(page, 'Melody')
  // Pulling to the right while drawing sets the length, and the next note gets the same.
  await draw(page, [10, 60], [BEAT - 10, 60])
  await expect.poll(() => notes(page)).toEqual(['C4, bar 1, beat 1, 1 beat, force 100'])
  await draw(page, [BEAT + 10, 64], [BEAT + 10, 64])
  expect((await notes(page))[1]).toBe('E4, bar 1, beat 2, 1 beat, force 100')

  // The end of a note changes its length, the middle moves it.
  await draw(page, [2 * BEAT - 4, 64], [3 * BEAT - 4, 64])
  expect((await notes(page))[1]).toBe('E4, bar 1, beat 2, 2 beats, force 100')
  await draw(page, [BEAT + 100, 64], [2 * BEAT + 100, 67])
  expect((await notes(page))[1]).toBe('G4, bar 1, beat 3, 2 beats, force 100')

  // Shift leaves the original where it is.
  await draw(page, [100, 60], [BEAT + 100, 62], 'Shift')
  expect(await pitches(page)).toEqual(['C4', 'D4', 'G4'])

  // One gesture, one undo.
  await page.keyboard.press('Control+z')
  expect(await pitches(page)).toEqual(['C4', 'G4'])
  await page.keyboard.press('Control+z')
  expect((await notes(page))[1]).toBe('E4, bar 1, beat 2, 2 beats, force 100')

  const { x, y } = await spot(page, 100, 60)
  await page.mouse.click(x, y, { button: 'right' })
  expect(await pitches(page)).toEqual(['E4'])
  const e = await spot(page, BEAT + 100, 64)
  await page.mouse.dblclick(e.x, e.y)
  expect(await notes(page)).toEqual([])
})

test('a selection is moved, repeated and quantized as one', async ({ page }) => {
  await openRoll(page, 'Selection')
  for (const [i, pitch] of [57, 60, 64].entries()) {
    await draw(page, [i * 240 + 10, pitch], [i * 240 + 10, pitch])
  }
  await draw(page, [200, 65], [430, 55], 'Control')
  await expect(page.locator('#roll-notes li[data-selected]')).toHaveCount(2)
  await page.keyboard.press('ArrowUp')
  // Up one step of A minor, not one semitone.
  expect(await pitches(page)).toEqual(['B3', 'D4', 'E4'])

  await page.keyboard.press('Control+a')
  await page.keyboard.press('Control+d')
  expect(await pitches(page)).toEqual(['B3', 'D4', 'E4', 'B3', 'D4', 'E4'])
  await page.keyboard.press('Control+x')
  expect(await pitches(page)).toEqual(['B3', 'D4', 'E4'])

  // Alt ignores the grid, Q brings the notes back to it.
  await page.keyboard.press('Escape')
  await draw(page, [60, 59], [90, 59], 'Alt')
  expect((await notes(page))[0]).not.toContain('beat 1, ')
  await page.keyboard.press('q')
  expect((await notes(page))[0]).toContain('beat 1, ')
})

test('a melody can be written with the keyboard alone', async ({ page }) => {
  await openRoll(page, 'No mouse')
  await roll(page).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  // Half a beat each, from the C the cursor starts on.
  expect(await notes(page)).toEqual([
    'C4, bar 1, beat 1, 0.5 beats, force 100',
    'E4, bar 1, beat 1.5, 0.5 beats, force 100',
  ])
  await page.keyboard.press(',')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowUp')
  expect((await notes(page))[1]).toBe('E5, bar 1, beat 1.5, 0.75 beats, force 100')
  await page.keyboard.press('Delete')
  expect(await pitches(page)).toEqual(['C4'])
})

test('letters write notes and chords one after another', async ({ page }) => {
  await openRoll(page, 'Typed')
  // Nothing to switch on and nowhere to click first.
  await page.keyboard.press('a')
  await page.keyboard.press('d')
  await page.keyboard.down('a')
  await page.keyboard.down('d')
  await page.keyboard.down('g')
  for (const key of ['a', 'd', 'g']) await page.keyboard.up(key)
  expect(await notes(page)).toEqual([
    'C4, bar 1, beat 1, 0.5 beats, force 100',
    'E4, bar 1, beat 1.5, 0.5 beats, force 100',
    'C4, bar 1, beat 2, 0.5 beats, force 100',
    'E4, bar 1, beat 2, 0.5 beats, force 100',
    'G4, bar 1, beat 2, 0.5 beats, force 100',
  ])
  // A chord is one step back, with either key.
  await page.keyboard.press('Backspace')
  expect(await pitches(page)).toEqual(['C4', 'E4'])
  await page.keyboard.press('Control+z')
  expect(await pitches(page)).toHaveLength(5)
  await page.keyboard.press('Control+z')
  expect(await pitches(page)).toEqual(['C4', 'E4'])

  // Longer notes an octave up, still without the mouse.
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+ArrowRight')
  await expect(page.getByRole('combobox', { name: 'Length of new notes' })).toHaveValue('480')
  await page.keyboard.press('x')
  await page.keyboard.press('Shift+h')
  expect((await notes(page)).at(-1)).toBe('A5, bar 1, beat 2, 1 beat, force 127')

  // Only playing leaves nothing behind.
  await page.keyboard.press('i')
  await page.keyboard.press('a')
  expect(await pitches(page)).toHaveLength(3)
})

test('the arrows still move notes after a click on a button', async ({ page }) => {
  await openRoll(page, 'Focus')
  await page.keyboard.press('a')
  await page.getByRole('button', { name: 'Select', exact: true }).click()
  await page.getByRole('combobox', { name: 'Snap' }).selectOption('1/4')
  await page.getByRole('button', { name: 'Draw', exact: true }).click()
  await page.keyboard.press('Control+a')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Shift+ArrowUp')
  expect(await notes(page)).toEqual(['C5, bar 1, beat 2, 0.5 beats, force 100'])
})

test('the keys below the notes can be clicked and hidden', async ({ page }) => {
  await openRoll(page, 'Strip')
  const strip = page.getByRole('region', { name: 'Keyboard' })
  await strip.getByRole('button', { name: 'E4, key D' }).click()
  await strip.getByRole('button', { name: 'Play', exact: true }).click()
  await strip.getByRole('button', { name: 'G4, key G' }).click()
  expect(await pitches(page)).toEqual(['E4'])
  await strip.getByRole('button', { name: 'Hide keys' }).click()
  await expect(strip).toHaveCount(0)
  // Now L is the loop again, and the choice outlives the page.
  await isOn(page.getByRole('button', { name: 'Loop' }), true)
  await page.keyboard.press('l')
  await isOn(page.getByRole('button', { name: 'Loop' }), false)
  await page.reload()
  await page.getByRole('button', { name: 'Piano roll', exact: true }).click()
  await expect(roll(page)).toBeVisible()
  await expect(strip).toHaveCount(0)
  await page.keyboard.press('?')
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible()
})

test('chords from the key are clicked, suggested and written as a progression', async ({ page }) => {
  await openRoll(page, 'Harmony')
  await page.getByRole('button', { name: 'Triad' }).click()
  await draw(page, [10, 57], [10, 57])
  expect(await pitches(page)).toEqual(['A3', 'C4', 'E4'])
  await page.keyboard.press('Control+z')

  await page.getByRole('button', { name: 'Chord panel' }).click()
  const panel = page.getByRole('complementary', { name: 'Chord helper' })
  await panel.getByRole('button', { name: 'Write Am' }).click()
  await expect(panel.locator('[data-chord-before]')).toContainText('After Am')
  await expect(panel.getByRole('button', { name: 'F, VI, follows well' })).toBeVisible()
  // The bar is full, so the next chord gets a new one.
  const length = page.getByRole('group', { name: 'Pattern length in bars' })
  await panel.getByRole('button', { name: 'Write F' }).click()
  await isOn(length.getByRole('button', { name: '2' }), true)
  expect(await pitches(page)).toEqual(['A3', 'C4', 'E4', 'A3', 'C4', 'F4'])

  // Four chords need four bars.
  await panel.getByRole('button', { name: /^Night drive/ }).click()
  await isOn(length.getByRole('button', { name: '4' }), true)
  const all = await notes(page)
  expect(all).toHaveLength(12)
  expect(all[3]).toContain('bar 2, beat 1, 4 beats')
  await page.getByRole('button', { name: 'Stop' }).click()
  await page.keyboard.press('Control+z')
  expect(await pitches(page)).toHaveLength(6)
  await isOn(length.getByRole('button', { name: '2' }), true)
})

test('an empty project opens on a melody, and its notes follow the key', async ({ page }) => {
  await createProject(page, 'Empty', 'Scratch')
  await page.getByRole('button', { name: 'Piano roll', exact: true }).click()
  const track = page.getByRole('combobox', { name: 'Track' })
  await expect(track.locator('option:checked')).toHaveText('Keys')
  await page.getByRole('button', { name: 'Chord panel' }).click()
  await page.getByRole('button', { name: 'Write Am', exact: true }).click()
  await expect.poll(async () => (await notes(page)).map((n) => n.split(',')[0])).toEqual(['A3', 'C4', 'E4'])

  // Trying out keys does not add up, and one undo takes all of it back.
  const scale = page.getByRole('combobox', { name: 'Scale' })
  const root = page.getByRole('combobox', { name: 'Key' })
  await scale.selectOption({ label: 'major' })
  await root.selectOption({ label: 'F' })
  await root.selectOption({ label: 'D' })
  const pitches = async () => (await notes(page)).map((n) => n.split(',')[0]).sort()
  expect(await pitches()).toEqual(['A4', 'D4', 'F♯4'])
  await page.getByRole('button', { name: 'Undo' }).click()
  expect(await pitches()).toEqual(['A3', 'C4', 'E4'])

  await page.getByRole('switch', { name: 'Move the notes along' }).click()
  await root.selectOption({ label: 'B' })
  expect(await pitches()).toEqual(['A3', 'C4', 'E4'])

  // Chords do not end up on a drum.
  await track.selectOption({ label: 'Kick' })
  await expect(page.getByRole('button', { name: /^Write / })).toHaveCount(0)
  await page.getByRole('button', { name: 'Go to Keys' }).click()
  await expect(track.locator('option:checked')).toHaveText('Keys')
})

test('staying in key can be switched off, and wrong notes can be repaired', async ({ page }) => {
  await openRoll(page, 'Key')
  await draw(page, [10, 61], [10, 61])
  expect(await pitches(page)).toEqual(['C4'])
  await page.getByRole('button', { name: 'Stay in key' }).click()
  await draw(page, [490, 61], [490, 61])
  expect(await pitches(page)).toEqual(['C4', 'C♯4'])
  await page.getByRole('button', { name: 'Chord panel' }).click()
  await page.getByRole('button', { name: 'Move 1 note into the key' }).click()
  expect(await pitches(page)).toEqual(['C4', 'C4'])
})

test('force is pulled below the notes', async ({ page }) => {
  await openRoll(page, 'Force')
  for (let i = 0; i < 4; i++) await draw(page, [i * BEAT + 10, 60], [i * BEAT + 10, 60])
  const first = await spot(page, 0, 60)
  const last = await spot(page, 3 * BEAT, 60)
  await page.mouse.move(first.x + 3, first.bottom - 10)
  await page.mouse.down()
  await page.mouse.move(last.x + 3, last.bottom - 80, { steps: 20 })
  await page.mouse.up()
  const forces = (await notes(page)).map((text) => Number(/force (\d+)/.exec(text)![1]))
  expect(forces[0]).toBeLessThan(20)
  expect(forces[3]).toBeGreaterThan(110)
  expect([...forces].sort((a, b) => a - b)).toEqual(forces)
  await page.keyboard.press('Control+z')
  expect((await notes(page)).every((text) => text.endsWith('force 100'))).toBe(true)
})

test('both editors work on the same notes', async ({ page }) => {
  await createProject(page, 'Empty', 'Shared')
  await pad(page, 'Kick', 5).click()
  await select(page, 'Kick')
  await page.getByRole('button', { name: 'Piano roll', exact: true }).click()
  expect(await notes(page)).toEqual(['C4, bar 1, beat 2, 0.25 beats, force 100'])
  await draw(page, [970, 60], [970, 60])
  await page.getByRole('button', { name: 'Beat', exact: true }).click()
  await isOn(pad(page, 'Kick', 9), true)
  await saved(page)
})

test('long notes stay out of the step grid and open in the piano roll', async ({ page }) => {
  await openRoll(page, 'Long')
  await draw(page, [10, 60], [3 * BEAT, 60])
  await page.getByRole('button', { name: 'Beat', exact: true }).click()
  await expect(pad(page, 'Hearth', 1)).toHaveCount(0)
  await page.getByRole('button', { name: 'Open Hearth in the piano roll' }).click()
  expect(await notes(page)).toEqual(['C4, bar 1, beat 1, 3 beats, force 100'])
})

test('zoom and scroll keep the place under the pointer', async ({ page }) => {
  await openRoll(page, 'Zoom')
  await page
    .getByRole('group', { name: 'Pattern length in bars' })
    .getByRole('button', { name: '4' })
    .click()
  await page.getByRole('button', { name: 'Show all' }).click()
  const before = await spot(page, 1920, 60)
  await page.mouse.move(before.x, before.y)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -300)
  await page.keyboard.up('Control')
  await expect.poll(async () => (await spot(page, 1920, 60)).scale).toBeGreaterThan(before.scale * 2)
  const after = await spot(page, 1920, 60)
  expect(Math.abs(after.x - before.x)).toBeLessThan(1)
  await draw(page, [1930, 60], [1930, 60])
  expect((await notes(page))[0]).toContain('C4, bar 2, beat 1,')
})

test('on a phone the notes come first and every transport button fits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await createProject(page, 'Trap', 'Phone')
  await page.getByRole('button', { name: 'Piano roll', exact: true }).click()
  await expect(roll(page)).toBeVisible()
  await expect(page.getByRole('complementary', { name: 'Sound settings' })).toHaveCount(0)
  for (const button of await page.getByRole('region', { name: 'Transport' }).getByRole('button').all()) {
    if (!(await button.isVisible())) continue
    const { x, width } = (await button.boundingBox())!
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + width).toBeLessThanOrEqual(390)
  }
  await page.getByRole('button', { name: 'Sound panel' }).click()
  await expect(page.getByRole('complementary', { name: 'Sound settings' })).toBeVisible()
})

test('a MIDI file goes out and comes back in', async ({ page }) => {
  await openRoll(page, 'Exchange')
  await draw(page, [10, 57], [BEAT - 10, 57])
  await draw(page, [BEAT + 10, 60], [BEAT + 10, 60])
  await page.getByRole('button', { name: 'Beat', exact: true }).click()
  await pad(page, 'Snare', 5).click()
  const tracks = await page.getByRole('button', { name: /^Solo / }).count()

  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Export the pattern as MIDI' }).click()
  const file = await waiting
  expect(file.suggestedFilename()).toBe('Exchange Pattern 1.mid')
  const song = decodeMidi(new Uint8Array(await readFile((await file.path())!)))
  expect(song.bpm).toBe(120)
  expect(
    song.parts.map((p) => [p.name, p.channel, p.notes.map((n) => [n.start, n.duration, n.pitch])]),
  ).toEqual([
    ['Drums', 9, [[480, 120, 38]]],
    [
      'Hearth',
      0,
      [
        [0, 480, 57],
        [480, 480, 60],
      ],
    ],
  ])

  await page.locator('[data-midi-picker]').setInputFiles((await file.path())!)
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('2 notes, A3 to C4')).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Where Hearth goes' }).selectOption({ label: 'Hearth' })
  await dialog.getByRole('button', { name: 'Import' }).click()
  await expect(page.getByRole('tab')).toHaveCount(2)
  // The snare found its track, and nothing new had to be added.
  await isOn(pad(page, 'Snare', 5), true)
  await expect(page.getByRole('button', { name: /^Solo / })).toHaveCount(tracks)
})

test('a MIDI file from elsewhere brings its tempo and new tracks', async ({ page }) => {
  await createProject(page, 'Empty', 'Import')
  const bytes = encodeMidi({
    bpm: 92,
    timeSignature: { beats: 3, unit: 4 },
    parts: [
      {
        name: 'Lead line',
        channel: 0,
        notes: [
          { start: 0, duration: 1440, pitch: 72, velocity: 80 },
          { start: 0, duration: 1440, pitch: 76, velocity: 80 },
        ],
      },
      { name: '', channel: 1, notes: [{ start: 0, duration: 480, pitch: 33, velocity: 80 }] },
    ],
  })
  const data = await page.evaluateHandle(
    (content) => {
      const transfer = new DataTransfer()
      transfer.items.add(new File([new Uint8Array(content)], 'waltz.mid'))
      return transfer
    },
    [...bytes],
  )
  await page.getByRole('main').dispatchEvent('drop', { dataTransfer: data })
  const dialog = page.getByRole('dialog', { name: 'Import waltz' })
  await dialog.getByRole('combobox', { name: 'Where Part 2 goes' }).selectOption('skip')
  await expect(dialog.getByRole('checkbox', { name: /92 BPM and 3\/4/ })).toBeChecked()
  await dialog.getByRole('button', { name: 'Import' }).click()
  await expect(page.getByRole('textbox', { name: 'Tempo' })).toHaveValue('92')
  await expect(page.getByRole('button', { name: 'Open Lead line in the piano roll' })).toBeVisible()
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('tab')).toHaveCount(1)
  await expect(page.getByRole('textbox', { name: 'Tempo' })).toHaveValue('120')
})

test('a file that is no MIDI file is refused with a reason', async ({ page }) => {
  await createProject(page, 'Empty', 'Broken')
  await page.locator('[data-midi-picker]').setInputFiles({
    name: 'x.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from('not really a midi file'),
  })
  await expect(page.getByText('This is not a MIDI file')).toBeVisible()
})

test.describe('played by hand', () => {
  /** A keyboard with one cable, as the browser would report it. */
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const input = {
        name: 'Test Keys',
        state: 'connected',
        onmidimessage: null as ((e: object) => void) | null,
      }
      const access = { inputs: new Map([['1', input]]), onstatechange: null }
      Object.assign(window, {
        midi: (...data: number[]) => input.onmidimessage?.({ data: new Uint8Array(data) }),
      })
      navigator.requestMIDIAccess = () => Promise.resolve(access as unknown as MIDIAccess)
    })
  })
  const send = (page: Page, ...data: number[]) =>
    page.evaluate((d) => (window as unknown as { midi: (...d: number[]) => void }).midi(...d), data)

  test('a MIDI keyboard is recorded with force and length', async ({ page }) => {
    await openRoll(page, 'Take')
    await page.getByRole('button', { name: 'MIDI keyboard' }).click()
    await expect(page.getByText('Test Keys connected')).toBeVisible()
    await isOn(page.getByRole('button', { name: 'MIDI keyboard' }), true)

    await page.keyboard.press('r')
    await expect(page.locator('[data-position]')).toHaveText(/^1\.2/)
    await send(page, 0x90, 64, 45)
    await page.waitForTimeout(520)
    await send(page, 0x80, 64, 0)
    await expect.poll(async () => (await notes(page)).length).toBe(1)
    await page.getByRole('button', { name: 'Stop' }).click()
    const [take] = await notes(page)
    expect(take).toMatch(/^E4, .*force 45$/)
    const beats = Number(/([\d.]+) beats?, force/.exec(take!)![1])
    expect(beats).toBeGreaterThanOrEqual(0.75)
    expect(beats).toBeLessThanOrEqual(1.5)
    // Everything that was played in one go is one step back.
    await page.keyboard.press('Control+z')
    expect(await notes(page)).toEqual([])
  })

  test('the pedal holds notes, and pads play the drums', async ({ page }) => {
    await createProject(page, 'Empty', 'Pads')
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: 'Connect' }).click()
    await expect(page.getByText('Test Keys plays the selected track')).toBeVisible()
    await page.getByRole('button', { name: 'Close', exact: true }).click()
    await page.keyboard.press('r')
    await expect(page.locator('[data-position]')).toHaveText(/^1\.[23]/)
    // The second pad is the second track, whatever is selected.
    await send(page, 0x99, 37, 90)
    await send(page, 0x89, 37, 0)
    await page.getByRole('button', { name: 'Stop' }).click()
    const steps = page.getByRole('group', { name: 'Snare steps' }).locator('button[aria-pressed="true"]')
    await expect(steps).toHaveCount(1)
  })

  test('letters are recorded while the beat plays', async ({ page }) => {
    await openRoll(page, 'Letters')
    await page.keyboard.press('r')
    await expect(page.locator('[data-position]')).toHaveText(/^1\.2/)
    await page.keyboard.down('d')
    await page.waitForTimeout(200)
    await page.keyboard.up('d')
    await page.getByRole('button', { name: 'Stop' }).click()
    expect(await pitches(page)).toEqual(['E4'])
  })
})

test('a guitar from the library is played, strummed and exported as a guitar', async ({ page }) => {
  await createProject(page, 'Empty', 'Campfire')
  await page.getByLabel('Search sounds').fill('steel guitar')
  await page.getByText('Steel Guitar').dblclick()
  await page.getByRole('button', { name: 'Piano roll', exact: true }).click()
  // The track was called Kick, which it is not any more.
  await expect(page.getByRole('combobox', { name: 'Track' })).toHaveText(/Steel Guitar/)
  await isOn(page.getByRole('button', { name: 'One voice' }), false)
  for (const key of ['a', 'd', 'g']) await page.keyboard.down(key)
  for (const key of ['a', 'd', 'g']) await page.keyboard.up(key)
  await expect.poll(() => pitches(page)).toEqual(['C4', 'E4', 'G4'])

  const strum = page.getByRole('button', { name: 'Strum' })
  const starts = async () => (await notes(page)).map((text) => /^(\w+), bar 1, beat ([\d.]+)/.exec(text)!.slice(1, 3))
  await strum.click()
  await expect.poll(starts).toEqual([['C4', '1'], ['E4', '1.02'], ['G4', '1.05']]) // prettier-ignore
  await strum.click()
  await expect.poll(starts).toEqual([['G4', '1'], ['E4', '1.02'], ['C4', '1.05']]) // prettier-ignore

  await page.getByRole('button', { name: 'File', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Export the pattern as MIDI' }).click()
  const { parts } = decodeMidi(await readFile(await (await download).path()))
  expect(parts).toHaveLength(1)
  expect(parts[0]).toMatchObject({ name: 'Steel Guitar', program: 25 })
})
