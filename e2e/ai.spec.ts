import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

test('settings explains how to connect an AI app', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/settings?tab=ai')
  await expect(page.getByTestId('settings-ai')).toBeVisible()
  await expect(page.getByTestId('settings-ai-url')).toHaveText(/\/mcp$/)
  await expect(page.getByTestId('settings-ai-command')).toContainText('claude mcp add --transport http zerotohero')
  await expect(page.getByTestId('settings-ai-demo')).toBeVisible()
})

test('the consent page is safe to open in the demo', async ({ page }) => {
  await go(page, '/oauth/consent?authorization_id=abc')
  await expect(page).toHaveURL(/\/login$/)
  await enterDemo(page)
  await go(page, '/pt-BR/oauth/consent?authorization_id=abc')
  await expect(page.getByTestId('consent-demo')).toBeVisible()
})
