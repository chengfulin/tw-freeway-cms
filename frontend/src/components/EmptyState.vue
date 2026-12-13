<script setup lang="ts">
import AppButton from './AppButton.vue'

defineProps<{ message: string; actionLabel?: string }>()
const emit = defineEmits<{ action: [] }>()
</script>

<template>
  <div class="empty">
    <p>{{ message }}</p>
    <AppButton
      v-if="actionLabel"
      @click="emit('action')"
    >
      {{ actionLabel }}
    </AppButton>
  </div>
</template>

<style scoped>
.empty {
  text-align: center;
  color: var(--muted);
  padding: var(--ds-space-10) var(--ds-space-5);
  border: 1px dashed var(--line);
  border-radius: var(--ds-radius-card);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--ds-space-6);
}
</style>
