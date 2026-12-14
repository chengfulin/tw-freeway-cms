<script setup lang="ts">
// 其他看板訊息（ui-contracts §1 BoardMessageList、§3.2 other-messages、§4.2；FR-025、FR-013）：
// `section.boards` > `button.boards-h[aria-expanded]`（「其他看板訊息（n）」＋chevron）＋展開清單
// （每列「國 1 北向 105.0K」＋原文，Vue 插值輸出）。預設收合；0 則不渲染。
// 展開狀態受控（v-model:open 綁 useResultUi().boardsOpen）：0 則隱藏時值留在外部，再出現時沿用（SB US-04 規則 24）。
// 雙向查詢也只有一個區塊——呼叫端合併兩向訊息後傳入。
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { directionLabel, formatKmFixed } from '@/domain/format'
import type { BoardMessage } from '@/domain/types'

const props = withDefaults(defineProps<{ messages: BoardMessage[]; shortLabel: string; open?: boolean }>(), { open: false })
const emit = defineEmits<{ 'update:open': [open: boolean] }>()

const rows = computed(() =>
  props.messages.map((m, i) => ({
    key: `${m.boardId}-${i}`,
    pos: [props.shortLabel, m.direction ? directionLabel(m.direction) : '', formatKmFixed(m.km)].filter(Boolean).join(' '),
    text: m.text,
  })),
)
</script>

<template>
  <section
    v-if="messages.length"
    class="boards"
    data-region="other-messages"
  >
    <button
      type="button"
      class="boards-h"
      :aria-expanded="open ? 'true' : 'false'"
      @click="emit('update:open', !open)"
    >
      <span>其他看板訊息（{{ messages.length }}）</span><AppIcon name="chev" />
    </button>
    <ul :hidden="!open">
      <li
        v-for="r in rows"
        :key="r.key"
      >
        <span class="bpos">{{ r.pos }}</span>{{ r.text }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.boards {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-6) var(--ds-space-8);
}
.boards-h {
  display: flex;
  width: 100%;
  align-items: center;
  justify-content: space-between;
  gap: var(--ds-space-5);
  background: none;
  border: 0;
  padding: 0;
  min-height: 44px;
  color: inherit;
  font-size: var(--ds-fs-body);
  font-weight: var(--ds-fw-bold);
  text-align: left;
}
.boards-h :deep(.icon) {
  transition: transform 0.15s;
}
.boards-h[aria-expanded='true'] :deep(.icon) {
  transform: rotate(180deg);
}
.boards ul {
  list-style: none;
  margin: var(--ds-space-3) 0 0;
  padding: 0;
}
.boards ul[hidden] {
  display: none;
}
.boards li {
  padding: var(--ds-space-4) 0;
  border-top: 1px solid var(--line);
  font-size: var(--ds-fs-control);
}
.boards li:first-child {
  border-top: 0;
}
.bpos {
  display: inline-block;
  font-size: var(--ds-fs-note);
  color: var(--muted);
  margin-right: var(--ds-space-5);
}
</style>
