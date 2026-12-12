<!-- eslint-disable vue/multi-word-component-names -- 檔名依 ui-contracts §1／T052 固定為 Spinner -->
<script setup lang="ts">
withDefaults(defineProps<{ size?: 'sm' | 'md'; label?: string }>(), { size: 'md', label: '載入中' })
</script>

<template>
  <span
    :class="['spinner', `spinner--${size}`]"
    role="progressbar"
    :aria-label="label"
  />
</template>

<style scoped>
.spinner {
  display: inline-block;
  border-radius: var(--ds-radius-round);
  border-style: solid;
  border-color: var(--chip);
  border-top-color: var(--accent);
  vertical-align: middle;
}
.spinner--md {
  width: 44px;
  height: 44px;
  border-width: 5px;
  animation: spinner-rot var(--ds-dur-spin-slow) linear infinite;
}
.spinner--sm {
  width: 18px;
  height: 18px;
  border-width: 3px;
  animation: spinner-rot var(--ds-dur-spin) linear infinite;
}
@keyframes spinner-rot {
  to {
    transform: rotate(360deg);
  }
}
</style>
