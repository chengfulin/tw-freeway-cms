<script setup lang="ts">
import AppButton from './AppButton.vue'
import AppIcon from './AppIcon.vue'

withDefaults(defineProps<{ message?: string; retryLabel?: string }>(), {
  message: '目前無法取得路況資料',
  retryLabel: '重試',
})
const emit = defineEmits<{ retry: [] }>()
</script>

<template>
  <div class="errbox">
    <AppIcon
      name="warn"
      class="errbox__icon"
    />
    <b>{{ message }}</b>
    <AppButton
      variant="primary"
      @click="emit('retry')"
    >
      {{ retryLabel }}
    </AppButton>
  </div>
</template>

<style scoped>
.errbox {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-panel);
  padding: var(--ds-space-12) var(--ds-space-9);
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--ds-space-8);
}
.errbox__icon {
  width: 40px;
  height: 40px;
  color: var(--err);
}
.errbox b {
  font-size: var(--ds-fs-h2);
}
</style>
