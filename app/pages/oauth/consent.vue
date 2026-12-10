<template>
  <div class="mx-auto flex max-w-lg flex-col gap-5 pt-12">
    <h1 class="text-3xl font-black">{{ $t('consent.title') }}</h1>

    <p v-if="mode === 'demo'" class="rounded-card bg-sun-soft p-5 font-semibold" data-testid="consent-demo">{{ $t('consent.demo') }}</p>

    <UiState v-else :pending="pending" :error="loadError" :message="$t(loadError === 'invalid' ? 'consent.invalid' : 'consent.loadError')" :rows="2" @retry="load">
      <div v-if="details" class="flex flex-col gap-5 rounded-card bg-surface p-6 shadow-soft" data-testid="consent-card">
        <div class="flex items-center gap-3">
          <img v-if="logo" :src="logo" alt="" class="size-12 rounded-xl bg-surface-2 object-contain">
          <div class="min-w-0">
            <p class="text-xl font-extrabold break-words" data-testid="consent-client">{{ details.client.name || $t('consent.unnamed') }}</p>
            <a v-if="site" :href="site" target="_blank" rel="noopener noreferrer" class="text-sm font-semibold text-violet break-all">{{ siteLabel }}</a>
          </div>
        </div>
        <p class="text-muted">{{ $t('consent.lede', { name: details.client.name || $t('consent.unnamed') }) }}</p>
        <p v-if="redirectHost" class="rounded-xl bg-sun-soft px-3 py-2 text-sm font-semibold" data-testid="consent-redirect">
          {{ $t('consent.sendsTo') }} <span class="num break-all font-bold" data-testid="consent-redirect-host">{{ redirectHost }}</span>
        </p>

        <div class="flex flex-col gap-2">
          <h2 class="font-extrabold">{{ $t('consent.canTitle') }}</h2>
          <ul class="flex list-disc flex-col gap-1 pl-5" data-testid="consent-can">
            <li>{{ $t('consent.canRead') }}</li>
            <li>{{ $t('consent.canWrite') }}</li>
            <li class="font-semibold">{{ $t('consent.cannot') }}</li>
            <li>{{ $t('consent.reopenNote') }}</li>
            <li>{{ $t('consent.listNote') }}</li>
            <li>{{ $t('consent.history') }}</li>
          </ul>
        </div>

        <div v-if="scopes.length" class="flex flex-col gap-2">
          <h2 class="font-extrabold">{{ $t('consent.scopesTitle') }}</h2>
          <ul class="flex list-disc flex-col gap-1 pl-5 text-muted" data-testid="consent-scopes">
            <li v-for="s in scopes" :key="s">{{ KNOWN_SCOPES.has(s) ? $t(`consent.scope.${s}`) : s }}</li>
          </ul>
        </div>

        <p class="text-[13px] font-medium text-muted">{{ $t('consent.signedInAs', { email: details.user.email }) }}</p>

        <p v-if="actionError" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert" data-testid="consent-error">{{ $t('consent.actionError') }}</p>
        <div class="flex flex-wrap gap-2">
          <UiBtn variant="primary" :disabled="busy" data-testid="consent-allow" @click="decide('approve')">{{ $t('consent.allow') }}</UiBtn>
          <UiBtn variant="ghost" :disabled="busy" data-testid="consent-deny" @click="decide('deny')">{{ $t('consent.deny') }}</UiBtn>
        </div>
      </div>
      <p v-else-if="redirecting" class="text-center text-muted" data-testid="consent-redirecting">{{ $t('consent.redirecting') }}</p>
    </UiState>
  </div>
</template>

<script setup lang="ts">
import type { OAuthAuthorizationDetails } from '@supabase/supabase-js'

const { mode } = useSession()
const route = useRoute()
const supabase = useSupabaseClient()
const { t } = useI18n()
useHead({ title: () => t('consent.title') })

const KNOWN_SCOPES = new Set(['openid', 'email', 'profile', 'phone'])

const details = ref<OAuthAuthorizationDetails | null>(null)
const pending = ref(mode !== 'demo')
const loadError = ref<'' | 'invalid' | 'failed'>('')
const actionError = ref(false)
const busy = ref(false)
const redirecting = ref(false)

const authorizationId = computed(() => {
  const id = route.query.authorization_id
  return typeof id === 'string' && /^[\w-]{1,128}$/.test(id) ? id : null
})
const scopes = computed(() => (details.value?.scope ?? '').split(/\s+/).filter(Boolean))

const httpsUrl = (value: string | undefined) => {
  try {
    return value && new URL(value).protocol === 'https:' ? value : null
  }
  catch {
    return null
  }
}
const logo = computed(() => httpsUrl(details.value?.client.logo_uri))
const site = computed(() => httpsUrl(details.value?.client.uri))
const siteLabel = computed(() => (site.value ? new URL(site.value).host : ''))
/** Where Supabase sends the authorization code (the client's registered redirect URI). */
const redirectHost = computed(() => {
  const uri = details.value?.redirect_uri
  if (!uri) return ''
  try {
    const u = new URL(uri)
    return u.host || u.protocol.replace(/:$/, '')
  }
  catch {
    return ''
  }
})

/** Back to the AI app. The URL comes from Supabase Auth (the client's registered redirect URI); never a script URL. */
function leaveTo(url: string) {
  let parsed: URL
  try {
    parsed = new URL(url)
  }
  catch {
    return false
  }
  if (['javascript:', 'data:', 'vbscript:', 'file:', 'blob:'].includes(parsed.protocol)) return false
  redirecting.value = true
  details.value = null
  window.location.assign(parsed.href)
  return true
}

async function load() {
  if (mode === 'demo') return
  loadError.value = ''
  if (!authorizationId.value) {
    loadError.value = 'invalid'
    pending.value = false
    return
  }
  pending.value = true
  try {
    const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId.value)
    if (error || !data) {
      // 4xx: expired, already used or unknown. Anything else: worth a retry.
      loadError.value = error && 'status' in error && typeof error.status === 'number' && error.status >= 400 && error.status < 500 ? 'invalid' : 'failed'
      return
    }
    if ('authorization_id' in data) details.value = data
    // Already approved earlier: Supabase answers with the way back straight away.
    else if (!leaveTo(data.redirect_url)) loadError.value = 'invalid'
  }
  catch {
    loadError.value = 'failed'
  }
  finally {
    pending.value = false
  }
}

async function decide(action: 'approve' | 'deny') {
  if (!authorizationId.value) return
  actionError.value = false
  busy.value = true
  try {
    const { data, error } = action === 'approve'
      ? await supabase.auth.oauth.approveAuthorization(authorizationId.value, { skipBrowserRedirect: true })
      : await supabase.auth.oauth.denyAuthorization(authorizationId.value, { skipBrowserRedirect: true })
    if (error || !data?.redirect_url || !leaveTo(data.redirect_url)) actionError.value = true
  }
  catch {
    actionError.value = true
  }
  finally {
    busy.value = false
  }
}

onMounted(load)
</script>
