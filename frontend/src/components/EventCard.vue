<script setup lang="ts">
// 事件卡（ui-contracts §1 EventCard、§3.4；FR-002、FR-020）：類別、層別、方向標籤（雙向）、「n 面看板」（≥2 則）、
// 距離（前方模式）、位置「106–100K（頭份–新竹系統）」、判讀摘要；預設收合，展開看來源看板原文（Vue 插值輸出，不用 v-html）。
// variant：'beside'（示意旁卡）收合時不顯示位置、展開才顯示（FR-002）；'beyond'（更前方卡）收合即顯示位置。
// 展開鈕只留 chevron（44×44），aria-label「展開原文」⇄「收合原文」、aria-expanded 同步（FR-020）。
// 展開狀態由 view 以 Event.id 保存並以 open 受控傳入（跨更新與篩選保留，FR-040）；未傳 open 時退回元件內狀態。
// fresh：自動更新新出現的事件，底色提示 --ds-dur-new 後淡出（FR-017）——新事件以新的 key 掛載，動畫只播一次。
// flashKey：點示意色段聯動（FR-021）——每次遞增即重播一次高亮（--hl-bg 底色＋外框；切 class 並強制 reflow 以重播動畫）；
// 外框寬與時長取 token --ds-bw-flash／--ds-dur-flash，與 fresh 同時存在時的動畫合併見 <style>。
// data-anc="ev-<id>"：捲動錨點（useScrollAnchor；FR-022）——視窗頂端落在卡片上時以該卡維持視野（比照 Prototype）。
import { computed, nextTick, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import CategoryBadge from './CategoryBadge.vue'
import { CATEGORY_META } from '@/domain/categoryMeta'
import { directionLabel, formatKmFixed, formatPosition, levelLabel } from '@/domain/format'
import type { ApiEvent } from '@/domain/types'

// open 需以 withDefaults 明確預設 undefined：Vue 對未傳的 boolean prop 會轉成 false，否則無法退回元件內狀態。
const props = withDefaults(defineProps<{
  event: ApiEvent
  /** 「國 1」：原文列看板位置前綴 */
  shortLabel: string
  /** 前方模式距離文字（「前方 0.8 公里」「位於此段內」） */
  distanceText?: string
  /** 受控展開狀態；未傳（undefined）時由元件內部保存 */
  open?: boolean
  /** 自動更新新出現（FR-017） */
  fresh?: boolean
  /** 高亮序號：大於 0 且變動時重播高亮（FR-021） */
  flashKey?: number
  /** 'beside'：示意旁卡（收合不顯示位置）；'beyond'：更前方卡（收合即顯示位置） */
  variant?: 'beside' | 'beyond'
  /** 方向標籤「南向」「北向」（僅雙向查詢的示意旁卡） */
  dirTag?: string
}>(), { open: undefined, fresh: false, flashKey: 0, distanceText: undefined, variant: 'beside', dirTag: undefined })
const emit = defineEmits<{ toggle: [id: string] }>()

const localOpen = ref(false)
const open = computed(() => props.open ?? localOpen.value)
function toggle(): void {
  if (props.open === undefined) localOpen.value = !localOpen.value
  emit('toggle', props.event.id)
}

const root = ref<HTMLElement | null>(null)
const flashing = ref(false)
watch(
  () => props.flashKey,
  async (k) => {
    if (!k) return
    flashing.value = false
    await nextTick()
    void root.value?.offsetWidth // 強制 reflow，讓同一張卡再次被點時動畫重播
    flashing.value = true
  },
  { immediate: true },
)
function onAnimationEnd(e: AnimationEvent): void {
  if (e.animationName.startsWith('ev-flash')) flashing.value = false
}

const meta = computed(() => CATEGORY_META[props.event.category])
const layer = computed(() => levelLabel(props.event.level))
const position = computed(() => formatPosition(props.event))
/** FR-002：示意旁卡只在展開時顯示位置；更前方卡收合即顯示 */
const showPos = computed(() => props.variant === 'beyond' || open.value)
const sources = computed(() =>
  props.event.sources.map((s, i) => ({
    key: `${s.boardId}-${i}`,
    pos: [props.shortLabel, s.boardDirection ? directionLabel(s.boardDirection) : '', formatKmFixed(s.boardKm)].filter(Boolean).join(' '),
    text: s.text,
  })),
)
</script>

<template>
  <article
    ref="root"
    :class="['ev', `ev--${meta.key}`, `ev--${variant}`, { open, dual: !!dirTag, 'ev--fresh': fresh, 'ev--flash': flashing }]"
    :data-ev="event.id"
    :data-anc="`ev-${event.id}`"
    @animationend="onAnimationEnd"
  >
    <div class="ev-h">
      <CategoryBadge :category="event.category" />
      <b class="ev-cat">{{ meta.name }}</b>
      <span
        v-if="dirTag"
        class="dirtag"
      >{{ dirTag }}</span>
      <span
        v-if="layer"
        class="lyr"
      >{{ layer }}</span>
      <span
        v-if="event.sources.length > 1"
        class="nb"
      >{{ event.sources.length }} 面看板</span>
      <span
        v-if="distanceText"
        class="dist"
      >{{ distanceText }}</span>
    </div>
    <div
      v-if="showPos"
      class="ev-pos"
    >
      {{ position }}
    </div>
    <p class="ev-sum">
      {{ event.summary }}
    </p>
    <button
      type="button"
      class="ev-x"
      :aria-expanded="open ? 'true' : 'false'"
      :aria-label="open ? '收合原文' : '展開原文'"
      @click="toggle"
    >
      <AppIcon name="chev" />
    </button>
    <ul
      class="src"
      :hidden="!open"
    >
      <li
        v-for="s in sources"
        :key="s.key"
      >
        <span class="bpos">{{ s.pos }}</span>{{ s.text }}
      </li>
    </ul>
  </article>
</template>

<style scoped>
.ev {
  background: var(--surface);
  border: 1px solid var(--line);
  border-left: 6px solid var(--line);
  border-radius: var(--ds-radius-card);
  padding: var(--ds-space-7) var(--ds-space-8);
  margin-bottom: var(--ds-space-6);
  box-shadow: var(--shadow);
}
/*
 * 動畫覆蓋關係：fresh（底色淡出）與 flash（高亮外框）可能同時落在同一張卡（新事件剛出現就被點色段）。
 * animation 是單一屬性，兩個 class 各自宣告時後者會整個蓋掉前者（fresh 底色被中斷、flash 結束後 ev-new 重新從頭播）。
 * 因此兩者同時存在時以 .ev--fresh.ev--flash 合併為同一個 animation 清單：ev-new 維持第 1 項，
 * 加入／移除 ev-flash 時瀏覽器以名稱比對既有動畫，ev-new 不中斷也不重播；animationend 依名稱分辨（見 onAnimationEnd）。
 */
.ev--fresh {
  animation: ev-new var(--ds-dur-new) var(--ds-ease-new) 1;
}
.ev--flash {
  animation: ev-flash var(--ds-dur-flash) linear 1;
}
.ev--fresh.ev--flash {
  animation:
    ev-new var(--ds-dur-new) var(--ds-ease-new) 1,
    ev-flash var(--ds-dur-flash) linear 1;
}
@keyframes ev-new {
  0% {
    background: var(--warn-bg);
  }
  100% {
    background: var(--surface);
  }
}
@keyframes ev-flash {
  0%,
  100% {
    outline: var(--ds-bw-flash) solid var(--accent);
    background: var(--hl-bg);
  }
}
.ev--acc {
  border-left-color: var(--c-acc);
}
.ev--obs {
  border-left-color: var(--c-obs);
}
.ev--jam {
  border-left-color: var(--c-jam);
}
.ev--con {
  border-left-color: var(--c-con);
}
.ev--wx {
  border-left-color: var(--c-wx);
}
.ev-h {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--ds-space-5);
}
.ev-cat {
  font-size: var(--ds-fs-ev-cat);
}
.lyr {
  border: 1px solid var(--muted);
  color: var(--muted);
  border-radius: var(--ds-radius-sm);
  font-size: var(--ds-fs-sm);
  padding: 0 var(--ds-space-4);
}
.dirtag {
  font-size: var(--ds-fs-sm);
  font-weight: var(--ds-fw-bold);
  border: 1px solid var(--accent);
  color: var(--accent);
  border-radius: var(--ds-radius-sm);
  padding: 0 var(--ds-space-4);
}
.nb {
  font-size: var(--ds-fs-sm);
  background: var(--chip);
  border-radius: var(--ds-radius-control);
  padding: 0 var(--ds-space-5);
}
.dist {
  margin-left: auto;
  font-weight: var(--ds-fw-bold);
  color: var(--accent);
}
.ev-pos {
  font-weight: var(--ds-fw-bold);
  margin-top: var(--ds-space-4);
}
.ev-sum {
  color: var(--muted);
}
.ev-x {
  background: none;
  border: 0;
  color: var(--accent);
  font-weight: var(--ds-fw-bold);
  min-height: 44px;
  min-width: 44px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.ev-x :deep(.icon) {
  transition: transform 0.15s;
}
.ev-x[aria-expanded='true'] :deep(.icon) {
  transform: rotate(180deg);
}
.src {
  margin: var(--ds-space-3) 0 0;
  padding: 0;
  list-style: none;
  border-top: 1px dashed var(--line);
}
.src li {
  padding: var(--ds-space-4) 0;
  font-size: var(--ds-fs-control);
}
.bpos {
  display: inline-block;
  font-size: var(--ds-fs-note);
  color: var(--muted);
  margin-right: var(--ds-space-5);
}
</style>
