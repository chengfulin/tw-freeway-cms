<script setup lang="ts">
// S1 首頁－路段查詢（`/`）殼層；表單、收藏等由 US1／US4／US7 任務填入（ui-contracts §S1）。
import { useRouter } from 'vue-router'
import AppHeader from '@/components/AppHeader.vue'
import HomeTabs, { type HomeTab } from '@/components/HomeTabs.vue'
import { ROUTE_NAMES } from '@/router'

const router = useRouter()
function onTab(tab: HomeTab): void {
  if (tab === 'ahead') void router.push({ name: ROUTE_NAMES.ahead })
}
</script>

<template>
  <div class="home">
    <AppHeader />
    <HomeTabs
      active="route"
      @select="onTab"
    />
  </div>
</template>
