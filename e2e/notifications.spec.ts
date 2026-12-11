// The notification center (docs/spec-notifications.md), in demo mode: the bell with its unread
// count, the panel (keyboard, mark read, navigate), the /notifications page with its filter, an
// event made by another persona reaching Alex, and full loads that hydrate without mismatches.
import { expect, test, type Page } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })

const PORTFOLIO = '/u/alex/my-first-portfolio'

async function seeAs(page: Page, handle: string) {
  await go(page, '/settings?tab=demo')
  await page.getByTestId(`settings-demo-as-${handle}`).click()
  await expect(page.getByTestId(`settings-demo-as-${handle}`)).toHaveAttribute('aria-pressed', 'true')
}

test('the bell: count, panel by keyboard, a click marks read and goes to the trail', async ({ page }) => {
  await enterDemo(page)
  const bell = page.getByTestId('nav-bell')
  await expect(bell).toHaveAttribute('aria-label', 'Notifications, 6 unread')
  await expect(page.getByTestId('nav-bell-badge')).toHaveText('6')

  // Keyboard: open, Escape closes, focus back on the bell.
  await bell.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('notif-panel')).toBeVisible()
  await expect(bell).toHaveAttribute('aria-expanded', 'true')
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('notif-panel')).toHaveCount(0)
  await expect(bell).toBeFocused()

  // Bruno's request to join: a click marks it read and opens the trail.
  await bell.click()
  const request = page.getByTestId('notif-list').locator('[data-kind="join_request"]')
  await expect(request).toContainText('Bruno asked to collaborate on')
  await request.click()
  await page.waitForURL(`**${PORTFOLIO}`)
  await expect(page.getByTestId('track-title')).toHaveText('My first portfolio')
  await expect(page.getByTestId('notif-panel')).toHaveCount(0)
  await expect(bell).toHaveAttribute('aria-label', 'Notifications, 5 unread')
})

test('the page: All and Unread, mark all as read, the empty state', async ({ page }) => {
  await enterDemo(page)
  await page.getByTestId('nav-bell').click()
  await page.getByTestId('notif-see-all').click()
  await page.waitForURL('**/notifications')
  await expect(page.getByTestId('notif-page-list').locator('li')).toHaveCount(11)
  await page.getByTestId('notif-filter-unread').click()
  await expect(page.getByTestId('notif-filter-unread')).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByTestId('notif-page-list').locator('li')).toHaveCount(6)
  await page.getByTestId('notif-page-mark-all').click()
  await expect(page.getByTestId('nav-bell-badge')).toHaveCount(0)
  await page.getByTestId('notif-filter-all').click()
  await page.getByTestId('notif-filter-unread').click()
  await expect(page.getByTestId('notif-page-empty')).toBeVisible()
})

test('an event made by someone else reaches Alex; full loads hydrate cleanly', async ({ page }) => {
  const mismatches: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) mismatches.push(m.text())
  })
  await enterDemo(page)
  await seeAs(page, 'rafa')
  await go(page, PORTFOLIO)
  // Rafa already follows it (seed), so the choice screen opens from the header (J3).
  await page.getByTestId('track-join-open').click()
  await page.locator('dialog[open]').getByTestId('join-card-collaborate').click()
  await page.getByTestId('join-confirm').click()
  await expect(page.locator('dialog[open]')).toHaveCount(0)
  // Rafa is told nothing about his own request.
  await expect(page.getByTestId('nav-bell-badge')).toHaveCount(0)

  await seeAs(page, 'alex')
  await go(page, '/notifications')
  await expect(page.getByTestId('notif-page-list').locator('[data-kind="join_request"]').first()).toContainText('Rafa asked to collaborate on')
  await expect(page.getByTestId('nav-bell')).toHaveAttribute('aria-label', 'Notifications, 7 unread')

  for (const path of ['/notifications', '/pt-BR/notifications', '/tracks', '/pt-BR/tracks']) await go(page, path)
  await expect(page.getByTestId('nav-bell')).toHaveAttribute('aria-label', 'Notificações, 7 não lidas')
  await page.getByTestId('nav-bell').click()
  await expect(page.getByTestId('notif-panel')).toContainText('Notificações')
  expect(mismatches).toEqual([])
})
