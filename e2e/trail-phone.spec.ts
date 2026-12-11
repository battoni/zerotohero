// On a phone the completion date sits under a milestone's title, so a long title keeps the
// row's width instead of wrapping one word per line beside the date column.
import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.use({ viewport: { width: 360, height: 740 } })

test('a done milestone with a long title keeps the full width on a phone', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new')
  await page.getByTestId('editor-start-paste').click()
  await page.getByTestId('editor-paste').fill('# Phone row\n## Basics\n- [x] Learn every part of the instrument before the first lesson\n- two')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('track-title')).toBeVisible()
  const row = page.locator('[data-done="true"]').first()
  const title = row.locator('[data-testid^="milestone-open-"]')
  const date = row.locator('[data-testid^="milestone-date-"]')
  await expect(date).toBeVisible()
  const [t, d, r] = await Promise.all([title.boundingBox(), date.boundingBox(), row.boundingBox()])
  expect(d!.y).toBeGreaterThanOrEqual(t!.y + t!.height - 1)
  expect(t!.width).toBeGreaterThan(r!.width * 0.6)
})
