<script setup lang="ts">
// 前方距離切換（ui-contracts §1 DistanceSegmented、§S4 result-header；FR-031）：
// 標籤「前方距離」＋ role=group 的「1 公里」「3 公里」「5 公里」「10 公里」（aria-pressed）。
import { AHEAD_KM_OPTIONS, type AheadKm } from '@/domain/types'

defineProps<{ modelValue: AheadKm }>()
const emit = defineEmits<{ 'update:modelValue': [km: AheadKm] }>()
</script>

<template>
  <div class="dist">
    <p class="dist-l">
      前方距離
    </p>
    <div
      class="segctl"
      role="group"
      aria-label="前方距離"
    >
      <button
        v-for="km in AHEAD_KM_OPTIONS"
        :key="km"
        type="button"
        :aria-pressed="modelValue === km ? 'true' : 'false'"
        @click="emit('update:modelValue', km)"
      >
        {{ km }} 公里
      </button>
    </div>
  </div>
</template>

<style scoped>
.dist {
  margin-top: var(--ds-space-6);
}
.dist-l {
  font-size: var(--ds-fs-body-sm);
  color: var(--muted);
  margin: 0 0 var(--ds-space-3);
}
.segctl {
  display: flex;
  gap: var(--ds-space-4);
}
.segctl button {
  flex: 1;
  min-height: 44px;
  border: 1px solid var(--line);
  background: var(--surface);
  border-radius: var(--ds-radius-control);
  font-weight: var(--ds-fw-bold);
}
.segctl button[aria-pressed='true'] {
  background: var(--btn-bg);
  color: var(--btn-ink);
  border-color: var(--btn-bg);
}
</style>
