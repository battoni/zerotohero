/**
 * Scroll reveal for a landing section (docs/spec-landing.md). Only a section that is
 * below the fold when the page mounts waits for the viewport ('pending'), then plays
 * ('in'). Everything else stays 'static': the final state, with no animation. No JS,
 * no IntersectionObserver or reduced motion → always 'static', so the page is complete.
 */
export type RevealState = 'static' | 'pending' | 'in'

export function useLandingReveal(el: Ref<HTMLElement | null>) {
  const state = ref<RevealState>('static')
  let io: IntersectionObserver | null = null

  onMounted(() => {
    const node = el.value
    if (!node || typeof IntersectionObserver === 'undefined') return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (node.getBoundingClientRect().top < window.innerHeight * 0.92) return
    state.value = 'pending'
    io = new IntersectionObserver((entries) => {
      if (!entries.some(e => e.isIntersecting)) return
      state.value = 'in'
      io?.disconnect()
      io = null
    }, { rootMargin: '0px 0px -18% 0px' })
    io.observe(node)
  })
  onBeforeUnmount(() => io?.disconnect())

  return state
}
