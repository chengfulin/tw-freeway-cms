<script setup lang="ts">
// 平面／高架重疊標籤（ui-contracts §1 OverlapLabel；Prototype `div.ovl-l`；FR-018、D-5）。
// 文字由 domain/vertical.ts 依 hw.elevatedRanges 組出（「平面／高架重疊（{from}–{to}K）」）：
// 每段各在其第一個相交的非虛線區間出一個；同一區間有多段時以「、」串接（data-model 實作回寫）。
// top：標籤在區間列內的上緣比例（取該列子車道起點，Prototype 同）。
import { computed } from 'vue'

const props = withDefaults(defineProps<{ text: string; top?: number }>(), { top: 0 })
const style = computed(() => ({ top: `${Math.round(props.top * 10000) / 100}%` }))
</script>

<template>
  <div
    class="ovl-l"
    :style="style"
  >
    {{ text }}
  </div>
</template>

<style scoped>
.ovl-l {
  position: absolute;
  z-index: 2;
  left: var(--ds-space-1);
  right: var(--ds-space-1);
  font-size: var(--ds-fs-xs);
  line-height: var(--ds-lh-tight);
  border: 1px solid var(--muted);
  border-radius: var(--ds-radius-sm);
  background: var(--surface);
  color: var(--muted);
  padding: 1px var(--ds-space-2);
  text-align: center;
}
</style>
