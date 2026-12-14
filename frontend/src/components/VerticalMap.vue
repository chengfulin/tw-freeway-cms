<script setup lang="ts">
// 縱向示意（ui-contracts §1 VerticalMap、§2、§3.3；Prototype `div.vmap.m-{l|r|d}`；FR-014～FR-019、FR-021）：
// 依 VerticalView.rows 依序輸出節點列（VerticalNodeRow）、摺疊列（FoldRow）、區間列（VerticalIntervalRow）。
// 版面：mode 'd'「左卡片欄｜左車道｜中軸｜右車道｜右卡片欄」、'l'「卡片欄｜示意」、'r'「示意｜卡片欄」。
// 事件卡以 scoped slot `card`（{ item, side }）由 view 提供（EventCard variant 'beside'）。
// emits：select(事件 id)——點色段；unfold(names)——點摺疊列（view 先 capture 錨點再加入 foldOpen）。
// 不自動捲動（FR-011）；捲動補償由 view 以 useScrollAnchor 處理（research R-4）。
import FoldRow from './FoldRow.vue'
import VerticalIntervalRow from './VerticalIntervalRow.vue'
import VerticalNodeRow from './VerticalNodeRow.vue'
import type { Side, VerticalView, VItem } from '@/domain/vertical'

withDefaults(
  defineProps<{
    view: VerticalView
    /** 點色段後高亮的事件 id（色段 .hl 光暈） */
    highlighted?: string | null
  }>(),
  { highlighted: null },
)
const emit = defineEmits<{ select: [id: string]; unfold: [names: string[]] }>()
defineSlots<{ card?: (props: { item: VItem; side: Side }) => unknown }>()
</script>

<template>
  <div
    :class="['vmap', `m-${view.mode}`]"
    data-region="vertical-map"
  >
    <template
      v-for="row in view.rows"
      :key="row.kind === 'interval' ? `i-${row.t0}-${row.t1}` : row.anchor"
    >
      <VerticalNodeRow
        v-if="row.kind === 'node'"
        :row="row"
        :mode="view.mode"
        :highlighted="highlighted"
        @select="emit('select', $event)"
      />
      <FoldRow
        v-else-if="row.kind === 'fold'"
        :row="row"
        :mode="view.mode"
        @unfold="emit('unfold', $event)"
      />
      <VerticalIntervalRow
        v-else
        :row="row"
        :mode="view.mode"
        :highlighted="highlighted"
        @select="emit('select', $event)"
      >
        <template #left>
          <template
            v-for="it in row.cards.L"
            :key="it.event.id"
          >
            <slot
              name="card"
              :item="it"
              side="L"
            />
          </template>
        </template>
        <template #right>
          <template
            v-for="it in row.cards.R"
            :key="it.event.id"
          >
            <slot
              name="card"
              :item="it"
              side="R"
            />
          </template>
        </template>
      </VerticalIntervalRow>
    </template>
  </div>
</template>

<style>
/* 列版面為各列元件共用（不 scoped，一律以 .vmap 限定範圍） */
.vmap {
  position: relative;
}
.vmap .vr {
  --vmap-mid: calc(var(--ds-w-lane) * 2 + var(--ds-w-axis));
  display: grid;
  column-gap: var(--ds-space-5);
}
.vmap .vr.m-d {
  grid-template-columns: minmax(0, 1fr) var(--vmap-mid) minmax(0, 1fr);
}
.vmap .vr.m-l {
  grid-template-columns: minmax(0, 1fr) var(--vmap-mid);
}
.vmap .vr.m-r {
  grid-template-columns: var(--vmap-mid) minmax(0, 1fr);
}
.vmap .vm {
  position: relative;
  display: grid;
  grid-template-columns: var(--ds-w-lane) var(--ds-w-axis) var(--ds-w-lane);
}
.vmap .vr.nd {
  min-height: var(--ds-h-node-min);
}
.vmap .vr.vi {
  min-height: var(--ds-h-interval-min);
}
.vmap .vr.vi.lab {
  min-height: calc(var(--ds-h-interval-min) + var(--ds-h-node-min));
}
.vmap .vr.vi.dash {
  min-height: calc(var(--ds-h-node-min) - var(--ds-space-6));
}
.vmap .vc {
  min-width: 0;
  padding: var(--ds-space-4) 0 0;
}
.vmap .vc > * {
  margin-bottom: var(--ds-space-5);
}
.vmap .ax {
  position: relative;
  min-height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--ds-space-1) 0;
}
.vmap .ax::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: var(--line);
}
@media (max-width: 959px) {
  /* 雙向縮窄車道與中軸：在 .vmap.m-d 範圍內改寫 lane／axis token，子元件（LaneTrack、StripSegment）沿用 */
  .vmap.m-d {
    --ds-w-lane: var(--ds-w-lane-dual-narrow);
    --ds-w-axis: var(--ds-w-axis-dual-narrow);
  }
  .vmap.m-d .vr {
    column-gap: var(--ds-space-4);
  }
  /*
   * 示意旁事件卡精簡樣式（T085；Prototype `.vc .ev*`、`.vmap.m-d .vc .ev*`，FR-019、FR-027、AC-P26，S3-40）。
   * 只作用於卡片欄（.vc）內的卡，更前方卡（ahead-beyond）不受影響；選擇器層級高於 EventCard scoped 規則。
   * 單向：類別 15px、位置與摘要 14px、徽章 26px。
   */
  .vmap .vc .ev {
    padding: var(--ds-pad-ev-narrow);
    border-radius: var(--ds-radius-control);
  }
  .vmap .vc .ev-h {
    gap: var(--ds-space-4);
  }
  .vmap .vc .ev-cat {
    font-size: var(--ds-fs-control);
  }
  .vmap .vc .ev-pos {
    font-size: var(--ds-fs-body-sm);
    margin-top: var(--ds-space-3);
  }
  .vmap .vc .ev-sum {
    font-size: var(--ds-fs-body-sm);
    line-height: var(--ds-lh-ev-sum-narrow);
  }
  .vmap .vc .cat-badge {
    width: var(--ds-sz-badge-narrow);
    height: var(--ds-sz-badge-narrow);
  }
  .vmap .vc .cat-badge .icon {
    width: var(--ds-sz-badge-ic-narrow);
    height: var(--ds-sz-badge-ic-narrow);
  }
  .vmap .vc .src li {
    font-size: var(--ds-fs-body-sm);
  }
  .vmap .vc .bpos {
    display: block;
    margin: 0;
  }
  /* 雙向：卡片欄更窄——類別 14px、位置與摘要 12px、徽章 22px；收合時位置與摘要單行截斷，展開後換行 */
  .vmap.m-d .vc .ev {
    padding: var(--ds-pad-ev-dual-narrow);
  }
  .vmap.m-d .vc .ev-h {
    gap: var(--ds-space-3);
  }
  .vmap.m-d .vc .ev-cat {
    font-size: var(--ds-fs-body-sm);
  }
  .vmap.m-d .vc .cat-badge {
    width: var(--ds-sz-badge-dual-narrow);
    height: var(--ds-sz-badge-dual-narrow);
  }
  .vmap.m-d .vc .cat-badge .icon {
    width: var(--ds-sz-badge-ic-dual-narrow);
    height: var(--ds-sz-badge-ic-dual-narrow);
  }
  .vmap.m-d .vc .ev:not(.open) .ev-pos,
  .vmap.m-d .vc .ev:not(.open) .ev-sum {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .vmap.m-d .vc .ev-pos,
  .vmap.m-d .vc .ev-sum {
    font-size: var(--ds-fs-sm);
  }
  .vmap.m-d .vc .ev-x {
    font-size: var(--ds-fs-note);
  }
  .vmap.m-d .vc .src li {
    font-size: var(--ds-fs-sm);
    overflow-wrap: anywhere;
  }
}
</style>
