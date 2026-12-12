<script setup lang="ts">
export type QueryModeOption = 'ic' | 'km'

defineProps<{ modelValue: QueryModeOption }>()
const emit = defineEmits<{ 'update:modelValue': [mode: QueryModeOption] }>()

const MODES: { id: QueryModeOption; label: string }[] = [
  { id: 'ic', label: '交流道' },
  { id: 'km', label: '里程' },
]
</script>

<template>
  <div
    class="modes"
    role="group"
    aria-label="查詢方式"
    data-region="mode-switch"
  >
    <button
      v-for="m in MODES"
      :key="m.id"
      type="button"
      class="mode-btn"
      :aria-pressed="modelValue === m.id ? 'true' : 'false'"
      @click="emit('update:modelValue', m.id)"
    >
      {{ m.label }}
    </button>
  </div>
</template>

<style scoped>
.modes {
  display: flex;
  background: var(--chip);
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-3);
  margin-bottom: var(--ds-space-9);
}
.mode-btn {
  flex: 1;
  min-height: 44px;
  border: 0;
  background: none;
  border-radius: var(--ds-radius-mode);
  font-weight: var(--ds-fw-bold);
  color: var(--muted);
}
.mode-btn[aria-pressed='true'] {
  background: var(--surface);
  color: var(--accent);
  box-shadow: var(--shadow);
}
</style>
