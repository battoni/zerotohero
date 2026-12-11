// Settings in sections (docs/spec-mvp.md, Ajustes): one panel at a time, the tab in the URL
// (?tab=…) so reload and back/forward keep it, keyboard on the tab bar, and full loads of every
// tab that hydrate cleanly in both languages. Plus the lamp beside the bell (docs/spec-ideas.md, I29).
import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

test('tabs: one panel at a time, kept in the URL across reload and back/forward, keyboard', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/settings')
  await expect(page.getByTestId('settings-nav-profile')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('settings-panel-profile')).toBeVisible()
  await expect(page.getByTestId('settings-panel-ai')).toBeHidden()

  await page.getByTestId('settings-nav-ai').click()
  await expect(page).toHaveURL(/\/settings\?tab=ai$/)
  await expect(page.getByTestId('settings-panel-ai')).toBeVisible()
  await expect(page.getByTestId('settings-panel-profile')).toBeHidden()

  await page.reload()
  await expect(page.getByTestId('settings-nav-ai')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('settings-ai')).toBeVisible()

  await page.goBack()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByTestId('settings-panel-profile')).toBeVisible()
  await page.goForward()
  await expect(page.getByTestId('settings-panel-ai')).toBeVisible()

  // Arrows move and open (the last wraps to the first); Home and End jump.
  await page.getByTestId('settings-nav-ai').focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('settings-nav-demo')).toBeFocused()
  await expect(page).toHaveURL(/tab=demo/)
  await expect(page.getByTestId('settings-demo-as')).toBeVisible()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('settings-nav-profile')).toBeFocused()
  await expect(page).toHaveURL(/\/settings$/)
  await page.keyboard.press('End')
  await expect(page.getByTestId('settings-nav-demo')).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Home')
  await expect(page.getByTestId('settings-panel-profile')).toBeVisible()

  // An unknown tab falls back to Profile.
  await go(page, '/settings?tab=nope')
  await expect(page.getByTestId('settings-nav-profile')).toHaveAttribute('aria-selected', 'true')
})

test('every tab loads straight from the URL without hydration warnings, in both languages', async ({ page }) => {
  const warnings: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) warnings.push(m.text())
  })
  await enterDemo(page)
  for (const prefix of ['', '/pt-BR']) {
    for (const t of ['profile', 'account', 'ai', 'demo']) {
      await go(page, `${prefix}/settings?tab=${t}`)
      await expect(page.getByTestId(`settings-panel-${t}`)).toBeVisible()
      await expect(page.getByTestId(`settings-nav-${t}`)).toHaveAttribute('aria-selected', 'true')
    }
  }
  expect(warnings).toEqual([])
})

test('the lamp beside the bell opens the ideas board and marks it current', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks')
  const lamp = page.getByTestId('header-ideas')
  await expect(lamp).toHaveAttribute('aria-label', 'Ideas & bugs')
  await expect(lamp).not.toHaveAttribute('aria-current', 'page')
  await lamp.click()
  await page.waitForURL('**/ideas')
  await expect(page.getByTestId('header-ideas')).toHaveAttribute('aria-current', 'page')
  await go(page, '/pt-BR/ideas/new')
  await expect(page.getByTestId('header-ideas')).toHaveAttribute('aria-label', 'Ideias e bugs')
  await expect(page.getByTestId('header-ideas')).toHaveAttribute('aria-current', 'page')
})
