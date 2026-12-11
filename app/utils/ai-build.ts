// "Build with AI" (docs/spec-ai-trails.md, feature 2).

/** useState key of the page's answers (goal, about me). Sign-out empties it: the next account in the browser must not see them. */
export const AI_BUILD_DRAFT = 'ai-build-draft'

export function emptyAiBuildDraft() {
  return { goal: '', about: '' }
}
