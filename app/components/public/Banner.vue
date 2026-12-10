<template>
  <div class="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-violet-soft p-4 sm:px-5" data-testid="public-banner">
    <div class="flex min-w-0 flex-col">
      <b class="font-extrabold">{{ title }}</b>
      <span class="text-[13px] text-muted">{{ body }}</span>
    </div>
    <div class="flex flex-wrap gap-2">
      <UiBtn v-if="templateId" variant="primary" :to="loginPath(`/tracks/new?from=${templateId}`)" data-testid="public-use-template">{{ $t('public.useTemplate') }}</UiBtn>
      <UiBtn :variant="templateId ? 'soft' : 'primary'" :to="loginPath(route.fullPath)" data-testid="public-sign-in">{{ $t('public.signIn') }}</UiBtn>
    </div>
  </div>
</template>

<script setup lang="ts">
defineProps<{ title: string, body: string, templateId?: string }>()
const route = useRoute()
const loginPath = useLoginPath()
</script>
