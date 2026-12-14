<script setup lang="ts">
// 車道（ui-contracts §1 LaneTrack；Prototype `div.ln > i.trk`；FR-015、FR-018、S3-13）：
// - paint 為 null：該側無車道（單向另一側留空），輸出空的 `.ln`。
// - dashed（鄰接摺疊列）：一條虛線。
// - 否則依 paint.split（平面／高架重疊在本列的比例範圍，可多段）畫子車道：重疊範圍內左右兩條
//   （`.n2a` 平面、`.n2b` 高架），範圍外單一車道（`.n1`）。
// - 色段／色點（StripSegment）依 paint.pieces；car 為真時畫車輛標記（前方模式目前位置）。
import { computed } from 'vue'
import CarMarker from './CarMarker.vue'
import StripSegment from './StripSegment.vue'
import type { LanePaint, Side } from '@/domain/vertical'

const props = withDefaults(
  defineProps<{
    side: Side
    paint: LanePaint | null
    dashed?: boolean
    car?: boolean
    /** 點色段後高亮的事件 id */
    highlighted?: string | null
  }>(),
  { dashed: false, car: false, highlighted: null },
)
const emit = defineEmits<{ select: [id: string] }>()

interface Track {
  key: string
  cls: 'n1' | 'n2a' | 'n2b'
  top: number
  bottom: number
}

const pct = (x: number) => `${Math.round(x * 10000) / 100}%`

const tracks = computed<Track[]>(() => {
  if (!props.paint) return []
  const ranges = [...props.paint.split].sort((a, b) => a.from - b.from)
  const out: Track[] = []
  let at = 0
  ranges.forEach((r, i) => {
    if (r.from > at) out.push({ key: `n1-${i}`, cls: 'n1', top: at, bottom: r.from })
    out.push({ key: `a-${i}`, cls: 'n2a', top: r.from, bottom: r.to })
    out.push({ key: `b-${i}`, cls: 'n2b', top: r.from, bottom: r.to })
    at = Math.max(at, r.to)
  })
  if (at < 1) out.push({ key: 'n1-end', cls: 'n1', top: at, bottom: 1 })
  return out
})
</script>

<template>
  <div :class="['ln', `ln-${side.toLowerCase()}`]">
    <template v-if="paint">
      <i
        v-if="dashed"
        class="trk dash"
      />
      <template v-else>
        <i
          v-for="t in tracks"
          :key="t.key"
          :class="['trk', t.cls]"
          :style="{ top: pct(t.top), height: pct(t.bottom - t.top) }"
        />
      </template>
      <StripSegment
        v-for="(p, i) in paint.pieces"
        :key="`${p.item.event.id}-${i}`"
        :item="p.item"
        :top="p.top"
        :height="p.height"
        :dot="p.dot"
        :label="p.label"
        :highlighted="highlighted === p.item.event.id"
        @select="emit('select', $event)"
      />
      <CarMarker v-if="car" />
    </template>
  </div>
</template>

<style scoped>
.ln {
  position: relative;
  min-height: 100%;
}
.trk {
  position: absolute;
  background: var(--line);
  border-radius: var(--ds-radius-xs);
  transform: translateX(-50%);
}
.trk.n1 {
  left: 50%;
  width: calc(var(--ds-w-lane) * 0.6);
}
.trk.n2a {
  left: 25%;
  width: calc(var(--ds-w-lane) * 0.3);
}
.trk.n2b {
  left: 75%;
  width: calc(var(--ds-w-lane) * 0.3);
}
.trk.dash {
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  border-radius: 0;
  background: repeating-linear-gradient(to bottom, var(--muted) 0 4px, transparent 4px 8px);
}
</style>
