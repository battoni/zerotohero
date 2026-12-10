// The card fonts live in server/assets/fonts (SIL OFL 1.1, from Fontsource). The
// routes read them from Nitro's server assets; scripts read them from disk.
import type { CardFont } from './card'

const FILES: { file: string, name: CardFont['name'], weight: CardFont['weight'] }[] = [
  ...([600, 800, 900] as const).flatMap(weight => ['latin', 'latin-ext'].map(subset => ({
    file: `figtree-${subset}-${weight}-normal.woff`, name: 'Figtree' as const, weight,
  }))),
  { file: 'ibm-plex-mono-latin-500-normal.woff', name: 'IBM Plex Mono', weight: 500 },
]

export async function loadFonts(read: (file: string) => Promise<Uint8Array | null>): Promise<CardFont[]> {
  const fonts = await Promise.all(FILES.map(async (f) => {
    const data = await read(f.file)
    if (!data) throw new Error(`missing card font ${f.file}`)
    return { name: f.name, weight: f.weight, data }
  }))
  return fonts
}
