// GET /og/track/<id>.png: the preview card of a public trail. Anything else (private,
// friends-only, archived, unknown) gets the generic card with the same 200, so the
// response never tells whether the trail exists.
import { trackCard } from '../../../og/card'

export default defineEventHandler(async (event) => {
  const id = pngParam(event, 'file')
  if (id === null) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const lang = ogLang(event)
  const track = await readPublicTrack(id)
  const node = track
    ? trackCard({ title: track.title, emoji: track.emoji, color: track.color, handle: track.owner.handle, done: track.done, total: track.total })
    : null
  return sendCard(event, node, lang)
})
