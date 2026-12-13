<script setup lang="ts">
import { useId } from 'vue'

export interface SelectOption {
  value: string
  label: string
}

withDefaults(
  defineProps<{
    label: string
    modelValue: string
    options: SelectOption[]
    /** 值為空字串的第一個選項文字（如「請選擇國道」） */
    placeholder?: string
    disabled?: boolean
  }>(),
  { placeholder: '', disabled: false },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const id = `sel-${useId()}`

function onChange(e: Event): void {
  emit('update:modelValue', (e.target as HTMLSelectElement).value)
}
</script>

<template>
  <div class="fld">
    <label :for="id">{{ label }}</label>
    <select
      :id="id"
      :value="modelValue"
      :disabled="disabled"
      @change="onChange"
    >
      <option
        v-if="placeholder"
        value=""
      >
        {{ placeholder }}
      </option>
      <option
        v-for="o in options"
        :key="o.value"
        :value="o.value"
      >
        {{ o.label }}
      </option>
    </select>
  </div>
</template>

<style scoped>
.fld {
  display: block;
  margin: 0 0 var(--ds-space-8);
}
.fld > label {
  display: block;
  font-weight: var(--ds-fw-bold);
  margin-bottom: var(--ds-space-3);
}
select {
  width: 100%;
  min-height: 48px;
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-control);
  background: var(--surface);
  padding: var(--ds-space-4) var(--ds-space-7);
}
select:disabled {
  opacity: 0.55;
}
</style>
