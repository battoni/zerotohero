// A small, safe Markdown subset for milestone notes (docs/spec-ai-trails.md, feature 1).
// Pure: it turns text into a token tree, and app/utils/markdown.ts renders that tree as
// VNodes, so every piece of text reaches the page as a text node (never v-html).
//
// Supported: paragraphs, line breaks, **bold**, *italic*, `code`, fenced code blocks,
// "- " / "* " / "1. " lists (one level of nesting), [text](https://…) links and bare
// http(s) URLs. Anything else, HTML included, stays plain text. Only http(s) links.

export type MdInline =
  | { type: 'text', text: string }
  | { type: 'br' }
  | { type: 'strong', children: MdInline[] }
  | { type: 'em', children: MdInline[] }
  | { type: 'code', text: string }
  | { type: 'link', href: string, children: MdInline[] }

export interface MdListItem {
  /** 0 for a top-level item, 1 for a nested one. */
  level: number
  children: MdInline[]
}

export type MdBlock =
  | { type: 'p', children: MdInline[] }
  | { type: 'pre', text: string }
  | { type: 'ul', items: MdListItem[] }
  | { type: 'ol', start: number, items: MdListItem[] }

const MAX_DEPTH = 4

/** http(s) only, parsable, no quotes, angle brackets or whitespace. */
export function safeHref(raw: string): string | null {
  if (!/^https?:\/\/[^\s"'<>`\\]+$/i.test(raw)) return null
  try {
    const u = new URL(raw)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (!u.hostname) return null
    return raw
  }
  catch {
    return null
  }
}

const ESCAPABLE = /[\\`*_[\]()#>!-]/

export function parseInline(src: string, opts: { links?: boolean, depth?: number } = {}): MdInline[] {
  const links = opts.links ?? true
  const depth = opts.depth ?? 0
  const out: MdInline[] = []
  let buf = ''
  const flush = () => {
    if (buf) out.push({ type: 'text', text: buf })
    buf = ''
  }
  const nested = (s: string, withLinks = links) =>
    depth >= MAX_DEPTH ? [{ type: 'text', text: s } as MdInline] : parseInline(s, { links: withLinks, depth: depth + 1 })

  let i = 0
  while (i < src.length) {
    const ch = src[i]!
    const rest = src.slice(i)
    let m: RegExpMatchArray | null

    if (ch === '\n') {
      flush()
      out.push({ type: 'br' })
      i += 1
      continue
    }
    if (ch === '\\' && i + 1 < src.length && ESCAPABLE.test(src[i + 1]!)) {
      buf += src[i + 1]
      i += 2
      continue
    }
    if (ch === '`' && (m = rest.match(/^`([^`\n]+)`/))) {
      flush()
      out.push({ type: 'code', text: m[1]! })
      i += m[0].length
      continue
    }
    if (rest.startsWith('**') && (m = rest.match(/^\*\*(?=\S)([^\n]*?\S)\*\*/))) {
      flush()
      out.push({ type: 'strong', children: nested(m[1]!) })
      i += m[0].length
      continue
    }
    if (ch === '*' && (m = rest.match(/^\*(?=[^\s*])([^*\n]*?[^\s*])\*(?!\*)/))) {
      flush()
      out.push({ type: 'em', children: nested(m[1]!) })
      i += m[0].length
      continue
    }
    if (ch === '[' && links && (m = rest.match(/^\[([^\]\n]+)\]\(([^)\s]+)\)/))) {
      const href = safeHref(m[2]!)
      if (href) {
        flush()
        out.push({ type: 'link', href, children: nested(m[1]!, false) })
      }
      else {
        // Not a link we open (javascript:, data:, relative…): the whole thing stays text.
        buf += m[0]
      }
      i += m[0].length
      continue
    }
    if ((ch === 'h' || ch === 'H') && links && (i === 0 || !/[\p{L}\p{N}/._-]/u.test(src[i - 1]!))
      && (m = rest.match(/^https?:\/\/[^\s<>"'`]+/i))) {
      // Trailing punctuation belongs to the sentence, not the address.
      const url = m[0].replace(/[.,;:!?)\]}]+$/, '')
      const href = safeHref(url)
      if (href) {
        flush()
        out.push({ type: 'link', href, children: [{ type: 'text', text: url }] })
        i += url.length
        continue
      }
    }
    buf += ch
    i += 1
  }
  flush()
  return out
}

const FENCE = /^\s{0,3}```/
const UL = /^(\s*)[-*+]\s+(.*)$/
const OL = /^(\s*)(\d{1,9})[.)]\s+(.*)$/

export function parseMarkdown(src: string | null | undefined): MdBlock[] {
  const lines = (src ?? '').replace(/\r\n?/g, '\n').split('\n')
  const blocks: MdBlock[] = []
  let para: string[] = []
  interface OpenList { type: 'ul' | 'ol', start: number, items: { level: number, lines: string[] }[], baseIndent: number }
  let list: OpenList | null = null

  const flushPara = () => {
    if (para.length) blocks.push({ type: 'p', children: parseInline(para.join('\n')) })
    para = []
  }
  const flushList = () => {
    if (list) {
      const items = list.items.map(it => ({ level: it.level, children: parseInline(it.lines.join('\n')) }))
      blocks.push(list.type === 'ul' ? { type: 'ul', items } : { type: 'ol', start: list.start, items })
    }
    list = null
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (FENCE.test(line)) {
      flushPara()
      flushList()
      const code: string[] = []
      i += 1
      while (i < lines.length && !FENCE.test(lines[i]!)) {
        code.push(lines[i]!)
        i += 1
      }
      blocks.push({ type: 'pre', text: code.join('\n') })
      continue
    }
    if (!line.trim()) {
      flushPara()
      flushList()
      continue
    }
    const ul = line.match(UL)
    const ol = ul ? null : line.match(OL)
    if (ul || ol) {
      flushPara()
      const type = ul ? 'ul' : 'ol'
      const indent = (ul ?? ol)![1]!.length
      const text = ul ? ul[2]! : ol![3]!
      const current = list as OpenList | null
      if (current && (current.type === type || indent > current.baseIndent)) {
        current.items.push({ level: indent > current.baseIndent ? 1 : 0, lines: [text] })
      }
      else {
        flushList()
        list = { type, start: ol ? Number(ol[2]) : 1, items: [{ level: 0, lines: [text] }], baseIndent: indent }
      }
      continue
    }
    const open = list as OpenList | null
    if (open) {
      // A plain line right under an item continues it.
      open.items.at(-1)!.lines.push(line.trim())
      continue
    }
    para.push(line.trim())
  }
  flushPara()
  flushList()
  return blocks
}
