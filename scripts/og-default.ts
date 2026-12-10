/**
 * Draws the generic link preview cards (docs/spec-previews.md) with the same
 * renderer as /og/track and /og/user, one per locale:
 *
 *   npm run og:default   # writes public/og-default.png and public/og-default.pt-BR.png
 *
 * Run it again after changing the slogan (meta.slogan) or the card design.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defaultCard, renderCard } from '../server/og/card'
import { loadFonts } from '../server/og/fonts'

const ROOT = join(import.meta.dirname, '..')
const fonts = await loadFonts(async file => readFileSync(join(ROOT, 'server', 'assets', 'fonts', file)))

for (const [locale, out] of [['en', 'og-default.png'], ['pt-BR', 'og-default.pt-BR.png']] as const) {
  const messages = JSON.parse(readFileSync(join(ROOT, 'i18n', 'locales', `${locale}.json`), 'utf8'))
  const png = await renderCard(defaultCard({ slogan: messages.meta.slogan }), fonts)
  if (png.length >= 300_000) throw new Error(`${out} is ${png.length} bytes; the limit is 300 KB`)
  writeFileSync(join(ROOT, 'public', out), png)
  console.log(`public/${out}: ${png.length} bytes`)
}
