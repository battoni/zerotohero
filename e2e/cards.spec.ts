// Trail cards share one height and clamp long titles to two lines (explore + My trails).
import { expect, test, type Locator, type Page } from '@playwright/test'
import { enterDemo, go } from './helpers'

const LONG = 'Mastering distributed systems consensus replication and fault tolerance Supercalifragilisticexpialidocious'.slice(0, 80)

async function createLongTrail(page: Page) {
  await go(page, '/tracks/new')
  await page.getByTestId('editor-start-paste').click()
  await page.getByTestId('editor-paste').fill(`# ${LONG}\nvisibility: public\n## Basics\n- one\n- two`)
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('track-title')).toBeVisible()
}

type Box = { top: number, bottom: number, height: number, lineHeight: number }

async function boxes(loc: Locator): Promise<Box[]> {
  return loc.evaluateAll(els => els.map((el) => {
    const r = el.getBoundingClientRect()
    return { top: r.top + window.scrollY, bottom: r.bottom + window.scrollY, height: r.height, lineHeight: parseFloat(getComputedStyle(el).lineHeight) }
  }))
}

async function assertRow(page: Page, cards: Locator, titles: Locator, covers: Locator, buttons: Locator) {
  await expect(cards.first()).toBeVisible()
  const c = await boxes(cards)
  const rowTop = Math.min(...c.map(b => b.top))
  const row = c.map((b, i) => ({ ...b, i })).filter(b => Math.abs(b.top - rowTop) <= 1)
  expect(row.length).toBeGreaterThan(0)
  for (const b of row) {
    expect(Math.abs(b.top - row[0]!.top)).toBeLessThanOrEqual(1)
    expect(Math.abs(b.bottom - row[0]!.bottom)).toBeLessThanOrEqual(1)
  }
  for (const t of await boxes(titles)) expect(t.height).toBeLessThanOrEqual(t.lineHeight * 2 + 1)
  const cv = await boxes(covers)
  for (const b of cv) expect(Math.abs(b.height - cv[0]!.height)).toBeLessThanOrEqual(1)
  const btn = (await boxes(buttons)).filter(b => b.top >= rowTop && b.top <= row[0]!.bottom)
  for (const b of btn) expect(Math.abs(b.top - btn[0]!.top)).toBeLessThanOrEqual(1)
  return { rowSize: row.length, buttons: btn.length }
}

for (const [name, viewport] of [['desktop', { width: 1440, height: 900 }], ['mobile', { width: 390, height: 844 }]] as const) {
  test(`explore and My trails cards line up with a very long title (${name})`, async ({ page }) => {
    await page.setViewportSize(viewport)
    await enterDemo(page)
    await createLongTrail(page)

    await go(page, '/explore')
    const list = page.getByTestId('explore-list')
    await expect(list).toBeVisible()
    const long = list.locator('[data-testid^="card-title-"]').filter({ hasText: LONG.slice(0, 20) })
    await expect(long).toHaveAttribute('title', LONG)
    const ex = await assertRow(
      page,
      list.locator('article'),
      list.locator('[data-testid^="card-title-"]'),
      list.locator('[data-testid^="card-cover-"]'),
      list.locator('[data-testid^="explore-use-"]'),
    )
    if (viewport.width > 700) expect(ex.rowSize).toBeGreaterThan(1)
    if (viewport.width > 700) expect(ex.buttons).toBeGreaterThan(1)
    await page.screenshot({ path: `/private/tmp/claude-501/s/897614752506/scratchpad/cards-explore-${name}.png`, fullPage: true })

    await go(page, '/tracks')
    const mine = page.getByTestId('home-tracks')
    await expect(mine.locator('article').first()).toBeVisible()
    const my = await assertRow(
      page,
      mine.locator('article'),
      mine.locator('[data-testid^="card-title-"]'),
      mine.locator('[data-testid^="card-cover-"]'),
      mine.locator('[data-testid="none"]'),
    )
    if (viewport.width > 700) expect(my.rowSize).toBeGreaterThan(1)
    await page.screenshot({ path: `/private/tmp/claude-501/s/897614752506/scratchpad/cards-tracks-${name}.png`, fullPage: true })
  })
}
