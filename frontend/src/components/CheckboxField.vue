<script setup lang="ts">
withDefaults(defineProps<{ label: string; modelValue: boolean; disabled?: boolean }>(), { disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>()

function onChange(e: Event): void {
  emit('update:modelValue', (e.target as HTMLInputElement).checked)
}
</script>

<template>
  <label class="chk">
    <input
      type="checkbox"
      :checked="modelValue"
      :disabled="disabled"
      @change="onChange"
    >
    {{ label }}
  </label>
</template>

<style scoped>
.chk {
  display: flex;
  align-items: center;
  gap: var(--ds-space-6);
  min-height: 44px;
  margin-bottom: var(--ds-space-7);
  font-weight: var(--ds-fw-medium);
}
.chk input {
  width: 22px;
  height: 22px;
  margin: 0;
}
</style>
