import { expect, test, type Page } from '@playwright/test'
import { encodeWav } from '../../src/core/wav'
import { createProject, saved } from './helpers'

/** Building a song out of patterns and recordings. */

const BAR = 1920
const stage = (page: Page) => page.locator('[data-song]')
/** "Pattern 1 on Row 1, bars 1 to 4" for every clip, in the order of time. */
const clips = async (page: Page) => {
  const labels = await page.locator('[data-clip]').evaluateAll((all) =>
    all
      .map((el) => ({ label: el.getAttribute('aria-label')!, x: el.getBoundingClientRect().x }))
      .sort((a, b) => a.x - b.x)
      .map(({ label }) => label.replace(', selected', '')),
  )
  return labels
}
const expectClips = (page: Page, expected: string[]) => expect.poll(() => clips(page)).toEqual(expected)

/** Bars count from 1 like in the ruler, rows from 1 as well. */
async function spot(page: Page, bar: number, row: number) {
  const box = (await stage(page).boundingBox())!
  const scale = Number(await stage(page).getAttribute('data-scale'))
  return { x: box.x + (bar - 1) * BAR * scale, y: box.y + (row - 0.4) * 52 }
}
type Place = [bar: number, row: number]

async function pull(page: Page, from: Place, to: Place, modifier?: 'Shift' | 'Alt' | 'Control') {
  const a = await spot(page, ...from)
  const b = await spot(page, ...to)
  if (modifier) await page.keyboard.down(modifier)
  await page.mouse.move(a.x, a.y)
  await page.mouse.down()
  await page.mouse.move(b.x, b.y, { steps: 8 })
  await page.mouse.up()
  if (modifier) await page.keyboard.up(modifier)
}
async function click(page: Page, bar: number, row: number, button: 'left' | 'right' = 'left') {
  const { x, y } = await spot(page, bar, row)
  await page.mouse.click(x, y, { button })
}
const openSong = (page: Page) => page.getByRole('button', { name: 'Arrangement', exact: true }).click()
const tool = (page: Page, name: string) =>
  page.getByRole('toolbar', { name: 'Arrangement' }).getByRole('button', { name, exact: true }).click()

/** Trap comes with one pattern of two bars. */
async function newSong(page: Page, name: string) {
  await createProject(page, 'Trap', name)
  await openSong(page)
  await expect(stage(page)).toBeVisible()
}

test('patterns are placed, repeated, moved, copied and erased', async ({ page }) => {
  await newSong(page, 'Song')
  await expect(page.getByText('Here your patterns become a song')).toBeVisible()
  const name = (await page.getByRole('tab').first().textContent())!.trim()
  // The grid holds on to whole bars. A click places the pattern once, pulling repeats it.
  await click(page, 1.4, 1)
  await expectClips(page, [`${name} on Row 1, bars 1 to 2`])
  await pull(page, [3.2, 2], [8.5, 2])
  await expectClips(page, [`${name} on Row 1, bars 1 to 2`, `${name} on Row 2, bars 3 to 8`])

  // To another row and bar, one gesture is one undo.
  await pull(page, [1.5, 1], [3.6, 3])
  await expectClips(page, [`${name} on Row 3, bars 3 to 4`, `${name} on Row 2, bars 3 to 8`].sort())
  await page.keyboard.press('Control+z')
  await expectClips(page, [`${name} on Row 1, bars 1 to 2`, `${name} on Row 2, bars 3 to 8`])

  await pull(page, [1.5, 1], [9.5, 1], 'Shift')
  await expectClips(page, [
    `${name} on Row 1, bars 1 to 2`,
    `${name} on Row 2, bars 3 to 8`,
    `${name} on Row 1, bars 9 to 10`,
  ])
  // Both ends can be pulled.
  await pull(page, [8.98, 2], [6.98, 2])
  await pull(page, [3.02, 2], [4.02, 2])
  expect((await clips(page))[1]).toBe(`${name} on Row 2, bars 4 to 6`)

  await click(page, 9.5, 1, 'right')
  await expectClips(page, [`${name} on Row 1, bars 1 to 2`, `${name} on Row 2, bars 4 to 6`])
  await saved(page)
  await page.reload()
  await openSong(page)
  await expectClips(page, [`${name} on Row 1, bars 1 to 2`, `${name} on Row 2, bars 4 to 6`])
})

test('a song can be put together with the keyboard alone', async ({ page }) => {
  await newSong(page, 'Keys')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Enter')
  const rows = async () => (await clips(page)).map((label) => label.replace(/^.* on /, ''))
  await expect.poll(rows).toEqual(['Row 1, bars 1 to 2', 'Row 2, bars 2 to 3', 'Row 1, bars 3 to 4'])

  // The next clip, one bar longer, one row down and one bar on.
  await page.keyboard.press('.')
  await page.keyboard.press('.')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  await expect.poll(rows).toEqual(['Row 1, bars 1 to 2', 'Row 1, bars 3 to 4', 'Row 3, bars 3 to 5'])
  await page.keyboard.press('Control+d')
  await expect.poll(rows).toContainEqual('Row 3, bars 6 to 8')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  await expect.poll(rows).toEqual([])
})

test('clips are cut, framed, and get a pattern of their own', async ({ page }) => {
  await newSong(page, 'Cuts')
  const tabs = page.getByRole('tablist', { name: 'Patterns' }).getByRole('tab')
  await pull(page, [1.2, 1], [4.5, 1])
  await tool(page, 'Cut')
  await click(page, 3.05, 1)
  await expect(page.locator('[data-clip]')).toHaveCount(2)
  await tool(page, 'Select')
  await pull(page, [3.5, 3], [6, 1])
  await expect(page.locator('[data-clip][data-selected]')).toHaveCount(1)
  await expect(page.getByText('1 clip', { exact: true })).toBeVisible()
  await expect(tabs).toHaveCount(1)
  await tool(page, 'Own pattern')
  await expect(tabs).toHaveCount(2)
  const [first, second] = await clips(page)
  expect(first).toMatch(/bars 1 to 2$/)
  expect(second).toMatch(/2 on Row 1, bars 3 to 4$/)
  // A double-click goes to the notes.
  const { x, y } = await spot(page, 3.5, 1)
  await page.mouse.dblclick(x, y)
  await expect(page.locator('[data-pads]').first()).toBeVisible()
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true')
})

test('patterns are dragged from the bar and sounds from the library', async ({ page }) => {
  await newSong(page, 'Drops')
  const tab = page.getByRole('tab').first()
  const target = async (bar: number, row: number) => {
    const box = (await stage(page).boundingBox())!
    const { x, y } = await spot(page, bar, row)
    return { targetPosition: { x: x - box.x, y: y - box.y } }
  }
  await tab.dragTo(stage(page), await target(5.5, 2))
  expect((await clips(page))[0]).toMatch(/ on Row 2, bars 5 to 6$/)

  await page.getByRole('textbox', { name: 'Search sounds' }).fill('Bellows')
  const sound = page.getByRole('button', { name: /^Bellows 2/ })
  await sound.dragTo(stage(page), await target(1.5, 1))
  await expect.poll(async () => (await clips(page))[0]).toMatch(/^Bellows on Row 1, bars? 1/)
  // A recording has a loudness and fades.
  const gain = page.getByRole('textbox', { name: 'Gain' })
  await gain.click()
  await gain.fill('-6')
  await gain.press('Enter')
  await expect(gain).toHaveValue('-6')
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(gain).toHaveValue('0')

  // An instrument has nothing to play without notes, so it becomes a track.
  await page.getByRole('textbox', { name: 'Search sounds' }).fill('Hearth')
  await page
    .getByRole('button', { name: /^Hearth/ })
    .first()
    .dragTo(stage(page), await target(3.5, 3))
  await expect(page.getByText(/Hearth is an instrument/)).toBeVisible()
  await expect(page.locator('[data-clip]')).toHaveCount(2)
})

test('stems from the disk land below each other', async ({ page }) => {
  await newSong(page, 'Stems')
  const files = [110, 220].map((hertz) => {
    const wave = Float32Array.from(
      { length: 88200 },
      (_, i) => Math.sin((2 * Math.PI * hertz * i) / 44100) * 0.4,
    )
    return {
      name: `Stem ${hertz}.wav`,
      data: Buffer.from(encodeWav([wave], 44100, 16)).toString('base64'),
    }
  })
  const transfer = await page.evaluateHandle((files) => {
    const transfer = new DataTransfer()
    for (const { name, data } of files) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      transfer.items.add(new File([bytes], name, { type: 'audio/wav' }))
    }
    return transfer
  }, files)
  const { x, y } = await spot(page, 2.5, 6)
  const at = { dataTransfer: transfer, clientX: x, clientY: y }
  await page.dispatchEvent('[data-song]', 'dragover', at)
  await page.dispatchEvent('[data-song]', 'drop', at)
  // The last row takes the first one, the second one gets a row of its own.
  await expect(page.locator('[data-clip]')).toHaveCount(2)
  await expect(page.locator('[data-heads] [data-row]')).toHaveCount(7)
  const labels = await clips(page)
  expect(labels.map((l) => /on Row (\d|S)/.test(l) || l.includes('Stem')).every(Boolean)).toBe(true)
  const lefts = await page
    .locator('[data-clip]')
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().x))
  expect(lefts[0]).toBe(lefts[1])
})

test('sections name the parts of a song, are copied with their clips and repeat', async ({ page }) => {
  await newSong(page, 'Parts')
  await page.keyboard.press('Enter')
  const add = async (kind: string) => {
    await page.getByRole('button', { name: 'Section', exact: true }).click()
    await page.getByRole('menuitem', { name: new RegExp(`^${kind}`) }).click()
  }
  await add('Intro')
  await add('Verse')
  const section = (name: string) => page.locator(`[data-section="${name}"]`)
  await expect(section('Intro')).toHaveAttribute('data-hint', /4 bars/)
  await expect(section('Verse')).toHaveAttribute('data-hint', /8 bars/)

  await section('Intro').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Duplicate with its clips' }).click()
  await expect(section('Intro')).toHaveCount(2)
  expect((await clips(page)).map((l) => l.replace(/^.* on /, ''))).toEqual([
    'Row 1, bars 1 to 2',
    'Row 1, bars 5 to 6',
  ])
  await section('Verse').click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Repeat this section' }).click()
  const loop = page.locator('[data-loop]')
  await expect(loop).toBeVisible()
  // The strip and the section line up.
  const [a, b] = [(await loop.boundingBox())!, (await section('Verse').boundingBox())!]
  expect(Math.abs(a.x - b.x)).toBeLessThan(1)
  await loop.dblclick()
  await expect(loop).toHaveCount(0)

  // A click on a section goes there.
  await section('Verse').click()
  await expect(page.locator('[data-position]')).toHaveText('9.1.1')
})

test('rows are renamed, grouped, folded and sorted', async ({ page }) => {
  await newSong(page, 'Rows')
  const head = (name: string) => page.locator(`[data-heads] [data-row="${name}"]`)
  const order = () =>
    page
      .locator('[data-heads] > *')
      .evaluateAll((all) =>
        (all as HTMLElement[])
          .sort((a, b) => a.offsetTop - b.offsetTop)
          .map((el) => el.dataset.row ?? `[${el.dataset.group}]`),
      )
  await head('Row 1').getByText('Row 1').dblclick()
  await page.getByRole('textbox', { name: 'Row name' }).fill('Drums')
  await page.keyboard.press('Enter')
  await expect(head('Drums')).toBeVisible()
  await click(page, 1.5, 1)

  await head('Drums').getByRole('button', { name: 'More for Drums' }).click()
  await page.getByRole('menuitem', { name: 'New group' }).click()
  await head('Row 3').getByRole('button', { name: 'More for Row 3' }).click()
  await page.getByRole('menuitem', { name: 'Move into Group' }).click()
  expect((await order()).slice(0, 4)).toEqual(['[Group]', 'Drums', 'Row 3', 'Row 2'])

  await page.getByRole('button', { name: 'Fold Group', exact: true }).click()
  expect((await order()).slice(0, 2)).toEqual(['[Group]', 'Row 2'])
  await page.getByRole('button', { name: 'Unfold Group' }).click()
  // Muting the group silences its rows.
  await page.getByRole('button', { name: 'Mute Group' }).click()
  await expect(page.locator('[data-clip]')).toHaveCSS('opacity', '0.4')

  const from = (await head('Row 2').boundingBox())!
  const to = (await head('Row 5').boundingBox())!
  await page.mouse.move(from.x + 120, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(to.x + 120, to.y + 20, { steps: 8 })
  await page.mouse.up()
  expect(await order()).toEqual(['[Group]', 'Drums', 'Row 3', 'Row 4', 'Row 5', 'Row 2', 'Row 6'])
})

test('zoom keeps the place under the pointer, and shows the whole song again', async ({ page }) => {
  await newSong(page, 'Zoom')
  await click(page, 5.5, 1)
  const clip = page.locator('[data-clip]')
  const before = (await clip.boundingBox())!
  await page.mouse.move(before.x + 1, before.y + 10)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -300)
  await page.keyboard.up('Control')
  await expect.poll(async () => (await clip.boundingBox())!.width).toBeGreaterThan(before.width * 1.8)
  expect(Math.abs((await clip.boundingBox())!.x - before.x)).toBeLessThan(3)
  await tool(page, 'Show all')
  await expect.poll(async () => (await clip.boundingBox())!.width).toBeGreaterThan(before.width)
  expect(await page.locator('[data-song-scroller]').evaluate((el) => el.scrollLeft)).toBe(0)
})
