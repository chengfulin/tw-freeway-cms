import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { createBroadcastController } from '@/services/broadcastController'
import { FakeSpeech } from '@/services/fakes/fakeSpeech'
import type { SpeechPort } from '@/services/ports'

// T100：FR-049（播報中切篩選／切距離／離開結果頁 → 立即 cancel）、FR-046（全取消 disabled）、不支援語音 hidden。
function setup(supported = true) {
  const speech = new FakeSpeech(supported)
  const cats = ref(new Set(['accident']))
  const km = ref(1)
  const none = ref(false)
  const scope = effectScope()
  const bc = scope.run(() => {
    const c = createBroadcastController({ speech, disabled: () => none.value })
    c.cancelOn([() => cats.value, () => km.value])
    return c
  })!
  return { speech, cats, km, none, scope, bc }
}

const cancels = (s: FakeSpeech) => s.log.filter((e) => e.type === 'cancel').length

describe('speak / stop state', () => {
  it('speak -> speaking; onend -> idle', () => {
    const { speech, bc } = setup()
    expect(bc.status.value).toBe('idle')
    bc.toggle('前方 3 公里有事故。')
    expect(speech.log).toEqual([{ type: 'speak', text: '前方 3 公里有事故。' }])
    expect(bc.status.value).toBe('speaking')
    speech.finish()
    expect(bc.status.value).toBe('idle')
  })

  it('toggle while speaking stops (cancel)', () => {
    const { speech, bc } = setup()
    bc.toggle('a')
    bc.toggle('a')
    expect(speech.log.at(-1)).toEqual({ type: 'cancel' })
    expect(bc.status.value).toBe('idle')
  })

  it('speak while speaking cancels the previous one first', () => {
    const { speech, bc } = setup()
    bc.speak('a')
    bc.speak('b')
    expect(speech.log).toEqual([{ type: 'speak', text: 'a' }, { type: 'cancel' }, { type: 'speak', text: 'b' }])
    expect(bc.status.value).toBe('speaking')
  })

  it('stale onEnd of a replaced utterance is ignored (still speaking b)', () => {
    // 自訂 SpeechPort：保留每次 speak 的 onEnd，cancel 不觸發 onEnd（模擬瀏覽器 onend 延遲送達）
    const ends: (() => void)[] = []
    const speech: SpeechPort = {
      isSupported: () => true,
      speak: (_t, onEnd) => {
        ends.push(onEnd ?? (() => undefined))
      },
      cancel: () => undefined,
    }
    const bc = createBroadcastController({ speech })
    bc.speak('a')
    bc.speak('b')
    ends[0]!()
    expect(bc.status.value).toBe('speaking')
    ends[1]!()
    expect(bc.status.value).toBe('idle')
  })
})

describe('FR-049 immediate cancel', () => {
  it('filter change while speaking cancels immediately', () => {
    const { speech, cats, bc } = setup()
    bc.speak('x')
    cats.value = new Set()
    // flush sync：不需等 tick
    expect(speech.log.at(-1)).toEqual({ type: 'cancel' })
    expect(bc.status.value).toBe('idle')
  })

  it('distance change while speaking cancels immediately', () => {
    const { speech, km, bc } = setup()
    bc.speak('x')
    km.value = 3
    expect(speech.log.at(-1)).toEqual({ type: 'cancel' })
    expect(bc.status.value).toBe('idle')
  })

  it('changes while idle do not emit cancel', async () => {
    const { speech, km, cats } = setup()
    km.value = 3
    cats.value = new Set()
    await nextTick()
    expect(cancels(speech)).toBe(0)
  })

  it('route leave (dispose) cancels immediately; repeated dispose has no side effect', () => {
    const { speech, bc } = setup()
    bc.speak('x')
    bc.dispose()
    expect(cancels(speech)).toBe(1)
    bc.dispose()
    expect(cancels(speech)).toBe(1)
    expect(bc.status.value).toBe('idle')
  })

  it('「← 結束前方路況」: handler disposes before leave; scope dispose afterwards is a no-op', () => {
    const { speech, bc, scope } = setup()
    bc.speak('x')
    bc.dispose()
    scope.stop()
    expect(cancels(speech)).toBe(1)
  })

  it('scope dispose (unmount) cancels', () => {
    const { speech, bc, scope } = setup()
    bc.speak('x')
    scope.stop()
    expect(cancels(speech)).toBe(1)
    expect(bc.isDisposed()).toBe(true)
  })

  it('AC-S8: late auto speak after dispose is ignored', () => {
    const { speech, bc } = setup()
    bc.dispose()
    bc.speak('新狀況，…')
    bc.toggle('x')
    expect(speech.log).toEqual([])
  })
})

describe('hidden / disabled', () => {
  it('unsupported speech -> hidden and never speaks', () => {
    const { speech, bc } = setup(false)
    expect(bc.status.value).toBe('hidden')
    bc.toggle('x')
    expect(speech.log).toEqual([])
  })

  it('all categories deselected -> disabled (FR-046), toggle does nothing', () => {
    const { speech, none, bc } = setup()
    none.value = true
    expect(bc.status.value).toBe('disabled')
    bc.toggle('x')
    expect(speech.log).toEqual([])
    none.value = false
    expect(bc.status.value).toBe('idle')
  })
})
