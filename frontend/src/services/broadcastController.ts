/**
 * BroadcastController（FR-045、FR-046、FR-049）：包 SpeechPort，管理播報狀態並在需要時立即 cancel。
 * - status：hidden（不支援語音：按鈕與開關不渲染）／disabled（全部類別取消）／idle／speaking。
 * - toggle(text)：idle 時唸、speaking 時停止；speak 會先 cancel 進行中的播報（自動播報插播亦同）。
 * - cancelOn(sources)：監聽篩選、前方距離等來源，變更時（同步）立即 cancel。
 * - dispose()：離開結果頁（route leave、「← 結束前方路況」、scope dispose）時 cancel，之後一律忽略
 *   speak／遲到的自動播報（AC-S8）；重複呼叫無副作用。
 * - 過期的 onEnd（被取代或已取消的播報）以 token 忽略。
 */
import { computed, getCurrentScope, onScopeDispose, shallowRef, watch, type ComputedRef, type WatchSource } from 'vue'
import type { SpeechPort } from './ports'

export type BroadcastStatus = 'hidden' | 'disabled' | 'idle' | 'speaking'

export interface BroadcastControllerOptions {
  speech: SpeechPort
  /** 全部類別取消時為 true（播報不可按，FR-046） */
  disabled?: () => boolean
}

export interface BroadcastController {
  readonly status: ComputedRef<BroadcastStatus>
  readonly speaking: ComputedRef<boolean>
  isSupported(): boolean
  speak(text: string): void
  stop(): void
  toggle(text: string): void
  cancelOn(sources: WatchSource[]): void
  dispose(): void
  isDisposed(): boolean
}

export function createBroadcastController(opts: BroadcastControllerOptions): BroadcastController {
  const { speech } = opts
  const speakingRef = shallowRef(false)
  let token = 0
  let disposed = false

  const isSupported = (): boolean => speech.isSupported()

  function stop(): void {
    token++
    if (!speakingRef.value) return
    speakingRef.value = false
    speech.cancel()
  }

  function speak(text: string): void {
    if (disposed || !isSupported() || !text) return
    stop()
    const mine = ++token
    speakingRef.value = true
    speech.speak(text, () => {
      if (mine === token) speakingRef.value = false
    })
  }

  function toggle(text: string): void {
    if (speakingRef.value) stop()
    else if (!opts.disabled?.()) speak(text)
  }

  function cancelOn(sources: WatchSource[]): void {
    watch(sources, () => stop(), { flush: 'sync' })
  }

  function dispose(): void {
    stop()
    disposed = true
  }

  if (getCurrentScope()) onScopeDispose(dispose)

  const status = computed<BroadcastStatus>(() => {
    if (!isSupported()) return 'hidden'
    if (speakingRef.value) return 'speaking'
    return opts.disabled?.() ? 'disabled' : 'idle'
  })

  return {
    status,
    speaking: computed(() => speakingRef.value),
    isSupported,
    speak,
    stop,
    toggle,
    cancelOn,
    dispose,
    isDisposed: () => disposed,
  }
}
