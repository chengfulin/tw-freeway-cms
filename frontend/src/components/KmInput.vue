<script setup lang="ts">
// UIC §1 KmInput：`div.num`（輸入框＋後綴「K」）＋`p.help`（最近交流道或範圍錯誤，FR-027、FR-028）。
// 輸入當下即 sanitize（只留數字與小數點、一位小數，FR-026）；離開欄位發 blur 供 store 記 touched。
import { useId } from 'vue'
import { sanitizeKm } from '@/domain/km'

withDefaults(
  defineProps<{
    label: string
    modelValue: string
    placeholder?: string
    /** 欄位說明文字（最近交流道／範圍錯誤） */
    help?: string
    /** 紅框＋錯誤色說明 */
    bad?: boolean
    disabled?: boolean
  }>(),
  { placeholder: '', help: '', bad: false, disabled: false },
)
const emit = defineEmits<{ 'update:modelValue': [value: string]; blur: [] }>()
const uid = useId()
const id = `km-${uid}`
const helpId = `km-help-${uid}`

function onInput(e: Event): void {
  const el = e.target as HTMLInputElement
  const v = sanitizeKm(el.value)
  // 值未變時 Vue 不會回寫 DOM，故於此直接截掉不合法字元
  if (v !== el.value) el.value = v
  emit('update:modelValue', v)
}
</script>

<template>
  <div class="fld">
    <label :for="id">{{ label }}</label>
    <div
      class="num"
      :class="{ bad }"
    >
      <input
        :id="id"
        type="text"
        inputmode="decimal"
        autocomplete="off"
        :value="modelValue"
        :placeholder="placeholder"
        :disabled="disabled"
        :aria-invalid="bad ? 'true' : undefined"
        :aria-describedby="helpId"
        @input="onInput"
        @blur="emit('blur')"
      >
      <span
        class="unit"
        aria-hidden="true"
      >K</span>
    </div>
    <p
      :id="helpId"
      class="help"
      :class="{ bad }"
      aria-live="polite"
    >
      {{ help }}
    </p>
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
.num {
  display: flex;
  align-items: center;
  gap: var(--ds-space-5);
}
.num input {
  flex: 1;
  min-width: 0;
  min-height: 48px;
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-control);
  background: var(--surface);
  padding: var(--ds-space-4) var(--ds-space-7);
}
.num input:disabled {
  opacity: 0.55;
}
.num.bad input {
  border-color: var(--err);
  outline: 2px solid var(--err);
}
.unit {
  font-weight: var(--ds-fw-bold);
  width: 1.2em;
}
.help {
  min-height: 22px;
  margin-top: var(--ds-space-1);
  font-size: var(--ds-fs-body-sm);
  color: var(--muted);
}
.help.bad {
  color: var(--err);
  font-weight: var(--ds-fw-medium);
}
</style>
