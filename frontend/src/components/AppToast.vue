<script setup lang="ts">
defineProps<{ message: string | null }>()
</script>

<template>
  <div
    class="toast"
    role="status"
    aria-live="polite"
    :hidden="!message"
  >
    {{ message ?? '' }}
  </div>
</template>

<style scoped>
.toast {
  position: fixed;
  left: 50%;
  bottom: 96px;
  transform: translateX(-50%);
  background: var(--ink);
  color: var(--surface);
  border-radius: var(--ds-radius-pill);
  padding: var(--ds-space-6) var(--ds-space-10);
  z-index: 60;
  font-weight: var(--ds-fw-medium);
  box-shadow: var(--ds-shadow-dialog);
}
</style>
