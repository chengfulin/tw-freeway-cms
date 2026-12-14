<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'default' | 'danger' | 'link'
    size?: 'md' | 'sm'
    block?: boolean
    type?: 'button' | 'submit'
    disabled?: boolean
    /**
     * 不可按但可聚焦（003 FR-037）：輸出 `aria-disabled="true"`、不輸出 `disabled`；
     * 點擊（含原生 Enter／Space 觸發的 click）preventDefault 且不 emit，外觀沿用 disabled 樣式。
     */
    ariaDisabled?: boolean
  }>(),
  { variant: 'default', size: 'md', block: false, type: 'button', disabled: false, ariaDisabled: false },
)
const emit = defineEmits<{ click: [e: MouseEvent] }>()

function onClick(e: MouseEvent): void {
  if (props.ariaDisabled) {
    e.preventDefault()
    return
  }
  emit('click', e)
}

/** 只攔 Enter／Space（不觸發啟用、不捲動）；Tab 等其他鍵不受影響。 */
function onKeydown(e: KeyboardEvent): void {
  if (props.ariaDisabled && (e.key === 'Enter' || e.key === ' ')) e.preventDefault()
}
</script>

<template>
  <button
    :type="type"
    :disabled="disabled"
    :aria-disabled="ariaDisabled ? 'true' : undefined"
    :class="['btn', `btn--${variant}`, `btn--${size}`, { 'btn--block': block }]"
    @click="onClick"
    @keydown="onKeydown"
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
.btn:disabled,
.btn[aria-disabled='true'] {
  opacity: 0.5;
}
.btn--primary:disabled,
.btn--primary[aria-disabled='true'] {
  background: var(--chip);
  color: var(--muted);
  border-color: var(--line);
  opacity: 1;
}
</style>
