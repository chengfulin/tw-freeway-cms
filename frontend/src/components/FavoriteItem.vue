<script setup lang="ts">
// 常用路段一筆（ui-contracts §S1 favorites；Prototype `li.fav`）：`button.fav-main`（名稱＋條件，點擊直接查詢，FR-051）
// ＋IconButton「改名：<名稱>」「刪除：<名稱>」。
import IconButton from './IconButton.vue'

defineProps<{ name: string; label: string }>()
const emit = defineEmits<{ open: []; rename: []; remove: [] }>()
</script>

<template>
  <li class="fav">
    <button
      type="button"
      class="fav-main"
      @click="emit('open')"
    >
      <b>{{ name }}</b>
      <small>{{ label }}</small>
    </button>
    <IconButton
      :label="`改名：${name}`"
      icon="edit"
      @click="emit('rename')"
    />
    <IconButton
      :label="`刪除：${name}`"
      icon="trash"
      @click="emit('remove')"
    />
  </li>
</template>

<style scoped>
.fav {
  display: flex;
  align-items: center;
  border-top: 1px solid var(--line);
}
.fav-main {
  flex: 1;
  text-align: left;
  background: none;
  border: 0;
  padding: var(--ds-space-6) var(--ds-space-2);
  min-height: 56px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
}
.fav-main b {
  font-size: var(--ds-fs-body);
}
.fav-main small {
  font-size: var(--ds-fs-body-sm);
  color: var(--muted);
}
</style>
