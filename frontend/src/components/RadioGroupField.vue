<script setup lang="ts">
// UIC §1 RadioGroupField：`fieldset.fld > legend .rds`（里程子模式方向）。
import { useId } from 'vue'

export interface RadioOption {
  value: string
  label: string
}

withDefaults(
  defineProps<{
    legend: string
    modelValue: string
    options: RadioOption[]
    disabled?: boolean
  }>(),
  { disabled: false },
)
const emit = defineEmits<{ 'update:modelValue': [value: string] }>()
const name = `rd-${useId()}`

function onChange(e: Event): void {
  emit('update:modelValue', (e.target as HTMLInputElement).value)
}
</script>

<template>
  <fieldset class="fld">
    <legend>{{ legend }}</legend>
    <div class="rds">
      <label
        v-for="o in options"
        :key="o.value"
        class="rd"
      >
        <input
          type="radio"
          :name="name"
          :value="o.value"
          :checked="modelValue === o.value"
          :disabled="disabled"
          @change="onChange"
        >
        <span>{{ o.label }}</span>
      </label>
    </div>
  </fieldset>
</template>

<style scoped>
.fld {
  display: block;
  margin: 0 0 var(--ds-space-8);
  border: 0;
  padding: 0;
  min-width: 0;
}
.fld > legend {
  display: block;
  font-weight: var(--ds-fw-bold);
  margin-bottom: var(--ds-space-3);
  padding: 0;
}
.rds {
  display: flex;
  gap: var(--ds-space-7);
}
.rd {
  flex: 1;
  display: flex;
  align-items: center;
  gap: var(--ds-space-5);
  min-height: 48px;
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-control);
  background: var(--surface);
  padding: 0 var(--ds-space-7);
}
.rd input {
  width: 20px;
  height: 20px;
  margin: 0;
}
.rd:has(input:disabled) {
  opacity: 0.55;
}
</style>
