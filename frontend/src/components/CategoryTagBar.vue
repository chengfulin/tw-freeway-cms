<script setup lang="ts">
// 類別標籤列（ui-contracts §1 CategoryTagBar、§S3 `category-tags`、§S4；FR-043）：
// `div.tags[role=group]`（aria-label「類別篩選」）依 CATS 順序列五個 CategoryTag。
// counts 只計主範圍（路段雙向為兩向合計、前方不含更前方），由呼叫端以 domain 計算後傳入；
// 選取狀態與切換由呼叫端接 prefsStore（components 不 import stores）。
// ≥960px 直排長條、<960px 換行膠囊（003 T086，FR-027）。
import CategoryTag from './CategoryTag.vue'
import { CATS } from '@/domain/categoryMeta'
import type { Category } from '@/domain/types'

defineProps<{ counts: Record<Category, number>; selected: ReadonlySet<Category> }>()
const emit = defineEmits<{ toggle: [category: Category] }>()
</script>

<template>
  <div
    class="tags"
    role="group"
    aria-label="類別篩選"
    data-region="category-tags"
  >
    <CategoryTag
      v-for="c in CATS"
      :key="c"
      :category="c"
      :count="counts[c]"
      :pressed="selected.has(c)"
      @toggle="emit('toggle', $event)"
    />
  </div>
</template>

<style scoped>
.tags {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ds-space-5);
}
/* ≥960px（result-left 欄）：整欄寬直排長條、件數徽章靠右（003 T086，Prototype v7 `.tags`／`.tag .n`；S4-01、S3-02） */
@media (min-width: 960px) {
  .tags {
    flex-direction: column;
    align-items: stretch;
  }
  .tags :deep(.n) {
    margin-left: auto;
  }
}
</style>
