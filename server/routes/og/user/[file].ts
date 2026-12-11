// GET /og/user/<handle>.png[?lang=pt-BR]: the preview card of someone with a public
// trail or public course (docs/spec-courses.md, K23). Anyone else gets the generic card with the same 200.
import { fetchAvatar } from '../../../og/avatar'
import { pluralize, profileCard } from '../../../og/card'

export default defineEventHandler(async (event) => {
  const handle = pngParam(event, 'file')
  if (handle === null) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  const lang = ogLang(event)
  const data = await readPublicProfile(handle)
  const node = data
    ? profileCard({
        name: data.profile.displayName || data.profile.handle,
        handle: data.profile.handle,
        avatar: await fetchAvatar(data.profile.avatarUrl),
        trailsLabel: pluralize(ogMessages(lang).meta.profileDescription, data.tracks.length),
      })
    : null
  return sendCard(event, node, lang)
})
