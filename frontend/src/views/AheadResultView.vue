<script setup lang="ts">
// S4 前方路況結果頁（`/ahead/result`；ui-contracts §S4）——只接線，計算在 domain/ahead.ts、定位在 locateStore。
// 區塊：result-header（← 結束前方路況、位置、重疊註記、資料時間＋重新整理、前方距離）→ banners
// → result-grid〔左 category-tags → broadcast → mile-strip；右 main-heading → events → ahead-beyond
// → other-messages → passed〕→ foot。
// - 更新週期由 useUpdateCycle（T046）負責；beforeFetch 掛 locateStore.relocate()，自動與手動皆先重新定位再取資料，
//   取資料失敗時位置仍前進（FR-033）。重新定位回傳 stopCycle（權限撤銷、離開國道、跨國道判不出方向）時
//   停止更新週期並回 `/ahead` 顯示對應例外畫面（FR-038、FR-057）。
// - 「← 結束前方路況」與其他主動離開：locateStore 回 idle（FR-059）；計時由 useUpdateCycle 於離開時清除。
// - 資料狀態（US3 T086，FR-011／FR-042）：banners 依序「更新失敗，顯示 n 分鐘前的資料」「資料可能過舊」「定位失敗…」
//   可並存；「現在」讀 cycle.now（逐分刷新，view 不自建計時器），n 與頁首括號同步；錯誤狀態頁首無「重新整理」。
// - 事件卡（US3 T087）：展開狀態以 Event.id 保存於此（跨更新、篩選與距離切換保留；消失事件丟棄），新事件底色，
//   點示意條色段 → 捲動到並展開、高亮對應卡（FR-039、FR-040、FR-017）。
// - category-tags（US5 T098）：CategoryTagBar 接 prefsStore selectedCats，件數只計主範圍（不含更前方，FR-043）；
//   更前方先篩選再取最近一件。
// - broadcast（US6 T105）：BroadcastBar＋BroadcastController；播報中切篩選、切前方距離、離開結果頁（含「← 結束前方路況」，
//   先 dispose 再離開）立即 cancel（FR-049），之後遲到的更新不再播報（AC-S8）；自動播報只在 auto 觸發時唸主範圍
//   （不含更前方）＋篩選中類別的新事件，摘要改為「新狀況，…」直到下次更新或篩選、距離變更（FR-048）。
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import BoardMessageList from '@/components/BoardMessageList.vue'
import BroadcastBar from '@/components/BroadcastBar.vue'
import CategoryTagBar from '@/components/CategoryTagBar.vue'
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
import { useUpdateCycle, type UpdateResult } from '@/composables/useUpdateCycle'
import {
  aheadDistanceText,
  aheadEmptyText,
  aheadSummaryInput,
  aheadView,
  locFailBannerText,
  mainHeadingText,
  positionText,
} from '@/domain/ahead'
import { autoSpeakText, displayedSummary, nextAnnounce, type AnnounceEvent } from '@/domain/autoSpeak'
import { retainIds, toggleId, withId } from '@/domain/eventDiff'
import { dataTimeText } from '@/domain/format'
import { resultDisplay, type BannerInfo } from '@/domain/resultMachine'
import type { StripTick } from '@/domain/route'
import { composeSummary } from '@/domain/summary'
import type { AheadKm } from '@/domain/types'
import { ROUTE_NAMES } from '@/router'
import { createBroadcastController } from '@/services/broadcastController'
import { services } from '@/services/registry'
import { useLocateStore } from '@/stores/locate'
import { useMasterDataStore } from '@/stores/masterData'
import { usePrefsStore } from '@/stores/prefs'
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
  onUpdated,
})

/** 播報（FR-045、FR-046、FR-049）：切篩選、切前方距離立即 cancel；離開結果頁 dispose。 */
const bc = createBroadcastController({ speech: services().speech, disabled: () => prefs.noneSelected })
bc.cancelOn([() => prefs.selectedCats, () => prefs.aheadKm])
/** 自動播報觸發時的「新狀況，…」摘要；下次更新或篩選、距離變更時清除（FR-048）。 */
const announce = shallowRef<string | null>(null)
function setAnnounce(ev: AnnounceEvent): void {
  announce.value = nextAnnounce(ev)
}
watch(
  () => prefs.selectedCats,
  () => setAnnounce({ type: 'filterChanged' }),
)
watch(
  () => prefs.aheadKm,
  () => setAnnounce({ type: 'distanceChanged' }),
)

function onUpdated(r: UpdateResult): void {
  if (bc.isDisposed()) return
  const v = view.value
  const text = v && prefs.autoSpeak && bc.isSupported() ? autoSpeakText(aheadSummaryInput(v), r, prefs.selectedCats) : null
  setAnnounce({ type: 'updated', text })
  if (text) bc.speak(text)
}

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
  bc.dispose()
  cycle.stop()
  if (locate.isLocated) locate.reset()
})
onBeforeUnmount(() => {
  bc.dispose()
  cycle.stop()
  result.reset()
})

/** 「現在」：狀態變動或 cycle.now 逐分刷新時重算（資料時間分鐘數與橫幅 n 同步遞增）。 */
const now = computed(() => {
  void result.state
  void locate.state
  void cycle.now.value
  return services().clock.now()
})
const display = computed(() => resultDisplay(result.state, now.value))
const isError = computed(() => display.value.kind === 'error')
const banners = computed<BannerInfo[]>(() => (display.value.kind === 'ready' ? display.value.banners : []))
const stale = computed(() => display.value.kind === 'ready' && display.value.stale)
const dataTime = computed(() => (display.value.kind === 'ready' ? dataTimeText(display.value.data.dataTime, now.value) : '—'))
const title = computed(() => (pos.value && highway.value ? positionText(pos.value, highway.value) : ''))
const locFail = computed(() => locate.locFailMinutes(now.value))

const view = computed(() => {
  const d = display.value
  if (d.kind !== 'ready' || !pos.value || !highway.value) return null
  return aheadView(d.data, pos.value, prefs.aheadKm, prefs.selectedCats, highway.value)
})
const overlap = computed(() => view.value?.overlap ?? pos.value?.overlap ?? false)

/** 示意條刻度：左端「目前位置 31.2K」（me：強調色＋箭頭）、右端「前方 1 公里 32.2K」，中間為交流道。 */
const ticks = computed<StripTick[]>(() => {
  const v = view.value
  if (!v) return []
  return [{ name: '目前位置', km: v.startKm, f: 0, me: true }, ...v.ticks, { name: `前方 ${v.aheadKm} 公里`, km: v.endKm, f: 1 }]
})

/** 更新後新出現的事件（底色提示，FR-017） */
const fresh = computed(() => new Set(result.freshIds))

/** 展開中的事件 id（FR-040）：篩選與距離切換不影響；資料更新後只保留仍存在的事件（S3-22）。 */
const expanded = shallowRef<Set<string>>(new Set())
watch(
  () => (display.value.kind === 'ready' ? display.value.data : null),
  (data) => {
    if (data) expanded.value = retainIds(expanded.value, data.events)
  },
)
function toggle(id: string): void {
  expanded.value = toggleId(expanded.value, id)
}

/** 點色段高亮的卡；seq 遞增讓同一張卡再點也重播。 */
const flash = ref<{ id: string; seq: number } | null>(null)
let flashSeq = 0
const resultEl = ref<HTMLElement | null>(null)
async function selectSegment(id: string): Promise<void> {
  expanded.value = withId(expanded.value, id)
  flash.value = { id, seq: ++flashSeq }
  await nextTick()
  const card = resultEl.value?.querySelector<HTMLElement>(`[data-region="events"] .ev[data-ev="${CSS.escape(id)}"]`)
  card?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
}
function flashKey(id: string): number {
  return flash.value?.id === id ? flash.value.seq : 0
}

function bannerText(b: BannerInfo): string {
  return b.tone === 'fail' ? `更新失敗，顯示 ${b.minutes} 分鐘前的資料` : '資料可能過舊'
}

const summary = computed(() => {
  const d = display.value
  const v = view.value
  if (!v || d.kind !== 'ready') return ''
  const base = composeSummary(aheadSummaryInput(v), { selectedCats: prefs.selectedCats, ageMin: d.ageMin, stale: d.stale })
  return displayedSummary(base, announce.value)
})

function toggleBroadcast(): void {
  bc.toggle(summary.value)
}

function setAheadKm(km: AheadKm): void {
  prefs.setAheadKm(km)
}

function end(): void {
  bc.dispose()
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
  <main
    ref="resultEl"
    class="wrap result"
  >
    <ResultHeader
      :title="title"
      :data-time="dataTime"
      back-label="← 結束前方路況"
      :show-refresh="!isError"
      :updating="display.kind === 'ready' && display.updating"
      :stale="stale"
      @back="end"
      @refresh="refresh"
    >
      <p
        v-if="overlap"
        class="rh-note"
      >
        此處平面與高架重疊，兩層事件都會列出
      </p>
      <template #after-meta>
        <DistanceSegmented
          :model-value="prefs.aheadKm"
          @update:model-value="setAheadKm"
        />
      </template>
    </ResultHeader>
    <div data-region="banners">
      <template v-if="!isError">
        <StatusBanner
          v-for="b in banners"
          :key="b.tone"
          :tone="b.tone"
        >
          {{ bannerText(b) }}
        </StatusBanner>
      </template>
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
        <CategoryTagBar
          :counts="view.counts"
          :selected="prefs.selectedCats"
          @toggle="prefs.toggleCategory"
        />
        <BroadcastBar
          :status="bc.status.value"
          :summary="summary"
          :auto-speak="prefs.autoSpeak"
          @toggle="toggleBroadcast"
          @update:auto-speak="prefs.setAutoSpeak"
        />
        <MileStrip
          :ticks="ticks"
          :segments="view.segments"
          @select="selectSegment"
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
              :open="expanded.has(e.id)"
              :fresh="fresh.has(e.id)"
              :flash-key="flashKey(e.id)"
              @toggle="toggle"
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
            :open="expanded.has(view.beyond.id)"
            :fresh="fresh.has(view.beyond.id)"
            @toggle="toggle"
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
