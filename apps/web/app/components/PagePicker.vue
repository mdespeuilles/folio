<script setup lang="ts">
const props = defineProps<{ exclude?: (page: PageItem) => boolean, root?: boolean }>()
const emit = defineEmits<{ choose: [id: string | null] }>()
const { t } = useI18n()
const { list, ancestors } = usePages()
const search = ref('')
const path = (id: string) => ancestors(id).slice(0, -1).map(page => page.title || t('page.untitled')).join(' › ')
const targets = computed(() => list.value.filter(page => !props.exclude?.(page) && normalizeText(page.title || t('page.untitled')).includes(normalizeText(search.value))))
</script>

<template>
  <div>
    <UInput v-model="search" icon="i-lucide-search" :placeholder="t('page.moveSearch')" :aria-label="t('page.moveSearch')" class="mb-3 w-full" autofocus />
    <ul class="flex max-h-80 flex-col overflow-y-auto">
      <li v-if="root && !search">
        <button type="button" class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-elevated" @click="emit('choose', null)">
          <UIcon name="i-lucide-corner-left-up" class="size-5 text-muted" />{{ t('page.moveRoot') }}
        </button>
      </li>
      <li v-for="page in targets" :key="page.id">
        <button type="button" class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-left hover:bg-elevated" @click="emit('choose', page.id)">
          <PageTile :icon="page.icon" :color="page.color" />
          <span class="truncate">{{ page.title || t('page.untitled') }}</span>
          <span class="ml-auto truncate text-xs text-muted">{{ path(page.id) }}</span>
        </button>
      </li>
      <li v-if="!targets.length" class="px-2.5 py-2 text-sm text-muted">
        {{ t('search.empty') }}
      </li>
    </ul>
  </div>
</template>
