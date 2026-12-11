<template>
  <div class="flex flex-col gap-5 pt-4" data-testid="ideas-board">
    <div class="flex flex-wrap items-end justify-between gap-4">
      <div class="flex min-w-0 flex-col gap-1.5">
        <h1 class="flex flex-wrap items-center gap-2 text-3xl font-black">
          {{ $t('ideas.title') }}
          <ClientOnly>
            <span v-if="admin" class="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-surface" data-testid="ideas-admin-badge">{{ $t('ideas.admin.badge') }}</span>
          </ClientOnly>
        </h1>
        <p class="text-muted">{{ $t('ideas.lede') }}</p>
      </div>
      <div class="flex flex-wrap gap-2">
        <UiBtn variant="primary" :to="localePath('/ideas/new')" data-testid="ideas-new">💡 {{ $t('ideas.new') }}</UiBtn>
        <UiBtn :to="localePath({ path: '/ideas/new', query: { type: 'bug' } })" data-testid="ideas-report">🐞 {{ $t('ideas.report') }}</UiBtn>
      </div>
    </div>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="segmented" role="group" :aria-label="$t('ideas.tabsLabel')" data-testid="ideas-tabs">
        <button
          v-for="tab in tabs" :key="tab.type" type="button"
          class="rounded-full px-4 text-[13px] font-semibold text-muted hover:text-ink"
          :class="{ 'bg-surface text-ink! shadow-sm': type === tab.type }"
          :aria-pressed="type === tab.type"
          :data-testid="`ideas-tab-${tab.type}`"
          @click="setQuery({ type: tab.type })"
        >
          {{ $t(tab.label) }}
        </button>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <div v-if="type === 'idea'" class="segmented" role="group" :aria-label="$t('ideas.sort.label')" data-testid="ideas-sort">
          <button
            v-for="s in sorts" :key="s" type="button"
            class="rounded-full px-4 text-[13px] font-semibold text-muted hover:text-ink"
            :class="{ 'bg-surface text-ink! shadow-sm': sort === s }"
            :aria-pressed="sort === s"
            :data-testid="`ideas-sort-${s}`"
            @click="setQuery({ sort: s })"
          >
            {{ $t(`ideas.sort.${s}`) }}
          </button>
        </div>
        <label class="flex items-center gap-2 text-[13px] font-semibold text-muted">
          <span>{{ $t('ideas.filter.label') }}</span>
          <UiSelect
            variant="pill" class="w-44!" :model-value="status" data-testid="ideas-status"
            :options="statusOptions"
            @update:model-value="v => v && setQuery({ status: v })"
          />
        </label>
      </div>
    </div>

    <p v-if="type === 'bug' && !admin" class="flex items-center gap-2 rounded-2xl bg-sky-soft px-4 py-2.5 text-sm font-semibold text-sky" data-testid="ideas-bugs-private">
      <span aria-hidden="true">🔒</span>{{ $t('ideas.bugPrivate') }}
    </p>

    <UiState :pending="items === null && !error" :error="error" @retry="load">
      <p v-if="!items?.length" class="rounded-card bg-surface px-4 py-12 text-center text-muted shadow-soft" data-testid="ideas-empty">
        {{ status !== 'open' && status !== 'all' ? $t('ideas.empty.filtered') : $t(type === 'idea' ? 'ideas.empty.ideas' : 'ideas.empty.bugs') }}
      </p>
      <template v-else>
        <ul class="grid gap-3 lg:grid-cols-2" data-testid="ideas-list">
          <li v-for="i in items" :key="i.id">
            <IdeaCard :item="i" :busy="voting.has(i.id)" @vote="toggleVote" />
          </li>
        </ul>
        <div v-if="more" class="flex justify-center">
          <UiBtn :disabled="loadingMore" data-testid="ideas-more" @click="loadMore">{{ $t('ideas.loadMore') }}</UiBtn>
        </div>
      </template>
    </UiState>
  </div>
</template>

<script setup lang="ts">
import type { IdeaCursor, IdeaSort, IdeaStatusFilter, IdeaSummary, IdeaType } from '~~/shared/types/domain'
import { IDEA_PAGE, IDEA_STATUSES, appendPage, ideaCursor, isStatusFilter } from '~~/shared/utils/ideas'

const { t } = useI18n()
useHead({ title: () => t('ideas.title') })
const localePath = useLocalePath()
const route = useRoute()
const router = useRouter()
const repo = useRepo()

const sorts: IdeaSort[] = ['top', 'new']
const type = computed<IdeaType>(() => (route.query.type === 'bug' ? 'bug' : 'idea'))
const sort = computed<IdeaSort>(() => (route.query.sort === 'new' ? 'new' : 'top'))
const status = computed<IdeaStatusFilter>(() => (isStatusFilter(route.query.status) ? route.query.status : 'open'))
const statusOptions = computed(() => [
  { value: 'open' as IdeaStatusFilter, label: t('ideas.filter.open') },
  { value: 'all' as IdeaStatusFilter, label: t('ideas.filter.all') },
  ...IDEA_STATUSES.map(s => ({ value: s as IdeaStatusFilter, label: t(`ideas.status.${s}`) })),
])

const admin = ref(false)
const tabs = computed(() => [
  { type: 'idea' as const, label: 'ideas.tabs.ideas' },
  { type: 'bug' as const, label: admin.value ? 'ideas.tabs.allBugs' : 'ideas.tabs.myBugs' },
])

const items = ref<IdeaSummary[] | null>(null)
const error = ref<unknown>(null)
const voting = reactive(new Set<string>())
let seq = 0

function setQuery(patch: Partial<{ type: IdeaType, sort: IdeaSort, status: IdeaStatusFilter }>) {
  const next = { type: type.value, sort: sort.value, status: status.value, ...patch }
  router.replace({
    query: {
      ...(next.type === 'bug' ? { type: 'bug' } : {}),
      ...(next.sort === 'new' ? { sort: 'new' } : {}),
      ...(next.status !== 'open' ? { status: next.status } : {}),
    },
  })
}

/** A full page came back: there may be more after it. */
const more = ref(false)
const loadingMore = ref(false)
/** Where the last page ended, as loaded (an optimistic vote changes the item, not the cursor). */
let cursor: IdeaCursor | null = null
const query = () => ({ type: type.value, sort: type.value === 'bug' ? 'new' as const : sort.value, status: status.value, limit: IDEA_PAGE })

async function load() {
  const mine = ++seq
  error.value = null
  items.value = null
  more.value = false
  try {
    const list = await repo.listIdeas(query())
    if (mine === seq) {
      items.value = list
      cursor = list.length ? ideaCursor(list.at(-1)!) : null
      more.value = list.length >= IDEA_PAGE
    }
  }
  catch (e) {
    if (mine === seq) error.value = e
  }
}

/** The next page after the last item shown (keyset, in the same order). */
async function loadMore() {
  const after = cursor
  if (!after || loadingMore.value) return
  const mine = seq
  loadingMore.value = true
  try {
    const page = await repo.listIdeas({ ...query(), after })
    if (mine !== seq || !items.value) return
    items.value = appendPage(items.value, page)
    if (page.length) cursor = ideaCursor(page.at(-1)!)
    more.value = page.length >= IDEA_PAGE
  }
  catch {
    // The button stays; another click tries again.
  }
  finally {
    loadingMore.value = false
  }
}

async function toggleVote(item: IdeaSummary) {
  if (voting.has(item.id)) return
  voting.add(item.id)
  const on = !item.voted
  // Optimistic: the count moves now and comes back if the database says no.
  item.voted = on
  item.votes += on ? 1 : -1
  try {
    await repo.setIdeaVote(item.id, on)
  }
  catch {
    item.voted = !on
    item.votes += on ? -1 : 1
  }
  finally {
    voting.delete(item.id)
  }
}

watch(() => [type.value, sort.value, status.value], load)
onMounted(async () => {
  load()
  admin.value = await repo.isAdmin().catch(() => false)
})
</script>
