// Real public trails and courses for the landing page (docs/spec-landing.md), read with the
// anonymous client. Always 200: an empty list hides the strip.
export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'public, s-maxage=300, stale-while-revalidate=3600')
  return await readPublicShowcase().catch(() => [])
})
