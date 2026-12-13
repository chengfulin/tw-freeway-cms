import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { mount, flushPromises } from '@vue/test-utils'
import { createMemoryHistory } from 'vue-router'
import { createPinia } from 'pinia'
import App from '@/App.vue'
import { createAppRouter } from '@/router'

// Setup 冒煙（T005）：Vitest、Vue Test Utils、fast-check 可用
describe('setup smoke', () => {
  it('mounts App', async () => {
    const router = createAppRouter(createMemoryHistory())
    await router.push('/')
    const w = mount(App, { global: { plugins: [createPinia(), router] } })
    await flushPromises()
    expect(w.find('[data-region="app-root"]').exists()).toBe(true)
  })
  it('runs fast-check', () => {
    fc.assert(fc.property(fc.integer(), (n) => n + 0 === n))
  })
})
