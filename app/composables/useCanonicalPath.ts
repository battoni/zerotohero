/**
 * The address a page should be known by when it was opened at an older one
 * (docs/spec-pretty-urls.md): /tracks/<id> of a public trail, or an old slug or handle.
 * `from` is the route path it applies to, so it never outlives its page; app.vue points
 * canonical, hreflang alternates and og:url at `to` (a path without the locale prefix).
 */
export function useCanonicalOverride() {
  return useState<{ from: string, to: string } | null>('canonical-override', () => null)
}

export function unlocalizedPath(path: string): string {
  return path.replace(/^\/pt-BR(?=\/|$)/, '') || '/'
}

/** Declares the page's current address; nothing changes while it is the URL already. */
export function useCanonicalPath(target: () => string | null) {
  const route = useRoute()
  const state = useCanonicalOverride()
  const apply = () => {
    const to = target()
    state.value = to && to !== unlocalizedPath(route.path) ? { from: route.path, to } : null
  }
  apply()
  watch([target, () => route.path], apply)
}
