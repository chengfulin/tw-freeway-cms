/**
 * 瀏覽器語音 adapter（Web Speech API，zh-TW）。不支援時 isSupported() 為 false，speak 為 no-op。
 */
import type { SpeechPort } from '../ports'

/**
 * 只改「念出來」的文字，畫面上的播報摘要仍顯示「90 到 83K」。
 * zh-TW 語音（iOS Safari 等）會把數字後的「K」念成怪音，所以里程的 K 改念「公里」（002 CR-01）。
 */
export function toSpokenText(text: string): string {
  return text.replace(/(\d)\s*K(?![A-Za-z])/g, '$1公里')
}

export function browserSpeech(w: (Window & typeof globalThis) | undefined = globalThis.window): SpeechPort {
  const synth = w && 'speechSynthesis' in w ? w.speechSynthesis : undefined
  const Utter = w && 'SpeechSynthesisUtterance' in w ? w.SpeechSynthesisUtterance : undefined
  return {
    isSupported: () => !!synth && !!Utter,
    speak(text: string, onEnd?: () => void) {
      if (!synth || !Utter) {
        onEnd?.()
        return
      }
      const u = new Utter(toSpokenText(text))
      u.lang = 'zh-TW'
      let ended = false
      const fin = () => {
        if (ended) return
        ended = true
        onEnd?.()
      }
      u.onend = fin
      u.onerror = fin
      synth.speak(u)
    },
    cancel() {
      try {
        synth?.cancel()
      } catch {
        /* 忽略：部分瀏覽器在無播報時 cancel 會丟錯 */
      }
    },
  }
}
