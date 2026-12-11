import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

test('the share text shows in the live link preview and is kept after saving', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new')

  const preview = page.getByTestId('editor-share-preview')
  const text = page.getByTestId('editor-share-preview-text')
  await expect(preview).toBeVisible()
  await expect(page.getByTestId('editor-share-preview-domain')).not.toBeEmpty()

  await page.getByTestId('editor-title').fill('Go in a month')
  await page.getByTestId('editor-emoji').fill('🐹')
  await expect(page.getByTestId('editor-share-preview-title')).toHaveText('🐹 Go in a month')

  // Empty: the goal, then (without a goal) the progress line.
  await page.getByTestId('editor-goal').fill('Ship a CLI in Go')
  await expect(text).toHaveText('Ship a CLI in Go')
  await page.getByTestId('editor-share-text').fill('My month of Go, one small program a day')
  await expect(text).toHaveText('My month of Go, one small program a day')
  await expect(page.getByTestId('editor-share-text-count')).toContainText('39')

  // Private (the default) gets the note about the generic card; public does not.
  await expect(page.getByTestId('editor-share-private-note')).toBeVisible()
  await page.getByTestId('editor-visibility-public').click()
  await expect(page.getByTestId('editor-share-private-note')).toHaveCount(0)

  await page.getByTestId('editor-milestone-title-0-0').fill('Tour of Go')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('track-title')).toHaveText('Go in a month')

  await page.getByTestId('track-edit').click()
  await expect(page.getByTestId('editor-share-text')).toHaveValue('My month of Go, one small program a day')
  await expect(text).toHaveText('My month of Go, one small program a day')
})
