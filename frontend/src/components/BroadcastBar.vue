<script setup lang="ts">
// 播報列（ui-contracts §1 `div.bc`、§S3／§S4 `broadcast`）：「播報」／播報中「停止」、開關「有新狀況自動播報」、
// 標籤「播報摘要」＋`p.bc-sum` 摘要文字。不支援語音（status hidden）時隱藏按鈕與開關，只留摘要（S3-19）；
// 全部類別取消（disabled）時「播報」不可按（FR-046）。只用 props／emit，狀態由 view 的 BroadcastController 注入。
import AppButton from './AppButton.vue'

export type BroadcastBarStatus = 'hidden' | 'disabled' | 'idle' | 'speaking'

defineProps<{ status: BroadcastBarStatus; summary: string; autoSpeak: boolean }>()
const emit = defineEmits<{ toggle: []; 'update:autoSpeak': [value: boolean] }>()

function onAuto(e: Event): void {
  emit('update:autoSpeak', (e.target as HTMLInputElement).checked)
}
</script>

<template>
  <div
    class="bc"
    data-region="broadcast"
  >
    <div
      v-if="status !== 'hidden'"
      class="bc-row"
    >
      <AppButton
        :variant="status === 'speaking' ? 'danger' : 'primary'"
        :disabled="status === 'disabled'"
        @click="emit('toggle')"
      >
        {{ status === 'speaking' ? '停止' : '播報' }}
      </AppButton>
      <label class="sw">
        <input
          type="checkbox"
          :checked="autoSpeak"
          @change="onAuto"
        >
        有新狀況自動播報
      </label>
    </div>
    <div class="bc-txt">
      <span class="bc-l">播報摘要</span>
      <p
        class="bc-sum"
        v-text="summary"
      />
    </div>
  </div>
</template>

<style scoped>
.bc {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-5) var(--ds-space-6);
}
.bc-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ds-space-7);
  margin-bottom: var(--ds-space-4);
}
.sw {
  display: inline-flex;
  align-items: center;
  gap: var(--ds-space-4);
  min-height: 44px;
  font-size: var(--ds-fs-body);
}
.sw input {
  width: 22px;
  height: 22px;
  margin: 0;
}
.bc-txt {
  font-size: var(--ds-fs-body);
}
.bc-l {
  display: inline-block;
  font-size: var(--ds-fs-sm);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-sm);
  padding: 0 var(--ds-space-4);
  margin-right: var(--ds-space-4);
  color: var(--muted);
}
.bc-sum {
  display: inline;
  margin: 0;
}
</style>
