// Courses in demo mode (docs/spec-courses.md): the Trails | Courses tabs, the seeded course,
// creating one with the trail picker (search, multi-select, reorder), editing and deleting.
import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })

test('the home tabs show the seeded course, and its page lists the trails in order', async ({ page }) => {
  const hydration: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) hydration.push(m.text())
  })
  await enterDemo(page)

  await expect(page.getByTestId('home-tab-trails')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('home-panel-trails')).toBeVisible()
  await page.getByTestId('home-tab-courses').click()
  await expect(page).toHaveURL(/\?tab=courses/)
  await expect(page.getByTestId('home-tab-courses')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('home-panel-trails')).toBeHidden()
  const card = page.getByTestId('course-card-c-alex.become-a-developer')
  await expect(card).toContainText('Become a developer')
  // Arrow keys move between the tabs.
  await page.getByTestId('home-tab-courses').focus()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByTestId('home-tab-trails')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('home-tab-trails')).toBeFocused()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByTestId('home-tab-courses')).toHaveAttribute('aria-selected', 'true')

  await page.getByTestId('course-link-c-alex.become-a-developer').click()
  await page.waitForURL(/\/u\/alex\/c\/become-a-developer$/)
  await expect(page.getByTestId('course-title')).toHaveText('Become a developer')
  const trails = page.locator('[data-testid^="course-trail-link-"]')
  await expect(trails).toHaveText(['Python foundations', 'My first portfolio'])
  await expect(page.getByTestId('course-next')).toContainText('Typing with mypy')
  await page.getByTestId('course-continue').click()
  await page.waitForURL(/\/tracks\/t-alex\.python-foundations$/)
  await expect(page.getByTestId('track-title')).toHaveText('Python foundations')

  // /courses/<id> of a public course moves to the pretty address.
  await go(page, '/courses/c-alex.become-a-developer')
  await page.waitForURL(/\/u\/alex\/c\/become-a-developer$/)
  expect(hydration).toEqual([])
})

test('create a course with the picker, reorder, edit and delete it', async ({ page }) => {
  await enterDemo(page)
  await page.getByTestId('home-new-course').click()
  await page.waitForURL(/\/courses\/new$/)

  // Nothing picked: the form asks for a name, then for a trail.
  await page.getByTestId('course-save').click()
  await expect(page.getByTestId('course-error')).toBeVisible()
  await page.getByTestId('course-title').fill('Job ready')
  await page.getByTestId('course-save').click()
  await expect(page.getByTestId('course-error')).toBeVisible()

  await page.getByTestId('course-goal').fill('Everything before the first interview.')
  await page.getByTestId('course-visibility-friends').click()
  await page.getByTestId('course-color-coral').click()

  // Search narrows the list; pick both of my trails.
  await page.getByTestId('course-search').fill('portf')
  await expect(page.locator('[data-testid^="course-pick-"]')).toHaveCount(1)
  await page.getByTestId('course-pick-t-alex.first-portfolio').click()
  await page.getByTestId('course-search').fill('')
  await page.getByTestId('course-pick-t-alex.python-foundations').click()
  const selected = page.locator('[data-testid^="course-selected-t-"]')
  await expect(selected).toHaveCount(2)
  await expect(selected.first()).toContainText('My first portfolio')
  await expect(page.getByTestId('course-count')).toHaveText('2 of 30')

  // Python first.
  await page.getByTestId('course-up-t-alex.python-foundations').click()
  await expect(selected.first()).toContainText('Python foundations')
  await expect(page.getByTestId('course-up-t-alex.python-foundations')).toBeDisabled()

  await page.getByTestId('course-save').click()
  await page.waitForURL(/\/courses\/c-[^/]+$/)
  await expect(page.getByTestId('course-title')).toHaveText('Job ready')
  await expect(page.getByTestId('course-goal')).toHaveText('Everything before the first interview.')
  await expect(page.locator('[data-testid^="course-trail-link-"]')).toHaveText(['Python foundations', 'My first portfolio'])
  // Both trails are visible to the friends who see this course, so no "hidden from some" note.
  await expect(page.getByTestId('course-owner-note')).toHaveCount(0)

  // Edit: rename, make public, take Python out.
  await page.getByTestId('course-edit').click()
  await page.waitForURL(/\/edit$/)
  await expect(page.getByTestId('course-title')).toHaveValue('Job ready')
  await page.getByTestId('course-title').fill('Portfolio sprint')
  await page.getByTestId('course-visibility-public').click()
  await page.getByTestId('course-remove-t-alex.python-foundations').click()
  await expect(page.locator('[data-testid^="course-selected-t-"]')).toHaveCount(1)
  await page.getByTestId('course-save').click()
  await page.waitForURL(/\/u\/alex\/c\/portfolio-sprint$/)
  await expect(page.locator('[data-testid^="course-trail-link-"]')).toHaveText(['My first portfolio'])

  // Delete: only the course goes; the trails stay.
  await page.getByTestId('course-delete').click()
  await page.getByRole('dialog').getByTestId('confirm-yes').click()
  await page.waitForURL(/\/tracks\?tab=courses$/)
  await expect(page.locator('[data-testid^="course-card-"]')).toHaveCount(1)
  await page.getByTestId('home-tab-trails').click()
  await expect(page.getByTestId('track-card-t-alex.python-foundations')).toBeVisible()
  await expect(page.getByTestId('track-card-t-alex.first-portfolio')).toBeVisible()
})

test('a signed-out visitor to a course signs in and comes back; an unknown course is a friendly message', async ({ page }) => {
  await go(page, '/u/alex/c/become-a-developer')
  await expect(page).toHaveURL(/\/login\?next=\/u\/alex\/c\/become-a-developer$/)
  await page.getByTestId('login-demo-enter').click()
  await page.waitForURL('**/u/alex/c/become-a-developer')
  await expect(page.getByTestId('course-title')).toHaveText('Become a developer')
  await go(page, '/courses/does-not-exist')
  await expect(page.getByTestId('course-not-found')).toBeVisible()
  await go(page, '/u/alex/c/nope')
  await expect(page.getByTestId('course-not-found')).toBeVisible()
})
