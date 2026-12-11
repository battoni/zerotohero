import { expect, test } from '@playwright/test'
import { go } from './helpers'

// docs/spec-landing.md: every section, the CTAs, the demo button, reduced motion.
const SECTIONS = ['landing-hero', 'landing-trail', 'landing-paste', 'landing-evidence', 'landing-courses', 'landing-ai', 'landing-together', 'landing-notify', 'landing-showcase', 'landing-extras', 'landing-final']

for (const path of ['/', '/pt-BR']) {
  test(`landing renders every section (${path})`, async ({ page }) => {
    await go(page, path)
    for (const id of SECTIONS) {
      const section = page.getByTestId(id)
      await section.scrollIntoViewIfNeeded()
      await expect(section).toBeVisible()
    }
    await expect(page.locator('h1')).toHaveCount(1)
    // One h2 per section.
    expect(await page.locator('main h2').count()).toBe(SECTIONS.length - 1)
    // The strip mixes real public trails and courses (the demo seed), each linking to its pretty address.
    const showcase = page.getByTestId('landing-showcase')
    await expect(showcase.locator('[data-kind="trail"] [data-testid^="landing-showcase-link-"]').first()).toHaveAttribute('href', /\/u\/[a-z0-9_]+\/[a-z0-9-]+$/)
    const course = showcase.locator('[data-kind="course"]')
    await expect(course).toHaveCount(1)
    await expect(page.getByTestId('landing-showcase-link-c-luiza.frontend-the-long-game')).toHaveAttribute('href', /\/u\/luiza\/c\/frontend-the-long-game$/)
    await expect(page.getByTestId('landing-showcase-course-c-luiza.frontend-the-long-game')).toBeVisible()
    // The demo user's own course and trails are not on the strip.
    await expect(page.getByTestId('landing-showcase-c-alex.become-a-developer')).toHaveCount(0)
    // No horizontal scroll at the default width.
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  })
}

test('signed-out CTAs go to the login', async ({ page }) => {
  await go(page, '/')
  await page.getByTestId('landing-final-cta').scrollIntoViewIfNeeded()
  await expect(page.getByTestId('landing-final-cta')).toHaveAttribute('href', '/login')
  await page.getByTestId('landing-cta').click()
  await page.waitForURL('**/login')
})

test('signed-in visitors get their trails from the CTA', async ({ page }) => {
  await go(page, '/')
  await page.getByTestId('landing-demo').click()
  await page.waitForURL('**/tracks')
  await go(page, '/')
  await expect(page.getByTestId('landing-demo')).toHaveCount(0)
  await expect(page.getByTestId('landing-cta')).toHaveAttribute('href', '/tracks')
})

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } })
  test('fits a phone without horizontal scroll', async ({ page }) => {
    await go(page, '/pt-BR')
    for (const id of SECTIONS) await page.getByTestId(id).scrollIntoViewIfNeeded()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  })
})

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' })
  test('shows the final state of every illustration with nothing animating', async ({ page }) => {
    await go(page, '/')
    // Nothing waits for the viewport and nothing runs.
    expect(await page.locator('.lp-pending').count()).toBe(0)
    expect(await page.evaluate(() => document.getAnimations().filter(a => a.playState === 'running').length)).toBe(0)
    // Final states: the hero's last milestone ticked, the toast visible, the trail ring full to 67%.
    const hero = page.getByTestId('landing-hero')
    await expect(hero.locator('.lp-h-toast')).toHaveCSS('opacity', '1')
    await expect(hero.locator('.lp-t2-fill')).toHaveCSS('transform', 'none')
    await expect(page.getByTestId('landing-evidence').locator('.lp-ev-win')).toHaveCSS('opacity', '1')
    await expect(page.getByTestId('landing-notify').locator('.lp-nt-new')).toHaveCSS('opacity', '1')
    await expect(page.getByTestId('landing-together').locator('.lp-tg-together')).toHaveCSS('opacity', '1')
    await expect(page.getByTestId('landing-ai').locator('.lp-term-line').last()).toHaveCSS('opacity', '1')
    const offset = await page.locator('.lp-tr-ring').evaluate(el => getComputedStyle(el).strokeDashoffset)
    expect(Number.parseFloat(offset)).toBeCloseTo(33, 0)
    // The course ring full to 37% (11 of 30), and the counters on their last value.
    const course = await page.locator('.lp-co-ring').evaluate(el => getComputedStyle(el).strokeDashoffset)
    expect(Number.parseFloat(course)).toBeCloseTo(63, 0)
    for (const cls of ['.lp-nt-count', '.lp-nt-copied', '.lp-nt-votes']) {
      const y = await page.locator(cls).evaluate(el => new DOMMatrix(getComputedStyle(el).transform).m42)
      expect(y).toBeLessThan(0)
    }
  })
})
