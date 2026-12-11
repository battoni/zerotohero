import type { CollabBadges } from '~~/shared/types/domain'

/**
 * In-app counters for collaborative trails (docs/spec-ai-trails.md, C16): invites waiting
 * for me, suggestions and requests to join (docs/spec-join.md) waiting on my trails. Shared
 * state, refreshed by the layout on navigation and by the screens after they change something.
 */
export function useCollabBadges() {
  const badges = useState<CollabBadges>('collab-badges', () => ({ invites: 0, suggestions: 0, requests: 0 }))
  const total = computed(() => badges.value.invites + badges.value.suggestions + badges.value.requests)

  async function refresh() {
    if (import.meta.server) return
    try {
      badges.value = await useRepo().collabBadges()
    }
    catch {
      // A counter is a hint; the screens still show everything.
    }
  }

  function clear() {
    badges.value = { invites: 0, suggestions: 0, requests: 0 }
  }

  return { badges, total, refresh, clear }
}
