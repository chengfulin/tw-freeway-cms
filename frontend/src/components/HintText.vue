<template>
  <p class="hint">
    <slot />
  </p>
</template>

<style scoped>
.hint {
  min-height: 24px;
  margin-top: var(--ds-space-5);
  font-size: var(--ds-fs-body-sm);
  color: var(--muted);
}
</style>
