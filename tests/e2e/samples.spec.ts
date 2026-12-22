import { readFile } from 'node:fs/promises'
import { expect, test, type Page } from '@playwright/test'
import { encodeWav } from '../../src/core/wav'
import { createProject, drag, isOn, saved, select } from './helpers'

/** Bringing samples along, cutting them, and getting them back. */

const RATE = 44100
const tone = (seconds: number, hertz: number, fall = 2) => {
  const wave = Float32Array.from(
    { length: Math.round(seconds * RATE) },
    (_, i) => Math.sin((2 * Math.PI * hertz * i) / RATE) * 0.5 * Math.exp((-fall * i) / RATE),
  )
  return Buffer.from(encodeWav([wave], RATE, 16))
}
const wav = (name: string, buffer: Buffer) => ({ name, mimeType: 'audio/wav', buffer })
const KICK = wav('Attic Kick 01.wav', tone(0.3, 55, 12))
const BASS = wav('Attic 808 F#1.wav', tone(1, 46.25))
const LOOP = wav('Dusty Loop Am 140bpm.wav', tone(3.5, 220, 0))

type File = ReturnType<typeof wav>

async function addSamples(page: Page, files: File[]) {
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add samples' }).click()
  await (await chooser).setFiles(files)
}

/** Lets files fall onto something, as from the desktop. */
async function dropFiles(page: Page, target: string, files: File[]) {
  const data = files.map(({ name, mimeType, buffer }) => ({
    name,
    mimeType,
    data: buffer.toString('base64'),
  }))
  const transfer = await page.evaluateHandle((files) => {
    const transfer = new DataTransfer()
    for (const { name, mimeType, data } of files) {
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0))
      transfer.items.add(new File([bytes], name, { type: mimeType }))
    }
    return transfer
  }, data)
  await page.dispatchEvent(target, 'dragover', { dataTransfer: transfer })
  await page.dispatchEvent(target, 'drop', { dataTransfer: transfer })
}

const own = (page: Page) => page.getByRole('region', { name: 'Your samples' })
const openCategory = (page: Page, name: string) =>
  own(page)
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click()
const openRoll = (page: Page) => page.getByRole('button', { name: 'Piano roll', exact: true }).click()

test('samples are sorted into the library, found again and still there after a reload', async ({ page }) => {
  await createProject(page, 'Trap', 'Own sounds')
  await addSamples(page, [KICK, BASS, LOOP, wav('notes.txt', Buffer.from('hello'))])
  await expect(page.getByText('3 samples are in the library under Your samples')).toBeVisible()
  await openCategory(page, 'Kicks')
  await openCategory(page, '808')
  await own(page).getByText('Attic 808 F#1').click()
  await expect(page.getByText('1.00 s, root F♯1')).toBeVisible()

  await page.getByRole('button', { name: 'Filter sounds' }).click()
  await page.getByRole('button', { name: 'Near 140 BPM' }).click()
  await expect(page.getByText('Dusty Loop Am 140bpm')).toBeVisible()
  await expect(page.getByText('Attic Kick 01')).toBeHidden()

  await page.reload()
  await openCategory(page, 'Kicks')
  await expect(own(page).getByText('Attic Kick 01')).toBeVisible()
  // The same file again is the same sample.
  await addSamples(page, [KICK])
  await expect(page.getByText('Attic Kick 01 is in your samples under Kicks')).toBeVisible()
  await expect(own(page).getByRole('button', { name: 'Kicks 1' })).toBeVisible()
})

test('a file that is dropped on a track plays there, on the empty area it becomes a track', async ({
  page,
}) => {
  await createProject(page, 'Trap', 'Dropped')
  await dropFiles(page, '[data-track="Kick"]', [KICK])
  await expect(page.locator('[data-track="Attic Kick 01"], [data-track="Kick"]').first()).toContainText(
    'Attic Kick 01',
  )
  const tracks = page.locator('[data-track]')
  const before = await tracks.count()
  await dropFiles(page, 'main', [BASS, LOOP])
  await expect(tracks).toHaveCount(before + 2)
  // A file that no browser can play says so and changes nothing.
  await dropFiles(page, 'main', [wav('broken.wav', Buffer.from('not audio at all'))])
  await expect(page.getByText('This browser cannot read broken.wav')).toBeVisible()
  await expect(tracks).toHaveCount(before + 2)
  await saved(page)
})

test('the sample editor cuts, turns round, loops and undoes', async ({ page }) => {
  await createProject(page, 'Trap', 'Cutting')
  await dropFiles(page, 'main', [BASS])
  await openRoll(page)
  await page.getByRole('button', { name: 'Edit sample' }).click()
  const editor = page.getByRole('dialog', { name: 'Edit Attic 808 F#1' })
  await expect(editor.getByText('1.000 s of 1.000 s')).toBeVisible()

  const start = editor.getByRole('slider', { name: 'Start', exact: true })
  await drag(page, start, 200, 0)
  const cut = Number(await start.getAttribute('aria-valuenow'))
  expect(cut).toBeGreaterThan(0.15)
  expect(cut).toBeLessThan(0.35)
  await expect(editor.getByText(/^0\.7\d+ s of 1\.000 s$/)).toBeVisible()

  await editor.getByRole('button', { name: 'Loop', exact: true }).click()
  await expect(editor.getByRole('slider', { name: 'Loop start' })).toBeVisible()
  await isOn(editor.getByRole('button', { name: 'Hold', exact: true }), true)
  // Turned round, what was cut off at the start is now missing at the end.
  await editor.getByRole('button', { name: 'Reverse', exact: true }).click()
  const end = editor.getByRole('slider', { name: 'End', exact: true })
  expect(Number(await end.getAttribute('aria-valuenow'))).toBeCloseTo(1 - cut, 2)
  await editor.getByRole('button', { name: 'Normalise' }).click()
  await expect(editor.getByRole('slider', { name: 'Gain' })).not.toHaveAttribute('aria-valuenow', '0')
  await editor.getByRole('button', { name: 'Listen' }).click()
  await expect(editor.getByRole('button', { name: 'Stop' })).toBeVisible()
  await editor.getByRole('button', { name: 'Stop' }).click()
  await editor.getByRole('button', { name: 'Reset' }).click()
  await expect(editor.getByText('1.000 s of 1.000 s')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+z')
  await page.getByRole('button', { name: 'Edit sample' }).click()
  await expect(editor.getByText(/^0\.7\d+ s of 1\.000 s$/)).toBeVisible()
})

test('details change how a sample plays, and a sample in use cannot be deleted', async ({ page }) => {
  await createProject(page, 'Trap', 'Details')
  await dropFiles(page, 'main', [BASS])
  await addSamples(page, [KICK])
  await openCategory(page, '808')
  await openCategory(page, 'Kicks')
  await own(page).getByText('Attic 808 F#1').hover()
  await page.getByRole('button', { name: 'Details of Attic 808 F#1' }).click()
  const dialog = page.getByRole('dialog', { name: 'Sample details' })
  await dialog.getByRole('textbox', { name: 'Sample name' }).fill('Cellar Boom')
  await dialog.getByRole('combobox', { name: 'Root note' }).selectOption({ label: 'C2' })
  await dialog.getByRole('button', { name: 'Detect' }).click()
  await expect(dialog.getByRole('combobox', { name: 'Root note' })).toHaveValue('30')
  await dialog.getByRole('textbox', { name: 'Tags' }).fill('Round, low')
  await dialog.getByRole('button', { name: 'Delete sample' }).click()
  await expect(page.getByText('Cellar Boom is used in Details')).toBeVisible()
  await dialog.getByRole('button', { name: 'Done' }).click()
  await expect(own(page).getByText('Cellar Boom')).toBeVisible()

  await own(page).getByText('Attic Kick 01').hover()
  await page.getByRole('button', { name: 'Details of Attic Kick 01' }).click()
  await dialog.getByRole('button', { name: 'Delete sample' }).click()
  await expect(dialog).toBeHidden()
  await expect(own(page).getByText('Attic Kick 01')).toBeHidden()
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect(own(page).getByText('Attic Kick 01')).toBeVisible()

  await page.reload()
  await page.getByPlaceholder('Search sounds').fill('round low')
  await expect(page.getByText('Cellar Boom').first()).toBeVisible()
})

test('a project file brings its samples to another browser', async ({ page, browser }) => {
  await createProject(page, 'Trap', 'On tour')
  await dropFiles(page, 'main', [BASS])
  await expect(page.locator('[data-track="Attic 808 F#1"]')).toBeVisible()
  await addSamples(page, [KICK])
  await expect(page.getByText('Attic Kick 01 is in your samples under Kicks')).toBeVisible()
  await page.getByRole('button', { name: 'File', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Save to a file' }).click()
  const file = await readFile(await (await download).path())

  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('/')
  await other.getByLabel('Open a project file').setInputFiles({
    name: 'On tour.beatforge',
    mimeType: 'application/json',
    buffer: file,
  })
  await select(other, 'Attic 808 F#1')
  await expect(other.locator('[data-track="Attic 808 F#1"]')).not.toContainText('Missing sound')
  // Only what the project uses came along.
  await openCategory(other, '808')
  await expect(own(other).getByRole('button', { name: /^Kicks/ })).toBeHidden()
  await openRoll(other)
  await other.getByRole('button', { name: 'Edit sample' }).click()
  await expect(other.getByText('1.000 s of 1.000 s')).toBeVisible()
  await context.close()
})

test('the 808 has its own panel, and its knobs can be undone', async ({ page }) => {
  await createProject(page, 'Trap', 'Boom')
  await select(page, '808')
  await page.getByPlaceholder('Search sounds').fill('hammer')
  await page.getByText('Hammer', { exact: true }).first().dblclick()
  await openRoll(page)
  const drive = page.getByRole('slider', { name: 'Drive' })
  await expect(drive).toHaveAttribute('aria-valuetext', '62 %')
  await drive.press('ArrowUp')
  await expect(drive).not.toHaveAttribute('aria-valuetext', '62 %')
  await page.keyboard.press('Control+z')
  await expect(drive).toHaveAttribute('aria-valuetext', '62 %')
  for (const name of ['Pitch', 'Glide', 'Attack', 'Decay', 'Sustain', 'Release']) {
    await expect(page.getByRole('slider', { name, exact: true })).toBeVisible()
  }
})
