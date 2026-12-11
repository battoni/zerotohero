// Milestones with content (docs/spec-ai-trails.md, feature 1), in demo mode.
import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })

test('add notes, a link, practice and done-when in the editor, then see them in the milestone panel', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new')
  await page.getByTestId('editor-title').fill('Learn SQL')
  await page.getByTestId('editor-milestone-title-0-0').fill('Joins')

  await page.getByTestId('editor-content-toggle-0-0').click()
  await page.getByTestId('editor-notes-0-0').fill('Start with **inner joins**.\n\n- left\n- right\n\n<script>alert(1)</script>')
  await page.getByTestId('editor-practice-0-0').fill('Join three tables of a shop schema.')
  await page.getByTestId('editor-done-when-0-0').fill('You can explain a left join on a whiteboard.')

  // A link that is not https is refused with a message, and focus goes to it.
  await page.getByTestId('editor-add-resource-0-0').click()
  await page.getByTestId('editor-resource-title-0-0-0').fill('SQLBolt')
  await page.getByTestId('editor-resource-url-0-0-0').fill('http://sqlbolt.com')
  await page.getByTestId('editor-save').click()
  await expect(page.getByTestId('editor-error')).toBeVisible()
  await expect(page.getByTestId('editor-resource-url-0-0-0')).toBeFocused()
  await page.getByTestId('editor-resource-url-0-0-0').fill('sqlbolt.com/lesson/select_queries_introduction')
  await page.getByTestId('editor-resource-kind-0-0-0').click()
  await page.getByTestId('editor-resource-kind-0-0-0-option-course').click()
  await page.getByTestId('editor-resource-cost-0-0-0').click()
  await page.getByTestId('editor-resource-cost-0-0-0-option-free').click()
  await page.getByTestId('editor-add-resource-0-0').click()
  await page.getByTestId('editor-resource-title-0-0-1').fill('SQL book')
  await page.getByTestId('editor-resource-url-0-0-1').fill('https://example.com/sql-book')
  await page.getByTestId('editor-resource-kind-0-0-1').click()
  await page.getByTestId('editor-resource-kind-0-0-1-option-book').click()
  await page.getByTestId('editor-resource-cost-0-0-1').click()
  await page.getByTestId('editor-resource-cost-0-0-1-option-paid').click()
  await page.getByTestId('editor-save').click()

  await page.waitForURL(/\/tracks\/[^/]+$/)
  await expect(page.getByTestId('track-title')).toHaveText('Learn SQL')
  const row = page.locator('[data-testid^="milestone-indicators-"]').first()
  await expect(row.getByTestId('indicator-notes')).toBeVisible()
  await expect(row.getByTestId('indicator-resources')).toContainText('2')
  await expect(row.getByTestId('indicator-practice')).toBeVisible()

  await page.locator('[data-testid^="milestone-open-"]').first().click()
  const detail = page.getByTestId('milestone-detail')
  await expect(detail.getByTestId('milestone-notes').locator('strong')).toHaveText('inner joins')
  await expect(detail.getByTestId('milestone-notes').locator('li')).toHaveCount(2)
  // Raw HTML in notes is text, never markup.
  await expect(detail.getByTestId('milestone-notes')).toContainText('<script>alert(1)</script>')
  await expect(detail.locator('script')).toHaveCount(0)
  const link = detail.getByTestId('milestone-resource-0')
  await expect(link).toHaveAttribute('href', 'https://sqlbolt.com/lesson/select_queries_introduction')
  await expect(link).toHaveAttribute('target', '_blank')
  await expect(link).toHaveAttribute('rel', 'noopener noreferrer nofollow')
  await expect(detail.getByTestId('milestone-resource-cost-1')).toBeVisible()
  await expect(detail.getByTestId('milestone-practice')).toContainText('Join three tables')
  await expect(detail.getByTestId('milestone-done-when')).toContainText('left join on a whiteboard')

  // The completion flow still works from the panel.
  await detail.getByTestId('milestone-complete').click()
  await expect(page.getByTestId('complete-form')).toBeVisible()
  await page.getByTestId('evidence-kind-none').click()
  await page.getByTestId('complete-submit').click()
  await expect(page.getByTestId('celebrate')).toBeVisible()
  await page.getByTestId('celebrate-close').click()
  await expect(page.getByTestId('track-progress')).toHaveAttribute('aria-label', '100%')

  // Editing again keeps the content (the editor loads it back).
  await page.getByTestId('track-edit').click()
  await page.getByTestId('editor-content-toggle-0-0').click()
  await expect(page.getByTestId('editor-practice-0-0')).toHaveValue('Join three tables of a shop schema.')
  await expect(page.getByTestId('editor-resource-kind-0-0-1')).toHaveAttribute('data-value', 'book')
})

test('a pasted list with notes, links, practice and done-when fills the editor and the panel', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new')
  await page.getByTestId('editor-start-paste').click()
  await page.getByTestId('editor-paste').fill([
    '# Learn Docker',
    '## Basics',
    '- [ ] Images and containers #study',
    '  Containers are processes with **isolation**.',
    '  > [docs, free] Docker docs — https://docs.docker.com/get-started/',
    '  > [vídeo, grátis] Intro video | https://www.youtube.com/watch?v=abc',
    '  praticar: Run nginx and change its page.',
    '  pronto quando: You can explain image vs container.',
    '- [ ] Compose',
  ].join('\n'))
  await expect(page.getByTestId('editor-paste-errors')).toHaveCount(0)
  await page.getByTestId('editor-paste-apply').click()
  // The replaced phase leaves with a short transition.
  await expect(page.getByTestId('editor-content-toggle-0-0')).toHaveCount(1)
  await page.getByTestId('editor-content-toggle-0-0').click()
  await expect(page.getByTestId('editor-notes-0-0')).toHaveValue('Containers are processes with **isolation**.')
  await expect(page.getByTestId('editor-resource-kind-0-0-1')).toHaveAttribute('data-value', 'video')
  await page.getByTestId('editor-save').click()

  await page.waitForURL(/\/tracks\/[^/]+$/)
  await page.locator('[data-testid^="milestone-open-"]').first().click()
  const detail = page.getByTestId('milestone-detail')
  await expect(detail.getByTestId('milestone-resource-1')).toHaveAttribute('href', 'https://www.youtube.com/watch?v=abc')
  await expect(detail.getByTestId('milestone-practice')).toContainText('Run nginx')
  await expect(detail.getByTestId('milestone-done-when')).toContainText('image vs container')
  await page.getByRole('dialog').getByTestId('sheet-close').click()

  // A milestone without content opens to a short note, not empty sections.
  await page.locator('[data-testid^="milestone-open-"]').nth(1).click()
  await expect(page.getByTestId('milestone-empty')).toBeVisible()
  await expect(page.getByTestId('milestone-notes')).toHaveCount(0)
})

test('a bad link line in a pasted list is reported', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new')
  await page.getByTestId('editor-start-paste').click()
  await page.getByTestId('editor-paste').fill('# T\n- [ ] One\n  > [video, free] Old site — http://a.dev')
  await expect(page.getByTestId('editor-paste-errors')).toContainText('3')
})

test('someone else\'s public trail shows the content read-only', async ({ page }) => {
  await enterDemo(page)
  // The demo seeds Alex as a collaborator on this trail (feature 3); Ana only reads it.
  await go(page, '/settings?tab=demo')
  await page.getByTestId('settings-demo-as-ana').click()
  await go(page, '/u/luiza/vue-3-from-zero-to-senior')
  await expect(page.getByTestId('track-title')).toHaveText('Vue 3 from zero to senior')
  // First visit: the shared-link choice screen (docs/spec-join.md); she just looks around.
  await page.getByTestId('join-look').click()
  await page.getByRole('button', { name: /Composables that return refs/ }).click()
  const detail = page.getByTestId('milestone-detail')
  await expect(detail.getByTestId('milestone-notes')).toContainText('A composable is a function')
  await expect(detail.locator('[data-testid^="milestone-resource-"][href]')).toHaveCount(3)
  await expect(detail.getByTestId('milestone-practice')).toBeVisible()
  await expect(detail.getByTestId('milestone-done-when')).toBeVisible()
  await expect(detail.getByTestId('milestone-complete')).toHaveCount(0)
  await expect(detail.getByTestId('milestone-edit')).toHaveCount(0)
})
