<template>
  <section class="flex flex-col gap-5 rounded-card bg-surface p-5 shadow-soft lg:p-6" data-testid="settings-ai">
    <div>
      <h2 class="font-extrabold">{{ $t('settings.ai.title') }}</h2>
      <p class="mt-1 text-muted">{{ $t('settings.ai.lede') }}</p>
    </div>

    <!-- Two columns on a computer: how to connect | what is connected and what it did. -->
    <div class="grid gap-6 lg:grid-cols-2 lg:gap-8">
      <div class="flex min-w-0 flex-col gap-3">
        <h3 class="text-[13px] font-bold uppercase tracking-wider text-muted">{{ $t('settings.ai.howTitle') }}</h3>
        <div class="flex flex-col gap-1.5">
          <span class="label">{{ $t('settings.ai.urlLabel') }}</span>
          <div class="flex flex-wrap items-center gap-2">
            <code class="min-w-0 flex-1 rounded-xl bg-surface-2 px-3 py-2 text-sm break-all" data-testid="settings-ai-url">{{ mcpUrl }}</code>
            <UiBtn size="sm" data-testid="settings-ai-copy-url" @click="copy('url', mcpUrl)">{{ copied === 'url' ? $t('settings.ai.copied') : $t('settings.ai.copy') }}</UiBtn>
          </div>
        </div>
        <div class="flex flex-col gap-1.5">
          <span class="label">{{ $t('settings.ai.claudeAi') }}</span>
          <ol class="flex list-decimal flex-col gap-1 pl-5 text-sm">
            <li>{{ $t('settings.ai.claudeAiStep1') }}</li>
            <li>{{ $t('settings.ai.claudeAiStep2') }}</li>
            <li>{{ $t('settings.ai.claudeAiStep3') }}</li>
          </ol>
        </div>
        <div class="flex flex-col gap-1.5">
          <span class="label">{{ $t('settings.ai.claudeCode') }}</span>
          <div class="flex flex-wrap items-center gap-2">
            <code class="min-w-0 flex-1 rounded-xl bg-surface-2 px-3 py-2 text-sm break-all" data-testid="settings-ai-command">{{ command }}</code>
            <UiBtn size="sm" data-testid="settings-ai-copy-command" @click="copy('command', command)">{{ copied === 'command' ? $t('settings.ai.copied') : $t('settings.ai.copy') }}</UiBtn>
          </div>
        </div>
        <span class="sr-only" role="status">{{ copied ? $t('settings.ai.copied') : '' }}</span>
      </div>

      <div class="flex min-w-0 flex-col gap-5">
        <p v-if="mode === 'demo'" class="rounded-xl bg-sun-soft px-3 py-2 text-sm font-semibold" data-testid="settings-ai-demo">{{ $t('settings.ai.demo') }}</p>

        <template v-else>
          <div class="flex flex-col gap-2">
            <h3 class="text-[13px] font-bold uppercase tracking-wider text-muted">{{ $t('settings.ai.connected') }}</h3>
            <UiState :pending="grantsPending" :error="grantsError" :rows="1" @retry="loadGrants">
              <p v-if="!grants.length" class="text-sm text-muted" data-testid="settings-ai-none">{{ $t('settings.ai.none') }}</p>
              <ul v-else class="flex flex-col gap-2" data-testid="settings-ai-grants">
                <li v-for="g in grants" :key="g.client.id" class="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-2 px-3 py-2" data-testid="settings-ai-grant">
                  <div class="min-w-0">
                    <p class="font-bold break-words">{{ g.client.name || $t('settings.ai.unnamed') }}</p>
                    <p class="text-[13px] text-muted">{{ $t('settings.ai.since', { date: formatDate(g.granted_at, locale, { day: 'numeric', month: 'short', year: 'numeric' }) }) }}</p>
                  </div>
                  <UiBtn size="sm" variant="danger" data-testid="settings-ai-disconnect" @click="pendingRevoke = g">{{ $t('settings.ai.disconnect') }}</UiBtn>
                </li>
              </ul>
            </UiState>
            <p v-if="revokeError" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert">{{ $t('settings.ai.disconnectError') }}</p>
          </div>

          <div class="flex flex-col gap-2">
            <h3 class="text-[13px] font-bold uppercase tracking-wider text-muted">{{ $t('settings.ai.historyTitle') }}</h3>
            <UiState :pending="historyPending" :error="historyError" :rows="1" @retry="loadHistory">
              <p v-if="!history.length" class="text-sm text-muted" data-testid="settings-ai-history-empty">{{ $t('settings.ai.historyEmpty') }}</p>
              <ul v-else class="flex flex-col divide-y divide-line" data-testid="settings-ai-history">
                <li v-for="h in history" :key="h.id" class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm" data-testid="settings-ai-history-item">
                  <span class="min-w-0">
                    <span class="font-bold">{{ appName(h) }}</span>
                    {{ KNOWN_TOOLS.has(h.tool) ? $t(`settings.ai.tool.${h.tool}`) : h.tool }}
                    <NuxtLink v-if="h.trackPath" :to="localePath(h.trackPath)" class="font-semibold text-violet break-words">{{ h.targetTitle }}</NuxtLink>
                    <span v-else class="font-semibold break-words">{{ h.targetTitle }}</span>
                  </span>
                  <time class="text-[13px] text-muted" :datetime="h.createdAt">{{ relativeTime(h.createdAt, locale) }}</time>
                </li>
              </ul>
            </UiState>
          </div>
        </template>
      </div>
    </div>

    <UiConfirm
      :open="!!pendingRevoke"
      :title="$t('settings.ai.disconnectTitle', { name: pendingRevoke?.client.name || $t('settings.ai.unnamed') })"
      :body="$t('settings.ai.disconnectBody')"
      :confirm-label="$t('settings.ai.disconnectYes')"
      :busy="revoking"
      @confirm="revoke"
      @cancel="pendingRevoke = null"
    />
  </section>
</template>

<script setup lang="ts">
import type { OAuthGrant } from '@supabase/supabase-js'
import type { AiActivity } from '~~/shared/types/domain'

const KNOWN_TOOLS = new Set(['create_trail', 'update_trail', 'complete_milestone', 'reopen_milestone', 'copy_public_trail', 'create_course', 'update_course'])

const { mode } = useSession()
const repo = useRepo()
const config = useRuntimeConfig()
const { locale, t } = useI18n()
const localePath = useLocalePath()

const mcpUrl = computed(() => `${config.public.siteUrl.replace(/\/+$/, '')}/mcp`)
const command = computed(() => `claude mcp add --transport http zerotohero ${mcpUrl.value}`)

const copied = ref<'' | 'url' | 'command'>('')
let copiedTimer: ReturnType<typeof setTimeout> | undefined
async function copy(which: 'url' | 'command', text: string) {
  try {
    await navigator.clipboard.writeText(text)
    copied.value = which
    clearTimeout(copiedTimer)
    copiedTimer = setTimeout(() => (copied.value = ''), 2000)
  }
  catch {
    // Clipboard blocked: the text is on screen to copy by hand.
  }
}
onBeforeUnmount(() => clearTimeout(copiedTimer))

const grants = ref<OAuthGrant[]>([])
const grantsPending = ref(false)
const grantsError = ref<unknown>(null)
const history = ref<AiActivity[]>([])
const historyPending = ref(false)
const historyError = ref<unknown>(null)

async function loadGrants() {
  grantsPending.value = true
  grantsError.value = null
  try {
    const { data, error } = await useSupabaseClient().auth.oauth.listGrants()
    if (error) throw error
    grants.value = data ?? []
  }
  catch (e) {
    grantsError.value = e
  }
  finally {
    grantsPending.value = false
  }
}

async function loadHistory() {
  historyPending.value = true
  historyError.value = null
  try {
    history.value = await repo.aiActivity(30)
  }
  catch (e) {
    historyError.value = e
  }
  finally {
    historyPending.value = false
  }
}

/** The name stored with the row, else the name of a still-connected app, else a generic label. */
function appName(h: AiActivity) {
  return h.clientName || grants.value.find(g => g.client.id === h.clientId)?.client.name || t('settings.ai.unnamed')
}

const pendingRevoke = ref<OAuthGrant | null>(null)
const revoking = ref(false)
const revokeError = ref(false)

async function revoke() {
  const g = pendingRevoke.value
  if (!g) return
  revoking.value = true
  revokeError.value = false
  try {
    const { error } = await useSupabaseClient().auth.oauth.revokeGrant({ clientId: g.client.id })
    if (error) throw error
    grants.value = grants.value.filter(x => x.client.id !== g.client.id)
  }
  catch {
    revokeError.value = true
  }
  finally {
    revoking.value = false
    pendingRevoke.value = null
  }
}

onMounted(() => {
  if (mode === 'demo') return
  loadGrants()
  loadHistory()
})
</script>
