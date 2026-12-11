// Dictation for "Build with AI" (docs/spec-ai-builds.md, B4, B15, B27): signed-in people only, a
// quota per person and for the whole app, then Groq's Whisper. GROQ_API_KEY is read here at runtime
// and never reaches the client bundle; without it the answer is 503 and the page offers typing only.
// The quota RPCs run with the Supabase secret key (runtime only, as in /api/tick): no API role may
// call them, so a throwaway account cannot drain the app-wide hour. The id passed is the one of
// the session verified just before, never one from the request.
import { serverSupabaseServiceRole, serverSupabaseUser } from '#supabase/server'
import { declaredLength, transcribe } from '../transcribe/transcribe'

export default defineEventHandler(async (event) => {
  setHeader(event, 'Cache-Control', 'no-store')
  const result = await transcribe({
    apiKey: process.env.GROQ_API_KEY,
    // getClaims verifies the session's JWT (signature, expiry), not just decodes it.
    claims: () => serverSupabaseUser(event),
    takeSlot: async (userId) => {
      const { data, error } = await serverSupabaseServiceRole(event).rpc('take_transcribe_slot', { p_user: userId })
      if (error) throw error
      return data === true
    },
    refundSlot: async (userId) => {
      const { error } = await serverSupabaseServiceRole(event).rpc('refund_transcribe_slot', { p_user: userId })
      if (error) throw error
    },
    contentLength: declaredLength(getHeader(event, 'content-length')),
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
