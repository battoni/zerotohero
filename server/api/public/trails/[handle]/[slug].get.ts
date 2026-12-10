// A public trail by pretty URL (docs/spec-pretty-urls.md), for signed-out visitors.
// Every other case, old addresses of hidden trails included, is the same 404.
export default defineEventHandler(async (event) => {
  const track = await readPublicTrailByPath(getRouterParam(event, 'handle') ?? '', getRouterParam(event, 'slug') ?? '')
  if (!track) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return track
})
