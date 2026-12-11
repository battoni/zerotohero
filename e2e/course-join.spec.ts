// The shared-link choice screen for courses (docs/spec-join.md, "Cursos"), in demo mode: a friend
// (Rafa) follows Alex's course (its trails too, listed under "Courses you follow"), stops following
// only the course, copies it, asks to collaborate; Alex approves on the course page and he is
// in every trail. A full load with the screen open hydrates without mismatches.
import { expect, test, type Page } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })

const COURSE = '/u/alex/c/become-a-developer'
const COURSE_ID = 'c-alex.become-a-developer'

async function seeAs(page: Page, handle: string) {
  await go(page, '/settings?tab=demo')
  await page.getByTestId(`settings-demo-as-${handle}`).click()
  await expect(page.getByTestId(`settings-demo-as-${handle}`)).toHaveAttribute('aria-pressed', 'true')
}

const choice = (page: Page) => page.locator('dialog[open]').getByTestId('join-choice')

test('a friend follows, copies and asks to collaborate on a course; the owner approves once for every trail', async ({ page }) => {
  const mismatches: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) mismatches.push(m.text())
  })
  await enterDemo(page)
  // Rafa is Alex's friend and in none of his trails yet.
  await seeAs(page, 'rafa')

  // First visit: the course screen opens by itself, with the course texts.
  await go(page, COURSE)
  await expect(choice(page)).toBeVisible()
  await expect(choice(page)).toHaveAttribute('data-kind', 'course')
  await expect(choice(page)).toHaveAttribute('data-friends', 'true')
  await expect(page.getByTestId('join-confirm')).toBeDisabled()

  // Follow: the course and its trails.
  await page.getByTestId('join-card-follow').click()
  await page.getByTestId('join-confirm').click()
  await expect(choice(page)).toHaveCount(0)
  await expect(page.getByTestId('course-notice')).toBeVisible()
  await expect(page.getByTestId('course-unfollow-open')).toBeVisible()
  await go(page, '/tracks?tab=courses')
  await expect(page.getByTestId('home-following-courses')).toBeVisible()
  await expect(page.getByTestId(`course-card-owner-${COURSE_ID}`)).toBeVisible()
  await go(page, '/tracks/t-alex.python-foundations')
  await expect(page.getByTestId('track-follow')).toHaveAttribute('data-on', 'true')

  // Stop following only the course: the trails stay followed.
  await go(page, COURSE)
  await expect(choice(page)).toHaveCount(0)
  await page.getByTestId('course-unfollow-open').click()
  await page.getByTestId('course-unfollow-only').click()
  await expect(page.getByTestId('course-unfollow-open')).toHaveCount(0)
  await go(page, '/tracks/t-alex.python-foundations')
  await expect(page.getByTestId('track-follow')).toHaveAttribute('data-on', 'true')

  // Use as template: a private copy of hers, opened, with the result.
  await go(page, COURSE)
  await page.getByTestId('course-join-open').click()
  await page.getByTestId('join-card-template').click()
  await page.getByTestId('join-confirm').click()
  await page.waitForURL(/\/courses\/c-/)
  await expect(page.getByTestId('course-copied')).toBeVisible()
  await expect(page.getByTestId('course-edit')).toBeVisible()
  await expect(page.getByTestId('course-trails').locator('li')).toHaveCount(2)

  // Ask to collaborate.
  await go(page, COURSE)
  await page.getByTestId('course-join-open').click()
  await expect(page.getByTestId('join-card-template')).toHaveAttribute('data-state', 'copied')
  await page.getByTestId('join-card-collaborate').click()
  await page.getByTestId('join-confirm').click()
  await expect(choice(page)).toHaveCount(0)
  await expect(page.getByTestId('course-notice')).toBeVisible()
  await page.getByTestId('course-join-open').click()
  await expect(page.getByTestId('join-card-collaborate')).toHaveAttribute('data-state', 'requested')
  await page.locator('dialog[open]').getByTestId('sheet-close').click()

  // Alex sees it in My trails (same queue as the trail requests) and approves on the course page.
  await seeAs(page, 'alex')
  await go(page, '/tracks')
  await expect(page.getByTestId('course-join-request-rafa')).toBeVisible()
  await expect(page.getByTestId('course-join-hint')).toBeVisible()
  await go(page, COURSE)
  await expect(page.getByTestId('course-join-open')).toHaveCount(0)
  await expect(page.getByTestId('course-join-access-rafa')).toHaveAttribute('data-trails', '2')
  await page.getByTestId('course-join-accept-rafa').click()
  await page.getByTestId('course-join-confirm-rafa').click()
  await expect(page.getByTestId('course-join-request-rafa')).toHaveCount(0)
  await expect(page.getByTestId('course-notice')).toContainText('2')

  // Rafa is in every trail of the course.
  await seeAs(page, 'rafa')
  await go(page, '/tracks/t-alex.python-foundations')
  await expect(page.getByTestId('track-shared-badge')).toBeVisible()
  await go(page, '/u/alex/my-first-portfolio')
  await expect(page.getByTestId('track-shared-badge')).toBeVisible()
  await go(page, COURSE)
  await page.getByTestId('course-join-open').click()
  await expect(page.getByTestId('join-card-collaborate')).toHaveAttribute('data-state', 'collaborator')

  // A full load in Portuguese with the screen open (Ana's first visit) hydrates cleanly.
  await seeAs(page, 'ana')
  await go(page, `/pt-BR${COURSE}`)
  await expect(choice(page)).toBeVisible()
  expect(mismatches).toEqual([])
})

test('a ?join= link without this tab\'s marker opens the course screen with that card, and does nothing', async ({ page }) => {
  await enterDemo(page)
  await seeAs(page, 'luiza')
  await go(page, `${COURSE}?join=follow`)
  await expect(choice(page)).toBeVisible()
  await expect(page.getByTestId('join-card-follow')).toHaveAttribute('data-picked', 'true')
  await expect(page).not.toHaveURL(/join=/)
  await expect(page.getByTestId('course-unfollow-open')).toHaveCount(0)

  // With the marker the visitor dialog leaves, the follow happens once.
  await page.evaluate(id => sessionStorage.setItem(`zth_join_pending:course:${id}`, JSON.stringify({ card: 'follow', at: Date.now() })), COURSE_ID)
  await go(page, `${COURSE}?join=follow`)
  await expect(page.getByTestId('course-unfollow-open')).toBeVisible()
  expect(await page.evaluate(id => sessionStorage.getItem(`zth_join_pending:course:${id}`), COURSE_ID)).toBeNull()
})
