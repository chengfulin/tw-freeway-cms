<script setup lang="ts">
// S2 首頁－前方路況（`/ahead`）殼層；定位面板由 US2 任務填入（ui-contracts §S2）。
import { useRouter } from 'vue-router'
import AppHeader from '@/components/AppHeader.vue'
import HomeTabs, { type HomeTab } from '@/components/HomeTabs.vue'
import { ROUTE_NAMES } from '@/router'

const router = useRouter()
function onTab(tab: HomeTab): void {
  if (tab === 'route') void router.push({ name: ROUTE_NAMES.home })
}
</script>

<template>
  <div class="home">
    <AppHeader />
    <HomeTabs
      active="ahead"
      @select="onTab"
    />
  </div>
</template>
