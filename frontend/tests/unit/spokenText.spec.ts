import { describe, expect, it } from 'vitest'
import { toSpokenText } from '../../src/services/adapters/speech'

describe('toSpokenText（語音念法：里程 K → 公里）', () => {
  it('範圍與單點里程的 K 改念公里', () => {
    expect(toSpokenText('國 1 北向頭份到內壢有壅塞。97 到 93K 新竹到竹北、90 到 83K 竹北到湖口塞車。')).toBe(
      '國 1 北向頭份到內壢有壅塞。97 到 93公里 新竹到竹北、90 到 83公里 竹北到湖口塞車。',
    )
    expect(toSpokenText('新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。')).toBe(
      '新狀況，前方不到 1 公里，32.3 到 33.6公里 安坑到中和塞車。',
    )
    expect(toSpokenText('高架 38 到 40K 林口')).toBe('高架 38 到 40公里 林口')
    expect(toSpokenText('38 到 40 K 林口')).toBe('38 到 40公里 林口') // 數字與 K 之間有空白（002 US1-3）
  })

  it('不在數字後的 K 與英文單字不動', () => {
    expect(toSpokenText('OK 3KB')).toBe('OK 3KB')
  })
})
