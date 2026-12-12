<script setup lang="ts">
// S3 路段查詢結果頁（`/route?hw=1&from=頭份&to=新竹[&both=1]`；里程 `/route?hw=5&dir=S&a=30&b=15`；ui-contracts §0、§S3）。
// 區塊：result-header → banners → result-grid〔左 category-tags → broadcast → mile-strip；右 events → other-messages〕→ foot。
// 雙向時右欄依方向分兩區，各含區標題＋mile-strip＋events＋other-messages。
// category-tags（US5 T098）：CategoryTagBar 接 prefsStore selectedCats，件數只計主範圍、雙向兩向合計（FR-043）；
// 空狀態「未選擇任何類別」附「全選」（雙向兩區各一組，FR-044）。
// broadcast（US6 T105）：BroadcastBar＋BroadcastController（播報／停止、全取消 disabled、不支援語音隱藏）；
// 播報中切篩選、重新查詢、離開結果頁立即 cancel（FR-049）；自動播報只在 useUpdateCycle 的 auto 觸發時唸
// 主範圍＋篩選中類別的新事件，摘要改為「新狀況，…」直到下次更新或篩選變更（FR-048）。
// 收藏（US7 T113，FR-050～FR-053）：ResultHeader actions slot 放「收藏」／「已收藏」（disabled）；滿 10 筆「收藏」disabled
// ＋fav-hint（v-if，僅滿 10 筆且未收藏）；錯誤狀態仍可收藏（只依查詢條件）；FavoriteNameDialog 預設名＝routeLabel，
// 寫入失敗於對話框內提示；成功 Toast「已加入常用路段」。Toast／對話框不加 data-region。
// 取數經 resultStore，自動與手動更新由 useUpdateCycle（T046）負責；「現在」讀 cycle.now（逐分刷新，view 不自建計時器）。
// 資料狀態（US3 T086，FR-011／FR-042）：banners「更新失敗，顯示 n 分鐘前的資料」（fail 在上）＋「資料可能過舊」可並存，
// n 與頁首括號同步；錯誤狀態 ErrorState 取代 tags 以下、頁首無「重新整理」。
// 事件卡（US3 T087）：展開狀態以 Event.id 保存於此（跨更新與篩選保留，消失事件一併丟棄，FR-040、S3-22）；
// 新事件底色（FR-017）；點示意條色段 → 捲動到並展開、高亮對應卡（FR-039）。
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'
import AppButton from '@/components/AppButton.vue'
import AppIcon from '@/components/AppIcon.vue'
import AppToast from '@/components/AppToast.vue'
import BoardMessageList from '@/components/BoardMessageList.vue'
import BroadcastBar from '@/components/BroadcastBar.vue'
import CategoryTagBar from '@/components/CategoryTagBar.vue'
import EmptyState from '@/components/EmptyState.vue'
import ErrorState from '@/components/ErrorState.vue'
import EventCard from '@/components/EventCard.vue'
import FavoriteNameDialog from '@/components/FavoriteNameDialog.vue'
import FootNote from '@/components/FootNote.vue'
import HintText from '@/components/HintText.vue'
import MileStrip from '@/components/MileStrip.vue'
import ResultHeader from '@/components/ResultHeader.vue'
import SkeletonLoader from '@/components/SkeletonLoader.vue'
import StatusBanner from '@/components/StatusBanner.vue'
import { useUpdateCycle, type UpdateResult } from '@/composables/useUpdateCycle'
import { autoSpeakText, displayedSummary, nextAnnounce, type AnnounceEvent } from '@/domain/autoSpeak'
import { retainIds, toggleId, withId } from '@/domain/eventDiff'
import {
  FAVORITE_SAVE_FAILED_TEXT,
  FAVORITE_SAVED_TOAST,
  FAVORITES_FULL_TEXT,
  defaultFavoriteName,
  favoriteLabel,
} from '@/domain/favorites'
import { ROUTE_EMPTY_TEXT } from '@/domain/filter'
import { directionLabel, dataTimeText } from '@/domain/format'
import { resultDisplay, type BannerInfo } from '@/domain/resultMachine'
import { isValidRouteQuery, routeLabel, routeQueryFromParams, routeSummaryInput, routeView, type RouteZone } from '@/domain/route'
import { composeSummary } from '@/domain/summary'
import type { Direction } from '@/domain/types'
import { ROUTE_NAMES } from '@/router'
import { createBroadcastController } from '@/services/broadcastController'
import { services } from '@/services/registry'
import { useFavoritesStore } from '@/stores/favorites'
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
const favorites = useFavoritesStore()

const query = computed(() => routeQueryFromParams(route.query))
const highway = computed(() => (query.value ? master.highway(query.value.highway) : undefined))
const masterFailed = shallowRef(false)
/** 展開中的事件 id（FR-040）：篩選不影響；資料更新後只保留仍存在的事件（S3-22）。 */
const expanded = shallowRef<Set<string>>(new Set())
/** 點色段高亮的卡（雙向時限定所在方向區）；seq 遞增讓同一張卡再點也重播。 */
const flash = ref<{ id: string; direction: Direction; seq: number } | null>(null)

const cycle = useUpdateCycle({ highway: () => query.value?.highway ?? null, onUpdated })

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
  expanded.value = new Set()
  flash.value = null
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

/** 更新後新出現的事件（底色提示，FR-017） */
const fresh = computed(() => new Set(result.freshIds))

watch(
  () => (display.value.kind === 'ready' ? display.value.data : null),
  (data) => {
    if (data) expanded.value = retainIds(expanded.value, data.events)
  },
)
function toggle(id: string): void {
  expanded.value = toggleId(expanded.value, id)
}

let flashSeq = 0
const resultEl = ref<HTMLElement | null>(null)
async function selectSegment(id: string, direction: Direction): Promise<void> {
  expanded.value = withId(expanded.value, id)
  flash.value = { id, direction, seq: ++flashSeq }
  await nextTick()
  const card = resultEl.value?.querySelector<HTMLElement>(`.zone[data-direction="${direction}"] .ev[data-ev="${CSS.escape(id)}"]`)
  card?.scrollIntoView?.({ behavior: 'smooth', block: 'center' })
}
function flashKey(id: string, direction: Direction): number {
  const f = flash.value
  return f && f.id === id && f.direction === direction ? f.seq : 0
}

function bannerText(b: BannerInfo): string {
  return b.tone === 'fail' ? `更新失敗，顯示 ${b.minutes} 分鐘前的資料` : '資料可能過舊'
}

function zoneKey(z: RouteZone): string {
  return z.direction
}

/** 「← 修改查詢」：還原本次條件（FR-024）；里程查詢回 `/?mode=km`。 */
function back(): void {
  const q = query.value
  if (q) queryStore.restoreQuery(q)
  void router.push({ name: ROUTE_NAMES.home, query: q?.mode === 'km' ? { mode: 'km' } : {} })
}

function refresh(): void {
  void cycle.refresh('manual')
}

function retry(): void {
  if (masterFailed.value) void enter()
  else void cycle.retry()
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
      :show-refresh="!isError"
      :updating="display.kind === 'ready' && display.updating"
      :stale="stale"
      @back="back"
      @refresh="refresh"
    >
      <template #actions>
        <AppButton
          size="sm"
          :variant="favState === 'ok' ? 'primary' : 'default'"
          :disabled="favState !== 'ok'"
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
          v-if="!view.both && view.zones[0]"
          :ticks="view.zones[0].ticks"
          :segments="view.zones[0].segments"
          @select="selectSegment($event, view.zones[0].direction)"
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
              @select="selectSegment($event, z.direction)"
            />
          </template>
          <div
            class="events"
            data-region="events"
          >
            <EmptyState
              v-if="z.empty"
              :message="ROUTE_EMPTY_TEXT[z.empty]"
              :action-label="z.empty === 'noneSelected' ? '全選' : undefined"
              @action="prefs.selectAll"
            />
            <template v-else>
              <EventCard
                v-for="e in z.visible"
                :key="e.id"
                :event="e"
                :short-label="view.shortLabel"
                :open="expanded.has(e.id)"
                :fresh="fresh.has(e.id)"
                :flash-key="flashKey(e.id, z.direction)"
                @toggle="toggle"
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
.result > :deep(.errbox),
.result > :deep(.skel) {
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
