/**
 * FakeGeolocation（非 production）：定位情境 A–I（Prototype SCN）、拒絕、不支援、逾時、取不到、
 * 精度差、權限中途撤銷。座標取自 tests/unit/fixtures/legacy_geometry_expected.json 的情境查詢點
 * （與 /api/v1/geometry 折線同一組合成線形）。不含任何資料狀態（research R-11）。
 */
import { GeoError, type GeoErrorCode, type GeoFix, type GeolocationPort } from '../ports'

export type ScenarioId = 'A' | 'B' | 'C' | 'D' | 'H' | 'I' | 'J' | 'K'

interface ScenarioPoints {
  /** 情境位置（SCN.pos） */
  fix1: [number, number]
  /** 沿行進方向前進 0.15 km（A～I、K 為里程遞增方向；J 北向為遞減） */
  fix2: [number, number]
  /** 偏離主線約 200 m */
  off200: [number, number]
  /** 行進方向的折線方位角（度）：A～I、K 為里程遞增方向；J 北向為遞增方位角 + 180° */
  bearing: number
}

/** 0.15 km：fix1 → fix2 的里程差（方向判定門檻 0.1 km 以上）。 */
const FIX2_DKM = 0.15

const A_PTS: ScenarioPoints = {
  fix1: [24.938072807390157, 121.53216338914058],
  fix2: [24.93687111907714, 121.53147312723702],
  off200: [24.938871221320525, 121.53049649545218],
  bearing: 207.9,
}

export const SCENARIO_POINTS: Readonly<Record<ScenarioId, ScenarioPoints>> = {
  A: A_PTS,
  B: A_PTS,
  H: A_PTS,
  C: {
    fix1: [24.83844078094153, 121.49090381527347],
    fix2: [24.837118066627934, 121.49056151791589],
    off200: [24.838852853610934, 121.48907789424337],
    bearing: 193.6,
  },
  D: {
    fix1: [24.87591784021655, 121.54293336916157],
    fix2: [24.874724915611893, 121.54222002288176],
    off200: [24.87675775886282, 121.54129194518025],
    bearing: 208.4,
  },
  I: {
    fix1: [24.864622915408567, 121.49876337433092],
    fix2: [24.863321783610797, 121.49833248271842],
    off200: [24.865138315404774, 121.49696876887892],
    bearing: 198.4,
  },
  // 003 T007（v7 情境，fixtures/prototype-v7 SCN）：同 backend/tests/differential/gen_legacy_expected.py 公式
  // （FakeTdxTransport 合成中心線；fix1／fix2 於行進方向車道外側 10 m、off200 外側 200 m）。
  // J：國 1 北向 106.4K（頭份），里程遞減方向；方位角取國 1 遞增方位角 212.3° 的反向。
  J: {
    fix1: [24.29516943628615, 121.2518899017875],
    fix2: [24.296306171851416, 121.25269730294792],
    off200: [24.29423072589702, 121.2534586087926],
    bearing: 32.3,
  },
  // K：國 2 東向 9.2K（機場系統），里程遞增方向
  K: {
    fix1: [25.044054602378516, 121.31212144148836],
    fix2: [25.04336688549973, 121.31340357547913],
    off200: [25.042572862911538, 121.31116666310196],
    bearing: 121.2,
  },
}

/** 一次取位的結果腳本。 */
export type GeoStep =
  | { kind: 'fix'; lat: number; lon: number; accuracy?: number; heading?: number | null; speed?: number | null }
  /** 情境位置沿里程遞增方向前進 dkm（線性外插 fix1→fix2）；heading=true 帶方位角 */
  | { kind: 'along'; scenario?: ScenarioId; dkm: number; accuracy?: number; heading?: boolean }
  /** 情境的離道點（約 200 m） */
  | { kind: 'offRoad'; scenario?: ScenarioId; accuracy?: number }
  | { kind: 'error'; code: Exclude<GeoErrorCode, 'UNSUPPORTED'> }

export type GeoMode = 'ok' | 'denied' | 'unsupported' | 'timeout' | 'unavailable' | 'poorAccuracy'

export interface GeoFixture {
  /** 定位情境（預設 A） */
  scenario?: ScenarioId
  /** 是否帶方位角（Prototype「有方位角」；預設 false） */
  heading?: boolean
  /** 預設 ok */
  mode?: GeoMode
  /** 成功取位 n 次後權限被撤銷（之後一律 PERMISSION_DENIED） */
  revokeAfter?: number
  /** 明確腳本；給了就取代 mode 產生的預設腳本。用完後重複最後一步 */
  steps?: GeoStep[]
  /** 每次取位的延遲（真實 ms，供 E2E 看見「正在取得位置…」；預設 0） */
  delayMs?: number
}

const POOR_ACCURACY_M = 500
const GOOD_ACCURACY_M = 10
const MOVING_SPEED = 20

function defaultSteps(cfg: GeoFixture): GeoStep[] {
  switch (cfg.mode ?? 'ok') {
    case 'denied':
      return [{ kind: 'error', code: 'PERMISSION_DENIED' }]
    case 'timeout':
      return [{ kind: 'error', code: 'TIMEOUT' }]
    case 'unavailable':
      return [{ kind: 'error', code: 'POSITION_UNAVAILABLE' }]
    case 'poorAccuracy':
      return [{ kind: 'along', dkm: 0, accuracy: POOR_ACCURACY_M }]
    default:
      // 結果一律落在情境位置（quickstart #5、AC-P17：31.2K）：有方位角一次取位即定位；
      // 無方位角時第一次取位在情境位置後方 0.15 km，第二次（方向判定）回到情境位置
      if (cfg.heading) return [{ kind: 'along', dkm: 0, heading: true }]
      return [
        { kind: 'along', dkm: -FIX2_DKM },
        { kind: 'along', dkm: 0 },
      ]
  }
}

export class FakeGeolocation implements GeolocationPort {
  /** getCurrentPosition 被呼叫次數 */
  calls = 0
  private steps: GeoStep[]
  private idx = 0
  private successes = 0
  private cfg: GeoFixture

  constructor(cfg: GeoFixture = {}) {
    this.cfg = { ...cfg }
    this.steps = cfg.steps?.length ? [...cfg.steps] : defaultSteps(cfg)
  }

  isSupported(): boolean {
    return (this.cfg.mode ?? 'ok') !== 'unsupported'
  }

  /** 換腳本（從頭開始）。 */
  setSteps(steps: GeoStep[]): void {
    this.steps = steps.length ? [...steps] : defaultSteps(this.cfg)
    this.idx = 0
  }

  /** 接在目前腳本之後。 */
  pushSteps(...steps: GeoStep[]): void {
    this.steps.push(...steps)
  }

  /** 之後的取位一律權限被拒（權限中途撤銷）。 */
  revoke(): void {
    this.cfg.revokeAfter = this.successes
  }

  getCurrentPosition(signal?: AbortSignal): Promise<GeoFix> {
    this.calls++
    if (!this.isSupported()) return Promise.reject(new GeoError('UNSUPPORTED'))
    const step = this.nextStep()
    const outcome = (): GeoFix => {
      if (this.cfg.revokeAfter !== undefined && this.successes >= this.cfg.revokeAfter) {
        throw new GeoError('PERMISSION_DENIED')
      }
      const fix = this.resolveStep(step)
      this.successes++
      return fix
    }
    const delay = this.cfg.delayMs ?? 0
    return new Promise((resolve, reject) => {
      const run = () => {
        if (signal?.aborted) {
          reject(new GeoError('POSITION_UNAVAILABLE', 'aborted'))
          return
        }
        try {
          resolve(outcome())
        } catch (e) {
          reject(e)
        }
      }
      if (delay > 0) globalThis.setTimeout(run, delay)
      else queueMicrotask(run)
    })
  }

  private nextStep(): GeoStep {
    const i = Math.min(this.idx, this.steps.length - 1)
    if (this.idx < this.steps.length) this.idx++
    return this.steps[i] as GeoStep
  }

  private resolveStep(step: GeoStep): GeoFix {
    const ts = Date.now()
    if (step.kind === 'error') throw new GeoError(step.code)
    if (step.kind === 'fix') {
      return {
        lat: step.lat,
        lon: step.lon,
        accuracy: step.accuracy ?? GOOD_ACCURACY_M,
        heading: step.heading ?? null,
        speed: step.speed ?? null,
        timestamp: ts,
      }
    }
    const scn = SCENARIO_POINTS[step.scenario ?? this.cfg.scenario ?? 'A']
    if (step.kind === 'offRoad') {
      return { lat: scn.off200[0], lon: scn.off200[1], accuracy: step.accuracy ?? GOOD_ACCURACY_M, heading: null, speed: null, timestamp: ts }
    }
    const r = step.dkm / FIX2_DKM
    const heading = step.heading ? scn.bearing : null
    return {
      lat: scn.fix1[0] + (scn.fix2[0] - scn.fix1[0]) * r,
      lon: scn.fix1[1] + (scn.fix2[1] - scn.fix1[1]) * r,
      accuracy: step.accuracy ?? GOOD_ACCURACY_M,
      heading,
      speed: heading === null ? null : MOVING_SPEED,
      timestamp: ts,
    }
  }
}
