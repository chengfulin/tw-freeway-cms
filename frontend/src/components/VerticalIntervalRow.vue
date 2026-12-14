<script setup lang="ts">
// 縱向示意區間列（ui-contracts §1 VerticalIntervalRow；Prototype `div.vr.vi`）：
// 「左卡片欄｜左車道｜中軸｜右車道｜右卡片欄」（mode 'l'／'r' 只留該側卡片欄，FR-015、FR-019）。
// 兩側卡片欄為插槽 left／right（事件卡由 view 依 row.cards 放入）；鄰接摺疊列時 `.dash`（虛線車道）；
// 有重疊標籤時 `.lab`（列較高）並於中軸畫 OverlapLabel（FR-018、D-5）。
import { computed } from 'vue'
import LaneTrack from './LaneTrack.vue'
import OverlapLabel from './OverlapLabel.vue'
import type { IntervalRow, VerticalView } from '@/domain/vertical'

const props = withDefaults(
  defineProps<{
    row: IntervalRow
    mode: VerticalView['mode']
    highlighted?: string | null
  }>(),
  { highlighted: null },
)
const emit = defineEmits<{ select: [id: string] }>()
defineSlots<{ left?: () => unknown; right?: () => unknown }>()

/** 標籤上緣：本列子車道起點（Prototype 同；任一側有車道即可） */
const labelTop = computed(() => {
  const lane = props.row.lanes.L ?? props.row.lanes.R
  return lane?.split[0]?.from ?? 0
})
</script>

<template>
  <div :class="['vr', 'vi', `m-${mode}`, { dash: row.dashed, lab: row.overlapLabel !== null }]">
    <div
      v-if="mode !== 'r'"
      class="vc cl"
    >
      <slot name="left" />
    </div>
    <div class="vm">
      <LaneTrack
        side="L"
        :paint="row.lanes.L"
        :dashed="row.dashed"
        :highlighted="highlighted"
        @select="emit('select', $event)"
      />
      <div class="ax">
        <OverlapLabel
          v-if="row.overlapLabel"
          :text="row.overlapLabel"
          :top="labelTop"
        />
      </div>
      <LaneTrack
        side="R"
        :paint="row.lanes.R"
        :dashed="row.dashed"
        :highlighted="highlighted"
        @select="emit('select', $event)"
      />
    </div>
    <div
      v-if="mode !== 'l'"
      class="vc cr"
    >
      <slot name="right" />
    </div>
  </div>
</template>
