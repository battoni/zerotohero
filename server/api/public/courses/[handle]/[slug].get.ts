// A public course by pretty URL (/u/<handle>/c/<slug>, docs/spec-courses.md), for signed-out
// visitors. Every other case, old addresses of hidden courses included, is the same 404.
export default defineEventHandler(async (event) => {
  const course = await readPublicCourseByPath(getRouterParam(event, 'handle') ?? '', getRouterParam(event, 'slug') ?? '')
  if (!course) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  return course
})
