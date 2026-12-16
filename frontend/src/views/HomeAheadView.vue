<script setup lang="ts">
// S2 首頁－前方路況（`/ahead`；ui-contracts §S2）：app-header → home-tabs → locate-panel。
// - 點「前方路況」分頁一律回未定位；離開分頁（非進入前方結果）取消定位（FR-036）。
// - 「改用路段查詢」重設首頁表單並導向 `/`（FR-035）。
// - 定位完成（located）即導向 `/ahead/result`。
import { computed, watch } from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import AppHeader from '@/components/AppHeader.vue'
import HomeTabs, { type HomeTab } from '@/components/HomeTabs.vue'
import LocatePanel from '@/components/LocatePanel.vue'
import SourceNote from '@/components/SourceNote.vue'
import { ROUTE_NAMES } from '@/router'
import type { Direction } from '@/domain/types'
import { useLocateStore } from '@/stores/locate'
import { useMasterDataStore } from '@/stores/masterData'
import { useQueryStore } from '@/stores/query'

const router = useRouter()
const locate = useLocateStore()
const master = useMasterDataStore()
useQueryStore().setTab('ahead')

const pickHighway = computed(() => (locate.state.kind === 'pickDirection' ? master.highway(locate.state.highway) : undefined))

function onTab(tab: HomeTab): void {
  if (tab === 'route') void router.push({ name: ROUTE_NAMES.home })
  else locate.reset()
}

function switchToRoute(): void {
  locate.switchToRouteQuery()
  void router.push({ name: ROUTE_NAMES.home })
}

function pick(d: Direction): void {
  locate.pickDirection(d)
}

watch(
  () => locate.isLocated,
  (v) => {
    if (v) void router.push({ name: ROUTE_NAMES.aheadResult })
  },
  { immediate: true },
)

onBeforeRouteLeave((to) => {
  if (to.name !== ROUTE_NAMES.aheadResult) locate.reset()
})
</script>

<template>
  <div class="home">
    <AppHeader />
    <HomeTabs
      active="ahead"
      @select="onTab"
    />
    <main class="wrap">
      <LocatePanel
        :state="locate.state"
        :highway="pickHighway"
        @start="locate.start"
        @retry-geometry="locate.retryGeometry"
        @pick="pick"
        @switch-to-route="switchToRoute"
      />
    </main>
    <SourceNote class="home-source" />
  </div>
</template>

<style scoped>
.wrap {
  max-width: var(--ds-w-narrow);
  margin: 0 auto;
  padding: var(--ds-space-9);
}
/* 007 CR-01：來源行在 <main> 之外，自行置中並補與 .wrap 相同的左右內距 */
.home-source {
  max-width: var(--ds-w-narrow);
  margin: 0 auto;
  padding-inline: var(--ds-space-9);
}
</style>
