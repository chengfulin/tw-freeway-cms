<script setup lang="ts">
// S5 刪除確認（ui-contracts §S5）：role=alertdialog，標題「確定刪除「通勤」？」＋「取消」「刪除」（danger）。
// Esc／點背景取消（AppDialog）；寫入失敗由父層傳 error 於對話框內提示（G-4）。
import AppButton from './AppButton.vue'
import AppDialog from './AppDialog.vue'

withDefaults(
  defineProps<{
    open: boolean
    title: string
    confirmLabel?: string
    error?: string | null
  }>(),
  { confirmLabel: '刪除', error: null },
)
const emit = defineEmits<{ confirm: []; cancel: [] }>()
</script>

<template>
  <AppDialog
    :open="open"
    :title="title"
    role="alertdialog"
    @close="emit('cancel')"
  >
    <p
      v-if="error"
      class="dlg-err"
      role="alert"
    >
      {{ error }}
    </p>
    <template #actions>
      <AppButton @click="emit('cancel')">
        取消
      </AppButton>
      <AppButton
        variant="danger"
        @click="emit('confirm')"
      >
        {{ confirmLabel }}
      </AppButton>
    </template>
  </AppDialog>
</template>

<style scoped>
.dlg-err {
  margin-top: var(--ds-space-5);
  color: var(--err);
  font-size: var(--ds-fs-body-sm);
  font-weight: var(--ds-fw-medium);
}
</style>
