<script setup lang="ts">
// 示意條色段（ui-contracts §1 MileStrip／StripSegment）：類別色與圖示取自 categoryMeta（FR-010 三處共用）。
// aria-label「壅塞 106–100K（頭份–新竹系統）」，有層別時加「（平面）」。
// 點選 emit select(Event.id)，由 view 捲動到並展開、高亮對應事件卡（FR-039）。
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { STRIP_ROW_H } from './mileStripLayout'
import { CATEGORY_META } from '@/domain/categoryMeta'
import { formatPosition, levelLabel } from '@/domain/format'
import type { ApiEvent } from '@/domain/types'

const props = defineProps<{
  event: ApiEvent
  /** 左緣位置（0–1） */
  left: number
  /** 寬度（0–1）；點狀時忽略 */
  width: number
  /** 第幾列（避免重疊） */
  row: number
  /** 範圍太短以點狀呈現 */
  point: boolean
}>()
const emit = defineEmits<{ select: [id: string] }>()

const meta = computed(() => CATEGORY_META[props.event.category])
const layer = computed(() => levelLabel(props.event.level))
const label = computed(() => `${meta.value.name} ${formatPosition(props.event)}${layer.value ? `（${layer.value}）` : ''}`)
const style = computed(() => ({
  top: `${props.row * STRIP_ROW_H + 4}px`,
  left: `${props.left * 100}%`,
  ...(props.point ? {} : { width: `${props.width * 100}%` }),
}))
</script>

<template>
  <button
    type="button"
    :class="['seg', `cat-${meta.key}`, { 'seg--pt': point }]"
    :style="style"
    :title="label"
    :aria-label="label"
    :data-ev="event.id"
    @click="emit('select', event.id)"
  >
    <AppIcon :name="meta.icon" />{{ layer }}
  </button>
</template>

<style scoped>
.seg {
  position: absolute;
  height: 24px;
  border: 0;
  border-radius: var(--ds-radius-seg);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--ds-space-1);
  font-size: var(--ds-fs-2xs);
  font-weight: var(--ds-fw-bold);
  padding: 0 var(--ds-space-2);
  overflow: hidden;
  min-width: 26px;
  white-space: nowrap;
  color: var(--ds-c-on-cat);
}
.seg--pt {
  transform: translateX(-50%);
  border-radius: var(--ds-radius-card);
}
.seg :deep(.icon) {
  width: 16px;
  height: 16px;
}
.cat-acc {
  background: var(--c-acc);
}
.cat-obs {
  background: var(--c-obs);
}
.cat-jam {
  background: var(--c-jam);
  color: var(--ds-c-jam-ink);
}
.cat-con {
  background: var(--c-con);
}
.cat-wx {
  background: var(--c-wx);
}
</style>
