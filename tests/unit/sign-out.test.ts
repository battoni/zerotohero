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

  it('clears the collaboration counters, so the next account does not see the last one\'s', async () => {
    const { badges, total } = useCollabBadges()
    badges.value = { invites: 2, suggestions: 5 }
    const session = useSession()
    session.enterDemo()
    await session.signOut()
    expect(useCollabBadges().badges.value).toEqual({ invites: 0, suggestions: 0 })
    expect(total.value).toBe(0)
  })
})
