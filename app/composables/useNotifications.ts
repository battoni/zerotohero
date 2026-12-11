/**
 * The bell's unread count (docs/spec-notifications.md, N7): shared state, refreshed by the
 * layout on navigation, on window focus and every 60 s while the tab is visible, and by the
 * screens after they read something.
 */
export function useNotifications() {
  const unread = useState<number>('notifications-unread', () => 0)

  async function refresh() {
    if (import.meta.server) return
    try {
      unread.value = await useRepo().unreadNotifications()
    }
    catch {
      // A counter is a hint; the panel and the page still load on their own.
    }
  }

  function clear() {
    unread.value = 0
  }

  return { unread, refresh, clear }
}
