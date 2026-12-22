import { expect, test, type Page } from '@playwright/test'
import { createProject, isOn, pad, saved, select } from './helpers'

/** Fill, Variation, Humanize and Bassline: seen, heard, compared, kept and taken back. */

const openTool = async (page: Page, name: string) => {
  await page.getByRole('button', { name: 'Tools', exact: true }).click()
  await page.getByRole('menuitem', { name }).click()
  return page.getByRole('region', { name, exact: true })
}

/** The notes that are open, by the name of their track. */
const notes = (page: Page) =>
  page.evaluate(async () => {
    const load = (path: string) => import(/* @vite-ignore */ path)
    const { useProject }: typeof import('../../src/state/projectStore') = await load('/src/state/projectStore.ts')
    const { project, patternId, past, trackId } = useProject.getState()
    const pattern = project!.patterns.find((p) => p.id === patternId)!
    return {
      lanes: Object.fromEntries(project!.tracks.map((t) => [t.name, pattern.lanes[t.id] ?? []])),
      patterns: project!.patterns.map((p) => p.name),
      steps: past.length,
      track: project!.tracks.find((t) => t.id === trackId)?.name,
    }
  })

test('a fill is seen at once, compared, and leaves no trace when it is discarded', async ({ page }) => {
  await createProject(page, 'Trap', 'Fill it')
  const before = await notes(page)
  const bar = await openTool(page, 'Fill')
  await bar.getByRole('button', { name: '4 beats' }).click()
  const filled = await notes(page)
  expect(filled.lanes).not.toEqual(before.lanes)
  // However often it is thrown, it is one step in the history.
  const seen = new Set<string>()
  for (let i = 0; i < 4; i++) {
    seen.add((await bar.getByRole('status').textContent())!)
    await bar.getByRole('button', { name: 'Another one' }).click()
  }
  expect(seen.size).toBe(4)
  expect((await notes(page)).steps).toBe(1)

  const now = (await notes(page)).lanes
  await bar.getByRole('button', { name: 'Before' }).click()
  await expect(bar.getByRole('button', { name: 'Before' })).toHaveAttribute('aria-pressed', 'true')
  expect((await notes(page)).lanes).toEqual(before.lanes)
  await bar.getByRole('button', { name: 'Before' }).click()
  expect((await notes(page)).lanes).toEqual(now)

  await bar.getByRole('button', { name: 'Discard' }).click()
  await expect(bar).toHaveCount(0)
  expect(await notes(page)).toEqual(before)
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled()
})

test('what is kept is one step back, and two tools are two', async ({ page }) => {
  await createProject(page, 'Trap', 'Keep it')
  const before = await notes(page)
  let bar = await openTool(page, 'Fill')
  await bar.getByRole('button', { name: 'Keep' }).click()
  const filled = await notes(page)
  bar = await openTool(page, 'Humanize')
  await bar.getByRole('button', { name: 'All tracks' }).click()
  await bar.getByRole('button', { name: 'Keep' }).click()
  const uneven = await notes(page)
  expect(uneven.lanes).not.toEqual(filled.lanes)
  await saved(page)
  await page.reload()
  await expect(page.getByRole('region', { name: 'Transport' })).toBeVisible()
  expect((await notes(page)).lanes).toEqual(uneven.lanes)

  // The history does not survive a reload, so once more for the way back.
  bar = await openTool(page, 'Variation')
  await bar.getByRole('button', { name: 'Keep' }).click()
  await openTool(page, 'Fill').then((b) => b.getByRole('button', { name: 'Keep' }).click())
  await page.keyboard.press('Control+z')
  await page.keyboard.press('Control+z')
  expect((await notes(page)).lanes).toEqual(uneven.lanes)
  expect(uneven.lanes).not.toEqual(before.lanes)
})

test('a variation becomes a pattern of its own', async ({ page }) => {
  await createProject(page, 'House', 'Twice')
  const before = await notes(page)
  const bar = await openTool(page, 'Variation')
  await bar.getByRole('button', { name: 'All tracks' }).click()
  await bar.getByRole('button', { name: 'New pattern' }).click()
  await expect(page.getByRole('tab')).toHaveCount(2)
  const after = await notes(page)
  expect(after.lanes).not.toEqual(before.lanes)
  await page.getByRole('tab').first().click()
  expect((await notes(page)).lanes).toEqual(before.lanes)
  await page.keyboard.press('Control+z')
  await expect(page.getByRole('tab')).toHaveCount(1)
})

test('a variation stays on its track', async ({ page }) => {
  await createProject(page, 'Trap', 'Only the hat')
  await select(page, 'Closed Hi-Hat')
  const before = await notes(page)
  const bar = await openTool(page, 'Variation')
  await bar.getByRole('button', { name: 'Closed Hi-Hat' }).click()
  await bar.getByRole('button', { name: 'A lot' }).click()
  const after = await notes(page)
  const changed = Object.keys(before.lanes).filter(
    (name) => JSON.stringify(after.lanes[name]) !== JSON.stringify(before.lanes[name]),
  )
  expect(changed).toEqual(['Closed Hi-Hat'])
})

test('a bassline appears on its track in the piano roll', async ({ page }) => {
  await createProject(page, 'House', 'Low end')
  await select(page, 'Chord')
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Piano roll' }).click()
  const before = await notes(page)
  const bar = await openTool(page, 'Bassline')
  await bar.getByRole('button', { name: 'Eighths' }).click()
  const after = await notes(page)
  expect(after.track).toBe('Bass')
  expect(after.lanes['Bass']!.length).toBeGreaterThan(7)
  await bar.getByRole('button', { name: 'Long notes' }).click()
  await expect(bar.getByRole('button', { name: 'Another one' })).toBeDisabled()
  await bar.getByRole('button', { name: 'Discard' }).click()
  expect((await notes(page)).lanes).toEqual(before.lanes)
  expect((await notes(page)).track).toBe(before.track)
})

test('a tool that finds nothing to do says so and changes nothing', async ({ page }) => {
  await createProject(page, 'Empty', 'Nothing yet')
  const bar = await openTool(page, 'Bassline')
  await expect(bar.getByRole('status')).toHaveText(/There is no kick to follow/)
  for (const name of ['Keep', 'New pattern', 'Before']) await expect(bar.getByRole('button', { name })).toBeDisabled()
  await bar.getByRole('button', { name: 'Close' }).click()
  await expect(bar).toHaveCount(0)
  expect((await notes(page)).steps).toBe(0)
})

test('going on by hand keeps the result, and both are steps of their own', async ({ page }) => {
  await createProject(page, 'Trap', 'By hand')
  const before = await notes(page)
  const bar = await openTool(page, 'Fill')
  const filled = await notes(page)
  await isOn(pad(page, 'Kick', 2), false)
  await pad(page, 'Kick', 2).click()
  await expect(bar).toHaveCount(0)
  await isOn(pad(page, 'Kick', 2), true)
  await page.keyboard.press('Control+z')
  expect((await notes(page)).lanes).toEqual(filled.lanes)
  await page.keyboard.press('Control+z')
  expect((await notes(page)).lanes).toEqual(before.lanes)
})

test('the proposal is heard while the beat goes on', async ({ page }) => {
  await createProject(page, 'Empty', 'Listen')
  // Which tracks play within a bit more than one bar.
  const heard = () =>
    page.evaluate(async () => {
      const load = (path: string) => import(/* @vite-ignore */ path)
      const { engine }: typeof import('../../src/app/services') = await load('/src/app/services.ts')
      const { useProject }: typeof import('../../src/state/projectStore') = await load('/src/state/projectStore.ts')
      const tracks = new Set<string>()
      const stop = engine.onFrame(({ hits }) => hits.forEach((hit) => tracks.add(hit.trackId)))
      await new Promise((resolve) => setTimeout(resolve, 2400))
      stop()
      return useProject.getState().project!.tracks.filter((t) => tracks.has(t.id)).map((t) => t.name)
    })
  await pad(page, '808', 1).click()
  await page.keyboard.press('Space')
  expect(await heard()).toEqual(['808'])
  const bar = await openTool(page, 'Fill')
  await bar.getByRole('button', { name: '4 beats' }).click()
  expect((await heard()).length).toBeGreaterThan(1)
  await bar.getByRole('button', { name: 'Before' }).click()
  await page.waitForTimeout(300)
  expect(await heard()).toEqual(['808'])
})
