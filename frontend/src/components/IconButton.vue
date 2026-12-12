<script setup lang="ts">
import AppIcon from './AppIcon.vue'
import type { IconName } from './icons'

defineProps<{ label: string; icon: IconName | 'pencil'; disabled?: boolean }>()
const emit = defineEmits<{ click: [e: MouseEvent] }>()
</script>

<template>
  <button
    type="button"
    class="icon-btn"
    :aria-label="label"
    :disabled="disabled"
    @click="emit('click', $event)"
  >
    <AppIcon :name="icon === 'pencil' ? 'edit' : icon" />
  </button>
</template>

<style scoped>
.icon-btn {
  width: 44px;
  height: 44px;
  border: 0;
  background: none;
  border-radius: var(--ds-radius-control);
  color: var(--muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.icon-btn:hover {
  background: var(--chip);
}
</style>
