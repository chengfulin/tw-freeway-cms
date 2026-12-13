/**
 * API 形狀（contracts/openapi.yaml）與共用列舉（data-model §1）。純型別，無執行期依賴。
 */

export type HighwayId = '1' | '2' | '3' | '5'
export type Direction = 'N' | 'S' | 'E' | 'W'
export type Level = 'surface' | 'elevated' | null
export type Category = 'accident' | 'obstacle' | 'congestion' | 'work' | 'weather'

export const HIGHWAY_IDS: readonly HighwayId[] = ['1', '2', '3', '5']

/** 前方距離（FR-031）：1｜3｜5｜10 公里 */
export type AheadKm = 1 | 3 | 5 | 10
export const AHEAD_KM_OPTIONS: readonly AheadKm[] = [1, 3, 5, 10]

export interface Interchange {
  name: string
  km: number
}

export interface Highway {
  id: HighwayId
  label: string
  shortLabel: string
  directions: [Direction, Direction]
  incDirection: Direction
  minKm: number
  maxKm: number
  interchanges: Interchange[]
  elevatedRanges: { fromKm: number; toKm: number }[]
}

export interface HighwaysResponse {
  generatedAt: string
  highways: Highway[]
}

export interface Polyline {
  highway: HighwayId
  direction: Direction
  elevated: boolean
  /** [km, lat, lon]，依 km 升冪 */
  points: [number, number, number][]
}

export interface GeometryResponse {
  generatedAt: string
  lines: Polyline[]
}

export interface Source {
  boardId: string
  boardDirection: Direction | null
  boardLevel: Level
  boardKm: number
  text: string
}

/** 事件的一段里程（002 R-07）：段間無回報路段不屬事件。 */
export interface EventSegment {
  /** 依行進順序；單點時 kmFrom＝kmTo */
  kmFrom: number
  kmTo: number
  nearFrom: string | null
  nearTo: string | null
}

export interface ApiEvent {
  id: string
  category: Category
  highway: HighwayId
  /** null＝雙向或判不出（兩個方向都列入） */
  direction: Direction | null
  level: Level
  /** 依行進順序；單點事件 kmFrom＝kmTo */
  kmFrom: number
  kmTo: number
  nearFrom: string | null
  nearTo: string | null
  /** 各段里程，依行進順序（002 R-07）；kmFrom／kmTo 為整體起迄（第一段起點～最後一段終點） */
  segments: EventSegment[]
  summary: string
  sources: Source[]
}

export interface BoardMessage {
  boardId: string
  direction: Direction | null
  level: Level
  km: number
  text: string
  category: Category
  eventId: string | null
}

export interface StatusResponse {
  highway: HighwayId
  dataTime: string
  staleFromCache: boolean
  events: ApiEvent[]
  messages: BoardMessage[]
}

/** 前端由 API 回應組成的資料快照（data-model §3.7）。 */
export interface Snapshot {
  highway: HighwayId
  dataTime: Date
  events: ApiEvent[]
  messages: BoardMessage[]
}

export function snapshotFromStatus(res: StatusResponse): Snapshot {
  return {
    highway: res.highway,
    dataTime: new Date(res.dataTime),
    events: res.events,
    messages: res.messages,
  }
}
