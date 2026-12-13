import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { createAppRouter } from './router'
import './styles/tokens.css'
import './styles/base.css'

/**
 * 非 production build（__FIXTURE_ENABLED__）且 `?fixture=1` 或已設 window.__FIXTURE__ 時，
 * 注入定位／時鐘／語音／storage 替身（API 一律真實 apiClient，research R-6）。
 * production build 的 define 使整段與 fakes 模組被 tree-shake，不出貨。
 */
async function installFixtureIfRequested(): Promise<void> {
  if (!__FIXTURE_ENABLED__ || import.meta.env.MODE === 'production') return
  const w = window as Window & { __FIXTURE__?: unknown }
  const wanted = new URLSearchParams(w.location.search).get('fixture') === '1' || w.__FIXTURE__ !== undefined
  if (!wanted) return
  const { installFixtureServices } = await import('./services/fakes/fixtureBootstrap')
  installFixtureServices(window.__FIXTURE__ ?? {})
}

async function bootstrap(): Promise<void> {
  await installFixtureIfRequested()
  createApp(App).use(createPinia()).use(createAppRouter()).mount('#app')
}

void bootstrap()
