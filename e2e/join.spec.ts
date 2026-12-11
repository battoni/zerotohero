// The shared-link choice screen (docs/spec-join.md), in demo mode: a friend picks each way in,
// a non-friend asks and the owner accepts (and they become friends), the owner's queue, and a
// full page load with the screen open hydrates without mismatches.
import { expect, test, type Page } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })

const ENGLISH = '/u/ana/technical-english'
const VUE = '/u/luiza/vue-3-from-zero-to-senior'

async function seeAs(page: Page, handle: string) {
  await go(page, '/settings?tab=demo')
  await page.getByTestId(`settings-demo-as-${handle}`).click()
  await expect(page.getByTestId(`settings-demo-as-${handle}`)).toHaveAttribute('aria-pressed', 'true')
}

const choice = (page: Page) => page.locator('dialog[open]').getByTestId('join-choice')

test('a friend opens a shared trail: follow, then a copy, then asks to collaborate and gets in', async ({ page }) => {
  await enterDemo(page)

  // First visit: the screen opens by itself, as "Ana shared a trail with you".
  await go(page, ENGLISH)
  await expect(choice(page)).toBeVisible()
  await expect(choice(page)).toHaveAttribute('data-friends', 'true')
  await expect(page.getByTestId('join-confirm')).toBeDisabled()

  // Follow.
  await page.getByTestId('join-card-follow').click()
  await expect(page.getByTestId('join-card-follow')).toHaveAttribute('data-picked', 'true')
  await page.getByTestId('join-confirm').click()
  await expect(choice(page)).toHaveCount(0)
  await expect(page.getByTestId('track-notice')).toBeVisible()
  await expect(page.getByTestId('track-follow')).toHaveAttribute('data-on', 'true')

  // Chosen: the next visit is the normal page; "Ways to join" shows what they already do.
  await go(page, ENGLISH)
  await expect(page.getByTestId('track-title')).toHaveText('Technical English')
  await expect(choice(page)).toHaveCount(0)
  await page.getByTestId('track-join-open').click()
  await expect(page.getByTestId('join-card-follow')).toHaveAttribute('data-state', 'following')
  await expect(page.getByTestId('join-card-follow')).toHaveAttribute('data-picked', 'true')

  // Use as template: a copy of their own, opened.
  await page.getByTestId('join-card-template').click()
  await page.getByTestId('join-confirm').click()
  await page.waitForURL(/\/tracks\/t-/)
  await expect(page.getByTestId('track-title')).toHaveText('Technical English')
  await expect(page.getByTestId('track-edit')).toBeVisible()

  // Back on Ana's trail the copy shows; then ask to collaborate.
  await go(page, ENGLISH)
  await page.getByTestId('track-join-open').click()
  await expect(page.getByTestId('join-card-template')).toHaveAttribute('data-state', 'copied')
  await page.getByTestId('join-card-collaborate').click()
  await page.getByTestId('join-confirm').click()
  await expect(choice(page)).toHaveCount(0)
  await expect(page.getByTestId('track-notice')).toBeVisible()
  await page.getByTestId('track-join-open').click()
  await expect(page.getByTestId('join-card-collaborate')).toHaveAttribute('data-state', 'requested')
  await expect(page.getByTestId('join-confirm')).toBeDisabled()
  await page.locator('dialog[open]').getByTestId('sheet-close').click()

  // Ana sees the request on her trail and on My trails, with the counter; she accepts.
  await seeAs(page, 'ana')
  await expect(page.getByTestId('nav-collab-badge')).toBeVisible()
  await go(page, '/tracks')
  await expect(page.getByTestId('join-request-alex')).toBeVisible()
  await go(page, ENGLISH)
  await page.getByTestId('join-accept-alex').click()
  await expect(page.getByTestId('join-requests')).toHaveCount(0)
  await expect(page.getByTestId('collab-member-alex')).toHaveAttribute('data-status', 'accepted')

  // Alex is in: his own progress on Ana's trail, and no choice screen any more.
  await seeAs(page, 'alex')
  await go(page, ENGLISH)
  await expect(page.getByTestId('track-shared-badge')).toBeVisible()
  await expect(page.getByTestId('track-join-open')).toHaveCount(0)
  await expect(choice(page)).toHaveCount(0)
})

test('a non-friend asks; the owner accepts and they become friends; "Just look around" is remembered', async ({ page }) => {
  await enterDemo(page)
  // Rafa and Lu are not friends.
  await seeAs(page, 'rafa')
  await go(page, VUE)
  await expect(choice(page)).toBeVisible()
  await expect(choice(page)).toHaveAttribute('data-friends', 'false')
  await page.getByTestId('join-card-collaborate').click()
  await page.getByTestId('join-confirm').click()
  await expect(page.getByTestId('track-notice')).toBeVisible()

  // Withdraw and ask again from "Ways to join".
  await page.getByTestId('track-join-open').click()
  await page.getByTestId('join-withdraw').click()
  await expect(page.getByTestId('join-card-collaborate')).not.toHaveAttribute('data-state', 'requested')
  await page.getByTestId('join-confirm').click()
  await expect(choice(page)).toHaveCount(0)

  // Another trail: "Just look around" closes it for good.
  await go(page, ENGLISH)
  await expect(choice(page)).toBeVisible()
  await page.getByTestId('join-look').click()
  await expect(choice(page)).toHaveCount(0)
  await go(page, ENGLISH)
  await expect(page.getByTestId('track-title')).toHaveText('Technical English')
  await expect(choice(page)).toHaveCount(0)

  // Lu accepts from My trails: Rafa is in, and they are friends now.
  await seeAs(page, 'luiza')
  await go(page, '/tracks')
  await expect(page.getByTestId('join-request-rafa')).toContainText(/not your friend/i)
  await page.getByTestId('join-accept-rafa').click()
  await expect(page.getByTestId('home-join-notice')).toBeVisible()
  await expect(page.getByTestId('join-request-rafa')).toHaveCount(0)
  await go(page, '/friends')
  await expect(page.getByText('Rafa').first()).toBeVisible()
  await seeAs(page, 'rafa')
  await go(page, VUE)
  await expect(page.getByTestId('track-shared-badge')).toBeVisible()
})

test('the owner declines quietly, and a full load with the screen open hydrates cleanly', async ({ page }) => {
  const mismatches: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) mismatches.push(m.text())
  })
  await enterDemo(page)
  // Bruno (not a friend yet) asked to collaborate on Alex's portfolio.
  await go(page, '/tracks')
  await expect(page.getByTestId('nav-collab-badge')).toBeVisible()
  await expect(page.getByTestId('join-request-bruno')).toBeVisible()
  await page.getByTestId('join-decline-bruno').click()
  await expect(page.getByTestId('join-request-bruno')).toHaveCount(0)

  for (const path of [ENGLISH, '/pt-BR/u/ana/technical-english', VUE, '/u/alex/my-first-portfolio']) await go(page, path)
  await expect(page.getByTestId('track-title')).toHaveText('My first portfolio')
  await go(page, ENGLISH)
  await expect(choice(page)).toBeVisible()
  expect(mismatches).toEqual([])
})

test('a ?join= link does nothing by itself: without this tab\'s marker the screen opens picked; with it the choice is done once', async ({ page }) => {
  await enterDemo(page)
  // A crafted link: the screen opens with "Follow" picked, nothing is done, the URL is clean.
  await go(page, `${ENGLISH}?join=follow`)
  await expect(choice(page)).toBeVisible()
  await expect(page.getByTestId('join-card-follow')).toHaveAttribute('data-picked', 'true')
  await expect(page).not.toHaveURL(/join=/)
  await expect(page.getByTestId('track-follow')).toHaveAttribute('data-on', 'false')
  await page.locator('dialog[open]').getByTestId('sheet-close').click()
  await expect(choice(page)).toHaveCount(0)

  // Back from sign-in in the tab whose visitor screen picked "Follow": done, once.
  await page.evaluate(() => sessionStorage.setItem('zth_join_pending:t-ana.technical-english', JSON.stringify({ card: 'follow', at: Date.now() })))
  await go(page, `${ENGLISH}?join=follow`)
  await expect(page.getByTestId('track-follow')).toHaveAttribute('data-on', 'true')
  await expect(page.getByTestId('track-notice')).toBeVisible()
  await expect(choice(page)).toHaveCount(0)
  await expect(page).not.toHaveURL(/join=/)
  expect(await page.evaluate(() => sessionStorage.getItem('zth_join_pending:t-ana.technical-english'))).toBeNull()
})
