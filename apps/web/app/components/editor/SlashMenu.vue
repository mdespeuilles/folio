<script setup lang="ts">
import type { SlashMenuState } from '~/utils/slash-menu'

const props = defineProps<{ state: SlashMenuState }>()
defineEmits<{ hover: [index: number] }>()
const { t } = useI18n()
const root = useTemplateRef<HTMLElement>('root')
const HEIGHT = 380

const groups = computed(() => {
  const out: { id: string, entries: { entry: SlashMenuState['items'][number], index: number }[] }[] = []
  props.state.items.forEach((entry, index) => {
    let group = out.find(item => item.id === entry.group)
    if (!group) out.push(group = { id: entry.group, entries: [] })
    group.entries.push({ entry, index })
  })
  return out
})
const style = computed(() => {
  const rect = props.state.rect
  if (!rect) return {}
  const below = window.innerHeight - rect.bottom > HEIGHT || rect.top < HEIGHT
  return {
    left: `${Math.max(8, Math.min(rect.left, window.innerWidth - 336))}px`,
    ...(below ? { top: `${rect.bottom + 6}px` } : { bottom: `${window.innerHeight - rect.top + 6}px` }),
    maxHeight: `${Math.min(HEIGHT, below ? window.innerHeight - rect.bottom - 14 : rect.top - 14)}px`,
  }
})
watch(() => props.state.index, async () => {
  await nextTick()
  root.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.open" ref="root" role="listbox" :aria-label="t('editor.slash.label')" data-testid="slash-menu"
      class="fixed z-50 w-80 overflow-y-auto rounded-xl border border-default bg-default p-1.5 text-sm shadow-[0_12px_32px_rgba(20,20,40,0.12)]" :style="style"
    >
      <template v-for="group in groups" :key="group.id">
        <div class="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
          {{ t(`editor.groups.${group.id}`) }}
        </div>
        <button
          v-for="{ entry, index } in group.entries" :key="entry.id" type="button" role="option" :aria-selected="index === state.index"
          class="flex w-full cursor-pointer items-center gap-3 rounded-lg px-2.5 py-[7px] text-left aria-selected:bg-elevated"
          @mousedown.prevent @mousemove="$emit('hover', index)" @click="state.choose?.(entry)"
        >
          <span aria-hidden="true" class="flex size-8 shrink-0 items-center justify-center rounded-lg" :style="{ background: `var(--bg-${entry.color})`, color: `var(--text-${entry.color})` }">
            <UIcon :name="`i-lucide-${entry.icon}`" class="size-4" />
          </span>
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="font-medium">{{ t(`editor.blocks.${entry.id}.label`) }}</span>
            <span class="truncate text-xs text-muted">{{ t(`editor.blocks.${entry.id}.hint`) }}</span>
          </span>
          <span class="font-mono text-[11.5px] text-muted">/{{ t(`editor.blocks.${entry.id}.shortcut`) }}</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>
