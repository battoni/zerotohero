// A public course for signed-out visitors (docs/spec-courses.md), read with the anonymous
// client: its public trails only. Every other case is the same 404.
export default defineEventHandler(async (event) => {
  const course = await readPublicCourse(getRouterParam(event, 'id') ?? '')
  if (!course) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return course
})
