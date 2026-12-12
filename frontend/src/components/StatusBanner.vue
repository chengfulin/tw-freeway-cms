<script setup lang="ts">
import AppIcon from './AppIcon.vue'

defineProps<{ tone: 'fail' | 'warn' }>()
</script>

<template>
  <div
    :class="['banner', `banner--${tone}`]"
    role="alert"
  >
    <AppIcon name="warn" />
    <b><slot /></b>
  </div>
</template>

<style scoped>
.banner {
  display: flex;
  gap: var(--ds-space-6);
  align-items: flex-start;
  border: 1px solid;
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-6) var(--ds-space-8);
  margin-bottom: var(--ds-space-7);
}
.banner--warn {
  background: var(--warn-bg);
  color: var(--warn-ink);
  border-color: var(--warn-line);
}
.banner--fail {
  background: var(--fail-bg);
  color: var(--fail-ink);
  border-color: var(--fail-line);
}
</style>
