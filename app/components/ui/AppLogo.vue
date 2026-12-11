<template>
  <span class="inline-flex items-center gap-2.5 font-black tracking-tight">
    <span class="relative inline-block size-[26px] rounded-lg bg-linear-to-br from-violet to-coral" aria-hidden="true">
      <span class="absolute right-[5px] top-[7px] h-3 w-2 rounded-[2px] bg-on-color/90" />
    </span>
    <!-- Below 380px the header keeps only the mark (the name stays for screen readers), so the
         brand, the lamp, the bell and the avatar fit on one row (docs/spec-ideas.md, I29). -->
    <span class="max-[379.98px]:sr-only">{{ $t('app.name') }}</span>
  </span>
</template>
