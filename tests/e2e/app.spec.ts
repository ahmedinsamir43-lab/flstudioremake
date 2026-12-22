import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'
import { createProject, drag, forceOf, isOn, pad, saved, select, setLane } from './helpers'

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

  await conga.dragTo(page.getByText('Drag a sound or an audio file here to add a track'))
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

test('Alt turns a hit into a roll', async ({ page }) => {
  await createProject(page, 'Empty', 'Rolls')
  const hat = pad(page, 'Closed Hi-Hat', 3)
  const rolls = [/roll of 2$/, /roll of 3$/, /roll of 4$/, /force 100$/]
  for (const [i, name] of rolls.entries()) {
    await hat.click({ modifiers: ['Alt'] })
    await expect(hat).toHaveAccessibleName(name)
    await expect(hat.locator('[data-note]')).toHaveCount([2, 3, 4, 1][i]!)
  }
  await hat.focus()
  await page.keyboard.press('Alt+Enter')
  await expect(hat).toHaveAccessibleName(/roll of 2$/)
  await page.keyboard.press('Control+z')
  await expect(hat).toHaveAccessibleName(/force 100$/)
})

test('roll, chance and timing are pulled in the lane and survive a reload', async ({ page }) => {
  await createProject(page, 'Empty', 'Lanes')
  await pad(page, 'Snare', 5).click()
  const lane = (name: string) => page.getByRole('button', { name, exact: true })
  await lane('Roll').click()
  await setLane(page, 5, 0.7)
  await expect(pad(page, 'Snare', 5)).toHaveAccessibleName(/roll of 3$/)
  await lane('Chance').click()
  await setLane(page, 5, 0.4)
  await expect(pad(page, 'Snare', 5)).toHaveAccessibleName(/40 % chance$/)
  await lane('Timing').click()
  await setLane(page, 5, 0.25)
  // Half of the way down is 0.2 steps late, and a step is 125 ms at 120 BPM.
  await expect(page.locator('[data-lane="timing"] [data-step="4"]')).toHaveText('+25')
  await expect(page.getByRole('button', { name: 'Quantize' })).toBeVisible()
  await saved(page)

  await page.reload()
  await expect(pad(page, 'Snare', 5)).toHaveAccessibleName(/force 100, roll of 3, 40 % chance$/)
  await select(page, 'Snare')
  await lane('Timing').click()
  await expect(page.locator('[data-lane="timing"] [data-step="4"]')).toHaveText('+25')
  await page.keyboard.press('q')
  await expect(page.locator('[data-lane="timing"] [data-step="4"]')).toHaveText('0')
  await expect(page.getByRole('button', { name: 'Quantize' })).toHaveCount(0)
})

test('one track can count in triplets while the others stay straight', async ({ page }) => {
  await createProject(page, 'Empty', 'Triplets')
  await pad(page, 'Closed Hi-Hat', 5).click()
  await page.getByRole('button', { name: '1/16T', exact: true }).click()
  const hats = page.locator('[data-track="Closed Hi-Hat"] [data-pads] [data-step]')
  await expect(hats).toHaveCount(24)
  await expect(page.locator('[data-track="Kick"] [data-pads] [data-step]')).toHaveCount(16)
  // The hit is still on the second beat, which is cell seven now.
  await isOn(pad(page, 'Closed Hi-Hat', 7), true)
  const left = async (track: string, step: number) => (await pad(page, track, step).boundingBox())!.x
  expect(await left('Closed Hi-Hat', 7)).toBeCloseTo(await left('Kick', 5), 0)

  // Up and down goes to the same time, not to the same number.
  await pad(page, 'Closed Hi-Hat', 13).focus()
  await page.keyboard.press('ArrowUp')
  await expect(pad(page, 'Clap', 9)).toBeFocused()
})

test('steps are copied to another track and another pattern', async ({ page }) => {
  await createProject(page, 'Empty', 'Clipboard')
  await pad(page, 'Closed Hi-Hat', 1).click()
  await pad(page, 'Closed Hi-Hat', 3).click({ modifiers: ['Alt'] })
  await page.keyboard.press('Control+c')
  await select(page, 'Percussion')
  await page.keyboard.press('Control+v')
  await isOn(pad(page, 'Percussion', 1), true)
  await expect(pad(page, 'Percussion', 3)).toHaveAccessibleName(/roll of 2$/)

  await page.getByRole('button', { name: 'New pattern' }).click()
  await isOn(pad(page, 'Percussion', 1), false)
  await page.keyboard.press('Control+v')
  await isOn(pad(page, 'Percussion', 1), true)
  await page.keyboard.press('Control+x')
  await isOn(pad(page, 'Percussion', 1), false)
})

test('tracks are sorted by dragging, duplicated and choked', async ({ page }) => {
  await createProject(page, 'Empty', 'Tracks')
  const order = () =>
    page.locator('[data-track]').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-track')))
  await pad(page, '808', 1).click()
  const name = page.locator('[data-track="808"]').getByText('808', { exact: true })
  await drag(page, name, 0, -5 * 40)
  expect(await order()).toEqual([
    'Kick',
    '808',
    'Snare',
    'Clap',
    'Closed Hi-Hat',
    'Open Hi-Hat',
    'Percussion',
    'Keys',
  ])
  // The whole drag is one step back.
  await page.keyboard.press('Control+z')
  expect((await order()).slice(-2)).toEqual(['808', 'Keys'])

  await page.locator('[data-track="808"]').hover()
  await page.getByRole('button', { name: 'More for 808' }).click()
  await page.getByRole('menuitem', { name: 'Duplicate track' }).click()
  expect((await order()).slice(-3)).toEqual(['808', '808 2', 'Keys'])
  await isOn(pad(page, '808 2', 1), true)

  await page.getByRole('combobox', { name: 'Choke group' }).selectOption('A')
  await saved(page)
  await page.reload()
  await select(page, '808 2')
  await expect(page.getByRole('combobox', { name: 'Choke group' })).toHaveValue('a')
})

test('a kit keeps sounds for other beats', async ({ page }) => {
  await createProject(page, 'House', 'First')
  await page.getByRole('button', { name: /^Kits/ }).click()
  await page.getByRole('button', { name: 'Save these tracks as a kit' }).click()
  await page.getByRole('textbox', { name: 'Name of the kit' }).fill('Warehouse')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'Warehouse kit', exact: true })).toBeVisible()

  // Same beat, other sounds.
  await createProject(page, 'Trap', 'Second')
  await expect(page.locator('[data-track="Kick"]')).toContainText('Anvil')
  await page.getByRole('button', { name: /^Kits/ }).click()
  await page.getByRole('button', { name: 'Warehouse kit', exact: true }).dblclick()
  await expect(page.locator('[data-track="Kick"]')).toContainText('Piston')
  await isOn(pad(page, 'Kick', 7), true)
  await page.keyboard.press('Control+z')
  await expect(page.locator('[data-track="Kick"]')).toContainText('Anvil')

  // And as the start of a new project.
  await createProject(page, 'Warehouse', 'Third')
  await expect(page.locator('[data-track="Kick"]')).toContainText('Piston')
  await isOn(pad(page, 'Kick', 1), false)

  await page.getByRole('button', { name: /^Kits/ }).click()
  await page.getByRole('button', { name: 'Warehouse kit', exact: true }).hover()
  await page.getByRole('button', { name: 'Delete the kit Warehouse' }).click()
  await expect(page.getByRole('button', { name: 'Warehouse kit', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect(page.getByRole('button', { name: 'Warehouse kit', exact: true })).toBeVisible()
})

test('a new project starts on the start page, in any key', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Empty \d+$/ }).click()
  await expect(page.getByRole('button', { name: 'Listen' })).toBeDisabled()
  const kick = page.locator('[data-preview="Kick"]')
  for (const step of [0, 4, 8]) await kick.locator(`[data-step="${step}"]`).click()
  await kick.locator('[data-step="4"]').click()
  await expect(kick.locator('[data-on]')).toHaveCount(2)
  await page.locator('[data-preview="808"] [data-step="0"]').click()
  await expect(page.getByRole('button', { name: 'Listen' })).toBeEnabled()
  await page.getByRole('combobox', { name: 'Key' }).selectOption({ label: 'D' })
  await page.getByRole('combobox', { name: 'Scale' }).selectOption({ label: 'major' })
  await expect(kick.locator('[data-on]')).toHaveCount(2)
  await page.getByRole('textbox', { name: 'Name' }).fill('From scratch')
  await page.getByRole('button', { name: 'Create project' }).click()

  await isOn(pad(page, 'Kick', 1), true)
  await isOn(pad(page, 'Kick', 5), false)
  await isOn(pad(page, 'Kick', 9), true)
  await expect(page.getByRole('button', { name: 'D major, 4/4' })).toBeVisible()
  await page.getByRole('button', { name: 'Piano roll', exact: true }).click()
  const track = page.getByRole('combobox', { name: 'Track' })
  await expect(track.locator('option:checked')).toHaveText('Keys')
  await track.selectOption({ label: '808' })
  await expect(page.locator('#roll-notes li')).toHaveText([/^D2, bar 1, beat 1/])

  await page.getByRole('button', { name: 'File', exact: true }).click()
  await page.getByRole('menuitem', { name: 'New project' }).click()
  await expect(page.getByRole('heading', { name: 'New project' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'From scratch', exact: true })).toBeVisible()
})
