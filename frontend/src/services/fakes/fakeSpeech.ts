/**
 * FakeSpeech（非 production）：記錄 speak／cancel 序列供斷言；可設為不支援。
 * 播報不會自動結束，由測試呼叫 finish() 模擬唸完（cancel 也會結束目前播報）。
 */
import type { SpeechPort } from '../ports'

export type SpeechLogEntry = { type: 'speak'; text: string } | { type: 'cancel' }

export class FakeSpeech implements SpeechPort {
  readonly log: SpeechLogEntry[] = []
  private pendingEnd: (() => void) | null = null
  constructor(private supported = true) {}

  isSupported(): boolean {
    return this.supported
  }

  setSupported(v: boolean): void {
    this.supported = v
  }

  speak(text: string, onEnd?: () => void): void {
    if (!this.supported) {
      onEnd?.()
      return
    }
    this.log.push({ type: 'speak', text })
    this.pendingEnd = onEnd ?? null
  }

  cancel(): void {
    this.log.push({ type: 'cancel' })
    this.endCurrent()
  }

  /** 模擬目前播報唸完。 */
  finish(): void {
    this.endCurrent()
  }

  get speaking(): boolean {
    return this.pendingEnd !== null
  }

  private endCurrent(): void {
    const f = this.pendingEnd
    this.pendingEnd = null
    f?.()
  }
}
