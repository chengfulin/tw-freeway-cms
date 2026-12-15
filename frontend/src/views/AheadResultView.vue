<script setup lang="ts">
// S4 前方路況結果頁（`/ahead/result`；ui-contracts §S4）——只接線，計算在 domain/ahead.ts、定位在 locateStore。
// 區塊（003 ui-contracts §4.1）：result-header（← 結束前方路況、位置、重疊註記、資料時間＋重新整理）→ banners（有則）
// → result-grid〔result-left：category-tags → broadcast → ahead-distance；result-right：direction-bar → none-selected（全取消時）
// → vertical-map → ahead-beyond → other-messages → passed〕→ foot。載入中：result-header → loading → foot；錯誤：result-header → error → foot。
// 縱向示意（003 T023）：aheadView 的縱向輸入交 verticalLayout；示意旁卡帶距離（beside），更前方卡收合即顯示位置（beyond，FR-002）。
// 其他看板訊息展開狀態綁 useResultUi().boardsOpen（切距離保留，FR-013、FR-025）。
// - 更新週期由 useUpdateCycle（T046）負責；beforeFetch 掛 locateStore.relocate()，自動與手動皆先重新定位再取資料，
//   取資料失敗時位置仍前進（FR-033）。重新定位回傳 stopCycle（權限撤銷、離開國道、跨國道判不出方向）時
//   停止更新週期並回 `/ahead` 顯示對應例外畫面（FR-038、FR-057）。
// - 「← 結束前方路況」與其他主動離開：locateStore 回 idle（FR-059）；計時由 useUpdateCycle 於離開時清除。
// - 資料狀態（US3 T086，FR-011／FR-042；003 T034 FR-029、G-2）：banners 依序「定位失敗，顯示 n 分鐘前的位置」
//   「更新失敗，顯示 n 分鐘前的資料」「資料可能過舊」，同區同樣式可並存；「現在」讀 cycle.now（逐分刷新，
//   view 不自建計時器），n 與頁首括號同步；錯誤狀態頁首無「重新整理」。
// - 主資料取不到（003 T050，FR-039、G-4）：resultStore 處理載入／重試／手動重新整理的主資料；已取得路況卻查不到目前國道的
//   主資料時顯示錯誤狀態（不停在骨架），「重試」重抓主資料。
// - 事件卡：展開狀態以 Event.id 保存於 useResultUi（跨更新、篩選與距離切換保留；消失事件丟棄），新事件底色，
//   點示意色段 → 展開並高亮對應卡，卡片未完整在視窗內才捲動（FR-021、FR-026、FR-017，T044）。
// - 視野維持（T045、T046，FR-022、research R-4）：點摺疊列、自動更新／手動重新整理套用資料（useUpdateCycle beforeApply）、
//   類別篩選（@toggle、「全選」）、前方距離切換皆在改資料前 anchor.capture()、改後 anchor.restore()；
//   scrollY 為 0 時不記錄（進入與自動更新不捲到車輛標記，FR-011）；CSS overflow-anchor 維持預設 auto（輔助）。
// - category-tags（US5 T098）：CategoryTagBar 接 prefsStore selectedCats，件數只計主範圍（不含更前方，FR-043）；
//   更前方先篩選再取最近一件。
// - broadcast（US6 T105）：BroadcastBar＋BroadcastController；播報中切篩選、切前方距離、離開結果頁（含「← 結束前方路況」，
//   先 dispose 再離開）立即 cancel（FR-049），之後遲到的更新不再播報（AC-S8）；自動播報只在 auto 觸發時唸主範圍
//   （不含更前方）＋篩選中類別的新事件，摘要改為「新狀況，…」直到下次更新或篩選、距離變更（FR-048）。
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import BoardMessageList from '@/components/BoardMessageList.vue'
import BroadcastBar from '@/components/BroadcastBar.vue'
import CategoryTagBar from '@/components/CategoryTagBar.vue'
import DirectionBar from '@/components/DirectionBar.vue'
import DistanceSegmented from '@/components/DistanceSegmented.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import EventCard from '@/components/EventCard.vue'
import FootNote from '@/components/FootNote.vue'
import PassedList from '@/components/PassedList.vue'
import ResultHeader from '@/components/ResultHeader.vue'
import SourceNote from '@/components/SourceNote.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import VerticalMap from '@/components/VerticalMap.vue'
import VerticalSkeleton from '@/components/VerticalSkeleton.vue'
import { useResultUi } from '@/composables/useResultUi'
import { useScrollAnchor } from '@/composables/useScrollAnchor'
import { useUpdateCycle, type UpdateResult } from '@/composables/useUpdateCycle'
import {
  aheadDistanceText,
  aheadSummaryInput,
  aheadView,
  locFailBannerText,
  positionText,
  type AheadEvent,
} from '@/domain/ahead'
import { autoSpeakText, displayedSummary, nextAnnounce, type AnnounceEvent } from '@/domain/autoSpeak'
import { ROUTE_EMPTY_TEXT } from '@/domain/filter'
import { bannerText, dataTimeText } from '@/domain/format'
import { resultDisplay, type BannerInfo } from '@/domain/resultMachine'
import { composeSummary } from '@/domain/summary'
import { verticalLayout, type VerticalView } from '@/domain/vertical'
import type { AheadKm, Category } from '@/domain/types'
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
  beforeApply: () => anchor.capture(),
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
  void anchor.restore()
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
/** 已取得路況但主資料查不到目前國道（FR-039、G-4）：不停在骨架，改顯示錯誤狀態，「重試」重抓主資料。 */
const masterMissing = computed(() => display.value.kind === 'ready' && !!pos.value && !highway.value)
const isError = computed(() => display.value.kind === 'error' || masterMissing.value)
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

/**
 * 結果頁展開狀態（useResultUi）：事件卡展開（篩選與距離切換不影響）、摺疊列、其他看板訊息、新事件底色、點色段高亮；
 * 前方模式不分區，捲動目標為示意內的卡。
 */
const cards = useResultUi({
  events: () => (display.value.kind === 'ready' ? display.value.data.events : null),
  freshIds: () => result.freshIds,
  cardSelector: (id) => `[data-region="vertical-map"] .ev[data-ev="${id}"]`,
})
const { expandedCards: expanded, foldOpen, boardsOpen, highlighted, fresh, root: resultEl, toggle } = cards
function selectSegment(id: string): void {
  void cards.select(id)
}

/** 視野維持（research R-4）：改資料前 capture、改後 restore（anchor.keep） */
const anchor = useScrollAnchor({ root: () => resultEl.value })
/** 點摺疊列：加入該列全部名稱（FR-017 就地展開） */
function unfold(names: string[]): void {
  void anchor.keep(() => cards.openFold(names))
}
/** 類別篩選切換、全取消時「全選」（FR-022） */
function toggleCategory(c: Category): void {
  void anchor.keep(() => prefs.toggleCategory(c))
}
function selectAllCategories(): void {
  void anchor.keep(() => prefs.selectAll())
}

/** 縱向示意檢視模型（data-model §3；前方模式單向，narrowDual 恆為 false） */
const vmap = computed<VerticalView | null>(() => {
  const v = view.value
  const hw = highway.value
  if (!v || !hw) return null
  return verticalLayout({
    hw,
    axis: v.axis,
    lanes: v.lanes,
    items: v.items,
    emptyByDir: v.emptyByDir,
    foldOpen: foldOpen.value,
    fresh: fresh.value,
    narrowDual: false,
  })
})
/** 示意旁卡的距離文字（「前方 0.8 公里」／「位於此段內」）：依 id 取主範圍事件 */
const visibleById = computed(() => new Map<string, AheadEvent>((view.value?.visible ?? []).map((e) => [e.id, e])))
function distanceOf(id: string): string | undefined {
  const e = visibleById.value.get(id)
  return e ? aheadDistanceText(e.distance) : undefined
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

/** 前方距離切換（FR-022） */
function setAheadKm(km: AheadKm): void {
  void anchor.keep(() => prefs.setAheadKm(km))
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
  cards.reset() // data-model §4：按「重試」清空展開／摺疊狀態
  if (masterMissing.value) void master.reload()
  else void cycle.retry() // resultStore.retry()：先 masterData.reload() 再取 status（FR-039、G-4）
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
      :show-refresh="!isError && display.kind === 'ready'"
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
    </ResultHeader>
    <div
      v-if="(!isError && banners.length) || locFail !== null"
      data-region="banners"
    >
      <!-- 定位失敗排最前（FR-029、G-2）；不併入下方以 tone 為 key 的迴圈（會與「更新失敗」同 key） -->
      <StatusBanner
        v-if="locFail !== null"
        tone="fail"
      >
        {{ locFailBannerText(locFail) }}
      </StatusBanner>
      <template v-if="!isError">
        <StatusBanner
          v-for="b in banners"
          :key="b.tone"
          :tone="b.tone"
        >
          {{ bannerText(b) }}
        </StatusBanner>
      </template>
    </div>

    <div
      v-if="isError"
      data-region="error"
    >
      <ErrorState @retry="retry" />
    </div>
    <VerticalSkeleton v-else-if="!view || !vmap" />
    <div
      v-else
      class="res-grid"
      data-region="result-grid"
    >
      <aside
        class="res-l"
        data-region="result-left"
      >
        <CategoryTagBar
          :counts="view.counts"
          :selected="prefs.selectedCats"
          @toggle="toggleCategory"
        />
        <BroadcastBar
          :status="bc.status.value"
          :summary="summary"
          :auto-speak="prefs.autoSpeak"
          @toggle="toggleBroadcast"
          @update:auto-speak="prefs.setAutoSpeak"
        />
        <div data-region="ahead-distance">
          <DistanceSegmented
            :model-value="prefs.aheadKm"
            @update:model-value="setAheadKm"
          />
        </div>
      </aside>
      <section
        class="res-r"
        data-region="result-right"
      >
        <DirectionBar :cells="vmap.dirCells" />
        <div
          v-if="vmap.noneSelected"
          data-region="none-selected"
        >
          <EmptyState
            :message="ROUTE_EMPTY_TEXT.noneSelected"
            action-label="全選"
            @action="selectAllCategories"
          />
        </div>
        <VerticalMap
          :view="vmap"
          :highlighted="highlighted"
          @select="selectSegment"
          @unfold="unfold"
        >
          <template #card="{ item }">
            <EventCard
              variant="beside"
              :event="item.event"
              :short-label="view.shortLabel"
              :distance-text="distanceOf(item.event.id)"
              :open="expanded.has(item.event.id)"
              :fresh="fresh.has(item.event.id)"
              :flash-key="cards.flashKey(item.event.id)"
              @toggle="toggle"
            />
          </template>
        </VerticalMap>
        <section
          v-if="view.beyond"
          class="ahead"
          data-region="ahead-beyond"
          data-anc="r-beyond"
        >
          <h4>更前方</h4>
          <EventCard
            variant="beyond"
            :event="view.beyond"
            :short-label="view.shortLabel"
            :distance-text="aheadDistanceText(view.beyond.distance)"
            :open="expanded.has(view.beyond.id)"
            :fresh="fresh.has(view.beyond.id)"
            @toggle="toggle"
          />
        </section>
        <BoardMessageList
          v-model:open="boardsOpen"
          data-anc="r-messages"
          :messages="view.messages"
          :short-label="view.shortLabel"
        />
        <PassedList
          v-if="view.passed.length"
          data-anc="r-passed"
          :items="view.passed"
          :short-label="view.shortLabel"
        />
      </section>
    </div>
    <FootNote />
    <SourceNote />
  </main>
</template>

<style scoped>
.wrap {
  max-width: var(--ds-w-wrap);
  margin: 0 auto;
  padding: var(--ds-space-9);
}
.result > [data-region='error'],
.result > :deep(.vskel) {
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
    grid-template-columns: var(--ds-w-res-left) minmax(0, var(--ds-w-res-right-max));
    gap: 0 var(--ds-space-12);
    align-items: start;
  }
  .res-l {
    position: sticky;
    top: var(--ds-space-7);
    max-height: calc(100vh - var(--ds-space-7) * 2);
    overflow: auto;
  }
}
</style>
