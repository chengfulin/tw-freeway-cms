# Data Model：需求來源升版 v7（003-vertical-mileage-v7）

沿用 `specs/001-freeway-road-status/data-model.md`（後端領域模型、API 形狀、前端狀態機）與 002 R-07（事件 `segments`）。本檔只列 003 **新增或變更**的部分。

## 1. 範圍

| 層 | 變更 |
|---|---|
| 後端領域模型、`/api/v1` 契約 | **無**（research R-2）。契約沿用 `specs/002-requirement-refinement/contracts/openapi.yaml` |
| Fixture | `fixtures/prototype-v7/`：新增 E18、情境 J、K（research R-9） |
| 前端 domain | 新增 `domain/vertical.ts`（縱向示意檢視模型）；`domain/favorites.ts` 加版本遷移；`domain/route.ts`、`domain/ahead.ts` 移除橫向示意型別，改輸出供 `verticalLayout` 使用的輸入 |
| 前端狀態 | 新增「結果頁展開狀態」`ResultUiState`；`queryStore.resetForRouteQuery` 規則修正 |

## 2. 縱軸方向與座標（FR-014）

```ts
/** 畫面由上到下的順序值；小者在上 */
type T = number
function tOf(hw: HighwayId, km: number): T { return hw === '2' ? -km : km }
type Side = 'L' | 'R'
/** 南向／國 2 西向在左，北向／國 2 東向在右（FR-014、FR-019） */
function sideOf(d: Direction): Side { return d === 'S' || d === 'W' ? 'L' : 'R' }
/** 方向小標箭頭：北／東 ↑，南／西 ↓ */
function arrowOf(d: Direction): '↑' | '↓' { return d === 'N' || d === 'E' ? '↑' : '↓' }
```

- 國 1／3／5：0K 在上（北端），里程往下遞增；國 2：0K 在下（西端），里程往上遞增。
- **上緣** `ta`＝事件實際畫出部分的最小 `t`；**下緣** `tb`＝最大 `t`（國 1／3／5 為較小／較大里程，國 2 相反）。
- 里程比較一律以 0.1K 整數化（`Math.round(km*10)`）避免浮點誤差，比照 Prototype `tt()`。

## 3. 縱向示意檢視模型 `VerticalView`（`domain/vertical.ts`）

### 3.1 輸入

```ts
interface VerticalInput {
  hw: Highway                              // 主資料（interchanges、elevatedRanges）
  axis:
    | { kind: 'ic'; lo: number; hi: number }                       // 交流道起迄（含端點交流道）
    | { kind: 'km'; lo: number; hi: number }                       // 里程查詢端點
    | { kind: 'ahead'; meKm: number; endKm: number; aheadKm: AheadKm; dir: Direction }
  lanes: Direction[]                        // 單向 1 個、雙向 2 個（決定 mode：'l'｜'r'｜'d'）
  items: { event: ZoneEvent; dir: Direction; parts: Part[] }[]     // 篩選後顯示的事件（FR-017「依篩選後事件」）
  foldOpen: ReadonlySet<string>             // 使用者已展開的交流道名稱
  fresh: ReadonlySet<string>                // 新事件 id（淡黃底）
  narrowDual: boolean                       // < 960px 且雙向 → 子車道不標「平／高」（FR-018）
}
/** 事件實際畫出的一段（002 R-07 各段，經查詢範圍截斷；前方模式已通過的段不畫） */
interface Part { kmFrom: number; kmTo: number; nearFrom: string | null; nearTo: string | null }
```

- `parts` 由 0.2.0 `stripSegments()` 的各段取捨產生（整段在範圍外、前方模式已通過者不列），**再截斷**到軸範圍 `[lo, hi]`（前方為 `[min(meKm,endKm), max(...)]`）。

### 3.2 節點（`VNode`）

```ts
type VNode =
  | { kind: 'ic'; name: string; km: number; sub: `${string}K`; fixed: boolean; t: T }
  | { kind: 'end'; name: string; km: number; sub: string; t: T }   // 里程端點「15K」「（近坪林）」；前方「前方 1 公里」「約 32.2K」
  | { kind: 'me'; name: '目前位置'; km: number; sub: string; t: T } // 「約 31.2K」
```

| axis | 節點 |
|---|---|
| `ic` | `lo ≤ km ≤ hi` 的交流道；`km = lo` 或 `km = hi` 者 `fixed=true`（查詢起迄端點） |
| `km` | `lo < km < hi` 的交流道（`fixed=false`）＋兩個 `end`：`name=`「{lo}K」／「{hi}K」、`sub=`「（近{nearestInterchange}）」（FR-023、FR-007） |
| `ahead` | `min < km < max` 的交流道＋`me`（目前位置）＋`end`（前方 N 公里）（G-5） |

節點依 `t` 升冪排序。`end`、`me` 一律顯示、不參與摺疊（不是 `ic`）；`ic` 的 `fixed` 也不參與摺疊。

### 3.3 事件項目（`VItem`）與卡片欄排序（FR-001、FR-019、G-1）

```ts
interface VItem {
  event: ZoneEvent; side: Side; level: Level
  ta: T; tb: T                     // 全部 parts 的最小／最大 t
  pieces: { ta: T; tb: T }[]       // 各段
  row: number                      // 卡片所在區間列索引 j
  slot: number; slots: number      // 同側同層互相重疊者並排
  fresh: boolean
}
```

- **插卡區間** `row`：第一個滿足 `node[j].t ≤ ta < node[j+1].t` 的 `j`；找不到（`ta` 等於最後節點）時 `j = n−2`。
- **多段卡（G-1）**：`ta`＝實際畫出的最上方一段的上緣（被截斷者以截斷後計；整段在範圍外或已通過者已不在 `pieces`）。一張卡只出現一次。
- **卡片欄排序**（左右兩欄各自，不互比）：`ta` 升冪 → 類別優先序（事故 > 障礙 > 壅塞 > 施工封閉管制 > 天候）→ 平面先於高架（`level`：surface/null 先、elevated 後）→ `event.id`（穩定性）。
- **方向標籤**：雙向時每張卡顯示所屬方向（`dirtag`，「南向」「北向」）。
- **並排 slot**：依側＋層分組；依排序走訪，`ta > 群組目前最大 tb` 則關閉群組；slot 取第一個 `ta > ends[s]` 的 s；群組內 `slots`＝最大 slot＋1。

### 3.4 事件相鄰節點與摺疊（FR-017、G-1、G-5）

```ts
adjacent[i] = ∃ item, ∃ piece ∈ item.pieces:
  i ∈ [ iu(piece), il(piece) ]
  where iu = max{ i | node[i].t ≤ piece.ta }（無則 0）,
        il = min{ i | node[i].t ≥ piece.tb }（無則 n−1）
candidate[i] = node[i].kind === 'ic' && !node[i].fixed && !adjacent[i] && !foldOpen.has(node[i].name)
```

- **逐段**計算（G-1）：段與段之間沒有回報的路段不算事件範圍；段間節點只要不與任何段相鄰即可被摺。
- 連續 `candidate` 的節點數 ≥ 3 → 一個摺疊列，取代這些節點列與其間的區間列：

```ts
interface FoldRow { kind: 'fold'; count: number; loKm: number; hiKm: number; names: string[]; anchor: `f-${string}` }
// 文案：「⋯ {count} 個交流道（{loKm}–{hiKm}K）」，loKm／hiKm 為被摺節點里程的最小／最大
```

- 點摺疊列 → `foldOpen` 加入該列全部 `names`（就地展開，無再摺回，FR-017）。
- 有無事件以 `items`（**篩選後**）判斷：取消某類別可能產生新的摺疊列（S3-14）。

### 3.5 列（`VRow`）

```ts
type VRow =
  | { kind: 'node'; node: VNode; anchor: `n-${string}`; car: Side | null }        // car：前方模式 me 節點所在側
  | FoldRow
  | { kind: 'interval'; t0: T; t1: T; dashed: boolean;                            // dashed：鄰接摺疊列
      overlapLabel: string | null;                                                // 國 1：elevatedRanges 為陣列，**每段**各在其第一個相交的非虛線區間出一個標籤（多段各自標示，D-5）
      lanes: Record<Side, LanePaint | null>;                                      // null＝該側無車道（單向另一側留空，FR-015）
      cards: Record<Side, VItem[]> }
interface LanePaint {
  split: { from: number; to: number }[]   // 平面／高架子車道在本列的比例範圍（0–1），依 hw.elevatedRanges 逐段取交集；無則空陣列（plan 閘門補強：支援多段）
  pieces: { item: VItem; top: number; height: number; dot: boolean; label: '平' | '高' | null }[]
}
interface VerticalView {
  mode: 'l' | 'r' | 'd'
  dirCells: { side: Side; label: string /* 「南向 ↓」 */; sub: string | null }[]   // 依 L、R 順序
  noneSelected: boolean       // 五類全取消 → 一組「未選擇任何類別」＋「全選」（FR-031）
  rows: VRow[]
}
```

- **片段定位**（區間列內，0–1）：`top = (max(piece.ta,t0) − t0)/(t1 − t0)`，`height = (min(piece.tb,t1) − max(piece.ta,t0))/(t1 − t0)`；`height ≤ 0` 不畫。單點事件（`ta = tb`）在其 `row` 畫成色點（`dot`）。節點列：`piece.ta < node.t < piece.tb` 時畫滿高。最小高 `--ds-h-seg-min`（呈現）。
- **層別字**：`level` 為 surface／elevated 時 `label`＝「平」／「高」；`narrowDual` 為真時一律 `null`（FR-018）；「平面／高架重疊（{from}–{to}K）」標籤照常（範圍取 `hw.elevatedRanges`，research R-2）。
- **方向小標列文字**（FR-024、FR-031）：

| 模式 | 條件 | `sub` |
|---|---|---|
| 路段（每個方向各自） | `noneSelected` | null |
| | 該方向主範圍無事件 | 此範圍目前沒有狀況 |
| | 有事件但全屬未選類別 | 篩選的類別目前沒有狀況 |
| | 其他 | null |
| 前方 | `noneSelected` | 前方 N 公里內 |
| | 主區無事件 | 前方 N 公里內沒有狀況 |
| | 有事件但全屬未選類別 | 前方 N 公里內，篩選的類別目前沒有狀況 |
| | 其他 | 前方 N 公里內 |

### 3.6 性質（單元＋fast-check）

1. 每個 `items` 中的事件恰出現在一個 `cards[side]`，且 `side = sideOf(dir)`。
2. 同一 `cards` 陣列中 `(ta, 類別序, 層別)` 非遞減；跨區間列亦然（列序即 `t` 序）。
3. 摺疊列包含的節點皆非 `fixed`、非 `end／me`、非相鄰、未展開，且每列 `count ≥ 3`；任意兩個未摺 `ic` 候選連續段長度 < 3。
4. `foldOpen` ⊇ 舊 `foldOpen` 時（只增不減），摺疊列數不增。
5. 國 2：`rows` 中節點里程由上到下遞減；國 1／3／5 遞增。
6. 多段卡 `ta` 等於最上方畫出段的上緣；截斷後 `ta` 不小於軸上端 `t`。
7. AC-U3：同側兩件 `ta` 與類別相同 → 平面在前。

## 4. 結果頁展開狀態 `ResultUiState`（FR-017、FR-025、FR-026、G-4）

```ts
interface ResultUiState {
  expandedCards: Set<string>     // 展開的事件卡 id（示意旁與更前方共用）
  foldOpen: Set<string>          // 已展開的交流道名稱
  boardsOpen: boolean            // 其他看板訊息
  highlighted: string | null     // 點色段後高亮的卡（短暫）
}
```

| 觸發 | expandedCards | foldOpen | boardsOpen |
|---|---|---|---|
| 自動更新、手動重新整理（成功或失敗） | 保留（`retainIds` 去掉已消失事件） | 保留 | 保留（0 則時區塊隱藏但值不變，再出現時沿用，FR-025） |
| 類別篩選、前方距離切換 | 保留 | 保留 | 保留 |
| **重新查詢**：按查詢、點常用路段、按重試 | 清空 | 清空 | false |
| 離開結果頁（含修改查詢、結束前方路況、切分頁） | 清空 | 清空 | false |

- 擁有者：`composables/useResultUi.ts`（原 `useEventCards.ts` 擴充而來，PR #4 review 後改名）匯出 `useResultUi()`（沿用 0.2.0 `retainIds`、`reset()` 呼叫點：`RouteResultView.vue:113`、`AheadResultView.vue` 對應處）。
- **主資料取不到（FR-039、G-4）**：結果頁需 `masterData.highway(hw)`；`resultState.kind === 'loading'` 時若主資料失敗 → 轉 `error`；`error` 下「重試」先 `masterData.reload()` 再取 status。`ready` 後主資料重載失敗 → 沿用上次的 `Highway` 與示意，依更新失敗標示（`failedSince ??= now`）。

## 5. 收藏 schema 版本與遷移（FR-038）

- key：`freeway.favorites.v1`（不改名，避免 0.2.0 使用者資料遺失）。
- **現行版本 `FAVORITES_VERSION = 1`**（v7 不改資料結構；名稱去空白在寫入時已做）。

| 讀到的值 | 判定 | 處置 |
|---|---|---|
| `null`、storage 不可用、`JSON.parse` 失敗 | 整體無法解析 | 0 筆（下次收藏覆寫） |
| 陣列 `Favorite[]` | **第 0 版**（無版本） | `migrate[0→1]` |
| 物件、無 `version` 欄位、有 `items` 陣列 | **第 0 版** | `migrate[0→1]` |
| 物件、`version` 為整數且 `0 ≤ version < 1` | 該版 | 依序遷移到 1 |
| 物件、`version === 1`、`items` 為陣列 | 現行 | 直接解析 |
| `version` 非整數、負數，或物件無 `items` 陣列 | 整體無法解析 | 0 筆 |
| `version > 1`（高於現行） | **視同整體無法解析** | 0 筆 |

- `migrate[0→1](items)`：每筆過 `parseFavorite`（0.2.0 現行單筆 schema）；`name` 去前後空白，去空白後為空或 > 20 字者視為該筆無法解析；缺 `id` 時補 `fav-<序號>`；缺 `createdAt` 補遷移當下時間。
- 部分毀損：單筆無法解析或 `id` 重複者丟棄，保留其餘前 10 筆（沿用 001 FR-053、D-9）。
- 遷移後**立即回寫** `{version: 1, items}`（寫入失敗不致錯，下次讀取再遷移）；「整體無法解析」不回寫（保持 0.2.0 行為：下次收藏時覆寫）。
- 純函式：`parseFavoritesVersioned(raw: string | null): { items: Favorite[]; migrated: boolean }`；`MIGRATIONS: Record<number, (items: unknown[]) => unknown[]>`。

## 6. 首頁表單規則修正（FR-004）

| 事件 | ic 子模式 | km 子模式 |
|---|---|---|
| 里程子模式換國道（`setKmHighway`） | 不變 | 清空方向、起迄、`touchedA/B=false` |
| 交流道子模式換國道 | 清空起迄、保留雙向 | 不變 |
| 切換子模式（`setMode`） | 不變 | 不變 |
| 使用者刪除欄位內容（`setKmA/B`） | — | 只改值，`touched` 不變 |
| 「改用路段查詢」（`resetForRouteQuery`） | `mode='ic'`、國道＝判定國道或空、起迄空、`both=false` | **不變**（0.2.0 會 `resetKm()`，移除） |
| 「← 修改查詢」還原（`restoreQuery`） | 還原 ic 條件（若 lastQuery 為 ic） | lastQuery 為 km 時還原值並 `touched=false`；為 ic 時 km **不變** |

## 7. 驗證規則摘要（新增／變更）

| 規則 | 位置 | FR |
|---|---|---|
| 卡片欄排序鍵 `(ta, 類別序, 層別, id)` | `domain/vertical.ts` | FR-001、FR-019 |
| 摺疊 ≥ 3、端點與相鄰不摺、逐段相鄰 | `domain/vertical.ts` | FR-017、G-1、G-5 |
| 軸端點最近交流道等距取小 | `domain/km.ts nearestInterchange` | FR-007、FR-023 |
| 收藏版本判定與遷移 | `domain/favorites.ts` | FR-038 |
| 捲動補償 `|Δ| > 1` 才捲、驗收 `|Δ| ≤ 24` | `composables/useScrollAnchor.ts` | FR-022 |

## 實作回寫（2026-12-14，Foundational 第 1 批）

- `VerticalInput` 增 `emptyByDir: Partial<Record<Direction, ZoneEmpty>>`：方向小標列需區分「主範圍沒有事件」與「全屬未選類別」（§3.5）；`RouteView`、`AheadView` 直接輸出。
- `NodeRow` 增 `lanes`（跨越節點的色段畫滿列高）；`VItem` 增 `dir`（方向標籤）；匯出 `verticalNodes()`、`foldText()`、`FOLD_MIN`。
- `axis.aheadKm` 型別為 `number`。`RouteZone` 保留 `startKm`／`endKm`（行進方向起訖，既有測試斷言）；`AheadView` 的 `startKm`／`endKm` 由 `axis.meKm`／`axis.endKm`（取 0.1K）取代。
- 重疊標籤固定一位小數（例「平面／高架重疊（11.7–69.3K）」）；鄰接摺疊列的虛線區間不畫子車道；兩段重疊落在同一區間時標籤以「、」串接（同 Prototype）。
- §3.6 性質 4 措辭修正：「展開」指使用者點開摺疊列時把該列**全部**名稱加入 `foldOpen`（實際操作路徑）；任意加入單一中間名稱可能把一個摺疊列拆成兩個，不在性質範圍內（同 Prototype 演算法）。

### US3 實作決策（2026-12-14，Fable 判斷與主對話建議一致）

- **主資料重載時機（FR-039、G-4、US3 #21）**：僅在使用者按「重新整理」（手動）時一併強制重抓交流道主資料；自動更新不重抓（後端 24h 快取）。重抓失敗時**不**改 `highwaysStatus`、**不**清 `highways`（首頁不受影響），整次手動更新視同失敗：事件與示意沿用上次，顯示「更新失敗，顯示 n 分鐘前的資料」，不得出現「新事件＋失敗橫幅」的混合狀態。
- **雙向同 id 卡片（FR-021）**：不改 `select` emit 契約、不分側。同 id 兩張卡皆展開並 flash、同 id 色段皆 `hl`（同 Prototype `focusCard` 對同 id 色段全亮）；捲動只在「第一張未完整在視窗內（`top<0` 或 `bottom>innerHeight`）的卡片」存在時對它 `scrollIntoView`，全部已入鏡則不捲。`useResultUi` 的 `zone` 參數維持不傳。
- **主資料與 status 的發送順序（T050 實作）**：「重試」與「手動重新整理」時主資料 `reload()` 與 status 請求**同時發出**（主資料先發），兩者都成功才套用 status；主資料失敗即整次視同失敗、不套用 status。效果等同 §4「先重載主資料再取 status」，差別僅在 status 請求仍會送出（保留 `updateCycle.spec.ts`「更新中／載入中忽略觸發」既有案例的前提）。
- **AC-U4「距離相同」的判定（PR #4 review 後確認）**：`nearestBeyond` 以 0.1 公里整數化後相等視為同距，再依類別優先序取件；與畫面顯示的距離精度一致。改為原始值相等才比類別序需另開 CR。

### Cloud Run 實測修正（2026-12-14，FR-018、FR-021）

- **`VItem.laneLevel`（版面層別）**：決定色段落在子車道左半或右半，以及 slot 分組；初值等於 `level`。`level` 為 null 的項目與**同側** `elevated` 項目在里程上重疊（含端點相接，與 `assignSlots` 慣例一致；單點色點落在高架端點時才不會與色段端部重疊）時，`laneLevel` 設為 `'surface'`（畫在左半），與已左移者相連重疊的 null 一併左移（`assignLaneLevels`）。層別字（「平」「高」）、aria 文字、無層別時的圖示、卡片排序（FR-001）與雙向 <960px 不標字（FR-018）仍依原 `level`，所以 null 項目不標「平」。
- **來由**：live 資料國 1 北向 11→8K 同時有未分層（平面看板、原文無層別）與高架（高架看板「11至8壅塞」）兩件壅塞，該段在 API `elevatedRanges`（12.08–70.5K）之外、車道不拆子道；改前未分層者畫成全寬、被右半的高架色段蓋住，中心點點不到。fixture 無此組合，版面與 Prototype 比對截圖不變。
