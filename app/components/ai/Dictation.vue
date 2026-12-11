<template>
  <div class="flex flex-col gap-1.5" data-testid="ai-dictation" :data-state="demo ? 'unavailable' : state">
    <p v-if="demo || state === 'unavailable'" class="text-[13px] text-muted" data-testid="ai-mic-unavailable">
      {{ $t(demo ? 'aiBuild.mic.demo' : 'aiBuild.mic.unavailable') }}
    </p>
    <template v-else>
      <div class="flex flex-wrap items-center gap-2.5">
        <button
          v-if="state !== 'processing' && state !== 'unsupported'"
          type="button"
          class="inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-bold transition-[filter,transform] active:scale-[.98]"
          :class="recording ? 'bg-coral text-on-color' : 'bg-violet-soft text-violet'"
          :aria-pressed="recording"
          data-testid="ai-mic"
          @mousedown.prevent
          @click="recording ? voice.stop() : voice.start()"
        >
          <span class="relative grid size-4 place-items-center" aria-hidden="true">
            <span v-if="recording" class="absolute inline-flex size-full rounded-full bg-current opacity-50 motion-safe:animate-ping" />
            <svg viewBox="0 0 24 24" class="relative size-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>
          </span>
          <template v-if="recording">{{ $t('aiBuild.mic.stop') }} · <span class="num" data-testid="ai-mic-clock">{{ clockLabel(seconds) }}</span></template>
          <template v-else>{{ $t('aiBuild.mic.start', { field: fieldLabel }) }}</template>
        </button>
      </div>
      <!-- Announces only changes of state. -->
      <p
        class="text-[13px] font-semibold" :class="state === 'error' || state === 'blocked' ? 'text-coral' : 'text-violet'"
        role="status" data-testid="ai-mic-status" :data-state="state"
      >
        {{ statusText }}
      </p>
      <p class="text-[13px] text-muted" data-testid="ai-mic-privacy">{{ $t('aiBuild.mic.privacy') }}</p>
    </template>
  </div>
</template>

<script setup lang="ts">
import { clockLabel, createVoiceRecorder, type VoiceEnv } from '~/utils/voice'

const props = defineProps<{
  /** Demo mode: no server to transcribe (B16). */
  demo: boolean
  /** Where the words will go, for the button label. */
  fieldLabel: string
  /** Tests inject a fake recorder and fetch. */
  env?: Partial<VoiceEnv>
}>()
const emit = defineEmits<{ transcript: [text: string], busy: [value: boolean] }>()
const { t, locale } = useI18n()

const voice = createVoiceRecorder({
  lang: () => (locale.value === 'pt-BR' ? 'pt' : 'en'),
  onText: text => emit('transcript', text),
  onBusy: busy => emit('busy', busy),
  env: props.env,
})
const { state, error, seconds } = voice
const recording = computed(() => state.value === 'recording')

const statusText = computed(() => {
  switch (state.value) {
    case 'recording': return t('aiBuild.mic.recording')
    case 'processing': return t('aiBuild.mic.processing')
    case 'blocked': return t('aiBuild.mic.blocked')
    case 'unsupported': return t('aiBuild.mic.unsupported')
    case 'error': return t(`aiBuild.mic.error.${error.value || 'generic'}`)
    default: return ''
  }
})

onBeforeUnmount(() => voice.dispose())
</script>
