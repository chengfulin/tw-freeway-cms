<script setup lang="ts">
// S1 首頁－路段查詢（`/`；ui-contracts §S1）：app-header → home-tabs → mode-switch → ic-form → favorites。
// 交流道子模式 ic-form（US1）；里程子模式 km-form（US4，`/?mode=km`）；常用路段 FavoritesPanel（US7）。
// 常用路段（FR-051、FR-053、FR-054）：點名稱以 routeQueryToParams 直接進 `/route`；改名（FavoriteNameDialog）、
// 刪除需確認（ConfirmDialog）；條件文案不依賴主資料（favoriteLabel 降級），主資料失敗時列表仍可操作。
// 子模式以網址 `mode` 與 queryStore.mode 雙向同步：網址無 mode 而 store 為里程（如切分頁回來）時補上 `?mode=km`。
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '@/components/AppButton.vue'
import AppHeader from '@/components/AppHeader.vue'
import CheckboxField from '@/components/CheckboxField.vue'
import ConfirmDialog from '@/components/ConfirmDialog.vue'
import ErrorState from '@/components/ErrorState.vue'
import FavoriteNameDialog from '@/components/FavoriteNameDialog.vue'
import FavoritesPanel, { type FavoriteRow } from '@/components/FavoritesPanel.vue'
import HintText from '@/components/HintText.vue'
import HomeTabs, { type HomeTab } from '@/components/HomeTabs.vue'
import KmInput from '@/components/KmInput.vue'
import ModeSwitch from '@/components/ModeSwitch.vue'
import RadioGroupField from '@/components/RadioGroupField.vue'
import SelectField, { type SelectOption } from '@/components/SelectField.vue'
import SourceNote from '@/components/SourceNote.vue'
import { ROUTE_NAMES } from '@/router'
import { FAVORITE_SAVE_FAILED_TEXT, favoriteLabel } from '@/domain/favorites'
import { routeQueryToParams } from '@/domain/route'
import { HIGHWAY_IDS, type Direction, type HighwayId } from '@/domain/types'
import { useFavoritesStore } from '@/stores/favorites'
import { useMasterDataStore } from '@/stores/masterData'
import { useQueryStore, type QueryMode } from '@/stores/query'

const route = useRoute()
const router = useRouter()
const master = useMasterDataStore()
const query = useQueryStore()
const favorites = useFavoritesStore()

onMounted(() => {
  query.setTab('route')
  favorites.reload() // 其他分頁可能已改動收藏

  void master.loadHighways()
})

/** 網址 → store：`?mode=km` 進里程子模式；網址無 mode 而 store 已在里程時補回網址。 */
let first = true
watch(
  () => route.query.mode,
  (m) => {
    if (first && m === undefined && query.mode === 'km') {
      first = false
      void router.replace({ query: { ...route.query, mode: 'km' } })
      return
    }
    first = false
    query.setMode(m === 'km' ? 'km' : 'ic')
  },
  { immediate: true },
)

/** store → 網址：切換子模式以 replace 更新 `mode`（不留歷史紀錄）。 */
function onMode(m: QueryMode): void {
  query.setMode(m)
  const rest = { ...route.query }
  delete rest.mode
  void router.replace({ query: m === 'km' ? { ...rest, mode: 'km' } : rest })
}

function onTab(tab: HomeTab): void {
  if (tab === 'ahead') void router.push({ name: ROUTE_NAMES.ahead })
}

/** 國道選單固定四條（FR-001）。 */
const HIGHWAY_OPTIONS: SelectOption[] = HIGHWAY_IDS.map((id) => ({ value: id, label: `國道 ${id} 號` }))

const masterReady = computed(() => master.highwaysStatus === 'ready')
const masterError = computed(() => master.highwaysStatus === 'error')

/** 該國道交流道，依里程排序（FR-002、FR-020）。 */
const icOptions = computed<SelectOption[]>(() => {
  const hw = query.icHighway
  if (!hw) return []
  return [...hw.interchanges].sort((a, b) => a.km - b.km).map((x) => ({ value: x.name, label: x.name }))
})
const endpointsDisabled = computed(() => !query.ic.highway || !masterReady.value)
const canQuery = computed(() => masterReady.value && query.icQuery !== null)

/* 里程子模式（FR-025～FR-029） */
const kmFieldsDisabled = computed(() => !query.km.highway || !masterReady.value)
/** 超出範圍時輸入當下即 disabled（FR-027）；紅框則待離開欄位 */
const canQueryKm = computed(() => masterReady.value && query.kmQuery !== null)

function onKmHighway(v: string): void {
  query.setKmHighway(v as HighwayId | '')
}

function onKmDirection(v: string): void {
  query.setKmDirection(v as Direction)
}

function submitKm(): void {
  if (!canQueryKm.value) return
  const q = query.submitKm()
  if (q) void router.push({ name: ROUTE_NAMES.route, query: routeQueryToParams(q) })
}

function onHighway(v: string): void {
  query.setIcHighway(v as HighwayId | '')
}

function submit(): void {
  if (!canQuery.value) return
  const q = query.submitIc()
  if (q) void router.push({ name: ROUTE_NAMES.route, query: routeQueryToParams(q) })
}

function retryMaster(): void {
  void master.retryHighways()
}

/* 常用路段（US7，FR-051） */
const favRows = computed<FavoriteRow[]>(() =>
  favorites.items.map((f) => ({ id: f.id, name: f.name, label: favoriteLabel(f.query, master.highway(f.query.highway)) })),
)

function openFavorite(id: string): void {
  const f = favorites.byId(id)
  if (f) void router.push({ name: ROUTE_NAMES.route, query: routeQueryToParams(f.query) })
}

/** 改名中的收藏：開啟時固定預填名稱；條件列隨主資料載入更新。 */
const renaming = ref<{ id: string; name: string } | null>(null)
const renameError = ref<string | null>(null)
const renameCond = computed(() => {
  const f = renaming.value ? favorites.byId(renaming.value.id) : undefined
  return f ? favoriteLabel(f.query, master.highway(f.query.highway)) : ''
})

function startRename(id: string): void {
  const f = favorites.byId(id)
  if (!f) return
  renameError.value = null
  renaming.value = { id: f.id, name: f.name }
}

function saveRename(name: string): void {
  const r = renaming.value
  if (!r) return
  const res = favorites.rename(r.id, name)
  if (res.ok || res.reason !== 'writeFailed') {
    renaming.value = null
    renameError.value = null
  } else {
    renameError.value = FAVORITE_SAVE_FAILED_TEXT
  }
}

function cancelRename(): void {
  renaming.value = null
  renameError.value = null
}

const removeError = ref<string | null>(null)
const removeTitle = computed(() => (favorites.pendingRemoval ? `確定刪除「${favorites.pendingRemoval.name}」？` : ''))

function askRemove(id: string): void {
  removeError.value = null
  favorites.askRemove(id)
}

const favPanel = ref<InstanceType<typeof FavoritesPanel> | null>(null)

async function confirmRemove(): Promise<void> {
  const res = favorites.confirmRemove()
  removeError.value = !res.ok && res.reason === 'writeFailed' ? FAVORITE_SAVE_FAILED_TEXT : null
  if (!res.ok) return
  // 被刪項目的「刪除」按鈕已不在 DOM：焦點落新的第一筆主按鈕，無收藏時落「常用路段」標題（003 FR-037）
  await nextTick()
  favPanel.value?.focusItem(0)
}

function cancelRemove(): void {
  removeError.value = null
  favorites.cancelRemove()
}
</script>

<template>
  <div class="home">
    <AppHeader />
    <HomeTabs
      active="route"
      @select="onTab"
    />
    <main class="wrap">
      <ModeSwitch
        :model-value="query.mode"
        @update:model-value="onMode"
      />

      <section
        v-if="query.mode === 'ic'"
        class="panel"
        data-region="ic-form"
      >
        <div
          v-if="masterError"
          class="master-error"
          data-region="master-error"
        >
          <ErrorState
            message="目前無法取得交流道資料"
            @retry="retryMaster"
          />
        </div>
        <SelectField
          label="國道"
          placeholder="請選擇國道"
          :options="HIGHWAY_OPTIONS"
          :model-value="query.ic.highway"
          :disabled="!masterReady"
          @update:model-value="onHighway"
        />
        <SelectField
          label="起點交流道"
          :placeholder="query.ic.highway ? '請選擇起點' : '請先選國道'"
          :options="icOptions"
          :model-value="query.ic.from"
          :disabled="endpointsDisabled"
          @update:model-value="query.setIcFrom"
        />
        <SelectField
          label="終點交流道"
          :placeholder="query.ic.highway ? '請選擇終點' : '請先選國道'"
          :options="icOptions"
          :model-value="query.ic.to"
          :disabled="endpointsDisabled"
          @update:model-value="query.setIcTo"
        />
        <p class="dirrow">
          {{ query.icDirectionText }}
        </p>
        <CheckboxField
          label="雙向"
          :model-value="query.ic.both"
          @update:model-value="query.setIcBoth"
        />
        <AppButton
          variant="primary"
          block
          :disabled="!canQuery"
          @click="submit"
        >
          查詢
        </AppButton>
        <HintText :class="{ 'hint--warn': query.icHintWarn }">
          {{ query.icHint }}
        </HintText>
      </section>
      <section
        v-else
        class="panel"
        data-region="km-form"
      >
        <div
          v-if="masterError"
          class="master-error"
          data-region="master-error"
        >
          <ErrorState
            message="目前無法取得交流道資料"
            @retry="retryMaster"
          />
        </div>
        <SelectField
          label="國道"
          placeholder="請選擇國道"
          :options="HIGHWAY_OPTIONS"
          :model-value="query.km.highway"
          :disabled="!masterReady"
          @update:model-value="onKmHighway"
        />
        <RadioGroupField
          legend="方向"
          :options="query.kmDirections"
          :model-value="query.km.direction"
          :disabled="kmFieldsDisabled"
          @update:model-value="onKmDirection"
        />
        <KmInput
          label="起點里程"
          placeholder="例如 15"
          :model-value="query.km.a"
          :help="query.kmHelpA.text"
          :bad="query.kmHelpA.bad"
          :disabled="kmFieldsDisabled"
          @update:model-value="query.setKmA"
          @blur="query.touchKm('a')"
        />
        <KmInput
          label="終點里程"
          placeholder="例如 30"
          :model-value="query.km.b"
          :help="query.kmHelpB.text"
          :bad="query.kmHelpB.bad"
          :disabled="kmFieldsDisabled"
          @update:model-value="query.setKmB"
          @blur="query.touchKm('b')"
        />
        <AppButton
          variant="primary"
          block
          :disabled="!canQueryKm"
          @click="submitKm"
        >
          查詢
        </AppButton>
        <HintText :class="{ 'hint--warn': query.kmHintWarn }">
          {{ query.kmHint }}
        </HintText>
      </section>

      <FavoritesPanel
        ref="favPanel"
        :items="favRows"
        :count-text="favorites.countText"
        @open="openFavorite"
        @rename="startRename"
        @remove="askRemove"
      />
    </main>
    <SourceNote class="home-source" />
    <FavoriteNameDialog
      :open="renaming !== null"
      mode="rename"
      :cond="renameCond"
      :initial-name="renaming?.name ?? ''"
      :error="renameError"
      @save="saveRename"
      @cancel="cancelRename"
    />
    <ConfirmDialog
      :open="favorites.pendingRemoval !== null"
      :title="removeTitle"
      :error="removeError"
      @confirm="confirmRemove"
      @cancel="cancelRemove"
    />
  </div>
</template>

<style scoped>
.wrap {
  max-width: var(--ds-w-narrow);
  margin: 0 auto;
  padding: var(--ds-space-9);
}
/* 007 CR-01：來源行在 <main> 之外，自行置中並補與 .wrap 相同的左右內距 */
.home-source {
  max-width: var(--ds-w-narrow);
  margin: 0 auto;
  padding-inline: var(--ds-space-9);
}
.panel {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-panel);
  padding: var(--ds-space-9);
  margin-bottom: var(--ds-space-9);
  box-shadow: var(--shadow);
}
.master-error {
  margin-bottom: var(--ds-space-8);
}
.dirrow {
  margin: 0 0 var(--ds-space-7);
  font-weight: var(--ds-fw-bold);
}
.hint--warn {
  color: var(--err);
  font-weight: var(--ds-fw-medium);
}
</style>
