import { expect, type Locator, type Page } from '@playwright/test'

/** Creates a project from a template on the start screen and opens it. */
export async function createProject(page: Page, template: string, name: string) {
  await page.goto('/')
  await page.getByRole('button', { name: new RegExp(`^${template} \\d+$`) }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('contentinfo', { name: 'Transport' })).toBeVisible()
}

export const pad = (page: Page, track: string, step: number): Locator =>
  page.getByRole('button', { name: new RegExp(`^${track}, step ${step}(, force \\d+)?$`) })

export const isOn = (locator: Locator, on: boolean) =>
  expect(locator).toHaveAttribute('aria-pressed', String(on))

export async function forceOf(locator: Locator): Promise<number> {
  const label = await locator.getAttribute('aria-label')
  return Number(/force (\d+)/.exec(label ?? '')?.[1] ?? 0)
}

export const saved = (page: Page) =>
  expect(page.locator('[data-save-status]')).toHaveAttribute('data-save-status', 'saved')

/** Presses, moves in small steps and releases, like a hand would. */
export async function drag(page: Page, from: Locator, dx: number, dy: number) {
  const box = (await from.boundingBox())!
  const x = box.x + box.width / 2
  const y = box.y + box.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 12 })
  await page.mouse.up()
}
