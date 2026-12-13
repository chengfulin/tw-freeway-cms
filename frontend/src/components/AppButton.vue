<script setup lang="ts">
withDefaults(
  defineProps<{
    variant?: 'primary' | 'default' | 'danger' | 'link'
    size?: 'md' | 'sm'
    block?: boolean
    type?: 'button' | 'submit'
    disabled?: boolean
  }>(),
  { variant: 'default', size: 'md', block: false, type: 'button', disabled: false },
)
const emit = defineEmits<{ click: [e: MouseEvent] }>()
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    :class="['btn', `btn--${variant}`, `btn--${size}`, { 'btn--block': block }]"
    @click="emit('click', $event)"
  >
    <slot />
  </button>
</template>

<style scoped>
.btn {
  min-height: 48px;
  padding: var(--ds-space-4) var(--ds-space-10);
  border-radius: var(--ds-radius-control);
  border: 1px solid var(--line);
  background: var(--surface);
  font-weight: var(--ds-fw-bold);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--ds-space-4);
}
.btn--sm {
  min-height: 44px;
  padding: var(--ds-space-3) var(--ds-space-8);
  font-size: var(--ds-fs-control);
}
.btn--primary {
  background: var(--btn-bg);
  color: var(--btn-ink);
  border-color: var(--btn-bg);
}
.btn--danger {
  background: var(--danger);
  color: var(--ds-c-on-cat);
  border-color: var(--danger);
}
.btn--link {
  background: none;
  border: 0;
  color: var(--accent);
  min-height: 44px;
  padding: 0 var(--ds-space-3);
}
.btn--block {
  width: 100%;
}
.btn:disabled {
  opacity: 0.5;
}
.btn--primary:disabled {
  background: var(--chip);
  color: var(--muted);
  border-color: var(--line);
  opacity: 1;
}
</style>
