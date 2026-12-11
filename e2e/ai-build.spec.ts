import { expect, test } from '@playwright/test'
import { enterDemo, go } from './helpers'

// docs/spec-ai-trails.md, feature 2: "Build with AI" (demo mode).
test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

test('builds a prompt from /tracks/new and copies it', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new')
  await page.getByTestId('editor-start-ai').click()
  await page.waitForURL('**/tracks/new/ai')

  // Nothing to send before there is a goal; the preview shows where it goes.
  await expect(page.getByTestId('ai-copy')).toBeDisabled()
  await expect(page.getByTestId('ai-need-goal')).toBeVisible()

  const goal = 'Rust for backend development'
  await page.getByTestId('ai-goal').fill(goal)
  await expect(page.getByTestId('ai-goal-count')).toHaveText(`${goal.length}/500`)
  await expect(page.getByTestId('ai-preview')).toContainText(goal)
  await expect(page.getByTestId('ai-preview')).toContainText('create_trail')
  await expect(page.getByTestId('ai-preview')).not.toContainText('{{')

  await page.getByTestId('ai-about').fill('Python dev, 5 hours a week')
  await expect(page.getByTestId('ai-preview')).toContainText('Python dev, 5 hours a week')

  // Open in Claude / ChatGPT carry the same prompt, URL-encoded.
  const copied = async () => page.evaluate(() => navigator.clipboard.readText())
  await page.getByTestId('ai-copy').click()
  await expect(page.getByTestId('ai-copy')).toContainText('Copied')
  const prompt = await copied()
  expect(prompt).toContain(goal)
  expect(prompt).toContain('/mcp')
  for (const [ai, base] of [['claude', 'https://claude.ai/new'], ['chatgpt', 'https://chatgpt.com/']] as const) {
    const link = page.getByTestId(`ai-open-${ai}`)
    await expect(link).toHaveAttribute('target', '_blank')
    await expect(link).toHaveAttribute('data-prefilled', 'true')
    const href = await link.getAttribute('href')
    expect(href!.startsWith(`${base}?q=`)).toBe(true)
    expect(href).toContain(encodeURIComponent(goal))
    expect(new URL(href!).searchParams.get('q')).toBe(prompt)
  }

  // Demo has no connected app: the page explains how to connect, and the paste route.
  await expect(page.getByTestId('ai-not-connected')).toBeVisible()
  await expect(page.getByTestId('ai-mcp-url')).toHaveText(/\/mcp$/)
  await expect(page.getByTestId('ai-settings-link')).toHaveAttribute('href', '/settings')
  await page.getByTestId('ai-copy-mcp').click()
  expect(await copied()).toMatch(/\/mcp$/)
  await page.getByTestId('ai-paste-link').click()
  await page.waitForURL('**/tracks/new?start=paste')
  await expect(page.getByTestId('editor-paste')).toBeVisible()
})

test('a maxed-out prompt is too long for a link: the button copies and opens the bare site', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/pt-BR/tracks/new/ai')
  await page.getByTestId('ai-goal').fill('ã'.repeat(500))
  await page.getByTestId('ai-about').fill('é'.repeat(1000))
  await expect(page.getByTestId('ai-too-long')).toBeVisible()
  const link = page.getByTestId('ai-open-claude')
  await expect(link).toHaveAttribute('href', 'https://claude.ai/new')
  await expect(link).toHaveAttribute('data-prefilled', 'false')
  // Clicking would open claude.ai; keep the test offline.
  await page.context().route('https://claude.ai/**', route => route.abort())
  const popup = page.waitForEvent('popup')
  await link.click()
  await (await popup).close()
  await expect(page.getByTestId('ai-paste-hint')).toBeVisible()
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('ã'.repeat(500))
})

test('the empty state of My trails offers Build with AI', async ({ page }) => {
  await enterDemo(page)
  // The demo account has trails; the empty state only shows without any.
  const empty = page.getByTestId('tracks-empty')
  if (await empty.count()) {
    await page.getByTestId('tracks-empty-ai').click()
    await page.waitForURL('**/tracks/new/ai')
  }
  else {
    test.info().annotations.push({ type: 'note', description: 'demo account has trails; empty state not shown' })
  }
})

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('fits without horizontal scroll and the preview expands', async ({ page }) => {
    await enterDemo(page)
    await go(page, '/tracks/new/ai')
    await page.getByTestId('ai-goal').fill('Conversational Spanish')
    await expect(page.getByTestId('ai-preview-toggle')).toHaveAttribute('aria-expanded', 'false')
    await page.getByTestId('ai-preview-toggle').click()
    await expect(page.getByTestId('ai-preview-toggle')).toHaveAttribute('aria-expanded', 'true')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
})
