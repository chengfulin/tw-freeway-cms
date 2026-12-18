import { describe, expect, it } from 'vitest'
import { WORK_WORDINGS, workWording } from '@/domain/workWording'

// 009 CR-01（R-01、DEC-1）：施工封閉管制類別的用詞依該事件全部看板原文決定。
describe('workWording (009 CR-01, R-01)', () => {
  it('CR-01-1 only construction -> 施工', () => {
    expect(workWording(['6 -12K內線移動施工請小心駕駛', '施工維護 6 -12K內線移動施工'])).toBe('施工')
  })
  it('CR-01-2 contains 封 -> 封閉', () => {
    expect(workWording(['國1北向108-107K 外側車道施工封閉'])).toBe('封閉')
  })
  it('CR-01-3 contains 管制 without 封 -> 管制', () => {
    expect(workWording(['前方29.5Ｋ主線 儀控號誌管制中'])).toBe('管制')
  })
  it('single character 封 counts (abbreviated boards, DEC-4 closure notice)', () => {
    expect(workWording(['22日22-6封(國1)南五股至林口'])).toBe('封閉')
  })
  it('管制 split by whitespace still counts', () => {
    expect(workWording(['高乘載管 制'])).toBe('管制')
  })
  it('multiple boards take the most severe wording', () => {
    expect(workWording(['外側施工', '外側車道封閉'])).toBe('封閉')
    expect(workWording(['匝道儀控管制', '主線施工'])).toBe('管制')
    expect(workWording(['匝道管制', '外側車道封閉'])).toBe('封閉')
  })
  it('repair, drills and no boards -> 施工', () => {
    expect(workWording(['內側車道搶修'])).toBe('施工')
    expect(workWording(['演練'])).toBe('施工')
    expect(workWording([])).toBe('施工')
  })
  it('sentence order is 封閉, 管制, 施工 (R-02)', () => {
    expect(WORK_WORDINGS).toEqual(['封閉', '管制', '施工'])
  })
})
