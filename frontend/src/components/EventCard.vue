<script setup lang="ts">
// 事件卡（ui-contracts §1 EventCard、§S3 events；FR-018、FR-040）：類別、層別、「n 面看板」、
// 位置「106–100K（頭份–新竹系統）」、判讀摘要；預設收合，展開看來源看板原文（Vue 插值輸出，不用 v-html）。
// 展開狀態跨更新保留、新事件底色、色段聯動由 US3 T087 擴充。
import { computed, ref } from 'vue'
import AppIcon from './AppIcon.vue'
import CategoryBadge from './CategoryBadge.vue'
import { CATEGORY_META } from '@/domain/categoryMeta'
import { directionLabel, formatKmFixed, formatPosition, levelLabel } from '@/domain/format'
import type { ApiEvent } from '@/domain/types'

const props = defineProps<{
  event: ApiEvent
  /** 「國 1」：原文列看板位置前綴 */
  shortLabel: string
  /** 前方模式距離文字（「前方 0.8 公里」「位於此段內」） */
  distanceText?: string
}>()

const open = ref(false)
const meta = computed(() => CATEGORY_META[props.event.category])
const layer = computed(() => levelLabel(props.event.level))
const position = computed(() => formatPosition(props.event))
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
    :class="['ev', `ev--${meta.key}`]"
    :data-ev="event.id"
  >
    <div class="ev-h">
      <CategoryBadge :category="event.category" />
      <b class="ev-cat">{{ meta.name }}</b>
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
    <div class="ev-pos">
      {{ position }}
    </div>
    <p class="ev-sum">
      {{ event.summary }}
    </p>
    <button
      type="button"
      class="ev-x"
      :aria-expanded="open ? 'true' : 'false'"
      @click="open = !open"
    >
      {{ open ? '收合原文' : '展開原文' }}<AppIcon name="chev" />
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
  padding: 0;
  display: inline-flex;
  align-items: center;
  gap: var(--ds-space-3);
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
