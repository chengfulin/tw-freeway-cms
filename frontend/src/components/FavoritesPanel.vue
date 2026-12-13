<script setup lang="ts">
// S1 常用路段（ui-contracts §S1 `favorites`；FR-051、FR-053、FR-054）：標題「常用路段」、計數「n / 10」、
// 每筆名稱＋條件＋改名／刪除、註記「收藏存在本機瀏覽器」；無收藏「查詢路段後可按收藏」。
// 純呈現：資料與條件文案由 view 傳入（不依賴主資料，主資料失敗時仍可顯示與操作）。
import { ref } from 'vue'
import FavoriteItem from './FavoriteItem.vue'
import { FAVORITES_EMPTY_TEXT } from '@/domain/favorites'

export interface FavoriteRow {
  id: string
  name: string
  /** 條件文案（如「國 3 南向 木柵→安坑」） */
  label: string
}

defineProps<{ items: FavoriteRow[]; countText: string }>()
const emit = defineEmits<{ open: [id: string]; rename: [id: string]; remove: [id: string] }>()

const root = ref<HTMLElement | null>(null)
/**
 * 聚焦第 index 筆名稱按鈕（超出時取最後一筆）；無收藏時聚焦標題。
 * 供刪除確認後還原焦點（被刪項目的按鈕已不在 DOM）。
 */
function focusItem(index: number): void {
  const mains = root.value?.querySelectorAll<HTMLElement>('.fav-main') ?? []
  const target = mains.length ? mains[Math.min(Math.max(index, 0), mains.length - 1)] : root.value?.querySelector<HTMLElement>('h2')
  target?.focus()
}
defineExpose({ focusItem })
</script>

<template>
  <section
    ref="root"
    class="panel favorites"
    data-region="favorites"
  >
    <div class="fh">
      <h2 tabindex="-1">
        常用路段
      </h2>
      <span class="muted">{{ countText }}</span>
    </div>
    <ul class="fav-list">
      <li
        v-if="!items.length"
        class="empty"
      >
        {{ FAVORITES_EMPTY_TEXT }}
      </li>
      <FavoriteItem
        v-for="f in items"
        :key="f.id"
        :name="f.name"
        :label="f.label"
        @open="emit('open', f.id)"
        @rename="emit('rename', f.id)"
        @remove="emit('remove', f.id)"
      />
    </ul>
    <p class="note">
      收藏存在本機瀏覽器
    </p>
  </section>
</template>

<style scoped>
.panel {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-panel);
  padding: var(--ds-space-9);
  margin-bottom: var(--ds-space-9);
  box-shadow: var(--shadow);
}
.fh {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
}
.fh h2:focus {
  outline: none;
}
.fh h2 {
  font-size: var(--ds-fs-h2);
  margin-bottom: var(--ds-space-5);
}
.muted {
  color: var(--muted);
  font-size: var(--ds-fs-body-sm);
}
.fav-list {
  list-style: none;
  margin: var(--ds-space-5) 0 0;
  padding: 0;
}
.empty {
  text-align: center;
  color: var(--muted);
  padding: var(--ds-space-9) var(--ds-space-5);
  border: 1px dashed var(--line);
  border-radius: var(--ds-radius-card);
}
.note {
  font-size: var(--ds-fs-note);
  color: var(--muted);
  margin-top: var(--ds-space-5);
}
</style>
