// Ideas & bug reports (docs/spec-ideas.md), in demo mode: the board (votes, order, filter, admin
// badge), a bug reported with a screenshot by Rafa and private to him and the admin, the admin
// changing its status and replying officially, the notifications on both sides, and full loads
// that hydrate without mismatches.
import { expect, test, type Page } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })

// A 1×1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

async function seeAs(page: Page, handle: string) {
  await go(page, '/settings?tab=demo')
  await page.getByTestId(`settings-demo-as-${handle}`).click()
  await expect(page.getByTestId(`settings-demo-as-${handle}`)).toHaveAttribute('aria-pressed', 'true')
}

test('the board: entry points (footer, header lamp), admin badge, votes, order and status filter', async ({ page }) => {
  await enterDemo(page)
  await page.getByTestId('footer-ideas').click()
  await page.waitForURL('**/ideas')
  await expect(page.getByTestId('ideas-admin-badge')).toBeVisible()
  await expect(page.getByTestId('ideas-tab-bug')).toHaveText('All bugs')
  const cards = page.getByTestId('ideas-list').locator('article')
  await expect(cards.first()).toHaveAttribute('data-testid', 'idea-card-i-weekly')
  await expect(page.getByTestId('idea-card-i-weekly-dup')).toHaveCount(0)

  const pomodoro = page.getByTestId('idea-card-i-pomodoro')
  await expect(pomodoro.getByTestId('idea-vote-count')).toHaveText('2')
  await pomodoro.getByTestId('idea-vote').click()
  await expect(pomodoro.getByTestId('idea-vote')).toHaveAttribute('aria-pressed', 'true')
  await expect(pomodoro.getByTestId('idea-vote-count')).toHaveText('3')

  await page.getByTestId('ideas-sort-new').click()
  await expect(page).toHaveURL(/sort=new/)
  await expect(cards.first()).toHaveAttribute('data-testid', 'idea-card-i-pomodoro')
  await page.getByTestId('ideas-status').click()
  await page.getByTestId('ideas-status-option-delivered').click()
  await expect(cards).toHaveCount(1)
  await expect(page.getByTestId('idea-card-i-streaks')).toBeVisible()

  await go(page, '/tracks')
  await page.getByTestId('header-ideas').click()
  await page.waitForURL('**/ideas')
  await page.getByTestId('ideas-report').click()
  await page.waitForURL('**/ideas/new?type=bug')
  await expect(page.getByTestId('idea-form-type-bug')).toHaveAttribute('aria-checked', 'true')
})

test('a bug with a screenshot: private to the reporter and the admin, status and official reply notify the reporter', async ({ page }) => {
  await enterDemo(page)
  await seeAs(page, 'rafa')
  await go(page, '/ideas/new?type=bug')
  await expect(page.getByTestId('ai-mic-unavailable')).toBeVisible()
  await page.getByTestId('idea-form-title').fill('Saving a note spins forever')
  await page.getByTestId('idea-form-description').fill('I click Save on a milestone note and the button keeps spinning.')
  await page.getByTestId('idea-form-area').click()
  await page.getByTestId('idea-form-area-option-trails').click()
  await page.getByTestId('idea-shots-input').setInputFiles({ name: 'spinner.png', mimeType: 'image/png', buffer: PNG })
  await expect(page.getByTestId('idea-shot')).toHaveCount(1)
  await page.getByTestId('idea-shots-input').setInputFiles({ name: 'bad.svg', mimeType: 'image/svg+xml', buffer: Buffer.from('<svg/>') })
  await expect(page.getByTestId('idea-shots-error')).toBeVisible()
  await page.getByTestId('idea-form-submit').click()
  await page.waitForURL(/\/ideas\/i-/)
  await expect(page.getByTestId('idea-sent')).toContainText('The team will take a look')
  await expect(page.getByTestId('idea-bug-private')).toBeVisible()
  await expect(page.getByTestId('idea-shot-view')).toHaveCount(1)
  await expect(page.getByTestId('idea-admin')).toHaveCount(0)
  const bugUrl = new URL(page.url()).pathname

  // Lu cannot open it, nor see it among bug reports.
  await seeAs(page, 'luiza')
  await go(page, bugUrl)
  await expect(page.getByTestId('idea-not-found')).toBeVisible()
  await go(page, '/ideas?type=bug')
  await expect(page.getByTestId('ideas-empty')).toBeVisible()

  // Alex (admin) is told, opens it from the bell, moves it and replies officially.
  await seeAs(page, 'alex')
  await page.getByTestId('nav-bell').click()
  const note = page.getByTestId('notif-list').locator('[data-kind="bug_report"]').first()
  await expect(note).toContainText('Rafa reported a bug: 🐞 Saving a note spins forever')
  await note.click()
  await page.waitForURL(`**${bugUrl}`)
  await page.getByTestId('idea-admin-status').click()
  await page.getByTestId('idea-admin-status-option-in_progress').click()
  await page.getByTestId('idea-admin-note').fill('Found it: a slow save on Safari.')
  await page.getByTestId('idea-admin-save').click()
  await expect(page.getByTestId('idea-note')).toContainText('slow save on Safari')
  await page.getByTestId('idea-comment-body').fill('Fixed in the next release, thanks!')
  await page.getByTestId('idea-comment-official-toggle').check()
  await page.getByTestId('idea-comment-send').click()
  await expect(page.locator('[data-official="true"]')).toContainText('Fixed in the next release')

  await seeAs(page, 'rafa')
  await go(page, '/notifications')
  const list = page.getByTestId('notif-page-list')
  await expect(list.locator('[data-kind="idea_status"]')).toContainText('Saving a note spins forever is now In progress')
  await expect(list.locator('[data-kind="idea_reply"]')).toContainText('Alex replied officially to')
  await go(page, '/ideas?type=bug')
  await expect(page.getByTestId('ideas-tab-bug')).toHaveText('My bug reports')
  await expect(page.getByTestId('ideas-list').locator('article')).toHaveCount(1)
})

test('full loads of the board and an idea hydrate cleanly, in both languages', async ({ page }) => {
  const mismatches: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) mismatches.push(m.text())
  })
  await enterDemo(page)
  for (const path of ['/ideas', '/pt-BR/ideas', '/ideas/i-weekly', '/pt-BR/ideas/i-weekly', '/ideas/new', '/ideas?type=bug']) await go(page, path)
  await expect(page.getByTestId('ideas-tab-bug')).toHaveAttribute('aria-pressed', 'true')
  await go(page, '/pt-BR/ideas')
  await expect(page.getByTestId('ideas-board')).toContainText('Ideias e bugs')
  expect(mismatches).toEqual([])
})
