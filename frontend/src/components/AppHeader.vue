<script setup lang="ts">
import AppIcon from './AppIcon.vue'
</script>

<template>
  <header
    class="app-header"
    data-region="app-header"
  >
    <div class="app-header__in">
      <AppIcon
        name="road"
        class="app-header__logo"
      />
      <h1>國道即時路況</h1>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
.app-header__in {
  max-width: var(--ds-w-wrap);
  margin: 0 auto;
  padding: var(--ds-space-7) var(--ds-space-9);
  display: flex;
  align-items: center;
  gap: var(--ds-space-6);
}
.app-header__logo {
  width: 28px;
  height: 28px;
  color: var(--accent);
}
h1 {
  font-size: var(--ds-fs-title);
  font-weight: var(--ds-fw-bold);
}
@media (max-width: 420px) {
  h1 {
    font-size: var(--ds-fs-h2);
  }
}
</style>
