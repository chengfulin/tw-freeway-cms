<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue'

const props = withDefaults(defineProps<{ open: boolean; title: string; role?: 'dialog' | 'alertdialog' }>(), {
  role: 'dialog',
})
const emit = defineEmits<{ close: [] }>()

const titleId = `dlg-title-${useId()}`
const panel = ref<HTMLElement | null>(null)
let opener: Element | null = null

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape') {
    e.preventDefault()
    emit('close')
  }
}

function focusFirst(): void {
  const el = panel.value?.querySelector<HTMLElement>('input, select, textarea, button, [tabindex]:not([tabindex="-1"])')
  ;(el ?? panel.value)?.focus()
}

watch(
  () => props.open,
  async (open) => {
    if (open) {
      opener = document.activeElement
      document.addEventListener('keydown', onKeydown)
      await nextTick()
      focusFirst()
    } else {
      document.removeEventListener('keydown', onKeydown)
      if (opener instanceof HTMLElement) opener.focus()
      opener = null
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => document.removeEventListener('keydown', onKeydown))
</script>

<template>
  <div
    v-if="open"
    class="dialog-overlay"
    @click.self="emit('close')"
  >
    <div
      ref="panel"
      class="dialog"
      :role="role"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
    >
      <h2 :id="titleId">
        {{ title }}
      </h2>
      <slot />
      <div
        v-if="$slots.actions"
        class="dialog__actions"
      >
        <slot name="actions" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.dialog-overlay {
  position: fixed;
  inset: 0;
  background: color-mix(in srgb, var(--ink) 50%, transparent);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--ds-space-9);
  z-index: 50;
}
.dialog {
  background: var(--surface);
  border-radius: var(--ds-radius-dialog);
  padding: var(--ds-space-10);
  width: 100%;
  max-width: 420px;
  box-shadow: var(--ds-shadow-dialog);
}
.dialog h2 {
  font-size: var(--ds-fs-h2);
  margin-bottom: var(--ds-space-3);
}
.dialog__actions {
  display: flex;
  gap: var(--ds-space-6);
  justify-content: flex-end;
  margin-top: var(--ds-space-9);
}
</style>
