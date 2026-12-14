<script setup lang="ts">
// 縱向示意色段／色點（ui-contracts §1 StripSegment、§3.2、§3.3；FR-018、FR-021）：
// Prototype `button.vseg`／`button.vseg.dot`。依區間列內比例 top／height 定位（data-model §3.5 片段定位），
// 橫向依版面層別 laneLevel（平面左半、高架右半；未分層與高架重疊時佔左半）與並排 slot 分格（Prototype segHTML）。
// aria-label「壅塞 106–100K（頭份–新竹系統）」，有層別時加「（平面）」「（高架）」；內字「平」「高」（label 為 null 時無層別字）。
// 點選／Enter emit select(Event.id)，由 view 展開、高亮對應事件卡；highlighted 時加 .hl 光暈。
import { computed } from 'vue'
import AppIcon from './AppIcon.vue'
import { CATEGORY_META } from '@/domain/categoryMeta'
import { formatPosition, levelLabel } from '@/domain/format'
import type { VItem } from '@/domain/vertical'

const props = withDefaults(
  defineProps<{
    item: VItem
    /** 區間列內上緣比例（0–1） */
    top: number
    /** 高度比例（0–1）；色點忽略 */
    height: number
    /** 單點事件畫成色點 */
    dot: boolean
    /** 層別字（narrowDual 時為 null） */
    label: '平' | '高' | null
    /** 點色段後的光暈 */
    highlighted?: boolean
  }>(),
  { highlighted: false },
)
const emit = defineEmits<{ select: [id: string] }>()

const meta = computed(() => CATEGORY_META[props.item.event.category])
const layer = computed(() => levelLabel(props.item.level))
const aria = computed(() => `${meta.value.name} ${formatPosition(props.item.event)}${layer.value ? `（${layer.value}）` : ''}`)

const pct = (x: number) => `${Math.round(x * 10000) / 100}%`
const style = computed(() => {
  // 層別：平面左半、高架右半；同層並排 slot 均分（Prototype segHTML）。
  // 依版面層別：未分層但與高架重疊者佔左半（laneLevel＝surface），其餘未分層全寬。
  const lv = props.item.laneLevel
  const g0 = lv === 'elevated' ? 0.5 : 0
  const g1 = lv ? g0 + 0.5 : 1
  const gw = (g1 - g0) / Math.max(1, props.item.slots)
  const cx = g0 + (props.item.slot + 0.5) * gw
  const wf = Math.round(gw * 60) / 100
  const width = `calc(var(--ds-w-lane) * ${wf})`
  return {
    left: pct(cx),
    top: pct(props.top),
    ...(props.dot ? { width: `max(calc(var(--ds-h-seg-min) + var(--ds-space-3)), ${width})` } : { width, height: pct(props.height) }),
  }
})
</script>

<template>
  <button
    type="button"
    :class="['vseg', `cat-${meta.key}`, { dot, hl: highlighted, fresh: item.fresh }]"
    :style="style"
    :title="aria"
    :aria-label="aria"
    :data-id="item.event.id"
    @click="emit('select', item.event.id)"
  >
    <span
      v-if="label"
      class="lt"
    >{{ label }}</span>
    <AppIcon
      v-else-if="!item.level"
      :name="meta.icon"
    />
  </button>
</template>

<style scoped>
.vseg {
  position: absolute;
  z-index: 3;
  border: 0;
  padding: 0;
  border-radius: var(--ds-radius-bar);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: var(--ds-fs-2xs);
  font-weight: var(--ds-fw-bold);
  line-height: 1;
  transform: translateX(-50%);
  min-height: var(--ds-h-seg-min);
  overflow: visible;
  color: var(--ds-c-on-cat);
  cursor: pointer;
}
/* 觸控目標放大（不影響外觀） */
.vseg::after {
  content: '';
  position: absolute;
  left: calc(-1 * var(--ds-space-4));
  right: calc(-1 * var(--ds-space-4));
  top: 50%;
  height: max(100%, 36px);
  transform: translateY(-50%);
}
.vseg :deep(.icon) {
  width: var(--ds-h-seg-min);
  height: var(--ds-h-seg-min);
}
.vseg.dot {
  border-radius: var(--ds-radius-round);
  aspect-ratio: 1;
  transform: translate(-50%, -50%);
}
.vseg.hl {
  outline: var(--ds-bw-flash) solid var(--accent);
  outline-offset: 1px;
  animation: vseg-glow var(--ds-dur-flash) ease-out 1;
}
.vseg.fresh {
  animation: vseg-glow var(--ds-dur-new) ease-out 1;
}
@keyframes vseg-glow {
  0% {
    box-shadow:
      0 0 0 4px var(--ds-glow),
      0 0 12px 5px var(--ds-glow);
  }
  100% {
    box-shadow: 0 0 0 0 transparent;
  }
}
.cat-acc {
  background: var(--c-acc);
}
.cat-obs {
  background: var(--c-obs);
  color: var(--ds-c-obs-ink);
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
