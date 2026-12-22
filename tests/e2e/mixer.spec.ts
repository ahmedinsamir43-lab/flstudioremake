import { expect, test, type Locator, type Page } from '@playwright/test'
import { createProject, drag, isOn, pad, saved } from './helpers'

const strip = (page: Page, name: string): Locator => page.getByRole('region', { name: new RegExp(`^${name}(,|$)`) })
const rack = (page: Page) => page.getByRole('complementary', { name: /^Effects of/ })
const openMixer = (page: Page) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Mixer' }).click()

async function addEffect(page: Page, channel: string, effect: string) {
  await strip(page, channel).getByRole('button', { name: `Add an effect to ${channel}` }).click()
  await page.getByRole('menuitem', { name: effect, exact: true }).click()
}

const valueOf = async (slider: Locator) => Number(await slider.getAttribute('aria-valuenow'))

test.beforeEach(async ({ page }) => {
  await createProject(page, 'Trap', 'Mix')
  await openMixer(page)
})

test('every track has a channel, and one fader is one undo step', async ({ page }) => {
  await expect(page.locator('[data-kind=insert]')).toHaveCount(8)
  const fader = strip(page, 'Kick').getByRole('slider', { name: 'Kick volume' })
  await drag(page, fader, 0, 60)
  const level = await valueOf(fader)
  expect(level).toBeLessThan(-3)
  await page.keyboard.press('Control+z')
  expect(await valueOf(fader)).toBe(0)
  await page.keyboard.press('Control+Shift+z')
  expect(await valueOf(fader)).toBe(level)
  await fader.dblclick()
  expect(await valueOf(fader)).toBe(0)
})

test('effects are added, switched, sorted, set and removed', async ({ page }) => {
  await addEffect(page, 'Snare', 'Equalizer')
  await addEffect(page, 'Snare', 'Reverb')
  const devices = rack(page).locator('[data-effect]')
  await expect(devices).toHaveCount(2)
  await expect(rack(page).getByRole('heading', { name: 'Snare' })).toBeVisible()

  await rack(page).getByLabel('Reverb preset').selectOption('Hall')
  await expect(rack(page).getByRole('slider', { name: 'Decay' })).toHaveAttribute('aria-valuenow', '3.2')
  await drag(page, rack(page).getByRole('slider', { name: 'Mix' }), 0, -40)
  await expect(rack(page).getByLabel('Reverb preset')).toHaveValue('')

  await rack(page).getByRole('button', { name: 'More for Reverb' }).click()
  await page.getByRole('menuitem', { name: 'Move up' }).click()
  await expect(devices.first()).toHaveAttribute('data-effect', 'reverb')

  const lamp = strip(page, 'Snare').getByRole('button', { name: 'Reverb on Snare' })
  await lamp.click()
  await isOn(lamp, false)
  await isOn(rack(page).getByRole('button', { name: 'Reverb on' }), false)

  await rack(page).getByRole('button', { name: 'More for Reverb' }).click()
  await page.getByRole('menuitem', { name: 'Remove' }).click()
  await expect(devices).toHaveCount(1)
  await page.keyboard.press('Control+z')
  await expect(devices).toHaveCount(2)
})

test('effects are sorted by dragging', async ({ page }) => {
  for (const effect of ['Filter', 'Chorus', 'Limiter']) await addEffect(page, 'Snare', effect)
  const devices = rack(page).locator('[data-effect]')
  const names = () => devices.evaluateAll((all) => all.map((e) => (e as HTMLElement).dataset.effect))
  const head = rack(page).getByRole('button', { name: 'Limiter', exact: true })
  await head.click()
  await drag(page, head, 0, -78)
  expect(await names()).toEqual(['limiter', 'filter', 'chorus'])
  await expect(head).toHaveAttribute('aria-expanded', 'false')
  await page.keyboard.press('Control+z')
  expect(await names()).toEqual(['filter', 'chorus', 'limiter'])
})

test('the equalizer is shaped with its handles', async ({ page }) => {
  await addEffect(page, 'Kick', 'Equalizer')
  await drag(page, rack(page).locator('[data-band="Low mid"]'), 40, -30)
  await expect(rack(page).getByRole('button', { name: 'Low mid' })).toHaveAttribute('aria-pressed', 'true')
  expect(await valueOf(rack(page).getByRole('slider', { name: 'Gain' }))).toBeGreaterThan(5)
  expect(await valueOf(rack(page).getByRole('slider', { name: 'Frequency' }))).toBeGreaterThan(600)
  // A cut switches itself on when it is moved.
  await drag(page, rack(page).locator('[data-band="Low cut"]'), 30, 0)
  await expect(rack(page).getByRole('button', { name: 'On', exact: true })).toHaveAttribute('aria-pressed', 'true')
  // The wheel makes the band narrower.
  const box = (await rack(page).locator('[data-band="Low mid"]').boundingBox())!
  await page.mouse.move(box.x + 8, box.y + 8)
  await page.mouse.wheel(0, -300)
  await expect.poll(() => valueOf(rack(page).getByRole('slider', { name: 'Q', exact: true }))).toBeGreaterThan(1.2)
})

test('groups, returns and sends change where a channel goes', async ({ page }) => {
  await strip(page, 'Kick').getByLabel('Output of Kick').selectOption('New group')
  await expect(strip(page, 'Group')).toBeVisible()
  await strip(page, 'Snare').getByLabel('Output of Snare').selectOption('Group')
  // The group stands before its members.
  const order = await page.locator('[data-channel]').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')))
  expect(order.slice(0, 3)).toEqual(['Group, group', 'Kick, insert', 'Snare, insert'])

  await strip(page, 'Kick').getByRole('button', { name: 'Reverb', exact: true }).click()
  expect(await valueOf(strip(page, 'Kick').getByRole('slider', { name: 'Kick to Reverb' }))).toBe(-12)

  await page.getByRole('button', { name: 'Return', exact: true }).click()
  await expect(strip(page, 'Kick').getByRole('slider', { name: 'Kick to Return' })).toBeVisible()

  await strip(page, 'Group').getByRole('button', { name: 'Solo Group' }).click()
  // The hats are silent now, the kick is not.
  await expect(strip(page, 'Snare').locator('[aria-label="Mute Snare"] .lamp')).toHaveAttribute('data-lit', '')
  await expect(strip(page, 'Closed Hi-Hat').locator('[aria-label="Mute Closed Hi-Hat"] .lamp')).not.toHaveAttribute('data-lit')

  await strip(page, 'Group').hover()
  await strip(page, 'Group').getByRole('button', { name: 'More for Group' }).click()
  await page.getByRole('menuitem', { name: 'Remove group' }).click()
  await expect(strip(page, 'Kick').getByLabel('Output of Kick')).toHaveValue('master')
})

test('a kick ducks another channel, and the mix is there after a reload', async ({ page }) => {
  await addEffect(page, 'Snare', 'Compressor')
  await rack(page).getByLabel('Compressor preset').selectOption('Duck under the kick')
  await rack(page).getByLabel('Acts on').selectOption('Kick')
  await strip(page, 'Snare').getByRole('slider', { name: 'Snare pan' }).press('ArrowLeft')
  await saved(page)
  await page.reload()
  await openMixer(page)
  await strip(page, 'Snare').getByRole('button', { name: 'Open Compressor of Snare' }).click()
  await expect(rack(page).getByLabel('Acts on').locator('option:checked')).toHaveText('Kick')
  await expect(rack(page).getByLabel('Compressor preset')).toHaveValue('Duck under the kick')
  expect(await valueOf(strip(page, 'Snare').getByRole('slider', { name: 'Snare pan' }))).toBe(-0.01)
})

test('tracks share a channel when the instrument says so', async ({ page }) => {
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Beat' }).click()
  await page.getByRole('button', { name: 'Play Snare', exact: true }).click()
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Piano roll' }).click()
  await page.getByRole('region', { name: 'Mixer' }).getByLabel('Mixer channel').selectOption('Together with Kick')
  await page.getByRole('region', { name: 'Mixer' }).getByRole('button', { name: 'Open' }).click()
  await expect(strip(page, 'Kick \\+1')).toBeVisible()
  await expect(rack(page).getByText('Kick, Snare')).toBeVisible()
})

test('arrow keys choose channels and turn them up and down', async ({ page }) => {
  await strip(page, 'Kick').getByText('Kick').click()
  await page.keyboard.press('ArrowRight')
  await expect(rack(page).getByRole('heading')).toHaveText('Snare')
  for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown')
  expect(await valueOf(strip(page, 'Snare').getByRole('slider', { name: 'Snare volume' }))).toBe(-2)
  await page.keyboard.press('Control+z')
  expect(await valueOf(strip(page, 'Snare').getByRole('slider', { name: 'Snare volume' }))).toBe(0)
})

test('meters move while it plays, and effects change without an error', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Beat' }).click()
  for (const step of [1, 3, 5, 7, 9, 11, 13, 15]) {
    if ((await pad(page, 'Kick', step).getAttribute('aria-pressed')) !== 'true') await pad(page, 'Kick', step).click()
  }
  await openMixer(page)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  const readout = strip(page, 'Kick').locator('[data-hint^="Volume of Kick, and"] span').last()
  await expect.poll(async () => Number(await readout.textContent())).toBeGreaterThan(-20)
  // Everything at once, while it sounds.
  for (const effect of ['Equalizer', 'Compressor', 'Reverb', 'Delay', 'Distortion', 'Filter', 'Chorus', 'Stereo width', 'Limiter']) {
    await addEffect(page, 'Kick', effect)
  }
  await rack(page).getByLabel('Limiter preset').selectOption('Smashed')
  await expect
    .poll(async () => Number((await rack(page).locator('[data-effect=limiter] text.text-sm').textContent())?.replace(' dB', '')))
    .toBeLessThan(-1)
  for (const effect of ['Reverb', 'Delay', 'Distortion']) {
    const lamp = strip(page, 'Kick').getByRole('button', { name: `${effect} on Kick` })
    await lamp.click()
    await lamp.click()
    await lamp.click()
  }
  for (let i = 0; i < 12; i++) await page.keyboard.press('Control+z')
  await expect.poll(async () => Number(await readout.textContent())).toBeGreaterThan(-20)
  expect(errors).toEqual([])
})
