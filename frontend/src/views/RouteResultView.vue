<script setup lang="ts">
// S3 路段查詢結果頁（`/route?hw=1&from=頭份&to=新竹[&both=1]`；ui-contracts §S3）。
// 區塊：result-header → banners → result-grid〔左 category-tags → broadcast → mile-strip；右 events → other-messages〕→ foot。
// 雙向時右欄依方向分兩區，各含區標題＋mile-strip＋events＋other-messages。
// banners（US3 T086）、category-tags（US5）、broadcast（US6）先放佔位；收藏（US7 T113）經 ResultHeader actions slot 接入。
// 取數經 resultStore，自動與手動更新由 useUpdateCycle（T046）負責。
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BoardMessageList from '@/components/BoardMessageList.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import EventCard from '@/components/EventCard.vue'
import FootNote from '@/components/FootNote.vue'
import MileStrip from '@/components/MileStrip.vue'
import ResultHeader from '@/components/ResultHeader.vue'
import SkeletonLoader from '@/components/SkeletonLoader.vue'
import { useUpdateCycle } from '@/composables/useUpdateCycle'
import { directionLabel, dataTimeText } from '@/domain/format'
import { resultDisplay } from '@/domain/resultMachine'
import { isValidIcQuery, routeLabel, routeQueryFromParams, routeView, type RouteZone } from '@/domain/route'
import { ROUTE_NAMES } from '@/router'
import { services } from '@/services/registry'
import { useMasterDataStore } from '@/stores/masterData'
import { usePrefsStore } from '@/stores/prefs'
import { useQueryStore } from '@/stores/query'
import { useResultStore } from '@/stores/result'

const route = useRoute()
const router = useRouter()
const master = useMasterDataStore()
const result = useResultStore()
const prefs = usePrefsStore()
const queryStore = useQueryStore()

const query = computed(() => routeQueryFromParams(route.query))
const highway = computed(() => (query.value ? master.highway(query.value.highway) : undefined))
const masterFailed = shallowRef(false)

const cycle = useUpdateCycle({ highway: () => query.value?.highway ?? null })

async function enter(): Promise<void> {
  const q = query.value
  if (!q) {
    void router.replace({ name: ROUTE_NAMES.home })
    return
  }
  masterFailed.value = false
  if (!(await master.loadHighways())) {
    masterFailed.value = true
    return
  }
  const hw = master.highway(q.highway)
  if (!hw || !isValidIcQuery(hw, q)) {
    void router.replace({ name: ROUTE_NAMES.home })
    return
  }
  queryStore.setLastQuery(q) // 驗證後才記錄（審查 R3）
  await cycle.start()
}

watch(
  () => route.fullPath,
  () => {
    if (route.name === ROUTE_NAMES.route) void enter()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  cycle.stop()
  result.reset()
})

/** 依目前狀態重算的「現在」（資料時間的分鐘數遞增由 US3 T086 擴充）。 */
const now = computed(() => {
  void result.state
  return services().clock.now()
})
const display = computed(() => resultDisplay(result.state, now.value))

const title = computed(() => (highway.value && query.value ? routeLabel(highway.value, query.value) : ''))
const dataTime = computed(() => (display.value.kind === 'ready' ? dataTimeText(display.value.data.dataTime, now.value) : '—'))
const isError = computed(() => masterFailed.value || display.value.kind === 'error')

const view = computed(() => {
  const d = display.value
  if (d.kind !== 'ready' || !highway.value || !query.value) return null
  return routeView(d.data, query.value, prefs.selectedCats, highway.value)
})

const EMPTY_TEXT = {
  noEvents: '此範圍目前沒有狀況',
  filtered: '篩選的類別目前沒有狀況',
  noneSelected: '未選擇任何類別',
} as const

function zoneKey(z: RouteZone): string {
  return z.direction
}

function back(): void {
  if (query.value) queryStore.restoreQuery(query.value)
  void router.push({ name: ROUTE_NAMES.home })
}

function refresh(): void {
  void cycle.refresh('manual')
}

function retry(): void {
  if (masterFailed.value) void enter()
  else void cycle.retry()
}
</script>

<template>
  <main class="wrap result">
    <ResultHeader
      :title="title"
      :data-time="dataTime"
      :show-refresh="!isError"
      :updating="display.kind === 'ready' && display.updating"
      @back="back"
      @refresh="refresh"
    />
    <div data-region="banners" />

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
        <!-- US6：BroadcastBar -->
        <div data-region="broadcast" />
        <MileStrip
          v-if="!view.both && view.zones[0]"
          :ticks="view.zones[0].ticks"
          :segments="view.zones[0].segments"
        />
      </aside>
      <section class="res-r">
        <section
          v-for="z in view.zones"
          :key="zoneKey(z)"
          class="zone"
          :data-direction="z.direction"
        >
          <template v-if="view.both">
            <h3 class="zh">
              {{ directionLabel(z.direction) }}<small v-if="z.span.kind === 'ic'">{{ z.span.from }}→{{ z.span.to }}</small>
            </h3>
            <MileStrip
              :ticks="z.ticks"
              :segments="z.segments"
              :width="540"
            />
          </template>
          <div
            class="events"
            data-region="events"
          >
            <EmptyState
              v-if="z.empty"
              :message="EMPTY_TEXT[z.empty]"
            />
            <template v-else>
              <EventCard
                v-for="e in z.visible"
                :key="e.id"
                :event="e"
                :short-label="view.shortLabel"
              />
            </template>
          </div>
          <BoardMessageList
            v-if="z.messages.length"
            :messages="z.messages"
            :short-label="view.shortLabel"
          />
        </section>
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
.zone {
  margin-bottom: var(--ds-space-10);
}
.zone > * {
  margin-bottom: var(--ds-space-7);
}
.zh {
  font-size: var(--ds-fs-h2);
  margin: var(--ds-space-3) 0 var(--ds-space-5);
  display: flex;
  align-items: baseline;
  gap: var(--ds-space-6);
}
.zh small {
  font-size: var(--ds-fs-body-sm);
  color: var(--muted);
  font-weight: var(--ds-fw-regular);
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
