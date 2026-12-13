<script setup lang="ts">
// 里程示意條（ui-contracts §1 MileStrip、§S3 mile-strip；FR-039）：依行進方向由左到右，
// 交流道刻度（「頭份 110.4K」；里程查詢另有兩端點「15K／起」「30K／迄」，tick.sub）與事件範圍色段；國 1 有層別時平面、高架分列（FR-003）。
// 色段與刻度標籤的排列沿用 Prototype 的避讓規則；避讓計算用實際容器寬度（ResizeObserver 量測 .st-in，
// 量不到時退回 width 名目值），窄螢幕與雙向分區不再重疊。
// 目前位置刻度（tick.me）：標籤強調色、軌道上加「目前位置」箭頭（Prototype `.lb.me`、`.car`）。
// 點色段 emit select(Event.id)，由 view 捲動到並展開、高亮對應卡（FR-039）。
import { STRIP_ROW_H } from './mileStripLayout'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import StripSegment from './StripSegment.vue'
import { num1 } from '@/domain/format'
import type { StripSegmentModel, StripTick } from '@/domain/route'

const props = withDefaults(
  defineProps<{
    ticks: StripTick[]
    segments: StripSegmentModel[]
    /** 名目寬度（px）：量不到實際容器寬度時（SSR、測試環境）才用於避讓計算 */
    width?: number
  }>(),
  { width: 340 },
)
const emit = defineEmits<{ select: [id: string] }>()

const inner = ref<HTMLElement | null>(null)
const measured = ref<number | null>(null)
let observer: ResizeObserver | null = null
onMounted(() => {
  const el = inner.value
  if (!el) return
  if (el.clientWidth > 0) measured.value = el.clientWidth
  if (typeof ResizeObserver === 'undefined') return
  observer = new ResizeObserver((entries) => {
    const w = entries[0]?.contentRect.width ?? 0
    if (w > 0) measured.value = w
  })
  observer.observe(el)
})
onBeforeUnmount(() => {
  observer?.disconnect()
  observer = null
})
const stripW = computed(() => measured.value ?? props.width)
const me = computed(() => props.ticks.find((t) => t.me) ?? null)

const ROW_H = STRIP_ROW_H
const LABEL_ROW_H = 30
const POINT_MIN_PX = 26

interface Placed {
  seg: StripSegmentModel
  row: number
  point: boolean
}

const layout = computed(() => {
  const W = stripW.value
  const hasLayers = props.segments.some((s) => s.event.level !== null)
  const groups: (string | null)[] = hasLayers ? ['surface', 'elevated'] : [null]
  const placed: Placed[] = []
  let rowN = 0
  for (const g of groups) {
    const list = props.segments
      .filter((s) => g === null || (s.event.level ?? 'surface') === g)
      .slice()
      .sort((a, b) => a.l - b.l)
    const lanes: number[] = []
    for (const s of list) {
      const point = (s.r - s.l) * W < POINT_MIN_PX
      const L = point ? s.l * W - 18 : s.l * W
      const R = point ? s.l * W + 18 : s.r * W
      let i = lanes.findIndex((end) => end < L - 2)
      if (i < 0) i = lanes.length
      lanes[i] = R
      placed.push({ seg: s, row: rowN + i, point })
    }
    rowN += Math.max(1, lanes.length)
  }
  return { placed, height: rowN * ROW_H + 10 }
})

function textW(s: string): number {
  let w = 0
  for (let i = 0; i < s.length; i++) w += s.charCodeAt(i) > 255 ? 11.5 : 6.2
  return w
}

const labels = computed(() => {
  const W = stripW.value
  const lanes: number[] = []
  let height = 0
  const out = props.ticks.map((t) => {
    const sub = t.sub ?? `${num1(t.km)}K`
    const w = Math.max(textW(t.name), textW(sub)) + 8
    const x = t.f * W
    let i = lanes.findIndex((end) => end < x - w / 2 - 2)
    if (i < 0) i = Math.min(lanes.length, 3)
    lanes[i] = x + w / 2
    height = Math.max(height, (i + 1) * LABEL_ROW_H)
    return { key: `${t.name}-${t.km}`, name: t.name, sub, me: !!t.me, left: `${t.f * 100}%`, top: `${i * LABEL_ROW_H}px` }
  })
  return { items: out, height: `${height}px` }
})
</script>

<template>
  <div
    class="strip"
    data-region="mile-strip"
  >
    <div class="strip-h">
      <span>里程示意條</span><span>行進方向 →</span>
    </div>
    <div
      ref="inner"
      class="st-in"
    >
      <div
        class="st-tr"
        :style="{ height: `${layout.height}px` }"
      >
        <StripSegment
          v-for="p in layout.placed"
          :key="`${p.seg.event.id}-${p.seg.part}`"
          :event="p.seg.event"
          :left="p.seg.l"
          :width="p.seg.r - p.seg.l"
          :row="p.row"
          :point="p.point"
          @select="emit('select', $event)"
        />
        <span
          v-if="me"
          class="car"
          aria-hidden="true"
          :style="{ left: `${me.f * 100}%` }"
        ><AppIcon name="me" /></span>
        <div class="axis" />
        <i
          v-for="t in labels.items"
          :key="t.key"
          class="tk"
          :style="{ left: t.left }"
        />
      </div>
      <div
        class="st-lb"
        :style="{ height: labels.height }"
      >
        <div
          v-for="t in labels.items"
          :key="t.key"
          :class="['lb', { 'lb--me': t.me }]"
          :style="{ left: t.left, top: t.top }"
        >
          <b>{{ t.name }}</b><span>{{ t.sub }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.strip {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-6) var(--ds-space-7) var(--ds-space-5);
}
.strip-h {
  display: flex;
  justify-content: space-between;
  font-size: var(--ds-fs-note);
  color: var(--muted);
  margin-bottom: var(--ds-space-5);
}
.st-in {
  position: relative;
  margin: 0 30px;
}
.st-tr {
  position: relative;
}
.axis {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 6px;
  border-radius: var(--ds-radius-xs);
  background: var(--line);
}
.tk {
  position: absolute;
  bottom: -3px;
  width: 2px;
  height: 12px;
  background: var(--muted);
  margin-left: -1px;
}
.st-lb {
  position: relative;
  margin-top: var(--ds-space-6);
}
.lb {
  position: absolute;
  transform: translateX(-50%);
  text-align: center;
  font-size: var(--ds-fs-xs);
  line-height: var(--ds-lh-tight);
  white-space: nowrap;
}
.lb b {
  display: block;
  font-weight: var(--ds-fw-bold);
}
.lb--me b {
  color: var(--accent);
}
.car {
  position: absolute;
  bottom: 6px;
  transform: translateX(-50%);
  color: var(--accent);
  line-height: 0;
}
.car :deep(.icon) {
  width: 22px;
  height: 22px;
  fill: currentColor;
}
.lb span {
  color: var(--muted);
  font-size: var(--ds-fs-2xs);
}
</style>
