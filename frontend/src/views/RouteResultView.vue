<script setup lang="ts">
// S3 路段查詢結果頁（`/route?hw=1&from=頭份&to=新竹[&both=1]`；里程 `/route?hw=5&dir=S&a=30&b=15`；ui-contracts §0、§S3）。
// 區塊（003 ui-contracts §3.1）：result-header（含 fav-hint）→ banners（有則）→ result-grid〔result-left：category-tags → broadcast；
// result-right：direction-bar → none-selected（全取消時）→ vertical-map → other-messages（≥1 則）〕→ foot。
// 載入中：result-header → loading（VerticalSkeleton）→ foot；錯誤：result-header → error → foot。
// 縱向示意（003 T023、T027）：routeView 的縱向輸入交 verticalLayout（foldOpen／fresh 取自 useResultUi）；雙向是一張共用示意
// （FR-003，lanes 兩方向、mode 'd'，左南右北／國 2 左西右東），DirectionBar 依 L、R 順序兩格；單向依 sideOf 放固定側
// （右側時 cell 靠右 `.dcell.sr`，FR-015）；方向小標列與空狀態文字由 DirectionBar 顯示（FR-024）；其他看板訊息兩向合併為一個區塊（FR-025）。
// 雙向（T028，FR-018、FR-019）：事件卡傳方向標籤 dirTag（directionLabel：「南向」「北向」，國 2「西向」「東向」）；
// 視窗寬 < BREAKPOINTS.wide（960px）時 narrowDual＝true，子車道不標「平」「高」（matchMedia 監聽，unmount 時移除）。
// category-tags（US5 T098）：CategoryTagBar 接 prefsStore selectedCats，件數只計主範圍、雙向兩向合計（FR-043）；
// 全取消「未選擇任何類別」附「全選」，雙向也只有一組（FR-031）。
// broadcast（US6 T105）：BroadcastBar＋BroadcastController（播報／停止、全取消 disabled、不支援語音隱藏）；
// 播報中切篩選、重新查詢、離開結果頁立即 cancel（FR-049）；自動播報只在 useUpdateCycle 的 auto 觸發時唸
// 主範圍＋篩選中類別的新事件，摘要改為「新狀況，…」直到下次更新或篩選變更（FR-048）。
// 收藏（US7 T113，FR-050～FR-053）：ResultHeader actions slot 放「收藏」／「已收藏」（aria-disabled，可聚焦；003 T072、FR-036）；滿 10 筆「收藏」原生 disabled
// ＋fav-hint（v-if，僅滿 10 筆且未收藏）；錯誤狀態仍可收藏（只依查詢條件）；FavoriteNameDialog 預設名＝routeLabel，
// 寫入失敗於對話框內提示；成功 Toast「已加入常用路段」。Toast／對話框不加 data-region。
// 取數經 resultStore，自動與手動更新由 useUpdateCycle（T046）負責；「現在」讀 cycle.now（逐分刷新，view 不自建計時器）。
// 資料狀態（US3 T086，FR-011／FR-042）：banners「更新失敗，顯示 n 分鐘前的資料」（fail 在上）＋「資料可能過舊」可並存，
// n 與頁首括號同步；錯誤狀態 ErrorState 取代 tags 以下、頁首無「重新整理」。
// 主資料取不到（003 T050，FR-039、G-4）：進入時取不到 → 錯誤狀態，「重試」重走 enter()；手動「重新整理」一併重抓主資料、
// 失敗時整次視同更新失敗（resultStore 處理，沿用上次示意＋「更新失敗」橫幅）。
// 事件卡：展開狀態以 Event.id 保存於 useResultUi（跨更新與篩選保留，消失事件一併丟棄，FR-026、S3-22）；
// 新事件底色（FR-017）；點示意色段 → 展開並高亮對應卡，卡片未完整在視窗內才捲動（FR-021，T044）。
// 視野維持（T045、T046，FR-022、research R-4）：點摺疊列、自動更新／手動重新整理套用資料（useUpdateCycle beforeApply）、
// 類別篩選（CategoryTagBar @toggle、EmptyState「全選」）皆在改資料前 anchor.capture()、改後 anchor.restore()；
// CSS overflow-anchor 維持瀏覽器預設 auto（輔助；restore 量測的是瀏覽器調整後的位置，不會雙重位移）。
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import AppButton from '@/components/AppButton.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppToast from '@/components/AppToast.vue'
import BoardMessageList from '@/components/BoardMessageList.vue'
import BroadcastBar from '@/components/BroadcastBar.vue'
import CategoryTagBar from '@/components/CategoryTagBar.vue'
import DirectionBar from '@/components/DirectionBar.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import EventCard from '@/components/EventCard.vue'
import FavoriteNameDialog from '@/components/FavoriteNameDialog.vue'
import FootNote from '@/components/FootNote.vue'
import HintText from '@/components/HintText.vue'
import ResultHeader from '@/components/ResultHeader.vue'
import SourceNote from '@/components/SourceNote.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import VerticalMap from '@/components/VerticalMap.vue'
import VerticalSkeleton from '@/components/VerticalSkeleton.vue'
import { useResultUi } from '@/composables/useResultUi'
import { useScrollAnchor } from '@/composables/useScrollAnchor'
import { useUpdateCycle, type UpdateResult } from '@/composables/useUpdateCycle'
import { autoSpeakText, displayedSummary, nextAnnounce, type AnnounceEvent } from '@/domain/autoSpeak'
import {
  FAVORITE_SAVE_FAILED_TEXT,
  FAVORITE_SAVED_TOAST,
  FAVORITES_FULL_TEXT,
  defaultFavoriteName,
  favoriteLabel,
} from '@/domain/favorites'
import { ROUTE_EMPTY_TEXT } from '@/domain/filter'
import { bannerText, dataTimeText, directionLabel } from '@/domain/format'
import { resultDisplay, type BannerInfo } from '@/domain/resultMachine'
import { isValidRouteQuery, routeLabel, routeQueryFromParams, routeSummaryInput, routeView } from '@/domain/route'
import { composeSummary } from '@/domain/summary'
import type { Category } from '@/domain/types'
import { verticalLayout, type VerticalView } from '@/domain/vertical'
import { ROUTE_NAMES } from '@/router'
import { createBroadcastController } from '@/services/broadcastController'
import { services } from '@/services/registry'
import { useFavoritesStore } from '@/stores/favorites'
import { useMasterDataStore } from '@/stores/masterData'
import { usePrefsStore } from '@/stores/prefs'
import { useQueryStore } from '@/stores/query'
import { useResultStore } from '@/stores/result'
import { BREAKPOINTS } from '@/styles/tokens'

const route = useRoute()
const router = useRouter()
const master = useMasterDataStore()
const result = useResultStore()
const prefs = usePrefsStore()
const queryStore = useQueryStore()
const favorites = useFavoritesStore()

const query = computed(() => routeQueryFromParams(route.query))
const highway = computed(() => (query.value ? master.highway(query.value.highway) : undefined))
const masterFailed = shallowRef(false)

const cycle = useUpdateCycle({
  highway: () => query.value?.highway ?? null,
  beforeApply: () => anchor.capture(),
  onUpdated,
})

/** 播報（FR-045、FR-046、FR-049）：切篩選立即 cancel；離開結果頁（route leave／unmount）dispose。 */
const bc = createBroadcastController({ speech: services().speech, disabled: () => prefs.noneSelected })
bc.cancelOn([() => prefs.selectedCats])
/** 自動播報觸發時的「新狀況，…」摘要；下次更新或篩選變更時清除（FR-048）。 */
const announce = shallowRef<string | null>(null)
function setAnnounce(ev: AnnounceEvent): void {
  announce.value = nextAnnounce(ev)
}
watch(
  () => prefs.selectedCats,
  () => setAnnounce({ type: 'filterChanged' }),
)

function onUpdated(r: UpdateResult): void {
  void anchor.restore()
  if (bc.isDisposed()) return
  const v = view.value
  const text = v && prefs.autoSpeak && bc.isSupported() ? autoSpeakText(routeSummaryInput(v), r, prefs.selectedCats) : null
  setAnnounce({ type: 'updated', text })
  if (text) bc.speak(text)
}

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
  if (!hw || !isValidRouteQuery(hw, q)) {
    void router.replace({ name: ROUTE_NAMES.home })
    return
  }
  queryStore.setLastQuery(q) // 驗證後才記錄（審查 R3）
  cards.reset()
  bc.stop()
  announce.value = null
  await cycle.start()
}

watch(
  () => route.fullPath,
  () => {
    if (route.name === ROUTE_NAMES.route) void enter()
  },
  { immediate: true },
)
onBeforeRouteLeave(() => {
  bc.dispose()
})
onBeforeUnmount(() => {
  bc.dispose()
  cycle.stop()
  result.reset()
})

/** 「現在」：狀態變動或 cycle.now 逐分刷新時重算（資料時間分鐘數與橫幅 n 同步遞增）。 */
const now = computed(() => {
  void result.state
  void cycle.now.value
  return services().clock.now()
})
const display = computed(() => resultDisplay(result.state, now.value))
const banners = computed<BannerInfo[]>(() => (display.value.kind === 'ready' ? display.value.banners : []))
const stale = computed(() => display.value.kind === 'ready' && display.value.stale)

const title = computed(() => (highway.value && query.value ? routeLabel(highway.value, query.value) : ''))
const dataTime = computed(() => (display.value.kind === 'ready' ? dataTimeText(display.value.data.dataTime, now.value) : '—'))
const isError = computed(() => masterFailed.value || display.value.kind === 'error')

const view = computed(() => {
  const d = display.value
  if (d.kind !== 'ready' || !highway.value || !query.value) return null
  return routeView(d.data, query.value, prefs.selectedCats, highway.value)
})

const summary = computed(() => {
  const d = display.value
  const v = view.value
  if (!v || d.kind !== 'ready') return ''
  const base = composeSummary(routeSummaryInput(v), { selectedCats: prefs.selectedCats, ageMin: d.ageMin, stale: d.stale })
  return displayedSummary(base, announce.value)
})

function toggleBroadcast(): void {
  bc.toggle(summary.value)
}

/**
 * 結果頁展開狀態（useResultUi）：事件卡展開、摺疊列展開、其他看板訊息展開、新事件底色、點色段高亮。
 * 縱向示意只有一張（雙向共用），高亮不分方向區；捲動目標為示意內的卡。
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

/** 視窗寬 ≥ BREAKPOINTS.wide（960px）；不支援 matchMedia 的環境視為寬螢幕（標字）。 */
const wideMql = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia(`(min-width: ${BREAKPOINTS.wide}px)`)
  : null
const isWide = ref(wideMql?.matches ?? true)
function onWideChange(e: MediaQueryListEvent): void {
  isWide.value = e.matches
}
wideMql?.addEventListener('change', onWideChange)
onBeforeUnmount(() => {
  wideMql?.removeEventListener('change', onWideChange)
})
/** 雙向查詢（lanes 兩方向）：卡片帶方向標籤（FR-019） */
const isDual = computed(() => view.value?.lanes.length === 2)
/** < 960px 且雙向 → 子車道不標「平／高」（FR-018）；單向不受寬度影響 */
const narrowDual = computed(() => isDual.value && !isWide.value)

/** 縱向示意檢視模型（data-model §3）；雙向 lanes 兩方向 → mode 'd'（T027）。 */
const vmap = computed<VerticalView | null>(() => {
  const v = view.value
  const hw = highway.value
  if (!v || !hw || !v.axis) return null
  return verticalLayout({
    hw,
    axis: v.axis,
    lanes: v.lanes,
    items: v.items,
    emptyByDir: v.emptyByDir,
    foldOpen: foldOpen.value,
    fresh: fresh.value,
    narrowDual: narrowDual.value,
  })
})
/** 其他看板訊息：雙向也只有一個區塊（FR-025） */
const boardMessages = computed(() => view.value?.zones.flatMap((z) => z.messages) ?? [])

/** 「← 修改查詢」：還原本次條件（FR-024）；里程查詢回 `/?mode=km`。 */
function back(): void {
  const q = query.value
  if (q) queryStore.restoreQuery(q)
  void router.push({ name: ROUTE_NAMES.home, query: q?.mode === 'km' ? { mode: 'km' } : {} })
}

function refresh(): void {
  void cycle.refresh('manual')
}

/**
 * 錯誤狀態「重試」（data-model §4）：清空展開／摺疊狀態；進入時主資料就取不到 → 重走 enter()（先載入主資料、驗證條件再取路況）；
 * 否則交 resultStore.retry()（先 masterData.reload() 再取 status，FR-039、G-4）。
 */
function retry(): void {
  if (masterFailed.value) {
    void enter()
    return
  }
  cards.reset()
  void cycle.retry()
}

/* 收藏（US7，FR-050～FR-053） */
const favState = computed(() => (query.value ? favorites.stateOf(query.value) : 'saved'))
const favDialogOpen = ref(false)
const favError = ref<string | null>(null)
const favCond = computed(() => (query.value ? favoriteLabel(query.value, highway.value) : ''))
const favDefaultName = computed(() => (query.value ? defaultFavoriteName(query.value, highway.value) : ''))

function openFavDialog(): void {
  if (favState.value !== 'ok') return
  favError.value = null
  favDialogOpen.value = true
}

function closeFavDialog(): void {
  favDialogOpen.value = false
  favError.value = null
}

const toast = ref<string | null>(null)
let toastTimer: number | null = null
function showToast(text: string): void {
  const clock = services().clock
  if (toastTimer !== null) clock.clearTimeout(toastTimer)
  toast.value = text
  toastTimer = clock.setTimeout(() => {
    toast.value = null
    toastTimer = null
  }, 2200)
}
onBeforeUnmount(() => {
  if (toastTimer !== null) services().clock.clearTimeout(toastTimer)
})

function saveFavorite(name: string): void {
  const q = query.value
  if (!q) return
  const res = favorites.add(name, q)
  if (!res.ok && res.reason === 'writeFailed') {
    favError.value = FAVORITE_SAVE_FAILED_TEXT
    return
  }
  closeFavDialog()
  if (res.ok) showToast(FAVORITE_SAVED_TOAST)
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
      :show-refresh="!isError && display.kind === 'ready'"
      :updating="display.kind === 'ready' && display.updating"
      :stale="stale"
      @back="back"
      @refresh="refresh"
    >
      <template #actions>
        <AppButton
          size="sm"
          :variant="favState === 'ok' ? 'primary' : 'default'"
          :disabled="favState === 'full'"
          :aria-disabled="favState === 'saved'"
          @click="openFavDialog"
        >
          <AppIcon name="star" />{{ favState === 'saved' ? '已收藏' : '收藏' }}
        </AppButton>
      </template>
      <template #after-meta>
        <div
          v-if="favState === 'full'"
          class="fav-hint"
          data-region="fav-hint"
        >
          <HintText>{{ FAVORITES_FULL_TEXT }}</HintText>
        </div>
      </template>
    </ResultHeader>
    <div
      v-if="!isError && banners.length"
      data-region="banners"
    >
      <StatusBanner
        v-for="b in banners"
        :key="b.tone"
        :tone="b.tone"
      >
        {{ bannerText(b) }}
      </StatusBanner>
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
              :dir-tag="isDual ? directionLabel(item.dir) : undefined"
              :open="expanded.has(item.event.id)"
              :fresh="fresh.has(item.event.id)"
              :flash-key="cards.flashKey(item.event.id)"
              @toggle="toggle"
            />
          </template>
        </VerticalMap>
        <BoardMessageList
          v-model:open="boardsOpen"
          data-anc="r-messages"
          :messages="boardMessages"
          :short-label="view.shortLabel"
        />
      </section>
    </div>
    <FootNote />
    <SourceNote />
    <FavoriteNameDialog
      :open="favDialogOpen"
      mode="add"
      :cond="favCond"
      :initial-name="favDefaultName"
      :error="favError"
      @save="saveFavorite"
      @cancel="closeFavDialog"
    />
    <AppToast :message="toast" />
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
.res-grid {
  display: block;
}
.fav-hint :deep(.hint) {
  min-height: 0;
  margin-top: var(--ds-space-2);
  text-align: right;
  color: var(--err);
}
.res-l > *,
.res-r > * {
  margin-bottom: var(--ds-space-7);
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
