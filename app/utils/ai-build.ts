// "Build with AI" (docs/spec-ai-trails.md, feature 2; docs/spec-ai-builds.md).
import type { AiBuildFile } from '~~/shared/types/domain'

/** useState key of the page's draft. Sign-out empties it: the next account in the browser must not see it (B20). */
export const AI_BUILD_DRAFT = 'ai-build-draft'
/** useState key of the private "About me" as loaded on the page; sign-out empties it too. */
export const AI_ABOUT_ME = 'ai-about-me'

export interface AiBuildDraft {
  /** The saved build's id, made in the browser when the draft starts (B6); '' until then. */
  id: string
  goal: string
  research: string
  files: AiBuildFile[]
  /** The "include my research in the prompt" box (B7); null = follow the connection. */
  inlineResearch: boolean | null
  /** Legacy (B19): the per-build "about" of the first version, moved into "About me" once. */
  about?: string
}

export function emptyAiBuildDraft(): AiBuildDraft {
  return { id: '', goal: '', research: '', files: [], inlineResearch: null }
}

export interface AiAboutMeState {
  /** Loaded from the profile for this account. */
  loaded: boolean
  text: string
  /** What the profile holds, to save only when it changed. */
  saved: string
}

export function emptyAiAboutMe(): AiAboutMeState {
  return { loaded: false, text: '', saved: '' }
}
