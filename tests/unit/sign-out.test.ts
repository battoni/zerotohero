// @vitest-environment nuxt
// Sign-out navigates without a reload, so per-account state kept in useState must be dropped.
import { describe, expect, it } from 'vitest'
import { AI_ABOUT_ME, AI_BUILD_DRAFT, emptyAiAboutMe, emptyAiBuildDraft } from '../../app/utils/ai-build'

describe('signOut', () => {
  it('clears the "Build with AI" answers, so the next account cannot see them', async () => {
    const draft = useState(AI_BUILD_DRAFT, emptyAiBuildDraft)
    draft.value = { ...emptyAiBuildDraft(), id: 'b-1', goal: 'Rust', research: 'notes' }
    const about = useState(AI_ABOUT_ME, emptyAiAboutMe)
    about.value = { loaded: true, text: 'Something private about me', saved: 'Something private about me' }
    const session = useSession()
    session.enterDemo()
    await session.signOut()
    expect(useState(AI_BUILD_DRAFT, emptyAiBuildDraft).value).toEqual(emptyAiBuildDraft())
    expect(useState(AI_ABOUT_ME, emptyAiAboutMe).value).toEqual(emptyAiAboutMe())
  })

  it('clears the collaboration counters, so the next account does not see the last one\'s', async () => {
    const { badges, total } = useCollabBadges()
    badges.value = { invites: 2, suggestions: 5 }
    const session = useSession()
    session.enterDemo()
    await session.signOut()
    expect(useCollabBadges().badges.value).toEqual({ invites: 0, suggestions: 0, requests: 0 })
    expect(total.value).toBe(0)
  })

  it('clears the bell\'s unread count (docs/spec-notifications.md, N7)', async () => {
    useNotifications().unread.value = 7
    const session = useSession()
    session.enterDemo()
    await session.signOut()
    expect(useNotifications().unread.value).toBe(0)
  })
})
