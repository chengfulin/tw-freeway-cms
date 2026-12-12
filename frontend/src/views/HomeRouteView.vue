<script setup lang="ts">
// S1 首頁－路段查詢（`/`；ui-contracts §S1）：app-header → home-tabs → mode-switch → ic-form → favorites。
// 交流道子模式 ic-form（US1）；里程子模式 km-form（US4，`/?mode=km`）；常用路段 FavoritesPanel 由 US7 填入。
// 子模式以網址 `mode` 與 queryStore.mode 雙向同步：網址無 mode 而 store 為里程（如切分頁回來）時補上 `?mode=km`。
import { computed, onMounted, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppButton from '@/components/AppButton.vue'
import AppHeader from '@/components/AppHeader.vue'
import CheckboxField from '@/components/CheckboxField.vue'
import ErrorState from '@/components/ErrorState.vue'
import HintText from '@/components/HintText.vue'
import HomeTabs, { type HomeTab } from '@/components/HomeTabs.vue'
import KmInput from '@/components/KmInput.vue'
import ModeSwitch from '@/components/ModeSwitch.vue'
import RadioGroupField from '@/components/RadioGroupField.vue'
import SelectField, { type SelectOption } from '@/components/SelectField.vue'
import { ROUTE_NAMES } from '@/router'
import { routeQueryToParams } from '@/domain/route'
import { HIGHWAY_IDS, type Direction, type HighwayId } from '@/domain/types'
import { useMasterDataStore } from '@/stores/masterData'
import { useQueryStore, type QueryMode } from '@/stores/query'

const route = useRoute()
const router = useRouter()
const master = useMasterDataStore()
const query = useQueryStore()

onMounted(() => {
  query.setTab('route')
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

      <!-- 常用路段：US7 T112 以 FavoritesPanel 替換此佔位 -->
      <section
        class="favorites-placeholder"
        data-region="favorites"
      />
    </main>
  </div>
</template>

<style scoped>
.wrap {
  max-width: var(--ds-w-narrow);
  margin: 0 auto;
  padding: var(--ds-space-9);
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
