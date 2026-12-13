/**
 * 路由（ui-contracts §0）：
 * - `/` S1 路段查詢（`?mode=km` 為里程子模式）
 * - `/ahead` S2 前方路況（定位流程）
 * - `/route` S3 路段結果（`hw`、`from`、`to`、`both` 或 `hw`、`dir`、`a`、`b`）
 * - `/ahead/result` S4 前方結果（無查詢參數；無有效定位直接載入時導回 `/ahead`）
 * history mode；FastAPI 對非 /api 路徑回 index.html。views 以動態 import 分割（research R-9）。
 */
import { createRouter, createWebHistory, type RouteRecordRaw, type RouterHistory } from 'vue-router'

export const ROUTE_NAMES = {
  home: 'home',
  ahead: 'ahead',
  route: 'route',
  aheadResult: 'ahead-result',
} as const

/**
 * 是否有有效定位可進入 S4。預設 false（重新載入／直接開 `/ahead/result` 一律回 `/ahead`）；
 * locateStore（US2）以 setAheadResultGuard 接上實際判斷。
 */
let hasActiveLocation: () => boolean = () => false

export function setAheadResultGuard(fn: () => boolean): void {
  hasActiveLocation = fn
}

export const routes: RouteRecordRaw[] = [
  { path: '/', name: ROUTE_NAMES.home, component: () => import('@/views/HomeRouteView.vue') },
  { path: '/ahead', name: ROUTE_NAMES.ahead, component: () => import('@/views/HomeAheadView.vue') },
  { path: '/route', name: ROUTE_NAMES.route, component: () => import('@/views/RouteResultView.vue') },
  {
    path: '/ahead/result',
    name: ROUTE_NAMES.aheadResult,
    component: () => import('@/views/AheadResultView.vue'),
    beforeEnter: () => (hasActiveLocation() ? true : { name: ROUTE_NAMES.ahead }),
  },
  { path: '/:pathMatch(.*)*', redirect: '/' },
]

export function createAppRouter(history: RouterHistory = createWebHistory()) {
  return createRouter({ history, routes })
}
