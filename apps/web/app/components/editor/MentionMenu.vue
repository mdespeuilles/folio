<script setup lang="ts">
import type { MentionMenuState } from '~/utils/mention-menu'

const props = defineProps<{ state: MentionMenuState }>()
defineEmits<{ hover: [index: number] }>()
const { t } = useI18n()
const root = useTemplateRef<HTMLElement>('root')
const style = computed(() => menuStyle(props.state.rect, 340, 288))
watch(() => props.state.index, async () => {
  await nextTick()
  root.value?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' })
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="state.open" ref="root" role="listbox" :aria-label="t('editor.mention.menu')" data-testid="mention-menu"
      class="fixed z-50 w-72 overflow-y-auto rounded-xl border border-default bg-default p-1.5 text-sm shadow-[0_12px_32px_rgba(20,20,40,0.12)]" :style="style"
    >
      <template v-for="(item, index) in state.items" :key="`${item.kind}:${item.target}`">
        <div v-if="item.kind !== state.items[index - 1]?.kind" class="px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wider text-muted">
          {{ t(`editor.mention.groups.${item.kind}`) }}
        </div>
        <button
          type="button" role="option" :aria-selected="index === state.index" class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left aria-selected:bg-elevated"
          @mousedown.prevent @mousemove="$emit('hover', index)" @click="state.choose?.(item)"
        >
          <PageTile v-if="item.kind === 'page'" :icon="item.icon!" :color="item.color!" />
          <UIcon v-else :name="item.kind === 'user' ? 'i-lucide-user' : 'i-lucide-calendar'" class="size-5 text-muted" />
          <span class="min-w-0 truncate">{{ item.label }}</span>
          <span v-if="item.hint" class="ml-auto shrink-0 text-xs text-muted">{{ item.hint }}</span>
        </button>
      </template>
    </div>
  </Teleport>
</template>
