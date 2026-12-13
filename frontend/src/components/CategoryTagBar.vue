<script setup lang="ts">
// 類別標籤列（ui-contracts §1 CategoryTagBar、§S3 `category-tags`、§S4；FR-043）：
// `div.tags[role=group]`（aria-label「類別篩選」）依 CATS 順序列五個 CategoryTag。
// counts 只計主範圍（路段雙向為兩向合計、前方不含更前方），由呼叫端以 domain 計算後傳入；
// 選取狀態與切換由呼叫端接 prefsStore（components 不 import stores）。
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
</style>
