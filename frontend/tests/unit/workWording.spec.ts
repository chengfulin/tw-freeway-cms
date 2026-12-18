import { describe, expect, it } from 'vitest'
import { WORK_WORDINGS, laneWords, remainingLanes, workWording } from '@/domain/workWording'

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

// 009 CR-02（R-06、DEC-2）：車道詞取自該事件全部看板原文，照原文的字（去空白、數字前後留空白）去重，以「及」相連。
describe('laneWords (009 CR-02, R-06)', () => {
  it('CR-02-1 RPT-1 boards', () => {
    expect(laneWords(['6 -12K內線移動施工請小心駕駛', '施工維護 6 -12K內線移動施工'])).toBe('內線')
    expect(laneWords(['平面31-32K外側施工'])).toBe('外側')
  })
  it('CR-02-2 spacing variants of 中2線 collapse to one', () => {
    expect(laneWords(['平面 36.8K 中2線 事故', '國1 平面南36.8K 中2 線事故', '交通事故 平面36.8K中2 線事故'])).toBe('中 2 線')
  })
  it('CR-02-3 prototype E2, E12, E3', () => {
    expect(laneWords(['國1北向96K事故 佔用內側車道'])).toBe('內側車道')
    expect(laneWords(['國3南向25.4K 故障車 佔用路肩'])).toBe('路肩')
    expect(laneWords(['國1北向108-107K 外側車道施工封閉'])).toBe('外側車道')
  })
  it('CR-02-4 no lane words -> empty string', () => {
    expect(laneWords(['國1南向35.2K 散落物 注意'])).toBe('')
    expect(laneWords([])).toBe('')
  })
  it('CR-02-6 different lane words across boards joined with 及 in board order', () => {
    expect(laneWords(['內線施工', '外路肩施工'])).toBe('內線及外路肩')
    expect(laneWords(['外路肩施工 內2線施工'])).toBe('外路肩及內 2 線')
  })
  it('CR-02-8 lane words as written, no unification; same word said once', () => {
    expect(laneWords(['內側事故'])).toBe('內側')
    expect(laneWords(['內側車道施工'])).toBe('內側車道')
    expect(laneWords(['外側事故'])).toBe('外側')
    expect(laneWords(['外側車道施工'])).toBe('外側車道')
    expect(laneWords(['內線施工'])).toBe('內線')
    expect(laneWords(['外側施工', '外側 施工'])).toBe('外側')
    expect(laneWords(['內側施工', '內線施工'])).toBe('內側及內線')
    expect(laneWords(['中線散落物'])).toBe('中線')
    expect(laneWords(['中間車道事故'])).toBe('中間車道')
    expect(laneWords(['中外線事故'])).toBe('中外線')
    expect(laneWords(['內路肩散落物'])).toBe('內路肩')
  })
  it('CR-02-9 外側2車道 and 中外 線', () => {
    expect(laneWords(['外側2車道封閉'])).toBe('外側 2 車道')
    expect(laneWords(['中外 線故障車'])).toBe('中外線')
    expect(laneWords(['內側2線施工'])).toBe('內側 2 線')
    expect(laneWords(['內側2 施工'])).toBe('內側')
  })
  it('number + 車道 and 中內線／內外線 combinations', () => {
    expect(laneWords(['2車道封閉'])).toBe('2 車道')
    expect(laneWords(['中內線散落物'])).toBe('中內線')
    expect(laneWords(['內外線移動施工'])).toBe('內外線')
  })
  it('non-lane words are not lane positions', () => {
    expect(laneWords(['匝道施工'])).toBe('')
    expect(laneWords(['前方29.5Ｋ主線 儀控號誌管制中'])).toBe('')
    expect(laneWords(['出口封閉'])).toBe('')
    expect(laneWords(['變換車道請打方向燈'])).toBe('')
  })

  it('開放通行的路肩不是受影響的車道（DEC-6）', () => {
    expect(laneWords(['施工維護(圖)363.2-365.8K 07-11時開放路肩'])).toBe('')
    expect(laneWords(['233-234.4K 內2線施工 路肩開放'])).toBe('內 2 線')
    expect(laneWords(['外側路肩開放小車行駛'])).toBe('')
    expect(laneWords(['外側路肩故障車'])).toBe('外側路肩')
    expect(laneWords(['封閉外側 路肩開放'])).toBe('外側')
  })

  it('「內側」「外側」後的數字要接「車道」才算車道詞的一部分', () => {
    expect(laneWords(['外側25.3K 事故'])).toBe('外側')
    expect(laneWords(['外側2車道封閉'])).toBe('外側 2 車道')
  })

  it('匝道上的車道不是主線的車道位置（DEC-7）', () => {
    expect(laneWords(['石碇南入匝道施工占用外側'])).toBe('')
    expect(laneWords(['施工維護 頭城出口匝道內側移動清掃'])).toBe('')
    expect(laneWords(['石碇南入匝道施工占用外側', '26K 內線施工'])).toBe('內線')
  })

  it('CR-02-10 open shoulder is not an affected lane', () => {
    expect(laneWords(['內2線施工 路肩開放'])).toBe('內 2 線')
    expect(laneWords(['開放外側路肩'])).toBe('')
    expect(laneWords(['封閉外側 路肩開放'])).toBe('外側')
  })

  it('CR-02-11 boards containing 匝道 give no lane words', () => {
    expect(laneWords(['石碇南入匝道施工占用外側', '內線施工'])).toBe('內線')
  })

  it('CR-02-12 lane words inside remaining-lane notes are not affected lanes', () => {
    expect(laneWords(['施工 僅剩1車道通行'])).toBe('')
    expect(laneWords(['外側封閉 僅開放內側車道'])).toBe('外側')
    expect(laneWords(['僅開放路肩'])).toBe('')
    expect(laneWords(['外側封閉 僅開放內側及中間車道'])).toBe('外側')
  })

  it('CR-02-13 lane words after 請靠, or after 勿 with at most one listed verb, are not taken', () => {
    expect(laneWords(['勿超速 內側車道封閉'])).toBe('內側車道')
    expect(laneWords(['內側車道封閉 請靠外側行駛'])).toBe('內側車道')
    expect(laneWords(['事故 請勿行駛路肩'])).toBe('')
    expect(laneWords(['勿佔用內側車道'])).toBe('')
    expect(laneWords(['勿占內側車道'])).toBe('')
    expect(laneWords(['請靠 外側車道行駛 中線施工'])).toBe('中線')
  })

  it('CR-02-14 full-width digits count as digits and keep their characters', () => {
    expect(laneWords(['外側２車道封閉'])).toBe('外側 ２ 車道')
    expect(laneWords(['中２線事故'])).toBe('中 ２ 線')
    expect(laneWords(['２車道封閉', '內線施工'])).toBe('２ 車道及內線')
    expect(laneWords(['內線施工', '２車道封閉'])).toBe('內線及 ２ 車道')
  })
})

// 009 CR-02（R-09、DEC-9）：剩餘車道的說明照原文取出，去重後以「及」相連。
describe('remainingLanes (009 CR-02, R-09)', () => {
  it('CR-02-12 僅剩／僅餘／僅開放 followed by a lane word, as written', () => {
    expect(remainingLanes(['施工 僅剩1車道通行'])).toBe('僅剩 1 車道')
    expect(remainingLanes(['外側封閉 僅開放內側車道'])).toBe('僅開放內側車道')
    expect(remainingLanes(['僅 餘 外側 車道'])).toBe('僅餘外側車道')
    expect(remainingLanes(['施工 僅開放路肩'])).toBe('僅開放路肩')
    expect(remainingLanes(['施工 僅剩１車道'])).toBe('僅剩 １ 車道')
    expect(remainingLanes(['外側封閉 僅開放內側及中間車道'])).toBe('僅開放內側及中間車道')
    expect(remainingLanes(['僅剩內側2線'])).toBe('僅剩內側 2 線')
  })
  it('no note, Chinese numerals, or notes not followed by a lane word -> empty string', () => {
    expect(remainingLanes(['內線施工'])).toBe('')
    expect(remainingLanes(['施工 僅剩一車道'])).toBe('')
    expect(remainingLanes(['僅剩少量車流'])).toBe('')
    expect(remainingLanes([])).toBe('')
  })
  it('multiple boards: deduplicated, joined with 及 in board order', () => {
    expect(remainingLanes(['僅剩1車道', '僅剩 1車道通行', '僅開放內側車道'])).toBe('僅剩 1 車道及僅開放內側車道')
  })
  it('boards containing 匝道 give no remaining-lane note (DEC-7)', () => {
    expect(remainingLanes(['匝道施工 僅剩1車道'])).toBe('')
  })
})
