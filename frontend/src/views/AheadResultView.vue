<script setup lang="ts">
// S4 前方路況結果頁（`/ahead/result`；ui-contracts §S4）——只接線，計算在 domain/ahead.ts、定位在 locateStore。
// 區塊：result-header（← 結束前方路況、位置、重疊註記、資料時間＋重新整理、前方距離）→ banners
// → result-grid〔左 category-tags → broadcast → mile-strip；右 main-heading → events → ahead-beyond
// → other-messages → passed〕→ foot。
// - 更新週期由 useUpdateCycle（T046）負責；beforeFetch 掛 locateStore.relocate()，自動與手動皆先重新定位再取資料，
//   取資料失敗時位置仍前進（FR-033）。重新定位回傳 stopCycle（權限撤銷、離開國道、跨國道判不出方向）時
//   停止更新週期並回 `/ahead` 顯示對應例外畫面（FR-038、FR-057）。
// - 「← 結束前方路況」與其他主動離開：locateStore 回 idle（FR-059）；計時由 useUpdateCycle 於離開時清除。
// - banners 的資料狀態標示與資料時間分鐘數遞增由 US3 T086 擴充；category-tags（US5）、broadcast（US6）為佔位，
//   broadcast 佔位以 data-summary 暴露摘要句供驗收（播報列由 US6 實作）。
import { computed, onBeforeUnmount, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import BoardMessageList from '@/components/BoardMessageList.vue'
import DistanceSegmented from '@/components/DistanceSegmented.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import EventCard from '@/components/EventCard.vue'
import FootNote from '@/components/FootNote.vue'
import MileStrip from '@/components/MileStrip.vue'
import PassedList from '@/components/PassedList.vue'
import ResultHeader from '@/components/ResultHeader.vue'
import SkeletonLoader from '@/components/SkeletonLoader.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import { useUpdateCycle } from '@/composables/useUpdateCycle'
import {
  aheadDistanceText,
  aheadEmptyText,
  aheadSummaryInput,
  aheadView,
  locFailBannerText,
  mainHeadingText,
  positionText,
} from '@/domain/ahead'
import { dataTimeText } from '@/domain/format'
import { resultDisplay } from '@/domain/resultMachine'
import type { StripTick } from '@/domain/route'
import { composeSummary } from '@/domain/summary'
import { ROUTE_NAMES } from '@/router'
import { services } from '@/services/registry'
import { useLocateStore } from '@/stores/locate'
import { useMasterDataStore } from '@/stores/masterData'
import { usePrefsStore, type AheadKm } from '@/stores/prefs'
import { useResultStore } from '@/stores/result'

const router = useRouter()
const locate = useLocateStore()
const master = useMasterDataStore()
const result = useResultStore()
const prefs = usePrefsStore()

const pos = computed(() => locate.position)
const highway = computed(() => (pos.value ? master.highway(pos.value.highway) : undefined))

/** 重新定位離開結果頁（權限撤銷／離開國道／跨國道判不出方向）：停止更新週期並回 `/ahead`。 */
function leaveToLocate(): void {
  cycle.stop()
  void router.replace({ name: ROUTE_NAMES.ahead })
}

const cycle = useUpdateCycle({
  highway: () => pos.value?.highway ?? null,
  beforeFetch: async () => {
    const r = await locate.relocate()
    if (r.effects.some((e) => e.type === 'stopCycle')) leaveToLocate()
  },
})

if (pos.value) void cycle.start()
else void router.replace({ name: ROUTE_NAMES.ahead })

// 重新定位落在另一條國道（FR-057）：改取該國道資料
watch(
  () => pos.value?.highway,
  (hw, prev) => {
    if (hw && prev && hw !== prev) void cycle.start()
  },
)

// 主動離開結果頁（← 結束前方路況、返回等）：回未定位（FR-059）；重新定位失敗離開時保留例外狀態供 S2 顯示
onBeforeRouteLeave(() => {
  cycle.stop()
  if (locate.isLocated) locate.reset()
})
onBeforeUnmount(() => {
  cycle.stop()
  result.reset()
})

/** 依目前狀態重算的「現在」（資料時間分鐘數的逐分遞增由 US3 T086 擴充）。 */
const now = computed(() => {
  void result.state
  void locate.state
  return services().clock.now()
})
const display = computed(() => resultDisplay(result.state, now.value))
const isError = computed(() => display.value.kind === 'error')
const dataTime = computed(() => (display.value.kind === 'ready' ? dataTimeText(display.value.data.dataTime, now.value) : '—'))
const title = computed(() => (pos.value && highway.value ? positionText(pos.value, highway.value) : ''))
const locFail = computed(() => locate.locFailMinutes(now.value))

const view = computed(() => {
  const d = display.value
  if (d.kind !== 'ready' || !pos.value || !highway.value) return null
  return aheadView(d.data, pos.value, prefs.aheadKm, prefs.selectedCats, highway.value)
})
const overlap = computed(() => view.value?.overlap ?? pos.value?.overlap ?? false)

/** 示意條刻度：左端「目前位置 31.2K」、右端「前方 1 公里 32.2K」，中間為交流道。 */
const ticks = computed<StripTick[]>(() => {
  const v = view.value
  if (!v) return []
  return [{ name: '目前位置', km: v.startKm, f: 0 }, ...v.ticks, { name: `前方 ${v.aheadKm} 公里`, km: v.endKm, f: 1 }]
})

const summary = computed(() => {
  const d = display.value
  const v = view.value
  if (!v || d.kind !== 'ready') return ''
  return composeSummary(aheadSummaryInput(v), { selectedCats: prefs.selectedCats, ageMin: d.ageMin, stale: d.stale })
})

function setAheadKm(km: AheadKm): void {
  prefs.setAheadKm(km)
}

function end(): void {
  cycle.stop()
  locate.reset()
  void router.push({ name: ROUTE_NAMES.ahead })
}

function refresh(): void {
  void cycle.refresh('manual')
}

function retry(): void {
  void cycle.retry()
}
</script>

<template>
  <main class="wrap result">
    <ResultHeader
      :title="title"
      :data-time="dataTime"
      back-label="← 結束前方路況"
      :show-refresh="!isError"
      :updating="display.kind === 'ready' && display.updating"
      @back="end"
      @refresh="refresh"
    >
      <p
        v-if="overlap"
        class="rh-note"
      >
        此處平面與高架重疊，兩層事件都會列出
      </p>
      <DistanceSegmented
        class="rh-dist"
        :model-value="prefs.aheadKm"
        @update:model-value="setAheadKm"
      />
    </ResultHeader>
    <div data-region="banners">
      <StatusBanner
        v-if="locFail !== null"
        tone="fail"
      >
        {{ locFailBannerText(locFail) }}
      </StatusBanner>
    </div>

    <ErrorState
      v-if="isError"
      @retry="retry"
    />
    <SkeletonLoader v-else-if="!view" />
    <div
      v-else
      class="res-grid"
      data-region="result-grid"
    >
      <aside class="res-l">
        <!-- US5：CategoryTagBar -->
        <div data-region="category-tags" />
        <!-- US6：BroadcastBar（摘要句先以 data-summary 暴露） -->
        <div
          data-region="broadcast"
          :data-summary="summary"
        />
        <MileStrip
          :ticks="ticks"
          :segments="view.segments"
        />
      </aside>
      <section class="res-r">
        <h3
          class="main-h"
          data-region="main-heading"
        >
          {{ mainHeadingText(view.aheadKm) }}
        </h3>
        <div
          class="events"
          data-region="events"
        >
          <EmptyState
            v-if="view.empty"
            :message="aheadEmptyText(view)"
            :action-label="view.empty === 'noneSelected' ? '全選' : undefined"
            @action="prefs.selectAll"
          />
          <template v-else>
            <EventCard
              v-for="e in view.visible"
              :key="e.id"
              :event="e"
              :short-label="view.shortLabel"
              :distance-text="aheadDistanceText(e.distance)"
            />
          </template>
        </div>
        <section
          v-if="view.beyond"
          class="ahead"
          data-region="ahead-beyond"
        >
          <h4>更前方</h4>
          <EventCard
            :event="view.beyond"
            :short-label="view.shortLabel"
            :distance-text="aheadDistanceText(view.beyond.distance)"
          />
        </section>
        <BoardMessageList
          v-if="view.messages.length"
          :messages="view.messages"
          :short-label="view.shortLabel"
        />
        <PassedList
          v-if="view.passed.length"
          :items="view.passed"
          :short-label="view.shortLabel"
        />
      </section>
    </div>
    <FootNote />
  </main>
</template>

<style scoped>
.wrap {
  max-width: var(--ds-w-wrap);
  margin: 0 auto;
  padding: var(--ds-space-9);
}
.result > :deep(.errbox),
.result > :deep(.skel) {
  margin-bottom: var(--ds-space-7);
}
/* ResultHeader 的預設 slot 在資料時間之前；前方距離依 §S4 排在資料時間之後 */
.result :deep(.rh) {
  display: flex;
  flex-direction: column;
}
.result :deep(.rh-dist) {
  order: 1;
}
.rh-note {
  font-size: var(--ds-fs-body-sm);
  color: var(--muted);
  margin: var(--ds-space-3) 0 0;
}
.res-grid {
  display: block;
}
.res-l > *,
.res-r > * {
  margin-bottom: var(--ds-space-7);
}
.res-l > [data-region='category-tags']:empty,
.res-l > [data-region='broadcast']:empty {
  margin-bottom: 0;
}
.main-h {
  font-size: var(--ds-fs-body);
  margin: 0 0 var(--ds-space-4);
  display: flex;
  align-items: baseline;
  gap: var(--ds-space-5);
}
.ahead {
  background: var(--surface);
  border: 1px solid var(--line);
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-6) var(--ds-space-8);
}
.ahead h4 {
  font-size: var(--ds-fs-body);
  margin-bottom: var(--ds-space-4);
}
@media (min-width: 960px) {
  .res-grid {
    display: grid;
    grid-template-columns: var(--ds-w-res-left) minmax(0, 1fr);
    gap: 0 var(--ds-space-12);
    align-items: start;
  }
  .res-l {
    position: sticky;
    top: var(--ds-space-7);
  }
}
</style>
