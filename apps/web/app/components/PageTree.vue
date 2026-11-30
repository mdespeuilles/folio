<script setup lang="ts">
import type { PageNode } from '~/composables/usePages'

defineProps<{ nodes: PageNode[], depth?: number }>()
defineEmits<{ create: [parentId: string] }>()
</script>

<template>
  <ul class="flex flex-col gap-px">
    <PageTreeItem v-for="node in nodes" :key="node.id" :node="node" :siblings="nodes" :depth="depth ?? 0" @create="id => $emit('create', id)" />
  </ul>
</template>
