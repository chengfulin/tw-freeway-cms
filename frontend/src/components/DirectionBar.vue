<script setup lang="ts">
// 方向小標列（ui-contracts §1 DirectionBar、§3.2、§4.2；Prototype `div.dirbar[role=group][aria-label=方向]`；FR-012、FR-024）：
// 每格 `b`「南向 ↓」＋`span.dtx` 該方向空狀態文字（sub 為 null 不輸出）；cells 依 L、R 順序（VerticalView.dirCells）。
// 單向且在右側時 cell 靠右（`.dcell.sr`）。
import type { DirCell } from '@/domain/vertical'

defineProps<{ cells: DirCell[] }>()
</script>

<template>
  <div
    class="dirbar"
    role="group"
    aria-label="方向"
    data-region="direction-bar"
  >
    <div
      v-for="c in cells"
      :key="c.dir"
      :class="['dcell', { sr: cells.length === 1 && c.side === 'R' }]"
    >
      <b>{{ c.label }}</b><span
        v-if="c.sub"
        class="dtx"
      >{{ c.sub }}</span>
    </div>
  </div>
</template>

<style scoped>
.dirbar {
  position: sticky;
  top: 0;
  z-index: 6;
  display: flex;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-card);
  margin-bottom: var(--ds-space-5);
  box-shadow: var(--shadow);
}
.dcell {
  flex: 1;
  min-width: 0;
  padding: var(--ds-space-5) var(--ds-space-6);
  border-left: 1px solid var(--line);
}
.dcell:first-child {
  border-left: 0;
}
.dcell.sr {
  text-align: right;
}
.dcell b {
  display: block;
  font-size: var(--ds-fs-body);
}
.dtx {
  display: block;
  font-size: var(--ds-fs-body-sm);
  line-height: 1.35;
  color: var(--muted);
}
</style>
