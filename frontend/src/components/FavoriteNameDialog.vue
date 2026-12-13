<script setup lang="ts">
// S5 收藏對話框（ui-contracts §S5）：新增「收藏路段」與改名「修改名稱」（role=dialog）。
// 條件列＋欄位「名稱」（預填、maxlength 20）＋「取消」「儲存」；清空（trim 後）時「儲存」disabled；
// Enter 儲存（空名不儲存）；Esc／點背景取消（AppDialog）；寫入失敗由父層傳 error 於對話框內提示（G-4）。
import { computed, nextTick, ref, useId, watch } from 'vue'
import AppButton from './AppButton.vue'
import AppDialog from './AppDialog.vue'
import { FAVORITE_NAME_MAX, isValidName } from '@/domain/favorites'

const props = withDefaults(
  defineProps<{
    open: boolean
    mode: 'add' | 'rename'
    /** 條件列文案（如「國 1 北向 頭份→新竹」） */
    cond: string
    /** 開啟時預填的名稱 */
    initialName: string
    /** 寫入失敗提示（如「儲存失敗，請稍後再試」） */
    error?: string | null
  }>(),
  { error: null },
)
const emit = defineEmits<{ save: [name: string]; cancel: [] }>()

const inputId = `fav-name-${useId()}`
const name = ref('')
const input = ref<HTMLInputElement | null>(null)
const title = computed(() => (props.mode === 'add' ? '收藏路段' : '修改名稱'))
const canSave = computed(() => isValidName(name.value))

watch(
  () => props.open,
  async (open) => {
    if (!open) return
    name.value = props.initialName
    await nextTick()
    await nextTick()
    input.value?.select()
  },
  { immediate: true },
)

/** Enter 儲存；輸入法組字中（isComposing／keyCode 229）的 Enter 是選字確認，不儲存。 */
function onEnter(e: KeyboardEvent): void {
  if (e.isComposing || e.keyCode === 229) return
  e.preventDefault()
  save()
}

function save(): void {
  if (!canSave.value) return
  emit('save', name.value.trim())
}
</script>

<template>
  <AppDialog
    :open="open"
    :title="title"
    @close="emit('cancel')"
  >
    <p class="cond">
      {{ cond }}
    </p>
    <div class="fld">
      <label :for="inputId">名稱</label>
      <input
        :id="inputId"
        ref="input"
        v-model="name"
        type="text"
        :maxlength="FAVORITE_NAME_MAX"
        autocomplete="off"
        @keydown.enter="onEnter"
      >
    </div>
    <p
      v-if="error"
      class="dlg-err"
      role="alert"
    >
      {{ error }}
    </p>
    <template #actions>
      <AppButton @click="emit('cancel')">
        取消
      </AppButton>
      <AppButton
        variant="primary"
        :disabled="!canSave"
        @click="save"
      >
        儲存
      </AppButton>
    </template>
  </AppDialog>
</template>

<style scoped>
.cond {
  color: var(--muted);
  font-size: var(--ds-fs-body-sm);
  margin-bottom: var(--ds-space-7);
}
.fld > label {
  display: block;
  font-weight: var(--ds-fw-bold);
  margin-bottom: var(--ds-space-3);
}
.fld input {
  width: 100%;
  min-height: 48px;
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-control);
  background: var(--surface);
  padding: var(--ds-space-4) var(--ds-space-7);
}
.dlg-err {
  margin-top: var(--ds-space-5);
  color: var(--err);
  font-size: var(--ds-fs-body-sm);
  font-weight: var(--ds-fw-medium);
}
</style>
