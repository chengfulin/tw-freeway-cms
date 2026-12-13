<script setup lang="ts">
// 其他看板訊息（ui-contracts §1 BoardMessageList、§S3 other-messages；FR-006）：
// 列「國 1 北向 105.0K」＋原文（Vue 插值輸出）。無訊息時由呼叫端不顯示。
import { computed } from 'vue'
import { directionLabel, formatKmFixed } from '@/domain/format'
import type { BoardMessage } from '@/domain/types'

const props = defineProps<{ messages: BoardMessage[]; shortLabel: string }>()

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
    class="boards"
    data-region="other-messages"
  >
    <h4>其他看板訊息</h4>
    <ul>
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
.boards h4 {
  font-size: var(--ds-fs-body);
  margin-bottom: var(--ds-space-4);
}
.boards ul {
  list-style: none;
  margin: 0;
  padding: 0;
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
