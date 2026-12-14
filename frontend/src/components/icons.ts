/**
 * 線條圖示（形狀取自 Prototype v3 SVG sprite；stroke＝currentColor，無色碼）。
 */
export type IconName =
  | 'acc' | 'obs' | 'jam' | 'con' | 'wx'
  | 'me' | 'car' | 'star' | 'edit' | 'trash' | 'chev' | 'pin' | 'warn' | 'road'

export interface IconShape {
  tag: 'path' | 'rect' | 'circle'
  attrs: Record<string, string>
}

const p = (d: string): IconShape => ({ tag: 'path', attrs: { d } })
const c = (cx: string, cy: string, r: string): IconShape => ({ tag: 'circle', attrs: { cx, cy, r } })

export const ICONS: Readonly<Record<IconName, IconShape[]>> = {
  acc: [p('M12 3 2.5 20h19L12 3z'), p('M12 9.5v5M12 17.4v.2')],
  obs: [{ tag: 'rect', attrs: { x: '6', y: '10', width: '12', height: '10', rx: '1.2' } }, p('M6 14h12M12 10v4M8 3.5l1 3M16 3.5l-1 3')],
  jam: [
    p('M1.8 16.5v-3l1.7-3.5h5l1.7 3.5v3z'),
    p('M12.8 16.5v-3l1.7-3.5h5l1.7 3.5v3z'),
    c('4.4', '17.6', '.6'),
    c('8.2', '17.6', '.6'),
    c('15.4', '17.6', '.6'),
    c('19.2', '17.6', '.6'),
  ],
  con: [p('M12 3 7.5 18h9L12 3z'), p('M4.5 21h15M9.4 12h5.2')],
  wx: [p('M7 14h10.2a3.6 3.6 0 0 0 .3-7.2A5.2 5.2 0 0 0 7.4 8 3.1 3.1 0 0 0 7 14z'), p('M8.5 17.5 7.5 20M12.5 17.5 11.5 20M16.5 17.5 15.5 20')],
  me: [p('M12 2.5 19 21l-7-4-7 4z')],
  car: [p('M3 17v-4.2l2.1-4.8h13.8l2.1 4.8V17z'), p('M3 12.8h18'), c('7.5', '17.6', '1.5'), c('16.5', '17.6', '1.5')], // v7 Prototype i-car（縱向示意車輛標記）
  star: [p('m12 3 2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.3l1.1-6.2L3 9.7l6.2-.9z')],
  edit: [p('M4 20h4L19 9l-4-4L4 16v4z'), p('m13.5 6.5 4 4')],
  trash: [p('M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6')],
  chev: [p('m6 9 6 6 6-6')],
  pin: [p('M12 21s7-6.2 7-12a7 7 0 0 0-14 0c0 5.8 7 12 7 12z'), c('12', '9', '2.5')],
  warn: [p('M12 3 2.5 20h19L12 3z'), p('M12 9.5v5M12 17.4v.2')],
  road: [p('M8 3 4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3')],
}
