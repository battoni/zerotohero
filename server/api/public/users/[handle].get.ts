// Someone with a public trail, and only their public trails, for signed-out visitors.
// Everyone else is the same 404.
export default defineEventHandler(async (event) => {
  const profile = await readPublicProfile(getRouterParam(event, 'handle') ?? '')
  if (!profile) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return profile
})
