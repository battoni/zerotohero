import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  AI_TARGETS, LANGUAGE_NAMES, MAX_PREFILL_URL, PROMPT_LIMITS, PROMPT_LOCALES, PROMPT_VARIABLES,
  aiLink, buildTrailPrompt, cleanAnswer, fillTemplate, mcpUrlFor,
} from '../../shared/utils/build-trail-prompt'
import { FIELD_KEYWORDS, LIMITS, RESOURCE_COSTS, RESOURCE_KINDS, TRACK_COLORS, TRACK_VISIBILITIES, parseTrackList } from '../../shared/utils/track-list'
import { TOOL_NAMES, toolShape, type ToolName } from '../../server/mcp/tools'

const template = (locale: string) => readFileSync(join(__dirname, '..', '..', 'prompts', `build-trail.${locale}.md`), 'utf8')
const SITE = 'https://zerotohero.battoni.dev'
const GOAL = 'Rust for backend development'
const ABOUT = 'Five years of Python, 6 hours a week, no deadline.'

/** The single fenced block in a prompt: the list-format example. */
function exampleBlock(prompt: string): string {
  const blocks = [...prompt.matchAll(/```[a-z]*\n([\s\S]*?)```/g)]
  expect(blocks).toHaveLength(1)
  return blocks[0]![1]!
}

/** The list-format syntax section, up to its example. */
function syntaxSection(tpl: string): string {
  const from = tpl.search(/### (The list format|O formato de lista)\n/)
  const to = tpl.search(/\n(Example|Exemplo):\n/)
  expect(from).toBeGreaterThan(0)
  expect(to).toBeGreaterThan(from)
  return tpl.slice(from, to)
}

/** The comma-separated words after `label`, up to the sentence's end, without parentheticals. */
function listAfter(section: string, label: string): string[] {
  const at = section.indexOf(label)
  expect(at, label).toBeGreaterThanOrEqual(0)
  const rest = section.slice(at + label.length)
  const sentence = rest.slice(0, rest.search(/\.(\s|$)/))
  return sentence.replace(/\s*\([^)]*\)/g, '').split(',').map(w => w.trim())
}

const L = LIMITS
// Each limit sits right next to the field it limits.
const LIMIT_PHRASES: Record<string, string[]> = {
  'en': [
    `\`# Title\` (up to ${L.trackTitle} characters)`,
    `\`> Goal\` line (up to ${L.goal})`,
    `opens a phase (up to ${L.phaseTitle} characters). At most ${L.phases} phases.`,
    `opens a milestone (up to ${L.milestoneTitle} characters). At most ${L.milestones} milestones`,
    `\`#tag\` (starts with a letter, up to ${L.tag} characters)`,
    `[text](https://…) links), up to ${L.notes} characters.`,
    `Title up to ${L.resourceTitle} characters.`,
    `At most ${L.resources} per milestone`,
    `\`practice: …\` one line, up to ${L.practice} characters.`,
    `\`done when: …\` one line, up to ${L.doneWhen} characters.`,
  ],
  'pt-BR': [
    `\`# Título\` (até ${L.trackTitle} caracteres)`,
    `linha \`> Objetivo\` (até ${L.goal})`,
    `abre uma fase (até ${L.phaseTitle} caracteres). No máximo ${L.phases} fases.`,
    `abre um marco (até ${L.milestoneTitle} caracteres). No máximo ${L.milestones} marcos`,
    `\`#tag\` (começa com letra, até ${L.tag} caracteres)`,
    `links [texto](https://…)), até ${L.notes} caracteres.`,
    `Título com até ${L.resourceTitle} caracteres.`,
    `No máximo ${L.resources} por marco`,
    `\`practice: …\` numa linha só, até ${L.practice} caracteres.`,
    `\`done when: …\` numa linha só, até ${L.doneWhen} caracteres.`,
  ],
}
const SHARE_TEXT_PHRASE: Record<string, string> = {
  'en': `\`share_text\` (up to ${L.shareText} characters)`,
  'pt-BR': `\`share_text\` (até ${L.shareText} caracteres)`,
}
const LIST_LABELS: Record<string, { kinds: string, costs: string, colors: string, visibilities: string }> = {
  'en': { kinds: 'Kind is one of ', costs: 'Cost is one of ', colors: 'Colors: ', visibilities: 'Visibility: ' },
  'pt-BR': { kinds: 'Tipo é um destes: ', costs: 'Custo é um destes: ', colors: 'Cores: ', visibilities: 'Visibilidade: ' },
}
const APPROVAL_PHRASES: Record<string, { yes: string, neverDelete: string }> = {
  'en': { yes: 'Wait for my explicit yes.', neverDelete: 'Never delete anything.' },
  'pt-BR': { yes: 'Espere o meu "sim" explícito.', neverDelete: 'Nunca apague nada.' },
}
const UNVERIFIED: Record<string, string> = { 'en': '"(unverified)"', 'pt-BR': '"(não verificado)"' }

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
          expect(p).toContain(LANGUAGE_NAMES[locale])
        }
        expect(full).toContain(ABOUT)
      })

      it('names the saved build, with get_build and build_id, and the research and files only when given (docs/spec-ai-builds.md, B2, B7)', () => {
        const id = '40000000-0000-4000-8000-000000000001'
        const research = 'Rustlings and the Rust book look like the best start.'
        const withBuild = buildTrailPrompt(tpl, { goal: GOAL, about: ABOUT, locale, siteUrl: SITE, buildId: id })
        const inline = buildTrailPrompt(tpl, { goal: GOAL, about: ABOUT, locale, siteUrl: SITE, buildId: id, research, files: ['notes.md', 'syllabus  final.pdf'] })
        // The build line: the id, get_build and build_id together.
        const line = withBuild.split('\n').find(l => l.includes(id))!
        expect(line).toContain('`get_build`')
        expect(line).toContain('`build_id`')
        expect(withBuild).not.toContain(research)
        expect(full).not.toContain('get_build')
        expect(inline).toContain(`\n${research}\n`)
        expect(inline).toContain('\n- notes.md\n- syllabus final.pdf\n')
        for (const p of [withBuild, inline]) {
          expect(p).not.toContain('{{')
          expect(p).not.toMatch(/\n{3,}/)
        }
        // create_trail is told to send it, so the build links to the trail.
        expect(tpl.split('\n').some(l => l.includes('`build_id`') && l.includes('`create_trail`'))).toBe(true)
        // Short with a build and no inline research: it still fits a link.
        expect(aiLink('claude', withBuild).prefilled).toBe(true)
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
          .filter(n => !['share_text', 'build_id'].includes(n))
        expect(named).toContain('create_trail')
        for (const n of named) expect(TOOL_NAMES).toContain(n)
      })

      it('states each limit next to its field, so dropping or changing one fails', () => {
        for (const phrase of LIMIT_PHRASES[locale]!) expect(syntaxSection(tpl)).toContain(phrase)
        expect(tpl).toContain(SHARE_TEXT_PHRASE[locale])
      })

      it('lists exactly the kinds, costs, colors and visibilities the parser accepts', () => {
        const section = syntaxSection(tpl)
        const labels = LIST_LABELS[locale]!
        expect(listAfter(section, labels.kinds)).toEqual([...RESOURCE_KINDS])
        expect(listAfter(section, labels.costs)).toEqual([...RESOURCE_COSTS])
        expect(listAfter(section, labels.colors)).toEqual([...TRACK_COLORS])
        expect(listAfter(section, labels.visibilities)).toEqual([...TRACK_VISIBILITIES])
        expect(section).toContain('`practice: …`')
        expect(section).toContain('`done when: …`')
      })

      it('warns against starting a note line with any field keyword the parser recognizes', () => {
        const rule = syntaxSection(tpl).split('\n').find(l => l.includes('`>`') && l.includes('`practice:`'))
        expect(rule).toBeTruthy()
        for (const k of FIELD_KEYWORDS) expect(rule).toContain(`\`${k}:\``)
        // And each one really is read as a field, in any letter case.
        for (const k of FIELD_KEYWORDS) {
          const { track } = parseTrackList(`# T\n## P\n- [ ] M\n  ${k.toUpperCase()}: x`)
          const m = track.phases[0]!.milestones[0]!
          expect(m.notes ?? '').toBe('')
          expect(m.practice || m.doneWhen).toBe('x')
        }
      })

      it('names only argument names that the tools they go with accept', () => {
        // Outside the list-format section, every `word` that is not a tool name is an argument
        // of a tool named on the same line.
        const outside = tpl.replace(syntaxSection(tpl), '').replace(/```[\s\S]*?```/g, '')
        let checked = 0
        for (const line of outside.split('\n')) {
          const words = [...line.matchAll(/`([a-z_]+)`/g)].map(m => m[1]!)
          const isTool = (w: string): w is ToolName => (TOOL_NAMES as string[]).includes(w)
          const tools = words.filter(isTool)
          for (const arg of words.filter(w => !isTool(w))) {
            expect(tools.length, `\`${arg}\` has no tool on its line: ${line}`).toBeGreaterThan(0)
            expect(tools.some(t => arg in toolShape(t)), `\`${arg}\` is not an argument of ${tools.join(', ')}`).toBe(true)
            checked++
          }
        }
        // list, visibility and share_text (create_trail); list (update_trail).
        expect(checked).toBeGreaterThanOrEqual(4)
      })

      it('asks before every change after creation and never deletes', () => {
        const step6 = tpl.slice(tpl.indexOf('### 6.'), tpl.indexOf('### 7.'))
        expect(step6.length).toBeGreaterThan(200)
        for (const w of ['`update_trail`', '`get_trail_as_list`', '`complete_milestone`', '`list`']) expect(step6).toContain(w)
        expect(step6).toContain(APPROVAL_PHRASES[locale]!.yes)
        expect(step6).toContain(APPROVAL_PHRASES[locale]!.neverDelete)
      })

      it('writes the trail itself in the language, and marks unbrowsed links as unverified', () => {
        expect(tpl.match(/\{\{language\}\}/g)).toHaveLength(2)
        const last = full.trim().split('\n').at(-1)!
        expect(last.split(LANGUAGE_NAMES[locale]).length - 1).toBe(2)
        expect(tpl).toContain(UNVERIFIED[locale])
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
    const p = buildTrailPrompt(template('en'), { goal: 'g'.repeat(900), about: 'a'.repeat(5000), locale: 'en', siteUrl: SITE, buildId: 'b', research: 'r'.repeat(100_010) })
    expect(p).toContain('g'.repeat(PROMPT_LIMITS.goal))
    expect(p).not.toContain('g'.repeat(PROMPT_LIMITS.goal + 1))
    expect(p).toContain('a'.repeat(PROMPT_LIMITS.about))
    expect(p).not.toContain('a'.repeat(PROMPT_LIMITS.about + 1))
    expect(PROMPT_LIMITS).toEqual({ goal: 500, about: 4000, research: 100_000 })
    expect(p).not.toContain('r'.repeat(PROMPT_LIMITS.research + 1))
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
