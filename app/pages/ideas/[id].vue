<template>
  <div class="flex flex-col gap-5 pt-4" data-testid="idea-page">
    <NuxtLink :to="localePath(idea?.type === 'bug' ? { path: '/ideas', query: { type: 'bug' } } : '/ideas')" class="w-fit text-sm font-semibold text-muted hover:text-ink" data-testid="idea-back">
      ← {{ $t(idea?.type === 'bug' ? 'ideas.page.backBugs' : 'ideas.page.back') }}
    </NuxtLink>

    <p v-if="sent" class="rounded-2xl px-4 py-2.5 text-sm font-semibold" :class="sent.failed ? 'bg-sun-soft text-sun' : 'bg-mint-soft text-mint'" role="status" data-testid="idea-sent">
      {{ sent.failed ? $t('ideas.form.errors.upload', { count: sent.failed }, sent.failed) : $t(idea?.type === 'bug' ? 'ideas.page.submittedBug' : 'ideas.page.submitted') }}
    </p>

    <UiState :pending="idea === undefined && !error" :error="error" :rows="2" @retry="load">
      <p v-if="idea === null" class="rounded-card bg-surface px-4 py-12 text-center text-muted shadow-soft" data-testid="idea-not-found">{{ $t('ideas.page.notFound') }}</p>
      <div v-else-if="idea" class="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div class="flex min-w-0 flex-col gap-5">
          <article class="flex flex-col gap-4 rounded-card bg-surface p-5 shadow-soft sm:p-6" :data-type="idea.type">
            <div class="flex items-start gap-4">
              <IdeaVote
                v-if="idea.type === 'idea'" large
                :count="idea.votes" :voted="idea.voted" :title="idea.title" :busy="voting"
                :closed="idea.hidden || idea.status === 'merged'" @toggle="toggleVote"
              />
              <span v-else class="grid size-16 shrink-0 place-items-center rounded-2xl bg-coral-soft text-3xl" aria-hidden="true">🐞</span>
              <div class="flex min-w-0 flex-1 flex-col gap-2">
                <h1 class="break-words text-2xl font-black leading-tight sm:text-3xl" data-testid="idea-title">{{ idea.title }}</h1>
                <div class="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px] text-muted">
                  <IdeaStatusChip :status="idea.status" />
                  <span v-if="idea.hidden" class="rounded-full bg-coral px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wider text-on-color" data-testid="idea-hidden">{{ $t('ideas.hiddenFlag') }}</span>
                  <span v-if="idea.area" class="font-semibold">{{ $t(`ideas.area.${idea.area}`) }}</span>
                  <span>{{ $t('ideas.by', { name: nameOf(idea.author, idea.mine) }) }} · <time :datetime="idea.createdAt">{{ relativeTime(idea.createdAt, locale) }}</time></span>
                </div>
              </div>
            </div>

            <p v-if="idea.type === 'bug'" class="flex items-center gap-2 rounded-2xl bg-sky-soft px-4 py-2.5 text-sm font-semibold text-sky" data-testid="idea-bug-private">
              <span aria-hidden="true">🔒</span>{{ $t('ideas.bugPrivate') }}
            </p>

            <template v-if="idea.status === 'merged'">
              <NuxtLink
                v-if="idea.mergedInto && idea.mergedIntoTitle" :to="localePath(ideaPath(idea.mergedInto))"
                class="rounded-2xl bg-surface-2 px-4 py-2.5 text-sm font-semibold hover:text-violet" data-testid="idea-merged"
              >
                ↪ {{ $t('ideas.mergedInto', { title: idea.mergedIntoTitle }) }}
              </NuxtLink>
              <p v-else class="rounded-2xl bg-surface-2 px-4 py-2.5 text-sm font-semibold" data-testid="idea-merged">↪ {{ $t(idea.type === 'bug' ? 'ideas.mergedBug' : 'ideas.mergedIntoUnknown') }}</p>
            </template>

            <div v-if="idea.adminNote" class="flex flex-col gap-1 rounded-2xl border-l-4 border-violet bg-violet-soft/60 px-4 py-3" data-testid="idea-note">
              <span class="text-[12px] font-extrabold uppercase tracking-wider text-violet">{{ $t('ideas.page.note') }}</span>
              <p class="whitespace-pre-line break-words">{{ idea.adminNote }}</p>
            </div>

            <p v-if="idea.description" class="whitespace-pre-line break-words leading-relaxed" data-testid="idea-description">{{ idea.description }}</p>

            <div v-if="idea.attachments.length" class="flex flex-col gap-2">
              <h2 class="text-sm font-extrabold">{{ $t('ideas.page.shots') }}</h2>
              <ul class="grid grid-cols-2 gap-2.5 sm:grid-cols-3" data-testid="idea-shots-view">
                <li v-for="(a, n) in idea.attachments" :key="a.id">
                  <a
                    v-if="a.url" :href="a.url" target="_blank" rel="noopener"
                    class="block aspect-[3/4] overflow-hidden rounded-2xl bg-surface-2 ring-violet hover:ring-2 focus-visible:ring-2"
                    :aria-label="$t('ideas.page.shotOpen', { n: n + 1 })" data-testid="idea-shot-view"
                  >
                    <img :src="a.url" :alt="$t('ideas.page.shotAlt', { n: n + 1 })" class="size-full object-cover object-top" loading="lazy">
                  </a>
                  <span v-else class="grid aspect-[3/4] place-items-center rounded-2xl bg-surface-2 p-3 text-center text-[12px] text-muted" data-testid="idea-shot-gone">{{ $t('ideas.page.shotGone') }}</span>
                </li>
              </ul>
            </div>

            <div v-if="canWithdraw(idea)" class="flex border-t border-line pt-4">
              <UiBtn size="sm" variant="ghost" data-testid="idea-withdraw" @click="confirm = 'withdraw'">{{ $t('ideas.page.withdraw') }}</UiBtn>
            </div>
          </article>

          <section class="flex flex-col gap-3 rounded-card bg-surface p-5 shadow-soft sm:p-6" data-testid="idea-thread">
            <h2 class="font-extrabold">{{ $t('ideas.page.thread') }} <span class="num text-muted">{{ idea.comments }}</span></h2>
            <p v-if="!idea.thread.length" class="text-muted" data-testid="idea-thread-empty">{{ $t('ideas.page.noComments') }}</p>
            <ol v-else class="flex flex-col gap-3">
              <li
                v-for="c in idea.thread" :key="c.id"
                class="flex gap-3 rounded-2xl p-3"
                :class="[c.official ? 'border-2 border-violet bg-violet-soft/50' : 'bg-surface-2/60', { 'opacity-60': c.hidden }]"
                :data-testid="`idea-comment-${c.id}`" :data-official="c.official"
              >
                <UiAvatar v-if="c.author" :profile="c.author" :size="32" />
                <span v-else class="size-8 shrink-0 rounded-full bg-surface-2" aria-hidden="true" />
                <div class="flex min-w-0 flex-1 flex-col gap-1">
                  <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
                    <b>{{ nameOf(c.author, c.mine) }}</b>
                    <span v-if="c.official" class="rounded-full bg-violet px-2 py-0.5 text-[11px] font-extrabold text-on-color" data-testid="idea-comment-official">✓ {{ $t('ideas.page.official') }}</span>
                    <span v-if="c.hidden" class="rounded-full bg-coral-soft px-2 py-0.5 text-[11px] font-bold text-coral">{{ $t('ideas.page.hiddenComment') }}</span>
                    <time class="text-muted" :datetime="c.createdAt">{{ relativeTime(c.createdAt, locale) }}</time>
                  </div>
                  <p class="whitespace-pre-line break-words">{{ c.body }}</p>
                  <div v-if="c.mine || admin" class="flex gap-1">
                    <button v-if="admin && !c.mine" type="button" class="text-[12px] font-semibold text-muted hover:text-ink" data-testid="idea-comment-hide" @click="hideComment(c.id, !c.hidden)">
                      {{ c.hidden ? $t('ideas.admin.unhideComment') : $t('ideas.admin.hideComment') }}
                    </button>
                    <button type="button" class="ml-2 text-[12px] font-semibold text-muted hover:text-coral" data-testid="idea-comment-delete" @click="removeComment(c.id)">{{ $t('ideas.page.deleteComment') }}</button>
                  </div>
                </div>
              </li>
            </ol>

            <p v-if="idea.hidden || idea.status === 'merged'" class="text-[13px] text-muted" data-testid="idea-thread-closed">{{ $t('ideas.page.closed') }}</p>
            <form v-else class="flex flex-col gap-2 border-t border-line pt-3" data-testid="idea-comment-form" @submit.prevent="sendComment">
              <label class="sr-only" for="idea-comment">{{ $t('ideas.page.commentLabel') }}</label>
              <textarea
                id="idea-comment" v-model="body" rows="3" class="field max-w-none!" :maxlength="IDEA_LIMITS.comment"
                :placeholder="$t('ideas.page.commentPlaceholder')" data-testid="idea-comment-body"
              />
              <div class="flex flex-wrap items-center justify-between gap-2">
                <label v-if="admin" class="inline-flex items-center gap-2 text-sm font-semibold">
                  <input v-model="official" type="checkbox" class="size-4 accent-violet" data-testid="idea-comment-official-toggle">
                  {{ $t('ideas.page.officialToggle') }}
                </label>
                <span v-else />
                <UiBtn type="submit" size="sm" variant="primary" :disabled="commenting || !body.trim()" data-testid="idea-comment-send">{{ $t('ideas.page.commentSend') }}</UiBtn>
              </div>
              <p v-if="commentError" class="rounded-xl bg-coral-soft px-3 py-2 text-sm font-semibold text-coral" role="alert">{{ commentError }}</p>
            </form>
          </section>
        </div>

        <ClientOnly>
          <IdeaAdmin v-if="admin" :idea="idea" @changed="load" @remove="confirm = 'remove'" />
        </ClientOnly>
      </div>
    </UiState>

    <UiConfirm
      :open="confirm !== null"
      :title="$t(confirm === 'remove' ? 'ideas.page.removeTitle' : 'ideas.page.withdrawTitle')"
      :body="$t(confirm === 'remove' ? 'ideas.page.removeBody' : 'ideas.page.withdrawBody')"
      :confirm-label="$t(confirm === 'remove' ? 'ideas.page.remove' : 'ideas.page.withdraw')"
      :busy="removing"
      @confirm="remove" @cancel="confirm = null"
    />
  </div>
</template>

<script setup lang="ts">
import type { IdeaDetail, Profile } from '~~/shared/types/domain'
import { IDEA_LIMITS, canWithdraw, ideaPath } from '~~/shared/utils/ideas'
import { RepoError } from '~/repositories/types'

const { t, locale } = useI18n()
const localePath = useLocalePath()
const route = useRoute()
const repo = useRepo()
const id = computed(() => String(route.params.id))

/** undefined while loading, null when it does not exist or I cannot read it. */
const idea = ref<IdeaDetail | null | undefined>(undefined)
const error = ref<unknown>(null)
const admin = ref(false)
const voting = ref(false)
const body = ref('')
const official = ref(false)
const commenting = ref(false)
const commentError = ref('')
const confirm = ref<'withdraw' | 'remove' | null>(null)
const removing = ref(false)
useHead({ title: () => idea.value?.title ?? t('ideas.title') })

const sent = computed(() => {
  const v = route.query.sent
  if (typeof v !== 'string') return null
  const failed = Number(v.match(/^failed-(\d+)$/)?.[1] ?? 0)
  return { failed }
})

function nameOf(p: Pick<Profile, 'handle' | 'displayName'> | null, mine: boolean) {
  if (mine) return t('ideas.you')
  return p ? (p.displayName || `@${p.handle}`) : t('ideas.formerMember')
}

async function load() {
  error.value = null
  try {
    idea.value = await repo.getIdea(id.value)
  }
  catch (e) {
    error.value = e
  }
}

async function toggleVote() {
  const i = idea.value
  if (!i || voting.value) return
  voting.value = true
  const on = !i.voted
  i.voted = on
  i.votes += on ? 1 : -1
  try {
    await repo.setIdeaVote(i.id, on)
  }
  catch {
    i.voted = !on
    i.votes += on ? -1 : 1
  }
  finally {
    voting.value = false
  }
}

async function sendComment() {
  if (!idea.value || !body.value.trim()) return
  commenting.value = true
  commentError.value = ''
  try {
    await repo.addIdeaComment(idea.value.id, body.value, admin.value && official.value)
    body.value = ''
    official.value = false
    await load()
  }
  catch (e) {
    commentError.value = e instanceof RepoError && /too many/.test(e.message) ? t('ideas.form.errors.throttle') : t('ideas.page.commentError')
  }
  finally {
    commenting.value = false
  }
}

async function removeComment(commentId: string) {
  await repo.deleteIdeaComment(commentId).catch(() => {})
  await load()
}

async function hideComment(commentId: string, hidden: boolean) {
  await repo.setIdeaCommentHidden(commentId, hidden).catch(() => {})
  await load()
}

async function remove() {
  if (!idea.value) return
  removing.value = true
  const type = idea.value.type
  try {
    await repo.deleteIdea(idea.value.id)
    confirm.value = null
    await navigateTo(localePath(type === 'bug' ? { path: '/ideas', query: { type: 'bug' } } : '/ideas'))
  }
  catch {
    confirm.value = null
    await load()
  }
  finally {
    removing.value = false
  }
}

watch(id, load)
onMounted(async () => {
  load()
  admin.value = await repo.isAdmin().catch(() => false)
})
</script>
