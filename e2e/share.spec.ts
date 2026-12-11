// Share a trail or a course (docs/spec-notifications.md, N20+), in demo mode: copy the link,
// send to a friend with a note, the friend's notification lands on the plain trail address
// (the choice screen opens as on any first visit, no ?join= action), the private-trail state,
// the course header, and full loads without hydration warnings.
import { expect, test, type Page } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })
test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

const PYTHON = '/tracks/t-alex.python-foundations'
const ENGLISH = '/u/ana/technical-english'

async function seeAs(page: Page, handle: string) {
  await go(page, '/settings?tab=demo')
  await page.getByTestId(`settings-demo-as-${handle}`).click()
  await expect(page.getByTestId(`settings-demo-as-${handle}`)).toHaveAttribute('aria-pressed', 'true')
}

const dialog = (page: Page) => page.locator('dialog[open]').getByTestId('share-dialog')

test('copy the link, send to a friend, and the friend lands on the choice screen', async ({ page }) => {
  const mismatches: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) mismatches.push(m.text())
  })
  await enterDemo(page)
  await go(page, PYTHON)
  await expect(page.getByTestId('track-title')).toHaveText('Python foundations')
  await page.getByTestId('track-share').click()
  await expect(dialog(page)).toBeVisible()

  // Copy.
  const url = await page.getByTestId('share-url').inputValue()
  expect(url).toMatch(/\/tracks\/t-alex\.python-foundations$/)
  await page.getByTestId('share-copy').click()
  await expect(page.getByTestId('share-copy')).toHaveText('Copied')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url)

  // Send to Lu with a note.
  await page.getByTestId('share-search').fill('lu')
  await page.getByTestId('share-pick-luiza').check()
  await page.getByTestId('share-message').fill('Start with this one')
  await page.getByTestId('share-send').click()
  await expect(page.getByTestId('share-result')).toHaveText('Sent to 1 friend.')
  await expect(page.getByTestId('share-shared-luiza')).toBeVisible()
  await page.locator('dialog[open]').getByTestId('sheet-close').click()

  // Lu's bell: the share, with the note; a click opens the trail with the choice screen.
  await seeAs(page, 'luiza')
  await page.getByTestId('nav-bell').click()
  const item = page.getByTestId('notif-list').locator('[data-kind="track_shared"]')
  await expect(item).toContainText('Alex shared 🐍 Python foundations with you')
  await expect(item.getByTestId('notif-message')).toHaveText('“Start with this one”')
  await item.click()
  await page.waitForURL(`**${PYTHON}`)
  expect(new URL(page.url()).search).toBe('')
  await expect(page.locator('dialog[open]').getByTestId('join-choice')).toBeVisible()
  await expect(page.getByTestId('join-confirm')).toBeDisabled()

  for (const path of [PYTHON, '/pt-BR/notifications']) await go(page, path)
  expect(mismatches).toEqual([])
})

test('a private trail explains why and offers the owner the visibility setting; a course shares too', async ({ page }) => {
  await enterDemo(page)
  // A private copy of Ana's trail, made from the choice screen.
  await go(page, ENGLISH)
  await page.locator('dialog[open]').getByTestId('join-card-template').click()
  await page.getByTestId('join-confirm').click()
  await page.waitForURL(/\/tracks\/t-/)
  await page.getByTestId('track-share').click()
  await expect(dialog(page).getByTestId('share-private')).toBeVisible()
  await expect(dialog(page).getByTestId('share-friends')).toHaveCount(0)
  await expect(dialog(page).getByTestId('share-change-visibility')).toBeVisible()
  await dialog(page).getByTestId('share-change-visibility').click()
  await page.waitForURL(/\/edit$/)

  // The course page has the same button.
  await go(page, '/tracks?tab=courses')
  await page.locator('[data-testid^="course-card"]').first().click()
  await page.getByTestId('course-share').click()
  await expect(dialog(page)).toHaveAttribute('data-kind', 'course')
  await expect(dialog(page).getByTestId('share-friends')).toBeVisible()
})

test('someone who is not the owner sends only public trails to friends (N26)', async ({ page }) => {
  await enterDemo(page)
  await seeAs(page, 'ana')
  // Alex's friends-only trail: Ana sees it, but only Alex sends it to friends; the link copies.
  await go(page, PYTHON)
  await expect(page.getByTestId('track-title')).toHaveText('Python foundations')
  await page.waitForLoadState('networkidle')
  const choice = page.locator('dialog[open]').getByTestId('join-choice')
  if (await choice.count()) {
    await page.getByTestId('join-look').click()
    await expect(choice).toHaveCount(0)
  }
  await page.getByTestId('track-share').click()
  await expect(dialog(page).getByTestId('share-owner-only')).toContainText('Alex')
  await expect(dialog(page).getByTestId('share-friends')).toHaveCount(0)
  await expect(dialog(page).getByTestId('share-copy')).toBeVisible()
  await page.locator('dialog[open]').getByTestId('sheet-close').click()

  // His public trail: Ana's friends are listed, with no "in this trail" badge for a non-owner.
  await go(page, '/u/alex/my-first-portfolio')
  await expect(page.getByTestId('track-title')).toBeVisible()
  await page.getByTestId('track-share').click()
  await expect(dialog(page).getByTestId('share-friends')).toBeVisible()
  await expect(dialog(page).getByTestId('share-owner-only')).toHaveCount(0)
  await expect(dialog(page).locator('[data-testid^="share-member-"]')).toHaveCount(0)
})
