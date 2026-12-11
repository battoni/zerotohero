// "Build with AI" (docs/spec-ai-trails.md, feature 2): fills the versioned prompt
// (prompts/build-trail.<locale>.md) and builds the "Open in Claude / ChatGPT" links.
// Pure functions — no Nuxt, no I/O; the page passes the template text in.
import { BUILD_LIMITS } from './ai-build'

export const PROMPT_LOCALES = ['en', 'pt-BR'] as const
export type PromptLocale = typeof PROMPT_LOCALES[number]

/** What the person types on the page; "about" is the private "About me" of the profile (docs/spec-ai-builds.md, B3). */
export const PROMPT_LIMITS = { goal: BUILD_LIMITS.goal, about: BUILD_LIMITS.aboutMe, research: BUILD_LIMITS.research } as const

/** {{language}}: the language the AI should answer in, written the way that language names itself. */
export const LANGUAGE_NAMES: Record<PromptLocale, string> = {
  'en': 'English',
  'pt-BR': 'português do Brasil',
}

export const PROMPT_VARIABLES = ['goal', 'about', 'language', 'mcp_url', 'site_url', 'build_id', 'research', 'files'] as const
export type PromptVariables = Record<typeof PROMPT_VARIABLES[number], string>

// `{{#name}}…{{/name}}` keeps its body when the variable is not empty, `{{^name}}…{{/name}}` when
// it is. The newline after each tag goes with it, so a dropped section leaves no blank line.
const SECTION = /\{\{([#^])(\w+)\}\}\n?([\s\S]*?)\{\{\/\2\}\}\n?/g
const VARIABLE = /\{\{(\w+)\}\}/g

/**
 * Fills a prompt template. One pass for sections, then one for variables, so text the person
 * typed (which may itself contain `{{…}}`) is inserted as is and never expanded.
 */
export function fillTemplate(template: string, vars: Partial<Record<string, string>>): string {
  const withSections = template.replace(SECTION, (_m, kind: string, name: string, body: string) => {
    const present = !!vars[name]?.trim()
    return (kind === '#') === present ? body : ''
  })
  return withSections.replace(VARIABLE, (_m, name: string) => vars[name] ?? '')
}

/** Trims, normalizes line breaks and cuts to `max` characters. */
export function cleanAnswer(value: string, max: number): string {
  const text = value.replace(/\r\n?/g, '\n').split('\n').map(l => l.trimEnd()).join('\n').trim()
  return [...text].slice(0, max).join('').trim()
}

export function siteBase(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, '')
}

export function mcpUrlFor(siteUrl: string): string {
  return `${siteBase(siteUrl)}/mcp`
}

export interface BuildTrailInput {
  goal: string
  about: string
  locale: PromptLocale
  siteUrl: string
  /** The saved build the prompt names (B2, B6); the AI reads it with get_build. */
  buildId?: string
  /** Research pasted inline (B7): only when the prompt carries it. */
  research?: string
  /** Names of the files to attach in the chat, listed when the research goes inline. */
  files?: string[]
}

/** The file list as the prompt shows it: one "- name" line each. */
export const fileLines = (names: string[]) => names.map(n => `- ${n.replace(/\s+/g, ' ').trim()}`).join('\n')

/** The prompt for one locale's template, with the person's answers filled in. */
export function buildTrailPrompt(template: string, input: BuildTrailInput): string {
  return fillTemplate(template, {
    goal: cleanAnswer(input.goal, PROMPT_LIMITS.goal),
    about: cleanAnswer(input.about, PROMPT_LIMITS.about),
    language: LANGUAGE_NAMES[input.locale],
    mcp_url: mcpUrlFor(input.siteUrl),
    site_url: siteBase(input.siteUrl),
    build_id: input.buildId ?? '',
    research: cleanAnswer(input.research ?? '', PROMPT_LIMITS.research),
    files: fileLines(input.files ?? []),
  })
}

export const AI_TARGETS = {
  claude: 'https://claude.ai/new',
  chatgpt: 'https://chatgpt.com/',
} as const
export type AiTarget = keyof typeof AI_TARGETS

/**
 * Longest prefilled link we hand out. Both sites sit behind CDNs that refuse request lines past
 * roughly 16 KB (HTTP 414); 14 000 leaves room for the browser's own headers and cookies.
 * Past it, the button copies the prompt and opens the site so the person pastes it.
 */
export const MAX_PREFILL_URL = 14_000

export interface AiLink {
  url: string
  /** The prompt rides in the URL; false = copy it and open the site to paste. */
  prefilled: boolean
}

export function aiLink(target: AiTarget, prompt: string, max: number = MAX_PREFILL_URL): AiLink {
  const base = AI_TARGETS[target]
  const url = `${base}?q=${encodeURIComponent(prompt)}`
  return url.length <= max ? { url, prefilled: true } : { url: base, prefilled: false }
}
