// GET /og/course/<id>.png[?lang=pt-BR]: the preview card of a public course (docs/spec-courses.md).
// Its numbers count only the course's public trails (K2). Anything else (private,
// friends-only, unknown) gets the generic card with the same 200.
import { courseCard, pluralize } from '../../../og/card'

export default defineEventHandler(async (event) => {
  const id = pngParam(event, 'file')
  if (id === null) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const lang = ogLang(event)
  const course = await readPublicCourse(id)
  const node = course
    ? courseCard({
        title: course.title, emoji: course.emoji, color: course.color, handle: course.owner.handle, done: course.done, total: course.total,
        label: pluralize(ogMessages(lang).course.cardLabel, course.trails.length),
      })
    : null
  return sendCard(event, node, lang)
})
