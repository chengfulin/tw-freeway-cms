import { afterEach, describe, expect, it } from 'vitest'
import { createMemoryHistory } from 'vue-router'
import { createAppRouter, setAheadResultGuard } from '@/router'

// T051：路由（ui-contracts §0）
afterEach(() => setAheadResultGuard(() => false))

describe('router', () => {
  it('resolves S1–S4 paths', async () => {
    const r = createAppRouter(createMemoryHistory())
    for (const [path, name] of [
      ['/', 'home'],
      ['/?mode=km', 'home'],
      ['/ahead', 'ahead'],
      ['/route?hw=1&from=頭份&to=新竹', 'route'],
      ['/route?hw=5&dir=S&a=30&b=15', 'route'],
    ] as const) {
      await r.push(path)
      expect(r.currentRoute.value.name).toBe(name)
    }
  })
  it('redirects /ahead/result to /ahead without an active location', async () => {
    const r = createAppRouter(createMemoryHistory())
    await r.push('/ahead/result')
    expect(r.currentRoute.value.path).toBe('/ahead')
  })
  it('allows /ahead/result with an active location', async () => {
    setAheadResultGuard(() => true)
    const r = createAppRouter(createMemoryHistory())
    await r.push('/ahead/result')
    expect(r.currentRoute.value.name).toBe('ahead-result')
  })
  it('unknown paths go home', async () => {
    const r = createAppRouter(createMemoryHistory())
    await r.push('/nope')
    expect(r.currentRoute.value.path).toBe('/')
  })
})
