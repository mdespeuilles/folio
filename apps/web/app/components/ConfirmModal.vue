<script setup lang="ts">
defineProps<{ title: string, description: string, action: string }>()
const emit = defineEmits<{ confirm: [] }>()
const open = defineModel<boolean>('open', { required: true })
const { t } = useI18n()
</script>

<template>
  <UModal v-model:open="open" :title="title" :description="description">
    <template #footer>
      <div class="flex w-full justify-end gap-2">
        <UButton color="neutral" variant="ghost" @click="open = false">
          {{ t('common.cancel') }}
        </UButton>
        <UButton color="error" @click="emit('confirm'); open = false">
          {{ action }}
        </UButton>
      </div>
    </template>
  </UModal>
</template>
