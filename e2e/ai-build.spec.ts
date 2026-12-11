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
  // Demo has no connected app, so the research goes in the prompt (docs/spec-ai-builds.md, B7).
  await page.getByTestId('ai-research').fill('Compared the Rust Book with Zero To Production.')
  await expect(page.getByTestId('ai-preview')).toContainText('Compared the Rust Book with Zero To Production.')
  await expect(page.getByTestId('ai-inline')).toBeChecked()

  // Open in Claude / ChatGPT carry the same prompt, URL-encoded.
  const copied = async () => page.evaluate(() => navigator.clipboard.readText())
  await page.getByTestId('ai-copy').click()
  await expect(page.getByTestId('ai-copy')).toHaveAttribute('data-copied', 'true')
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

  // Opening also copies, since an app or a sign-in screen can drop ?q=. Keep the test offline.
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.context().route('https://claude.ai/**', route => route.abort())
  const popup = page.waitForEvent('popup')
  await page.getByTestId('ai-open-claude').click()
  await (await popup).close()
  await expect(page.getByTestId('ai-paste-hint')).toHaveAttribute('data-kind', 'prefilled')
  expect(await copied()).toBe(prompt)

  // Demo has no connected app: the page explains how to connect, and the paste route.
  await expect(page.getByTestId('ai-not-connected')).toBeVisible()
  await expect(page.getByTestId('ai-mcp-url')).toHaveText(/\/mcp$/)
  await expect(page.getByTestId('ai-settings-link')).toHaveAttribute('href', '/settings?tab=ai')
  await page.getByTestId('ai-copy-mcp').click()
  expect(await copied()).toMatch(/\/mcp$/)
  await page.getByTestId('ai-paste-link').click()
  // The link names the build it comes from, so "Paste a list" ticks linking to it (B33).
  await page.waitForURL(/\/tracks\/new\?start=paste&build=[0-9a-f-]{36}$/)
  await expect(page.getByTestId('editor-paste')).toBeVisible()
})

test('a maxed-out prompt is too long for a link: the button copies and opens the bare site', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/pt-BR/tracks/new/ai')
  await page.getByTestId('ai-goal').fill('ã'.repeat(500))
  await page.getByTestId('ai-research').fill('é'.repeat(3000))
  await expect(page.getByTestId('ai-too-long')).toBeVisible()
  const link = page.getByTestId('ai-open-claude')
  await expect(link).toHaveAttribute('href', 'https://claude.ai/new')
  await expect(link).toHaveAttribute('data-prefilled', 'false')
  // Clicking would open claude.ai; keep the test offline.
  await page.context().route('https://claude.ai/**', route => route.abort())
  const popup = page.waitForEvent('popup')
  await link.click()
  await (await popup).close()
  await expect(page.getByTestId('ai-paste-hint')).toHaveAttribute('data-kind', 'paste')
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('ã'.repeat(500))
})

test('the empty state of My trails offers Build with AI', async ({ page }) => {
  await enterDemo(page)
  // The demo account starts with trails: delete them all through the UI to reach the empty state.
  const links = page.getByTestId('home-tracks').locator('[data-testid^="track-link-"]')
  for (let left = await links.count(); left > 0; left--) {
    await links.first().click()
    await page.getByTestId('track-delete').click()
    await page.getByTestId('confirm-yes').filter({ visible: true }).click()
    await page.waitForURL(/\/tracks$/)
    await expect(links).toHaveCount(left - 1)
  }
  await expect(page.getByTestId('tracks-empty')).toBeVisible()
  await page.getByTestId('tracks-empty-ai').click()
  await page.waitForURL('**/tracks/new/ai')
  await expect(page.getByTestId('ai-build')).toBeVisible()
})

test('signing out empties the draft, so the next account in the browser cannot see it', async ({ page }) => {
  await enterDemo(page)
  await go(page, '/tracks/new/ai')
  await page.getByTestId('ai-goal').fill('Rust')
  await page.getByTestId('ai-research').fill('Something private I found')
  // Client-side navigation all the way: a reload would reset the state anyway.
  await page.getByTestId('ai-settings-link').click()
  await page.getByTestId('settings-nav-account').click()
  await page.getByTestId('settings-signout').click()
  await page.waitForURL(url => new URL(url).pathname === '/')
  await page.getByTestId('landing-demo').click()
  await page.waitForURL('**/tracks')
  await page.getByTestId('home-new').click()
  await page.getByTestId('editor-start-ai').click()
  await page.waitForURL('**/tracks/new/ai')
  await expect(page.getByTestId('ai-goal')).toHaveValue('')
  await expect(page.getByTestId('ai-research')).toHaveValue('')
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

  test('reads in the same order it is laid out: questions, preview, send, connection', async ({ page }) => {
    await enterDemo(page)
    await go(page, '/tracks/new/ai')
    const ids = ['ai-goal', 'ai-preview', 'ai-copy', 'ai-not-connected']
    // DOM order...
    const domOrder = await page.evaluate((list) => {
      const els = list.map(id => document.querySelector(`[data-testid="${id}"]`)!)
      return els.every((el, i) => i === 0 || !!(els[i - 1]!.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING))
    }, ids)
    expect(domOrder).toBe(true)
    // ...matches the order on screen.
    const tops = await Promise.all(ids.map(async id => (await page.getByTestId(id).boundingBox())!.y))
    expect([...tops].sort((a, b) => a - b)).toEqual(tops)
    await expect(page.getByTestId('ai-preview')).toHaveAttribute('role', 'region')
  })
})
