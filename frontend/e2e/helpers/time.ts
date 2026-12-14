/**
 * fixture 日期的台北時間字串（Polish，自 us3.spec.ts 抽出共用）：FakeClock 起點 2026-12-12 08:45、fixture 資料時間 08:43
 * 都在同一天（src/services/fakes/fakeClock.ts FIXTURE_CLOCK_START）。
 */
export const at = (hhmmss: string): string => `2026-12-12T${hhmmss}+08:00`
