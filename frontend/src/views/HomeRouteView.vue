<script setup lang="ts">
// S1 首頁－路段查詢（`/`；ui-contracts §S1）：app-header → home-tabs → mode-switch → ic-form → favorites。
// 交流道子模式（US1）；里程子模式 km-form 由 US4、常用路段 FavoritesPanel 由 US7 填入。
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import AppButton from '@/components/AppButton.vue'
import AppHeader from '@/components/AppHeader.vue'
import CheckboxField from '@/components/CheckboxField.vue'
import ErrorState from '@/components/ErrorState.vue'
import HintText from '@/components/HintText.vue'
import HomeTabs, { type HomeTab } from '@/components/HomeTabs.vue'
import ModeSwitch from '@/components/ModeSwitch.vue'
import SelectField, { type SelectOption } from '@/components/SelectField.vue'
import { ROUTE_NAMES } from '@/router'
import { routeQueryToParams } from '@/domain/route'
import { HIGHWAY_IDS, type HighwayId } from '@/domain/types'
import { useMasterDataStore } from '@/stores/masterData'
import { useQueryStore } from '@/stores/query'

const router = useRouter()
const master = useMasterDataStore()
const query = useQueryStore()

onMounted(() => {
  query.setTab('route')
  void master.loadHighways()
})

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
        @update:model-value="query.setMode"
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
      />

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
