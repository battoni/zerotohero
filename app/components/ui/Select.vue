<template>
  <button
    :id="triggerId"
    ref="trigger"
    type="button"
    role="combobox"
    aria-haspopup="listbox"
    :aria-expanded="open"
    :aria-controls="open ? listId : undefined"
    :aria-activedescendant="open && active >= 0 ? optionId(active) : undefined"
    :disabled="disabled"
    :data-value="model ?? ''"
    v-bind="buttonAttrs()"
    :aria-labelledby="labelledBy()"
    class="ui-select flex h-(--control-h) w-full max-w-[550px] min-w-0 items-center justify-between gap-2 text-left text-ink transition-[box-shadow] disabled:opacity-50"
    :class="variant === 'pill' ? 'rounded-full bg-surface-2 pl-4 pr-3 text-[13px] font-semibold' : 'rounded-xl bg-surface-2 px-3 text-sm font-medium'"
    @click="toggle"
    @keydown="onTriggerKey"
  >
    <span :id="valueId" class="truncate" :class="{ 'text-muted': selectedIndex < 0 }">{{ selectedIndex >= 0 ? options[selectedIndex]!.label : (placeholder ?? '') }}</span>
    <svg class="size-4 shrink-0 text-muted transition-transform motion-reduce:transition-none" :class="{ 'rotate-180': open }" viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="m5 7.5 5 5 5-5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    </svg>
  </button>
  <span v-if="ariaLabel()" :id="labelId" hidden>{{ ariaLabel() }}</span>
  <ul
    v-if="open"
    :id="listId"
    ref="list"
    role="listbox"
    tabindex="-1"
    :popover="popoverMode"
    :aria-labelledby="listLabelledBy()"
    class="ui-select-list fixed z-50 m-0 overflow-y-auto overscroll-contain rounded-2xl border border-line bg-surface p-1.5 text-ink shadow-soft"
    :style="place"
    :data-testid="testid ? `${testid}-list` : undefined"
    @mousedown.prevent
    @click.prevent
  >
    <li
      v-for="(o, i) in options"
      :id="optionId(i)"
      :key="String(o.value)"
      role="option"
      :aria-selected="i === selectedIndex"
      class="flex cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-sm"
      :class="[i === active ? 'bg-surface-2' : '', i === selectedIndex ? 'font-bold text-violet' : 'font-medium']"
      :data-testid="testid ? `${testid}-option-${o.value ?? 'none'}` : undefined"
      @mousemove="active = i"
      @click.prevent="choose(i)"
    >
      <span class="min-w-0 break-words">{{ o.label }}</span>
      <svg v-if="i === selectedIndex" class="size-4 shrink-0" viewBox="0 0 20 20" fill="none" aria-hidden="true">
        <path d="m4.5 10.5 3.5 3.5 7.5-8" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </li>
  </ul>
</template>

<script setup lang="ts" generic="T extends string | null">
/**
 * The app's dropdown: a combobox button and a listbox (no native <select>). Attributes
 * (data-testid, class) go on the button; each option is `${testid}-option-${value}`.
 * The list opens in the top layer when the browser has popovers, so a sheet never clips it.
 * An aria-label or aria-labelledby given to it never hides the value: the button is named by
 * aria-labelledby = the label (a hidden span for an aria-label) + the visible value, so a screen
 * reader says "Kind Video". Inside a <label>, the label names it natively, value included.
 * Escape closes only the list: the keydown is cancelled and stopped, so a <dialog> around it
 * (UiSheet) stays open.
 */
defineOptions({ inheritAttrs: false })

const props = withDefaults(defineProps<{
  options: { value: T, label: string }[]
  placeholder?: string
  disabled?: boolean
  variant?: 'field' | 'pill'
}>(), { placeholder: undefined, disabled: false, variant: 'field' })
const model = defineModel<T>({ required: true })
const emit = defineEmits<{ change: [value: T] }>()

const attrs = useAttrs()
const testid = computed(() => attrs['data-testid'] as string | undefined)
const uid = useId()
const triggerId = computed(() => (attrs.id as string | undefined) ?? `select-${uid}`)
const listId = `select-list-${uid}`
const labelId = `select-label-${uid}`
const valueId = `select-value-${uid}`
// Functions, not computeds: attrs is not reactive, but a change of attrs re-renders.
const ariaLabel = () => attrs['aria-label'] as string | undefined
const buttonAttrs = () => {
  const { 'aria-label': _label, 'aria-labelledby': _labelledBy, ...rest } = attrs
  return rest
}
/** The label (the ids given, or the hidden span of an aria-label), then the value. */
const labelIds = () => (attrs['aria-labelledby'] as string | undefined) ?? (ariaLabel() ? labelId : undefined)
const labelledBy = () => (labelIds() ? `${labelIds()} ${valueId}` : undefined)
const listLabelledBy = () => labelIds() ?? triggerId.value
const optionId = (i: number) => `select-${uid}-o${i}`

const trigger = ref<HTMLButtonElement | null>(null)
const list = ref<HTMLUListElement | null>(null)
const open = ref(false)
const active = ref(-1)
const place = ref<Record<string, string>>({})
const popoverMode = import.meta.client && typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype ? 'manual' : undefined

let typed = ''
let typedAt = 0
const selectedIndex = computed(() => props.options.findIndex(o => o.value === model.value))

function position() {
  const t = trigger.value
  if (!t) return
  const r = t.getBoundingClientRect()
  const vh = window.innerHeight
  const below = vh - r.bottom - 8
  const above = r.top - 8
  const up = below < 200 && above > below
  const max = Math.max(120, Math.min(320, up ? above : below))
  const width = Math.max(r.width, 180)
  const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
  place.value = {
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${max}px`,
    ...(up ? { bottom: `${vh - r.top + 6}px`, top: 'auto' } : { top: `${r.bottom + 6}px`, bottom: 'auto' }),
  }
}

async function show(at?: number) {
  if (props.disabled || open.value) return
  position()
  typed = ''
  open.value = true
  active.value = at ?? Math.max(selectedIndex.value, 0)
  await nextTick()
  const el = list.value as (HTMLUListElement & { showPopover?: () => void }) | null
  if (popoverMode) el?.showPopover?.()
  scrollActive()
}

function close(focus = true) {
  if (!open.value) return
  open.value = false
  if (focus) trigger.value?.focus()
}

function toggle() {
  if (open.value) close()
  else show()
}

function choose(i: number) {
  const o = props.options[i]
  if (!o) return
  if (open.value) typed = ''
  if (o.value !== model.value) {
    model.value = o.value
    emit('change', o.value)
  }
  close()
}

function scrollActive() {
  if (active.value < 0) return
  document.getElementById(optionId(active.value))?.scrollIntoView?.({ block: 'nearest' })
}

function move(to: number) {
  const n = props.options.length
  if (!n) return
  active.value = Math.max(0, Math.min(n - 1, to))
  nextTick(scrollActive)
}

function typeAhead(ch: string) {
  const now = Date.now()
  typed = now - typedAt > 700 ? ch : typed + ch
  typedAt = now
  const n = props.options.length
  const from = typed.length === 1 ? active.value + 1 : Math.max(active.value, 0)
  for (let k = 0; k < n; k++) {
    const i = (from + k) % n
    if (props.options[i]!.label.toLocaleLowerCase().startsWith(typed.toLocaleLowerCase())) {
      if (open.value) move(i)
      else choose(i)
      return
    }
  }
}

function onTriggerKey(e: KeyboardEvent) {
  const k = e.key
  if (!open.value) {
    if (k === 'ArrowDown' || k === 'ArrowUp' || k === 'Enter' || k === ' ') {
      e.preventDefault()
      show(k === 'ArrowUp' && selectedIndex.value < 0 ? props.options.length - 1 : undefined)
    }
    else if (k === 'Home' || k === 'End') {
      e.preventDefault()
      show(k === 'Home' ? 0 : props.options.length - 1)
    }
    else if (k.length === 1 && k !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) typeAhead(k)
    return
  }
  if (k === 'ArrowDown') move(active.value + 1)
  else if (k === 'ArrowUp') move(active.value - 1)
  else if (k === 'Home') move(0)
  else if (k === 'End') move(props.options.length - 1)
  else if (k === 'PageDown') move(active.value + 10)
  else if (k === 'PageUp') move(active.value - 10)
  else if (k === 'Enter' || (k === ' ' && Date.now() - typedAt > 700)) choose(active.value)
  else if (k === 'Escape') close()
  else if (k === 'Tab') {
    close(false)
    return
  }
  else if (k.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
    typeAhead(k)
  }
  else return
  e.preventDefault()
  e.stopPropagation()
}

function onOutside(e: Event) {
  const t = e.target as Node | null
  if (!open.value || !t) return
  if (trigger.value?.contains(t) || list.value?.contains(t)) return
  close(false)
}
function onViewport(e: Event) {
  if (!open.value) return
  if (e.type === 'scroll' && list.value?.contains(e.target as Node)) return
  position()
}

onMounted(() => {
  document.addEventListener('pointerdown', onOutside, true)
  window.addEventListener('resize', onViewport)
  window.addEventListener('scroll', onViewport, true)
})
onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onOutside, true)
  window.removeEventListener('resize', onViewport)
  window.removeEventListener('scroll', onViewport, true)
})

watch(() => props.disabled, d => d && close(false))
defineExpose({ open: show, close })
</script>

<style scoped>
.ui-select-list[popover] { inset: auto; margin: 0; position: fixed; }
.ui-select-list { animation: ui-select-in .14s ease-out; transform-origin: top; }
@keyframes ui-select-in {
  from { opacity: 0; transform: translateY(-4px) scale(.98); }
  to { opacity: 1; transform: none; }
}
@media (prefers-reduced-motion: reduce) {
  .ui-select-list { animation: none; }
}
</style>
