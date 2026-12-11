// @vitest-environment nuxt
// Sign-out navigates without a reload, so per-account state kept in useState must be dropped.
import { describe, expect, it } from 'vitest'
import { AI_BUILD_DRAFT, emptyAiBuildDraft } from '../../app/utils/ai-build'

describe('signOut', () => {
  it('clears the "Build with AI" answers, so the next account cannot see them', async () => {
    const draft = useState(AI_BUILD_DRAFT, emptyAiBuildDraft)
    draft.value = { goal: 'Rust', about: 'Something private about me' }
    const session = useSession()
    session.enterDemo()
    await session.signOut()
    expect(useState(AI_BUILD_DRAFT, emptyAiBuildDraft).value).toEqual({ goal: '', about: '' })
  })
})
