<script setup lang="ts">
// 摺疊列（ui-contracts §1 FoldRow；Prototype `button.fold`；FR-017）：「⋯ n 個交流道（xx–yyK）」。
// 按鈕帶 `data-anc="f-<第一個名稱>"` 與 `data-names="名1|名2|…"`（research R-4 實作約定：useScrollAnchor 由此做名稱對映）。
// 點擊 emit unfold(全部名稱)，由 view 加入 foldOpen 就地展開；無再摺回控制。
import { computed } from 'vue'
import { foldText, type FoldRow, type VerticalView } from '@/domain/vertical'

const props = defineProps<{
  row: FoldRow
  mode: VerticalView['mode']
}>()
const emit = defineEmits<{ unfold: [names: string[]] }>()

const text = computed(() => foldText(props.row))
</script>

<template>
  <div :class="['vr', 'nd', `m-${mode}`]">
    <div
      v-if="mode !== 'r'"
      class="vc cl"
    />
    <div class="vm">
      <button
        type="button"
        class="fold"
        :data-anc="row.anchor"
        :data-names="row.names.join('|')"
        @click="emit('unfold', [...row.names])"
      >
        {{ text }}
      </button>
    </div>
    <div
      v-if="mode !== 'l'"
      class="vc cr"
    />
  </div>
</template>

<style scoped>
.fold {
  grid-column: 1 / 4;
  position: relative;
  z-index: 3;
  min-height: 44px;
  margin: var(--ds-space-1) 0;
  padding: var(--ds-space-3) var(--ds-space-4);
  border: 1px dashed var(--muted);
  border-radius: var(--ds-radius-fold);
  background: var(--chip);
  color: var(--ink);
  font-size: var(--ds-fs-note);
  font-weight: var(--ds-fw-bold);
  line-height: var(--ds-lh-tight);
  cursor: pointer;
}
@media (max-width: 959px) {
  .m-d .fold {
    font-size: var(--ds-fs-sm);
    padding: var(--ds-space-3);
  }
}
</style>
