<script setup lang="ts">
// 縱向示意節點列（ui-contracts §1 VerticalNodeRow；Prototype `div.vr.nd`）：交流道、里程端點、目前位置、前方端點。
// `data-anc="n-<名稱>"` 供捲動錨點補償（research R-4）；`.nlab` 名稱＋里程，里程端點／前方端點 `.nlab.end`、目前位置 `.nlab.me`。
// 兩側卡片欄留空（卡片只插在區間列）；跨越本節點的色段在車道畫滿列高；前方模式目前位置畫車輛標記。
import { computed } from 'vue'
import LaneTrack from './LaneTrack.vue'
import type { NodeRow, VerticalView } from '@/domain/vertical'

const props = withDefaults(
  defineProps<{
    row: NodeRow
    mode: VerticalView['mode']
    highlighted?: string | null
  }>(),
  { highlighted: null },
)
const emit = defineEmits<{ select: [id: string] }>()

const labelClass = computed(() => (props.row.node.kind === 'ic' ? null : props.row.node.kind))
</script>

<template>
  <div
    :class="['vr', 'nd', `m-${mode}`]"
    :data-anc="row.anchor"
  >
    <div
      v-if="mode !== 'r'"
      class="vc cl"
    />
    <div class="vm">
      <LaneTrack
        side="L"
        :paint="row.lanes.L"
        :car="row.car === 'L'"
        :highlighted="highlighted"
        @select="emit('select', $event)"
      />
      <div class="ax">
        <div :class="['nlab', labelClass]">
          <b>{{ row.node.name }}</b><span>{{ row.node.sub }}</span>
        </div>
      </div>
      <LaneTrack
        side="R"
        :paint="row.lanes.R"
        :car="row.car === 'R'"
        :highlighted="highlighted"
        @select="emit('select', $event)"
      />
    </div>
    <div
      v-if="mode !== 'l'"
      class="vc cr"
    />
  </div>
</template>

<style scoped>
.nlab {
  position: relative;
  z-index: 2;
  max-width: 100%;
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-fold);
  text-align: center;
  font-size: var(--ds-fs-note);
  line-height: var(--ds-lh-tight);
  padding: var(--ds-space-1) var(--ds-space-2);
}
.nlab b {
  display: block;
  font-weight: var(--ds-fw-bold);
  font-size: var(--ds-fs-note);
}
.nlab span {
  display: block;
  color: var(--muted);
  font-size: var(--ds-fs-sm);
}
.nlab.end {
  border-style: dashed;
}
.nlab.me {
  border-color: var(--accent);
  color: var(--accent);
}
.nlab.me span {
  color: var(--accent);
}
@media (min-width: 960px) {
  .nlab,
  .nlab b {
    font-size: var(--ds-fs-body-sm);
  }
  .nlab span {
    font-size: var(--ds-fs-note);
  }
}
@media (max-width: 959px) {
  .m-d .nlab,
  .m-d .nlab b {
    font-size: var(--ds-fs-sm);
  }
  .m-d .nlab span {
    font-size: var(--ds-fs-xs);
  }
}
</style>
