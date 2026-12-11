// The header never wraps: logo and the right group share one row, and the tabs fit on one
// row of their own below lg (inline from lg), in both languages, from 320px up.
import { expect, test } from '@playwright/test'
import { go } from './helpers'

for (const locale of ['', '/pt-BR']) {
  for (const width of [320, 360, 390, 720, 900, 1280]) {
    test(`header stays on its rows at ${width}px ${locale || '/en'}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 })
      await go(page, `${locale}/`)
      await page.getByTestId('landing-demo').click()
      await page.waitForURL('**/tracks')
      await page.getByTestId('header-ideas').waitFor()
      const r = await page.evaluate(() => {
        const nav = document.querySelector('[data-testid=nav-main]')!
        const tops = new Set([...nav.querySelectorAll('a')].map(a => Math.round(a.getBoundingClientRect().top)))
        const mid = (s: string) => { const b = document.querySelector(s)!.getBoundingClientRect(); return b.top + b.height / 2 }
        return {
          navRows: tops.size,
          navFits: nav.scrollWidth <= nav.clientWidth + 1,
          topRow: Math.abs(mid('[data-testid=nav-home]') - mid('[data-testid=nav-profile]')) < 12,
          pageFits: document.documentElement.scrollWidth <= innerWidth,
        }
      })
      expect(r).toEqual({ navRows: 1, navFits: true, topRow: true, pageFits: true })
    })
  }
}
