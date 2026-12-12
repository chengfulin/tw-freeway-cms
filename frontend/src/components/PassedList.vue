<script setup lang="ts">
// 已通過（ui-contracts §1 PassedList、§S4 passed；FR-031、D-6）：身後 0–3 km 的看板訊息，
// 列「已通過」標籤＋「0.2 公里前」＋「國 3 南向 31.0K」＋原文（Vue 插值輸出）。無則由呼叫端不顯示。
import { computed } from 'vue'
import { boardPositionText, passedDistanceText, type AheadMessage } from '@/domain/ahead'

const props = defineProps<{ items: AheadMessage[]; shortLabel: string }>()

const rows = computed(() =>
  props.items.map((x, i) => ({
    key: `${x.message.boardId}-${i}`,
    dist: passedDistanceText(x.distance),
    pos: boardPositionText(props.shortLabel, x.message),
    text: x.message.text,
  })),
)
</script>

<template>
  <section
    class="passed"
    data-region="passed"
  >
    <h4>已通過</h4>
    <ul>
      <li
        v-for="r in rows"
        :key="r.key"
      >
        <span class="pbadge">已通過</span><span class="pd">{{ r.dist }}</span><span class="bpos">{{ r.pos }}</span>{{ r.text }}
      </li>
    </ul>
  </section>
</template>

<style scoped>
.passed {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-6) var(--ds-space-8);
}
.passed h4 {
  font-size: var(--ds-fs-body);
  margin-bottom: var(--ds-space-4);
}
.passed ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.passed li {
  padding: var(--ds-space-4) 0;
  border-top: 1px solid var(--line);
  font-size: var(--ds-fs-control);
}
.passed li:first-child {
  border-top: 0;
}
.pbadge {
  display: inline-block;
  font-size: var(--ds-fs-sm);
  background: var(--chip);
  border-radius: var(--ds-radius-pill);
  padding: 0 var(--ds-space-5);
  margin-right: var(--ds-space-4);
  font-weight: var(--ds-fw-bold);
}
.pd {
  font-size: var(--ds-fs-note);
  color: var(--muted);
  margin-right: var(--ds-space-5);
}
.bpos {
  display: inline-block;
  font-size: var(--ds-fs-note);
  color: var(--muted);
  margin-right: var(--ds-space-5);
}
</style>
