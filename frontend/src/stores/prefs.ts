/**
 * prefsStore（data-model §3.5）：記憶體保存、跨查詢保留、**不持久化**。
 * - selectedCats：預設五類全選；跨更新與重新查詢保留（FR-043）
 * - aheadKm：1｜3｜5｜10，預設 1
 * - autoSpeak：預設 false；路段與前方共用、離開結果頁不重置（FR-048）
 */
import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { CATS } from '@/domain/categoryMeta'
import type { AheadKm, Category } from '@/domain/types'

/** 型別與選項定義在 domain（components 不得 import stores）；此處再匯出以相容既有引用。 */
export { AHEAD_KM_OPTIONS, type AheadKm } from '@/domain/types'

export const usePrefsStore = defineStore('prefs', () => {
  const selectedCats = ref<Set<Category>>(new Set(CATS))
  const aheadKm = ref<AheadKm>(1)
  const autoSpeak = ref(false)

  const noneSelected = computed(() => selectedCats.value.size === 0)

  function isSelected(c: Category): boolean {
    return selectedCats.value.has(c)
  }

  function toggleCategory(c: Category): void {
    const next = new Set(selectedCats.value)
    if (next.has(c)) next.delete(c)
    else next.add(c)
    selectedCats.value = next
  }

  function selectAll(): void {
    selectedCats.value = new Set(CATS)
  }

  function setAheadKm(km: AheadKm): void {
    aheadKm.value = km
  }

  function setAutoSpeak(v: boolean): void {
    autoSpeak.value = v
  }

  return { selectedCats, aheadKm, autoSpeak, noneSelected, isSelected, toggleCategory, selectAll, setAheadKm, setAutoSpeak }
})
