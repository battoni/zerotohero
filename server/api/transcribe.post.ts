// Dictation for "Build with AI" (docs/spec-ai-builds.md, B4, B15): signed-in people only, a quota
// per person and for the whole app, then Groq's Whisper. GROQ_API_KEY is read here at runtime and
// never reaches the client bundle; without it the answer is 503 and the page offers typing only.
import { serverSupabaseClient, serverSupabaseUser } from '#supabase/server'
import { transcribe } from '../transcribe/transcribe'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const result = await transcribe({
    apiKey: process.env.GROQ_API_KEY,
    // getClaims verifies the session's JWT (signature, expiry), not just decodes it.
    claims: () => serverSupabaseUser(event),
    takeSlot: async () => {
      const client = await serverSupabaseClient(event)
      const { data, error } = await client.rpc('take_transcribe_slot', {})
      if (error) throw error
      return data === true
    },
    contentLength: Number(getHeader(event, 'content-length') ?? 0) || 0,
    read: async () => {
      const parts = await readMultipartFormData(event) ?? []
      const audio = parts.find(p => p.name === 'audio')
      const lang = parts.find(p => p.name === 'lang')?.data.toString('utf8') ?? 'en'
      return { audio: audio ? { data: audio.data, type: audio.type ?? '' } : null, lang }
    },
  })
  setResponseStatus(event, result.status)
  return result.body
})
