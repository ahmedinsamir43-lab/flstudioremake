import { expect, test, type Page } from '@playwright/test'
import { createProject, isOn, pad, saved } from './helpers'

/** The way to an AI chat and back: copy the task, paste the answer, hear it, and say yes or no. */

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Ask an AI' })
const bar = (page: Page) => page.getByRole('region', { name: 'Suggestion' })
const open = (page: Page) => page.getByRole('button', { name: 'Ask an AI' }).click()
const clipboard = (page: Page) => page.evaluate(() => navigator.clipboard.readText())
const undo = (page: Page) => page.getByRole('button', { name: 'Undo' })

const answer = (summary: string, ...commands: [string, object][]) =>
  `Sure, here it is:\n\n\`\`\`json\n${JSON.stringify({
    summary,
    commands: commands.map(([command, args]) => ({ command, args })),
  })}\n\`\`\`\nHave fun!`

/** Copies something in the chat and comes back. */
async function bring(page: Page, text: string) {
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), text)
  await dialog(page).getByRole('button', { name: 'Paste the answer' }).click()
}

const BEAT = answer(
  'Four on the floor',
  ['setProject', { bpm: 132 }],
  ['setTrack', { track: 'Keys', sound: 'factory.piano.grand' }],
  ['writeNotes', { pattern: 'Pattern 1', track: 'Kick', notes: '9...' }],
  ['writeNotes', { pattern: 'Pattern 1', track: 'Keys', notes: [[0, 2, 57, 90], [2, 2, 60, 80]] }],
)

test('a wish becomes a text for the chat, and its answer becomes notes', async ({ page }) => {
  await createProject(page, 'Empty', 'Asked')
  await open(page)
  const copy = dialog(page).getByRole('button', { name: 'Copy the task' })
  await expect(copy).toBeDisabled()
  await dialog(page).getByLabel('Your wish').fill('Ein Beat für den Club')
  await copy.click()
  await expect(dialog(page).getByText('Copied. Paste it into your chat')).toBeVisible()
  const task = await clipboard(page)
  expect(task).toContain('Ein Beat für den Club')
  expect(task).toContain('Open pattern: Pattern 1, empty')

  // The clipboard still holds the task.
  await dialog(page).getByRole('button', { name: 'Paste the answer' }).click()
  await expect(dialog(page).getByRole('alert')).toHaveText(/This is still the task/)
  await bring(page, BEAT)
  await expect(dialog(page)).toBeHidden()
  await expect(bar(page)).toContainText('Four on the floor')
  for (const step of [1, 5, 9, 13]) await isOn(pad(page, 'Kick', step), true)
  await expect(page.getByRole('button', { name: 'Play Grand Piano', exact: true })).toBeVisible()
})

test('a suggestion is compared, discarded without a trace, or kept as one step', async ({ page }) => {
  await createProject(page, 'Empty', 'Compared')
  await open(page)
  await bring(page, BEAT)
  const before = bar(page).getByRole('button', { name: 'Before' })
  await before.click()
  await isOn(pad(page, 'Kick', 1), false)
  await before.click()
  await isOn(pad(page, 'Kick', 1), true)
  await bar(page).getByRole('button', { name: 'Discard' }).click()
  await isOn(pad(page, 'Kick', 1), false)
  await expect(undo(page)).toBeDisabled()
  await expect(bar(page)).toBeHidden()

  await open(page)
  await bring(page, BEAT)
  await bar(page).getByRole('button', { name: 'Keep' }).click()
  await expect(bar(page)).toBeHidden()
  await isOn(pad(page, 'Kick', 1), true)
  await undo(page).click()
  await isOn(pad(page, 'Kick', 1), false)
  await expect(undo(page)).toBeDisabled()
})

test('working on accepts it, and a second answer builds on the first', async ({ page }) => {
  await createProject(page, 'Empty', 'Twice')
  await open(page)
  await bring(page, BEAT)
  await pad(page, 'Snare', 5).click()
  await expect(bar(page)).toBeHidden()

  await open(page)
  await bring(page, answer('Hats', ['writeNotes', { pattern: 'Pattern 1', track: 'Closed Hi-Hat', notes: '5.' }]))
  await bar(page).getByRole('button', { name: 'Before' }).click()
  await isOn(pad(page, 'Closed Hi-Hat', 1), false)
  // Asking for more goes on with what was suggested.
  await open(page)
  await dialog(page).getByLabel('Your wish').fill('More')
  await dialog(page).getByRole('button', { name: 'Copy the task' }).click()
  expect(await clipboard(page)).toContain('"Closed Hi-Hat":"5.5. 5.5. 5.5. 5.5."')
  await bring(page, answer('Claps', ['writeNotes', { pattern: 'Pattern 1', track: 'Clap', notes: '....8...' }]))
  await bar(page).getByRole('button', { name: 'Discard' }).click()
  await isOn(pad(page, 'Clap', 5), false)
  await isOn(pad(page, 'Closed Hi-Hat', 1), true)
  await isOn(pad(page, 'Snare', 5), true)
})

test('a wrong answer changes nothing, and the chat is told what was wrong', async ({ page }) => {
  await createProject(page, 'Empty', 'Wrong')
  await open(page)
  await bring(page, answer('x', ['addTrack', { as: 'a', sound: 'factory.piano.dream' }]))
  const alert = dialog(page).getByRole('alert')
  await expect(alert).toContainText('There is no sound "factory.piano.dream"')
  await alert.getByRole('button', { name: 'Copy a reply' }).click()
  await expect(alert).toContainText('Copied. Paste it into the same chat')
  expect(await clipboard(page)).toContain('Command 1: There is no sound "factory.piano.dream"')
  await expect(undo(page)).toBeDisabled()
  await bring(page, BEAT)
  await expect(bar(page)).toBeVisible()
})

test('a new pattern is opened with the track that plays in it', async ({ page }) => {
  await createProject(page, 'Trap', 'New pattern')
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Mixer' }).click()
  await open(page)
  await bring(
    page,
    answer(
      'A part with less',
      ['addPattern', { as: 'break', name: 'Break', bars: 4 }],
      ['addTrack', { as: 'pad', sound: 'factory.synth.smoke', name: 'Haze' }],
      ['writeNotes', { pattern: 'break', track: 'pad', notes: [[0, 8, 57, 80], [8, 8, 53, 80]] }],
    ),
  )
  const views = page.getByRole('navigation', { name: 'Views' })
  await expect(views.getByRole('button', { name: 'Beat' })).toHaveAttribute('aria-current', 'page')
  const chosen = () =>
    page.evaluate(async () => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { useProject }: typeof import('../../src/state/projectStore') = await load('/src/state/projectStore.ts')
      const { project, patternId, trackId } = useProject.getState()
      return [
        project!.patterns.find((p) => p.id === patternId)?.name,
        project!.tracks.find((t) => t.id === trackId)?.name,
      ]
    })
  expect(await chosen()).toEqual(['Break', 'Haze'])
  await bar(page).getByRole('button', { name: 'Discard' }).click()
  expect(await chosen()).toEqual(['Pattern 1', 'Kick'])
})

test('an arrangement is shown as a song', async ({ page }) => {
  await createProject(page, 'Trap', 'Arranged')
  await open(page)
  await bring(
    page,
    answer(
      'Intro and verse',
      ['placePattern', { pattern: 'Pattern 1', bar: 1, bars: 4, row: 1 }],
      ['placePattern', { pattern: 'Pattern 1', bar: 5, bars: 8, row: 1 }],
      ['addSection', { name: 'Intro', bar: 1, bars: 4 }],
      ['addSection', { name: 'Verse', bar: 5, bars: 8 }],
    ),
  )
  await expect(
    page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Arrangement' }),
  ).toHaveAttribute('aria-current', 'page')
  await expect(page.getByText('Verse', { exact: true }).first()).toBeVisible()
  await expect(bar(page)).toContainText('Intro and verse')
})

test('the answer still fits after the page was closed in between', async ({ page }) => {
  await createProject(page, 'Empty', 'Reloaded')
  await saved(page)
  await page.reload()
  await open(page)
  // Without the right to read the clipboard, the field does the same.
  await page.evaluate((text) => navigator.clipboard.writeText(text), BEAT)
  await dialog(page).getByLabel('The answer of the chat').focus()
  await page.keyboard.press('Control+V')
  await expect(bar(page)).toContainText('Four on the floor')
})

test('a browser that keeps the clipboard to itself leads to the fields', async ({ page }) => {
  await page.addInitScript(() => {
    const refuse = () => Promise.reject(new Error('No'))
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: refuse, readText: refuse } })
  })
  await createProject(page, 'Empty', 'By hand')
  await open(page)
  await dialog(page).getByRole('button', { name: 'Trap beat' }).click()
  await dialog(page).getByRole('button', { name: 'Copy the task' }).click()
  await expect(dialog(page).getByLabel('Copy this text')).toHaveValue(/dark piano melody/)
  await dialog(page).getByRole('button', { name: 'Paste the answer' }).click()
  await expect(dialog(page).getByText('Paste it into the field')).toBeVisible()
  await expect(dialog(page).getByLabel('The answer of the chat')).toBeFocused()
  await dialog(page).getByLabel('The answer of the chat').fill(BEAT)
  await expect(bar(page)).toBeVisible()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true })

  test('everything is in reach', async ({ page }) => {
    await createProject(page, 'Empty', 'Small')
    for (const name of ['Ask an AI', 'Export']) {
      const box = (await page.getByRole('button', { name }).boundingBox())!
      expect(box.x + box.width, name).toBeLessThanOrEqual(390)
    }
    await open(page)
    await bring(page, answer('x', ['setProject', { bpm: 900 }]))
    await expect(dialog(page).getByRole('button', { name: 'Copy a reply' })).toBeInViewport()
    await bring(page, BEAT)
    await expect(bar(page).getByRole('button', { name: 'Keep' })).toBeInViewport()
    await isOn(pad(page, 'Kick', 1), true)
  })
})
