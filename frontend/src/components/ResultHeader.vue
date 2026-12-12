<script setup lang="ts">
// 結果頁頁首（ui-contracts §1 ResultHeader、§S3 result-header）：返回連結、查詢條件、資料時間、重新整理。
// 「收藏」按鈕經 actions slot 由 US7 T113 接入；資料狀態呈現（過舊警示色等）由 US3 T086 擴充。
import AppButton from './AppButton.vue'
import Spinner from './Spinner.vue'

withDefaults(
  defineProps<{
    title: string
    /** 「資料時間 」之後的文字：「08:43（2 分鐘前）」或「—」 */
    dataTime: string
    backLabel?: string
    showRefresh?: boolean
    updating?: boolean
    stale?: boolean
  }>(),
  { backLabel: '← 修改查詢', showRefresh: true, updating: false, stale: false },
)
const emit = defineEmits<{ back: []; refresh: [] }>()
</script>

<template>
  <div
    class="rh"
    data-region="result-header"
  >
    <div class="rh-top">
      <AppButton
        variant="link"
        @click="emit('back')"
      >
        {{ backLabel }}
      </AppButton>
      <slot name="actions" />
    </div>
    <h2 class="q">
      {{ title }}
    </h2>
    <slot />
    <div class="rh-meta">
      <span :class="['dt', { 'dt--warn': stale }]">資料時間 {{ dataTime }}</span>
      <Spinner
        v-if="updating"
        size="sm"
        label="更新中"
      />
      <AppButton
        v-if="showRefresh"
        size="sm"
        @click="emit('refresh')"
      >
        重新整理
      </AppButton>
    </div>
  </div>
</template>

<style scoped>
.rh {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-panel);
  padding: var(--ds-space-7) var(--ds-space-8);
  margin-bottom: var(--ds-space-7);
  box-shadow: var(--shadow);
}
.rh-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--ds-space-5);
}
.rh-top :deep(.btn--link) {
  padding: 0 var(--ds-space-3);
}
.q {
  font-size: var(--ds-fs-title);
  font-weight: var(--ds-fw-bold);
  margin: var(--ds-space-1) 0;
}
.rh-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ds-space-6);
  font-size: var(--ds-fs-control);
}
.dt--warn {
  color: var(--err);
  font-weight: var(--ds-fw-bold);
}
</style>
