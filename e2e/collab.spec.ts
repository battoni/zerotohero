// Collaborative trails (docs/spec-ai-trails.md, feature 3), in demo mode: the persona
// switch in Settings plays both sides of one collaboration in the same browser.
import { expect, test, type Page } from '@playwright/test'
import { enterDemo, go } from './helpers'

test.describe.configure({ mode: 'serial' })

const PYTHON = 't-alex.python-foundations'

async function seeAs(page: Page, handle: string) {
  await go(page, '/settings?tab=demo')
  await page.getByTestId(`settings-demo-as-${handle}`).click()
  await expect(page.getByTestId(`settings-demo-as-${handle}`)).toHaveAttribute('aria-pressed', 'true')
}

test('the owner invites, the friend joins, suggests and progresses; the owner edits and accepts', async ({ page }) => {
  await enterDemo(page)

  // Alex turns collaboration on for Python foundations and invites Lu.
  await go(page, `/tracks/${PYTHON}`)
  await expect(page.getByTestId('collab-off')).toBeVisible()
  await page.getByTestId('collab-toggle').click()
  await expect(page.getByTestId('collab-picker')).toBeVisible()
  await expect(page.getByTestId('collab-invite-bruno')).toHaveCount(0)
  await page.getByTestId('collab-invite-luiza').click()
  await expect(page.getByTestId('collab-invite-luiza')).toHaveCount(0)
  await page.locator('dialog[open]').getByTestId('sheet-close').click()
  await expect(page.getByTestId('collab-member-luiza')).toHaveAttribute('data-status', 'pending')

  // Lu sees the invite on My trails and joins.
  await seeAs(page, 'luiza')
  await go(page, '/tracks')
  await expect(page.getByTestId('nav-collab-badge')).toBeVisible()
  await page.getByTestId(`invite-accept-${PYTHON}`).click()
  await page.waitForURL(`**/tracks/${PYTHON}`)
  await expect(page.getByTestId('track-shared-badge')).toBeVisible()
  await expect(page.getByTestId('collab-member')).toBeVisible()
  await expect(page.getByTestId('track-edit')).toHaveCount(0)

  // She suggests a milestone in the first phase.
  await page.locator('[data-testid^="suggest-here-"]').first().click()
  await page.getByTestId('suggest-title').fill('Write tests with pytest')
  await page.getByTestId('suggest-add-resource').click()
  await page.getByTestId('suggest-resource-title-0').fill('pytest docs')
  await page.getByTestId('suggest-resource-url-0').fill('docs.pytest.org')
  // The kind menu inside the sheet: named by its label and value; Escape closes only the list.
  const kind = page.getByTestId('suggest-resource-kind-0')
  await expect(kind).not.toHaveAttribute('aria-label', /.*/)
  const kindName = await kind.evaluate(el => (el.getAttribute('aria-labelledby') ?? '').split(' ').map(id => document.getElementById(id)?.textContent?.trim()).join(' '))
  expect(kindName).toContain((await kind.innerText()).trim())
  await kind.click()
  await expect(page.getByTestId('suggest-resource-kind-0-list')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('suggest-resource-kind-0-list')).toHaveCount(0)
  await expect(page.getByTestId('suggest-form')).toBeVisible()
  await page.getByTestId('suggest-message').fill('Tests early make the rest easier.')
  await page.getByTestId('suggest-submit').click()
  await expect(page.getByTestId('suggest-form')).toHaveCount(0)
  await expect(page.getByTestId('track-notice')).toBeVisible()
  await expect(page.locator('[data-testid^="my-suggestion-"]')).toHaveAttribute('data-status', 'pending')

  // She completes one milestone of her own, with a note.
  await page.getByTestId('track-complete-next').click()
  await expect(page.getByTestId('evidence-kind-file')).toHaveCount(0)
  await page.getByTestId('evidence-kind-note').click()
  await page.getByTestId('evidence-note').fill('Did the exercises.')
  await page.getByTestId('complete-submit').click()
  await page.getByTestId('celebrate-close').click()
  await expect(page.getByTestId('together-luiza')).toHaveAttribute('data-pct', /^[1-9]/)

  // Back to Alex: the badge counts the suggestion; he edits it and accepts.
  await seeAs(page, 'alex')
  await expect(page.getByTestId('nav-collab-badge')).toBeVisible()
  await go(page, `/tracks/${PYTHON}`)
  const queue = page.getByTestId('collab-queue')
  await expect(queue).toBeVisible()
  const card = queue.locator('[data-kind="add_milestone"]')
  await expect(card.getByTestId('suggestion-message')).toBeVisible()
  await expect(card.getByTestId('diff-title').getByTestId('diff-after')).toContainText('Write tests with pytest')
  await card.locator('[data-testid^="suggestion-edit-"]').click()
  await expect(page.getByTestId('suggest-title')).toHaveValue('Write tests with pytest')
  await page.getByTestId('suggest-title').fill('Write tests with pytest from day one')
  await page.getByTestId('suggest-submit').click()
  await expect(page.getByTestId('collab-queue')).toHaveCount(0)
  await expect(page.getByTestId('track-notice')).toBeVisible()
  await expect(page.locator('[data-testid^="milestone-open-"]', { hasText: 'Write tests with pytest from day one' })).toBeVisible()

  // Together: both people, each with their own progress. Alex's own checkmarks did not move.
  await expect(page.getByTestId('together-alex')).toBeVisible()
  await expect(page.getByTestId('together-luiza')).toHaveAttribute('data-pct', /^[1-9]/)
  await expect(page.getByTestId('collab-member-luiza')).toHaveAttribute('data-status', 'accepted')

  // Lu sees her suggestion accepted with Alex's wording.
  await seeAs(page, 'luiza')
  await go(page, `/tracks/${PYTHON}`)
  await expect(page.locator('[data-testid^="my-suggestion-"]')).toHaveAttribute('data-status', 'accepted')
})

test('a member leaves, and the owner ends a collaboration', async ({ page }) => {
  await enterDemo(page)
  // Alex leaves Lu's Vue trail.
  await go(page, '/tracks')
  await expect(page.getByTestId('home-shared')).toBeVisible()
  await go(page, '/tracks/t-luiza.vue-zero-to-senior')
  await page.getByTestId('collab-leave').click()
  await page.locator('dialog[open]').getByTestId('confirm-yes').click()
  await page.waitForURL('**/tracks')
  await expect(page.getByTestId('home-shared')).toHaveCount(0)

  // Alex ends the collaboration on his portfolio trail: Ana and the queue go away.
  await go(page, '/tracks/t-alex.first-portfolio')
  await expect(page.getByTestId('collab-queue')).toBeVisible()
  await page.getByTestId('collab-toggle').click()
  await page.locator('dialog[open]').getByTestId('confirm-yes').click()
  await expect(page.getByTestId('collab-off')).toBeVisible()
  await expect(page.getByTestId('collab-queue')).toHaveCount(0)
  await expect(page.getByTestId('collab-together')).toHaveCount(0)
})

test('after switching persona, a full page load hydrates without mismatches', async ({ page }) => {
  await enterDemo(page)
  await seeAs(page, 'luiza')
  const mismatches: string[] = []
  page.on('console', (m) => {
    if (/hydration/i.test(m.text())) mismatches.push(m.text())
  })
  // The server has no persona (demo state lives in the browser); the first frame must match it.
  for (const path of ['/settings', '/u/luiza/vue-3-from-zero-to-senior', '/tracks/new', '/tracks', '/settings?tab=demo']) await go(page, path)
  await expect(page.getByTestId('settings-demo-as-luiza')).toHaveAttribute('aria-pressed', 'true')
  expect(mismatches).toEqual([])
})
