<script setup lang="ts">
import { DatabaseView, PageTile, UIcon } from '#components'
import { Selection } from '@tiptap/pm/state'
import { nodeViewProps, NodeViewWrapper } from '@tiptap/vue-3'
import { computed, ref, watch } from 'vue'
import { useI18n } from '#imports'
import { type ContextDatabase, useEditorContext } from './context.ts'

const props = defineProps(nodeViewProps)
const { t } = useI18n()
const context = useEditorContext()
const attrs = computed(() => props.node.attrs as { id: string | null, databaseId: string | null })
const choices = ref<ContextDatabase[]>()
const failed = ref(false)

async function load() {
  failed.value = false
  try { choices.value = await context.databases() }
  catch { failed.value = true }
}
// Only for the person who inserted the block.
watch(() => props.selected, (selected) => { if (selected && !attrs.value.databaseId && !context.creating.has(attrs.value.id ?? '') && !choices.value) load() }, { immediate: true })
/** Worked on from the inside, it is no longer selected as a block. */
function deselect() {
  const pos = props.getPos()
  if (!props.selected || typeof pos !== 'number') return
  const { doc, tr } = props.editor.state
  props.editor.view.dispatch(tr.setSelection(Selection.near(doc.resolve(pos + props.node.nodeSize))))
}
const choose = (database: ContextDatabase) => props.updateAttributes({ databaseId: database.id, label: database.title || null })
</script>

<template>
  <NodeViewWrapper class="folio-database">
    <div contenteditable="false" @focusin="attrs.databaseId && deselect()" @pointerdown="attrs.databaseId && deselect()">
      <DatabaseView
        v-if="attrs.databaseId" :key="attrs.databaseId" :database-id="attrs.databaseId" :team="context.team" :editable="editor.isEditable" :storage-key="attrs.id ?? attrs.databaseId" inline
        @renamed="title => updateAttributes({ label: title || null })" @removed="deleteNode()"
      />
      <div v-else-if="context.creating.has(attrs.id ?? '')" role="status" class="rounded-[10px] bg-(--bg-pink) p-3 text-[13.5px] text-(--text-pink)">
        {{ t('database.creating') }}
      </div>
      <div v-else class="rounded-[10px] bg-(--bg-pink) p-2.5 text-[14px]">
        <button v-if="!choices" type="button" :disabled="!editor.isEditable" class="flex w-full cursor-pointer items-center gap-2.5 p-1 text-left text-[13.5px] font-medium text-(--text-pink)" @click="load">
          <UIcon name="i-lucide-table" class="size-5" />{{ t(failed ? 'errors.network' : 'database.link') }}
        </button>
        <template v-else>
          <p class="px-2 pb-1 text-[13px] font-medium text-(--text-pink)">
            {{ t(choices.length ? 'database.link' : 'database.none') }}
          </p>
          <button v-for="database in choices" :key="database.id" type="button" class="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1 text-left hover:bg-default" @click="choose(database)">
            <PageTile :icon="database.icon" :color="database.color" /><span class="truncate">{{ database.title || t('database.untitled') }}</span><span class="ml-auto truncate text-xs text-muted">{{ context.page(database.pageId)?.title }}</span>
          </button>
        </template>
      </div>
    </div>
  </NodeViewWrapper>
</template>
