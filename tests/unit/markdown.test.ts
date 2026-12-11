// Safe Markdown for milestone notes: shared/utils/markdown.ts (tokens) and
// app/utils/markdown.ts (VNodes). Nothing ever becomes HTML except what the subset allows.
import { describe, expect, it } from 'vitest'
import { createSSRApp, h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { parseInline, parseMarkdown, safeHref } from '../../shared/utils/markdown'
import { markdownVNodes } from '../../app/utils/markdown'

const html = (src: string) => renderToString(createSSRApp({ render: () => h('div', markdownVNodes(src)) }))

describe('parseMarkdown', () => {
  it('splits paragraphs on blank lines and keeps single line breaks', () => {
    expect(parseMarkdown('one\ntwo\n\nthree')).toEqual([
      { type: 'p', children: [{ type: 'text', text: 'one' }, { type: 'br' }, { type: 'text', text: 'two' }] },
      { type: 'p', children: [{ type: 'text', text: 'three' }] },
    ])
  })

  it('reads bold, italic and inline code', () => {
    expect(parseInline('a **b** *c* `d*e*`')).toEqual([
      { type: 'text', text: 'a ' },
      { type: 'strong', children: [{ type: 'text', text: 'b' }] },
      { type: 'text', text: ' ' },
      { type: 'em', children: [{ type: 'text', text: 'c' }] },
      { type: 'text', text: ' ' },
      { type: 'code', text: 'd*e*' },
    ])
  })

  it('reads lists, numbered lists with their start, and one nesting level', () => {
    expect(parseMarkdown('- a\n  - a1\n- b\n\n3. x\n4. y')).toEqual([
      { type: 'ul', items: [
        { level: 0, children: [{ type: 'text', text: 'a' }] },
        { level: 1, children: [{ type: 'text', text: 'a1' }] },
        { level: 0, children: [{ type: 'text', text: 'b' }] },
      ] },
      { type: 'ol', start: 3, items: [
        { level: 0, children: [{ type: 'text', text: 'x' }] },
        { level: 0, children: [{ type: 'text', text: 'y' }] },
      ] },
    ])
  })

  it('keeps fenced code verbatim, Markdown and all', () => {
    expect(parseMarkdown('```ts\nconst a = **1**\n<b>x</b>\n```\nafter')).toEqual([
      { type: 'pre', text: 'const a = **1**\n<b>x</b>' },
      { type: 'p', children: [{ type: 'text', text: 'after' }] },
    ])
  })

  it('links [text](https://…) and bare URLs, leaving trailing punctuation out', () => {
    expect(parseInline('[Guide](https://vuejs.org/guide/) and https://a.dev/x.')).toEqual([
      { type: 'link', href: 'https://vuejs.org/guide/', children: [{ type: 'text', text: 'Guide' }] },
      { type: 'text', text: ' and ' },
      { type: 'link', href: 'https://a.dev/x', children: [{ type: 'text', text: 'https://a.dev/x' }] },
      { type: 'text', text: '.' },
    ])
  })

  it('honours backslash escapes', () => {
    expect(parseInline('\\*not italic\\*')).toEqual([{ type: 'text', text: '*not italic*' }])
  })

  it('handles empty and null input', () => {
    expect(parseMarkdown('')).toEqual([])
    expect(parseMarkdown(null)).toEqual([])
  })
})

describe('safeHref', () => {
  it('accepts http(s) and refuses everything else', () => {
    expect(safeHref('https://a.dev/x?y=1')).toBe('https://a.dev/x?y=1')
    expect(safeHref('http://a.dev')).toBe('http://a.dev')
    for (const bad of ['javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<b>', 'vbscript:x', '//a.dev', '/relative', 'https://a.dev/"onmouseover="x', 'https://', 'https://a.dev/<x>']) {
      expect(safeHref(bad), bad).toBeNull()
    }
  })
})

describe('markdownVNodes rendering (XSS attempts stay text)', () => {
  it('renders the subset as the expected tags', async () => {
    const out = await html('**b** *i* `c`\n\n- one\n\n[Guide](https://vuejs.org)')
    expect(out).toContain('<strong class="font-extrabold">b</strong>')
    expect(out).toContain('<em>i</em>')
    expect(out).toMatch(/<code[^>]*>c<\/code>/)
    expect(out).toMatch(/<ul[^>]*><li>one<\/li><\/ul>/)
    expect(out).toContain('href="https://vuejs.org" target="_blank" rel="noopener noreferrer nofollow"')
  })

  it('escapes raw HTML tags and attributes', async () => {
    const out = await html('<img src=x onerror="alert(1)"> <script>alert(1)</script> <a href="javascript:alert(1)">x</a>')
    expect(out).not.toMatch(/<img|<script|<a href="javascript/i)
    expect(out).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
    expect(out).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('never links javascript:, data: or relative targets', async () => {
    const out = await html('[click](javascript:alert(1)) [d](data:text/html;base64,PHNjcmlwdD4=) [r](/settings) javascript:alert(1)')
    expect(out).not.toContain('<a')
    expect(out).toContain('[click](javascript:alert(1))')
  })

  it('cannot break out of the href attribute', async () => {
    const out = await html('[x](https://a.dev/"onmouseover="alert(1)) https://a.dev/"><svg/onload=alert(1)>')
    expect(out).not.toMatch(/onmouseover="alert|<svg/i)
    expect(out).toContain('&lt;svg/onload=alert(1)&gt;')
  })

  it('keeps HTML inside code blocks as text', async () => {
    const out = await html('```\n<iframe src="https://evil.dev"></iframe>\n```')
    expect(out).not.toContain('<iframe')
    expect(out).toContain('&lt;iframe src=&quot;https://evil.dev&quot;&gt;&lt;/iframe&gt;')
  })

  it('does not nest links inside link text', async () => {
    const out = await html('[see https://b.dev](https://a.dev)')
    expect(out.match(/<a /g)).toHaveLength(1)
  })
})
