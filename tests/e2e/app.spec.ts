import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { createProject, drag, forceOf, isOn, pad, saved } from './helpers'

test.beforeEach(({ page }) => {
  page.on('pageerror', (error) => {
    throw error
  })
})

test('a project survives a reload', async ({ page }) => {
  await createProject(page, 'Empty', 'Reload me')
  await pad(page, 'Kick', 1).click()
  await pad(page, 'Snare', 5).click()
  await isOn(pad(page, 'Kick', 1), true)
  await page.getByRole('textbox', { name: 'Tempo' }).click()
  await page.keyboard.type('133')
  await page.keyboard.press('Enter')
  await saved(page)

  await page.reload()
  await isOn(pad(page, 'Kick', 1), true)
  await isOn(pad(page, 'Snare', 5), true)
  await isOn(pad(page, 'Snare', 6), false)
  await expect(page.getByRole('textbox', { name: 'Tempo' })).toHaveValue('133')

  await page.getByRole('button', { name: 'All projects' }).click()
  await page.getByRole('button', { name: 'Reload me', exact: true }).click()
  await isOn(pad(page, 'Kick', 1), true)
})

test('one press places, shapes, paints and erases steps', async ({ page }) => {
  await createProject(page, 'Empty', 'Gestures')
  const kick = pad(page, 'Kick', 1)

  await kick.click()
  await isOn(kick, true)
  expect(await forceOf(kick)).toBe(100)

  await drag(page, kick, 0, 60)
  expect(await forceOf(kick)).toBe(40)

  await kick.click()
  await isOn(kick, false)

  // Paint over four pads, then take the whole stroke back with one undo.
  const width = (await pad(page, 'Clap', 4).boundingBox())!.x - (await pad(page, 'Clap', 1).boundingBox())!.x
  await drag(page, pad(page, 'Clap', 1), width, 0)
  for (const step of [1, 2, 3, 4]) await isOn(pad(page, 'Clap', step), true)
  await isOn(pad(page, 'Clap', 5), false)
  await page.keyboard.press('Control+z')
  for (const step of [1, 2, 3, 4]) await isOn(pad(page, 'Clap', step), false)
  await page.keyboard.press('Control+Shift+z')
  await isOn(pad(page, 'Clap', 3), true)

  await pad(page, 'Clap', 3).click({ button: 'right' })
  await isOn(pad(page, 'Clap', 3), false)

  await pad(page, 'Snare', 5).click({ modifiers: ['Shift'] })
  expect(await forceOf(pad(page, 'Snare', 5))).toBe(127)
})

test('steps can be edited with the keyboard alone', async ({ page }) => {
  await createProject(page, 'Empty', 'Keys')
  await pad(page, 'Kick', 1).focus()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await isOn(pad(page, 'Snare', 3), true)
  await page.keyboard.press('+')
  expect(await forceOf(pad(page, 'Snare', 3))).toBe(105)
  await page.keyboard.press('Delete')
  await isOn(pad(page, 'Snare', 3), false)
})

test('patterns are independent and can grow', async ({ page }) => {
  await createProject(page, 'Empty', 'Patterns')
  await pad(page, 'Kick', 1).click()
  await page.getByRole('button', { name: '32', exact: true }).click()
  await isOn(pad(page, 'Kick', 17), true)

  await page.getByRole('button', { name: 'Duplicate pattern' }).click()
  await expect(page.getByRole('tab', { selected: true })).toContainText('Pattern 2')
  await pad(page, 'Kick', 1).click()
  await isOn(pad(page, 'Kick', 1), false)
  await page.getByRole('tab', { name: 'Pattern 1' }).click()
  await isOn(pad(page, 'Kick', 1), true)

  await page.getByRole('button', { name: '64', exact: true }).click()
  await expect(pad(page, 'Kick', 64)).toBeAttached()
  await page.getByRole('button', { name: 'More for this pattern' }).click()
  await page.getByRole('menuitem', { name: 'Delete pattern' }).click()
  await expect(page.getByRole('tab')).toHaveCount(1)
})

test('sounds move from the library to tracks', async ({ page }) => {
  await createProject(page, 'Empty', 'Sounds')
  const kickRow = page.locator('[data-track="Kick"]')
  await expect(kickRow).toContainText('Anvil')
  await page.getByRole('button', { name: /^Piston/ }).dblclick()
  await expect(kickRow).toContainText('Piston')

  await page.getByRole('textbox', { name: 'Search sounds' }).fill('conga low')
  const conga = page.getByRole('listitem').filter({ hasText: 'Low Skin' })
  await conga.dragTo(page.locator('[data-track="Percussion"]'))
  await expect(page.locator('[data-track="Percussion"]')).toContainText('Low Skin')

  await conga.dragTo(page.getByText('Drag a sound here to add a track'))
  await expect(page.locator('[data-track="Low Skin"]')).toBeVisible()
})

test('the pitch lane keeps an 808 in key', async ({ page }) => {
  await createProject(page, 'Trap', 'Pitch')
  await page.getByRole('button', { name: 'Play 808' }).click()
  await page.getByRole('button', { name: 'Pitch', exact: true }).click()
  const lane = page.locator('[data-lane="pitch"]')
  await expect(lane.locator('[data-step="0"]')).toHaveText('A1')
  const box = (await lane.locator('[data-step="0"]').boundingBox())!
  await page.mouse.click(box.x + box.width / 2, box.y + 1)
  await expect(lane.locator('[data-step="0"]')).toHaveText('A2')
  // One semitone below the top is the leading note G sharp. Two is not in key.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height * (2 / 24))
  await expect(lane.locator('[data-step="0"]')).toHaveText('G♯2')
})

test('a project file can be saved and opened again', async ({ page }) => {
  await createProject(page, 'House', 'To disk')
  await page.getByRole('button', { name: 'File', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('menuitem', { name: 'Save to a file' }).click()
  const file = await download
  expect(file.suggestedFilename()).toBe('To disk.beatforge')
  const path = await file.path()
  expect(JSON.parse(await readFile(path, 'utf8')).project.name).toBe('To disk')

  await page.goto('/')
  await page.getByLabel('Open a project file').setInputFiles(path)
  await expect(page.locator('[data-track="Kick"]')).toBeVisible()
  await isOn(pad(page, 'Kick', 5), true)

  await page.goto('/')
  await page.getByLabel('Open a project file').setInputFiles({
    name: 'x.beatforge',
    mimeType: 'application/json',
    buffer: Buffer.from('{"hello": 1}'),
  })
  await expect(page.getByRole('alert')).toContainText('not a BEATFORGE project')
})

test('deleting a project can be undone', async ({ page }) => {
  await createProject(page, 'Techno', 'Keep me')
  await page.getByRole('button', { name: 'All projects' }).click()
  await page.getByRole('button', { name: 'More for Keep me' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await expect(page.getByRole('button', { name: 'Keep me', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByRole('button', { name: 'Keep me', exact: true })).toBeVisible()
})

test('an unknown project leads back to the start', async ({ page }) => {
  await page.goto('/#/project/doesnotexist')
  await expect(page.getByRole('alert')).toContainText('not in this browser')
  await expect(page.getByRole('button', { name: 'Create project' })).toBeVisible()
})
