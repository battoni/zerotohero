// A public trail for signed-out visitors (docs/spec-previews.md), read with the
// anonymous client. Every other case is the same 404.
export default defineEventHandler(async (event) => {
  const track = await readPublicTrack(getRouterParam(event, 'id') ?? '')
  if (!track) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return track
})
