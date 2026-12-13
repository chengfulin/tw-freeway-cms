<script setup lang="ts">
export type HomeTab = 'route' | 'ahead'

defineProps<{ active: HomeTab }>()
const emit = defineEmits<{ select: [tab: HomeTab] }>()

const TABS: { id: HomeTab; label: string }[] = [
  { id: 'route', label: '路段查詢' },
  { id: 'ahead', label: '前方路況' },
]
</script>

<template>
  <div
    class="home-tabs"
    data-region="home-tabs"
  >
    <nav
      class="home-tabs__in"
      role="tablist"
      aria-label="首頁分頁"
    >
      <button
        v-for="t in TABS"
        :key="t.id"
        type="button"
        role="tab"
        class="home-tabs__tab"
        :aria-selected="active === t.id ? 'true' : 'false'"
        @click="emit('select', t.id)"
      >
        {{ t.label }}
      </button>
    </nav>
  </div>
</template>

<style scoped>
.home-tabs {
  background: var(--surface);
  border-bottom: 1px solid var(--line);
}
.home-tabs__in {
  max-width: var(--ds-w-wrap);
  margin: 0 auto;
  padding: 0 var(--ds-space-9);
  display: flex;
  gap: var(--ds-space-3);
}
.home-tabs__tab {
  background: none;
  border: 0;
  border-bottom: 4px solid transparent;
  padding: var(--ds-space-6) var(--ds-space-9);
  min-height: 48px;
  font-weight: var(--ds-fw-medium);
  color: var(--muted);
}
.home-tabs__tab[aria-selected='true'] {
  color: var(--accent);
  border-bottom-color: var(--accent);
  font-weight: var(--ds-fw-bold);
}
</style>
