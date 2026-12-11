import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AI_TARGETS, LANGUAGE_NAMES, MAX_PREFILL_URL, PROMPT_LIMITS, PROMPT_LOCALES, PROMPT_VARIABLES,
  aiLink, buildTrailPrompt, cleanAnswer, fillTemplate, mcpUrlFor,
} from '../../shared/utils/build-trail-prompt'
import { LIMITS, RESOURCE_COSTS, RESOURCE_KINDS, TRACK_COLORS, TRACK_VISIBILITIES, parseTrackList } from '../../shared/utils/track-list'
import { TOOL_NAMES } from '../../server/mcp/tools'

const template = (locale: string) => readFileSync(join(__dirname, '..', '..', 'shared', 'prompts', `build-trail.${locale}.md`), 'utf8')
const SITE = 'https://zerotohero.battoni.dev'
const GOAL = 'Rust for backend development'
const ABOUT = 'Five years of Python, 6 hours a week, no deadline.'

/** The single fenced block in a prompt: the list-format example. */
function exampleBlock(prompt: string): string {
  const blocks = [...prompt.matchAll(/```[a-z]*\n([\s\S]*?)```/g)]
  expect(blocks).toHaveLength(1)
  return blocks[0]![1]!
}

describe('fillTemplate', () => {
  it('replaces variables and keeps unknown ones empty', () => {
    expect(fillTemplate('Hi {{name}}, {{missing}}!', { name: 'Ana' })).toBe('Hi Ana, !')
  })

  it('keeps a {{#x}} section when x has text and a {{^x}} section when it is empty, without leftover lines', () => {
    const tpl = 'A\n{{#x}}\nhas {{x}}\n{{/x}}\n{{^x}}\nnone\n{{/x}}\nB'
    expect(fillTemplate(tpl, { x: 'it' })).toBe('A\nhas it\nB')
    expect(fillTemplate(tpl, { x: '' })).toBe('A\nnone\nB')
    expect(fillTemplate(tpl, { x: '   ' })).toBe('A\nnone\nB')
  })

  it('never expands braces the person typed', () => {
    expect(fillTemplate('{{goal}} / {{about}}', { goal: '{{about}}', about: 'x' })).toBe('{{about}} / x')
  })
})

describe('cleanAnswer', () => {
  it('trims, normalizes line breaks and cuts by characters', () => {
    expect(cleanAnswer('  a  \r\nb\r  ', 10)).toBe('a\nb')
    expect(cleanAnswer('🦀'.repeat(5), 3)).toBe('🦀🦀🦀')
  })
})

describe('build-trail prompts', () => {
  it('exist for every locale', () => {
    for (const l of PROMPT_LOCALES) expect(template(l).length).toBeGreaterThan(1000)
  })

  for (const locale of PROMPT_LOCALES) {
    describe(locale, () => {
      const tpl = template(locale)
      const full = buildTrailPrompt(tpl, { goal: GOAL, about: ABOUT, locale, siteUrl: `${SITE}/` })
      const noAbout = buildTrailPrompt(tpl, { goal: GOAL, about: '  ', locale, siteUrl: SITE })

      it('uses every variable and leaves no {{ behind', () => {
        for (const v of PROMPT_VARIABLES) expect(tpl).toContain(`{{${v}}}`)
        for (const p of [full, noAbout]) {
          expect(p).not.toContain('{{')
          expect(p).not.toContain('}}')
          expect(p).toContain(GOAL)
          expect(p).toContain(`${SITE}/mcp`)
          expect(p).toContain(`(${SITE})`)
          expect(p).toMatch(new RegExp(`(in|em) ${LANGUAGE_NAMES[locale]}\\.`))
        }
        expect(full).toContain(ABOUT)
      })

      it('reads naturally without an "about"', () => {
        expect(noAbout).not.toContain(ABOUT)
        // The section is still there, with a sentence instead of an empty line.
        const about = noAbout.split(/\n## /).find(s => /^(About me|Sobre mim)\n/.test(s))!
        expect(about.split('\n')[1]!.length).toBeGreaterThan(20)
        expect(noAbout).not.toMatch(/\n{3,}/)
        expect(full).not.toMatch(/\n{3,}/)
      })

      it('names only real MCP tools, create_trail among them', () => {
        const named = [...new Set([...tpl.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(m => m[1]!))]
          .filter(n => !['share_text'].includes(n))
        expect(named).toContain('create_trail')
        for (const n of named) expect(TOOL_NAMES).toContain(n)
      })

      it('states every limit, kind, cost, color and visibility the parser accepts', () => {
        for (const n of [LIMITS.phases, LIMITS.milestones, LIMITS.trackTitle, LIMITS.goal, LIMITS.phaseTitle, LIMITS.milestoneTitle,
          LIMITS.tag, LIMITS.notes, LIMITS.practice, LIMITS.doneWhen, LIMITS.resources, LIMITS.resourceTitle, LIMITS.shareText]) {
          expect(tpl).toMatch(new RegExp(`\\b${n}\\b`))
        }
        for (const w of [...RESOURCE_KINDS, ...RESOURCE_COSTS, ...TRACK_COLORS, ...TRACK_VISIBILITIES]) expect(tpl).toContain(w)
        expect(tpl).toContain('https://')
        expect(tpl).toContain('practice:')
        expect(tpl).toContain('done when:')
      })

      it('has a list-format example that "Paste a list" accepts without errors', () => {
        const { track, errors } = parseTrackList(exampleBlock(full))
        expect(errors).toEqual([])
        expect(track.title).toBeTruthy()
        expect(track.goal).toBeTruthy()
        expect(track.phases.length).toBeGreaterThanOrEqual(2)
        const ms = track.phases.flatMap(p => p.milestones)
        expect(ms.every(m => m.tag && m.date && m.notes && m.practice && m.doneWhen && m.resources?.length)).toBe(true)
        for (const r of ms.flatMap(m => m.resources ?? [])) expect(r.url).toMatch(/^https:\/\//)
      })
    })
  }

  it('name the same tools in both languages', () => {
    const tools = (l: string) => [...new Set([...template(l).matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map(m => m[1]!))].sort()
    expect(tools('pt-BR')).toEqual(tools('en'))
  })

  it('cap what the person typed', () => {
    const p = buildTrailPrompt(template('en'), { goal: 'g'.repeat(900), about: 'a'.repeat(2000), locale: 'en', siteUrl: SITE })
    expect(p).toContain('g'.repeat(PROMPT_LIMITS.goal))
    expect(p).not.toContain('g'.repeat(PROMPT_LIMITS.goal + 1))
    expect(p).not.toContain('a'.repeat(PROMPT_LIMITS.about + 1))
  })
})

describe('mcpUrlFor', () => {
  it('appends /mcp to the site, with or without a trailing slash', () => {
    expect(mcpUrlFor(SITE)).toBe(`${SITE}/mcp`)
    expect(mcpUrlFor(`${SITE}//`)).toBe(`${SITE}/mcp`)
  })
})

describe('aiLink', () => {
  it('prefills the prompt, URL-encoded', () => {
    const prompt = 'Olá & bem-vindo? #1\nlinha 2'
    for (const ai of ['claude', 'chatgpt'] as const) {
      const link = aiLink(ai, prompt)
      expect(link.prefilled).toBe(true)
      expect(link.url).toBe(`${AI_TARGETS[ai]}?q=${encodeURIComponent(prompt)}`)
      expect(new URL(link.url).searchParams.get('q')).toBe(prompt)
    }
    expect(aiLink('claude', 'x').url).toBe('https://claude.ai/new?q=x')
    expect(aiLink('chatgpt', 'x').url).toBe('https://chatgpt.com/?q=x')
  })

  it('falls back to the bare site when the link would be too long', () => {
    const link = aiLink('claude', 'x'.repeat(MAX_PREFILL_URL))
    expect(link).toEqual({ url: AI_TARGETS.claude, prefilled: false })
    expect(aiLink('chatgpt', 'x'.repeat(50), 40)).toEqual({ url: AI_TARGETS.chatgpt, prefilled: false })
  })

  it('fits a typical prompt in a link, in both languages, and not one with maxed-out answers', () => {
    for (const locale of PROMPT_LOCALES) {
      const typical = buildTrailPrompt(template(locale), { goal: GOAL, about: ABOUT, locale, siteUrl: SITE })
      for (const ai of ['claude', 'chatgpt'] as const) expect(aiLink(ai, typical).prefilled).toBe(true)
      const maxed = buildTrailPrompt(template(locale), { goal: 'ã'.repeat(500), about: 'é'.repeat(1000), locale, siteUrl: SITE })
      expect(aiLink('claude', maxed).prefilled).toBe(false)
    }
  })
})
