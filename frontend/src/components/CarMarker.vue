<script setup lang="ts">
// 車輛標記（ui-contracts §1 CarMarker；Prototype `span.vcar`）：前方模式目前位置、所在車道中央；純裝飾，aria-hidden。
import AppIcon from './AppIcon.vue'
</script>

<template>
  <span
    class="vcar"
    aria-hidden="true"
  ><AppIcon name="car" /></span>
</template>

<style scoped>
.vcar {
  position: absolute;
  z-index: 4;
  left: 50%;
  top: 50%;
  width: var(--ds-w-car);
  height: var(--ds-w-car);
  border-radius: var(--ds-radius-round);
  background: var(--accent);
  color: var(--btn-ink);
  display: flex;
  align-items: center;
  justify-content: center;
  transform: translate(-50%, -50%);
  box-shadow: var(--shadow);
}
.vcar :deep(.icon) {
  width: calc(var(--ds-w-car) - var(--ds-space-6));
  height: calc(var(--ds-w-car) - var(--ds-space-6));
  /* 線框車：沿用 AppIcon 預設 fill:none、stroke:currentColor（同 Prototype `.vcar .ic`） */
}
</style>
