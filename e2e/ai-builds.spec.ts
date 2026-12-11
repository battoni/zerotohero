import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

// docs/spec-ai-builds.md: the second round of "Build with AI" (demo mode).
test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

for (const width of [390, 768, 1024, 1440]) {
  test(`Copy, Claude and ChatGPT stay on one row at ${width}px, each label on one line (B1)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await enterDemo(page)
    await go(page, '/tracks/new/ai')
    await page.getByTestId('ai-goal').fill('Conversational Spanish')
    const ids = ['ai-copy', 'ai-open-claude', 'ai-open-chatgpt']
    const boxes = await Promise.all(ids.map(async id => (await page.getByTestId(id).boundingBox())!))
    for (const b of boxes) expect(Math.abs(b.y - boxes[0]!.y)).toBeLessThanOrEqual(1)
    const lines = await page.evaluate((list) => list.map((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`) as HTMLElement
      const style = getComputedStyle(el)
      return {
        // One line of text: the button is no taller than one line plus its padding.
        oneLine: el.clientHeight <= parseFloat(style.lineHeight) * 1.5 + parseFloat(style.paddingTop) + parseFloat(style.paddingBottom),
        overflow: el.scrollWidth > el.clientWidth + 1,
        name: el.getAttribute('aria-label'),
      }
    }), ids)
    for (const l of lines) {
      expect(l.oneLine).toBe(true)
      expect(l.overflow).toBe(false)
      expect(l.name).toBeTruthy()
    }
    // Claude and ChatGPT keep their names at every width.
    await expect(page.getByTestId('ai-open-claude')).toContainText('Claude')
    await expect(page.getByTestId('ai-open-chatgpt')).toContainText('ChatGPT')
    await expect(page.getByTestId('ai-copy')).toHaveAttribute('title', /.+/)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('a copied build shows in My trails, continues where it was, and deletes', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new/ai')
  // Demo: files and dictation say why they are off.
  await expect(page.getByTestId('ai-files-demo')).toBeVisible()
  await expect(page.getByTestId('ai-mic-unavailable')).toBeVisible()

  const id = await page.getByTestId('ai-build').getAttribute('data-build-id')
  await page.getByTestId('ai-goal').fill('Learn Go for APIs')
  await page.getByTestId('ai-research').fill('Tour of Go, then Let\'s Go by Alex Edwards.')
  await expect(page.getByTestId('ai-preview')).toContainText(id!)
  await page.getByTestId('ai-copy').click()
  await expect(page.getByTestId('ai-save-status')).toHaveAttribute('data-state', 'saved')

  await go(page, '/tracks')
  const card = page.getByTestId(`build-${id}`)
  await expect(card).toBeVisible()
  await expect(card).toHaveAttribute('data-status', 'open')
  await expect(card.getByTestId('build-goal')).toHaveText('Learn Go for APIs')

  // Continue on a fresh page load: everything comes from the saved build.
  await go(page, `/tracks/new/ai?build=${id}`)
  await expect(page.getByTestId('ai-goal')).toHaveValue('Learn Go for APIs')
  await expect(page.getByTestId('ai-research')).toHaveValue('Tour of Go, then Let\'s Go by Alex Edwards.')

  await go(page, '/tracks')
  await card.getByTestId('build-delete').click()
  await page.getByTestId('confirm-yes').filter({ visible: true }).click()
  await expect(card).toHaveCount(0)
})

test('"Paste a list" after a build links the new trail to it, and the build can be unlinked', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new/ai')
  const id = await page.getByTestId('ai-build').getAttribute('data-build-id')
  await page.getByTestId('ai-goal').fill('Docker basics')
  await page.getByTestId('ai-copy').click()
  await expect(page.getByTestId('ai-save-status')).toHaveAttribute('data-state', 'saved')

  // Reached without the build: offered, but not ticked (B33).
  await go(page, '/tracks/new?start=paste')
  await expect(page.getByTestId('paste-link-build')).toContainText('Docker basics')
  await expect(page.getByTestId('paste-link-build-check')).not.toBeChecked()
  // From the build (the link on "Build with AI" carries ?build=): ticked.
  await go(page, `/tracks/new?start=paste&build=${id}`)
  await expect(page.getByTestId('paste-link-build')).toContainText('Docker basics')
  await expect(page.getByTestId('paste-link-build-check')).toBeChecked()
  await page.getByTestId('editor-paste').fill(['# Docker basics', '## Start', '- Install Docker', '- Run hello-world'].join('\n'))
  await page.getByTestId('editor-paste-apply').click()
  await page.getByTestId('editor-save').click()
  await page.waitForURL(/\/tracks\/[^/]+$/)

  await go(page, '/tracks')
  const card = page.getByTestId(`build-${id}`)
  await expect(card).toHaveAttribute('data-status', 'linked')
  await expect(card.getByTestId('build-created')).toBeVisible()
  await expect(card.getByTestId('build-continue')).toHaveCount(0)
  // Unlink (B29): the build is open again, with "Continue"; the trail stays.
  await card.getByTestId('build-unlink').click()
  await expect(card).toHaveAttribute('data-status', 'open')
  await expect(card.getByTestId('build-continue')).toBeVisible()
  await expect(card.getByTestId('build-unlink')).toHaveCount(0)
})

test('a build linked to a trail opens that trail from "In progress with AI"', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new/ai')
  const id = await page.getByTestId('ai-build').getAttribute('data-build-id')
  await page.getByTestId('ai-goal').fill('Kubernetes basics')
  await page.getByTestId('ai-copy').click()
  await expect(page.getByTestId('ai-save-status')).toHaveAttribute('data-state', 'saved')
  await go(page, `/tracks/new?start=paste&build=${id}`)
  await page.getByTestId('editor-paste').fill(['# Kubernetes basics', '## Start', '- Install kind'].join('\n'))
  await page.getByTestId('editor-paste-apply').click()
  await page.getByTestId('editor-save').click()
  await page.waitForURL(/\/tracks\/[^/]+$/)
  await go(page, '/tracks')
  await page.getByTestId(`build-${id}`).getByTestId('build-open-trail').click()
  await expect(page.getByTestId('track-title')).toHaveText('Kubernetes basics')
})

test('"About me" lives in Settings › Profile and fills Build with AI', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/settings')
  await page.getByTestId('settings-about').fill('Backend dev, mornings only, free resources.')
  await page.getByTestId('settings-save').click()
  await expect(page.getByTestId('settings-save')).toBeEnabled()
  await go(page, '/tracks/new/ai')
  await expect(page.getByTestId('ai-about')).toHaveValue('Backend dev, mornings only, free resources.')
  await expect(page.getByTestId('ai-preview')).toContainText('Backend dev, mornings only, free resources.')
  // Edited here, it goes back to the profile.
  await page.getByTestId('ai-about').fill('Backend dev, evenings now.')
  await page.getByTestId('ai-goal').click()
  await expect(page.getByTestId('ai-about-status')).toHaveAttribute('data-state', 'saved')
  await go(page, '/settings')
  await expect(page.getByTestId('settings-about')).toHaveValue('Backend dev, evenings now.')
})
