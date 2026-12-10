// TEMPORARY (2026-12-10): logs link-preview robots only, to debug missing WhatsApp cards.
// No cookies, no signed-in users. Remove once one WhatsApp request has been captured.
const BOT = /whatsapp|facebookexternalhit|facebot|meta-externalagent|slackbot|telegrambot|twitterbot|discordbot|linkedinbot/i

export default defineEventHandler((event) => {
  const ua = getHeader(event, 'user-agent') ?? ''
  if (!BOT.test(ua)) return
  const start = Date.now()
  const h = (name: string) => (getHeader(event, name) ?? '-').slice(0, 120)
  const base = { bot: ua.slice(0, 120), method: event.method, path: event.path.slice(0, 200), range: h('range'), accept: h('accept'), enc: h('accept-encoding'), lang: h('accept-language') }
  console.log('[bot-log] in', JSON.stringify(base))
  event.node.res.on('finish', () => {
    console.log('[bot-log] out', JSON.stringify({ ...base, status: event.node.res.statusCode, ms: Date.now() - start, type: event.node.res.getHeader('content-type') ?? '-' }))
  })
})
