# Data Model：國道即時路況查詢 Web App（001-freeway-road-status）

**對應**：[spec.md](./spec.md) Key Entities、[research.md](./research.md)、[contracts/openapi.yaml](./contracts/openapi.yaml)

本產品無資料庫。資料分三處：**後端記憶體快取**（TDX 原始資料與判讀結果，共用）、**API 回應**（前端取用的形狀）、**瀏覽器**（Pinia 狀態與 `localStorage` 收藏）。
命名：後端 Python 用 snake_case，API JSON 用 camelCase（Pydantic alias），前端 TS 用 camelCase。

---

## 1. 共用列舉

| 名稱 | 值 | 說明 |
|---|---|---|
| `HighwayId` | `"1"`、`"2"`、`"3"`、`"5"` | FR-001；其他國道與支線不收 |
| `Direction` | `"N"`、`"S"`、`"E"`、`"W"` | 顯示：北向／南向／東向／西向；國 2 為 E／W，其餘 N／S |
| `Level` | `"surface"`、`"elevated"`、`null` | 平面／高架；只有國 1 汐止–楊梅段有值（FR-003） |
| `Category` | `"accident"`、`"obstacle"`、`"congestion"`、`"work"`、`"weather"` | 事故、障礙、壅塞、施工封閉管制、天候（FR-004）。內部另有 `travel_time`、`advisory`，**不出 API** |
| 顯示順序 `CATS` | accident, obstacle, congestion, work, weather | FR-010 |
| 播報順序 `PRI` | accident, congestion, obstacle, work, weather | FR-045 |
| 里程遞增方向 `INC_DIR` | 1→S、2→E、3→S、5→S | 移植舊檔；`DEC_DIR` 反之 |

## 2. 後端領域模型（Domain，Python dataclass，移植自 `freeway_cms.py`）

### Board（CMS 看板，CMS 靜態，24 h）
| 欄位 | 型別 | 規則 |
|---|---|---|
| id | str | `CMSID` |
| highway | HighwayId | `road_of()`：RoadID 對照，國 2／3／5 另比對 RoadName 排除聯絡道 |
| elevated | bool | RoadID `00001A/B` 或 CMSID 以 `-高架` 結尾 |
| direction | Direction \| None | `RoadDirection` |
| km | float | `parse_mile(LocationMile)`；解析不出則丟棄該看板 |
| mainline | bool | CMSID 符合 `CMS-N\d+H?-[NSEW]-[\d.]+-M(?!\()` |
| lat, lon | float | 缺值為 0.0（不作折線錨點） |

### Interchange（交流道，Section，24 h）— `load_places`
`{highway: {name: km}}`；只取平面（非高架）Section 的起迄端點；同名取第一個。名稱含「轉接道」「高架」者不作最近交流道（`near_places`）。

### Polyline（折線，VD 靜態＋主線 CMS，24 h）— `load_polylines`
| 欄位 | 型別 | 規則 |
|---|---|---|
| highway | HighwayId | |
| elevated | bool | |
| direction | Direction | VDID 第 3 段或主線看板方向 |
| points | list[(km, lat, lon)] | 依 km 排序、去重；台灣範圍外剔除；與前後錨點直線距離都 > 里程差×1500＋300 m 的錨點剔除；少於 2 點的折線不輸出 |

### BoardMessage（看板訊息，CMS 即時，60 s）
| 欄位 | 型別 | 規則 |
|---|---|---|
| board | Board | 以 CMSID 對到靜態看板；`Status ∉ {None,"0"}` 或 `MessageStatus="0"` 的看板略過 |
| text | str | `norm_text()`：NFKC、去「(圖)」、合併空白 |
| category | Category＋travel_time／advisory | `classify()`（D-5 b、f：事故／障礙拆分、旅行時間句型擴充） |
| where | Where \| None | 五類皆判讀（D-5 c） |
| event_key | str \| None | 成為事件時對應的 Event.id |

### Where（判讀位置）— `interpret()`
`highway`（None＝別條路或判不出）、`road_label`、`level`、`direction`、`km_from`、`km_to`、`place`、`place_only: bool`（新增：只命中單一出入口；D-5 d）、`other_highway: bool`（新增：內容講別條國道；D-5 e）。

### Event（事件）— `build_events()`
| 欄位 | 型別 | 規則 |
|---|---|---|
| id | str | `sha1(category|highway|direction|level|anchor)` 前 12 碼；anchor＝行進方向下游端的交流道區間「前交流道~後交流道」（邊界以 ^／$；北／西向取里程小端、南／東向與雙向取大端；單點恰在交流道上取下游側），該國道無交流道表時為「lo|hi」（取到 0.1 km）。範圍往上游伸縮不換 id（D-17）。供前端判斷「新出現」（FR-017、FR-048） |
| category | Category | |
| highway | HighwayId | |
| direction | Direction \| None | None＝雙向或判不出方向；前端兩個方向都列入 |
| level | Level | |
| kmFrom, kmTo | float | 保留行進順序（北向時 kmFrom > kmTo）；單點事件兩者相等 |
| nearFrom, nearTo | str \| None | `near_places()` 對 kmFrom、kmTo 各取最近交流道；相同時 nearTo＝None |
| summary | str | `summarize()`（D-5 i） |
| sources | list[Source] | 每則原文＋看板；`len(sources)` 即「n 面看板」（FR-005、FR-040） |

**成為事件的條件**：category ∈ 五類 ∧ where.highway＝看板所在國道 ∧ km_from 非 None ∧ ¬place_only ∧ ¬other_highway。
**合併**（D-17）：同 (category, highway, level, direction, km_from, km_to) 併為一筆；同 (category, highway, level, direction) 者，涵蓋的交流道區間有交集、或里程範圍重疊（`lo ≤ 前一筆 hi`，同舊檔）即再併（遞移），單點事件也參與；里程取聯集，摘要取範圍最長的那則。交流道區間＝相鄰兩個 `menu_stops`（起迄選單交流道）之間，國道端點外各為一個邊界區間；範圍只算與 (lo, hi) 有正長度重疊的區間，單點恰在交流道上時同屬兩側。

### Source
`boardId`、`boardDirection`（Direction \| None，看板無方向時 None）、`boardLevel`、`boardKm`、`text`。
不含 `boardHighway`：成為事件的條件要求 where.highway＝看板所在國道，故來源看板國道恆等於 `Event.highway`，不重複輸出（與 contracts/openapi.yaml `Source` 一致）。

### OtherMessage（其他看板訊息／已通過候選）
`boardId`、`highway`、`direction`（Direction \| None，同 Board.direction；None 時前端兩個方向都列入）、`level`、`km`、`text`、`category`、`eventId`（屬於某事件來源時為該 id，否則 null）。API 以國道切片，`highway` 不出現在 openapi `BoardMessage`（由 `StatusResponse.highway` 表示）。
**出 API 的條件**：category ∈ 五類 ∧ ¬other_highway（旅行時間、宣導不出；D-6）。

### LiveSnapshot（快取單位）
`dataTime: datetime(Asia/Taipei)`（R-2 第 4 點）、`fetchedAt`、`staleFromCache: bool`、`events: list[Event]`、`messages: list[OtherMessage]`。以國道切片回應 API。

### 快取項目 CachedDataset[T]
| 欄位 | 說明 |
|---|---|
| value: T \| None | 最後一次成功解析的值 |
| fetched_at | 依 `Clock` |
| ttl | Live 60 s；CMS 靜態、Section、VD 86400 s；token 依 `expires_in`−300 s |
| lock | `asyncio.Lock`（single-flight） |
| failed_at | 最近一次 TDX 失敗時間（依 `Clock`）；距今 < `TDX_RETRY_BACKOFF_SEC`（預設 20 s）時不重試、直接回舊快取（research R-4 失敗退避） |
| last_error | 最近一次失敗摘要（不含機密），供 log 與 `/api/v1/health` 的 `upstream` 欄位 |

## 3. 前端狀態（Pinia）

### 3.1 RouteQuery（路段查詢條件；收藏的內容）
```ts
type RouteQuery =
  | { mode: 'ic'; highway: HighwayId; from: string; to: string; both: boolean }        // 交流道
  | { mode: 'km'; highway: HighwayId; direction: Direction; a: number; b: number };    // 里程（一位小數）
```
- `ic`：方向由 from/to 里程先後推得（FR-020）；from≠to（FR-022）。
- `km`：`a≠b`、皆在 [0, maxKm] 內（FR-026、FR-027、FR-029）；範圍 = [min(a,b), max(a,b)]。
- **同一筆判定**（FR-052）：`ic` 且 `both`：{from,to} 無序相等；`ic` 非雙向：有序相等；`km`：highway、direction 相等且 {a,b} 無序相等。
- **預設名稱**（FR-050）：`國 1 北向 頭份→新竹`、雙向 `國 1 雙向 頭份↔新竹`、里程 `國 5 南向 15–30K`。

### 3.2 HomeForm（首頁表單，queryStore）
`tab: 'route'|'ahead'`、`mode: 'ic'|'km'`、ic 欄位、km 欄位（含 `touchedA/B` 決定離開欄位後才顯示紅框，FR-027）、`lastQuery: RouteQuery|null`（「← 修改查詢」還原，FR-024）。
轉換：換國道 → 清空起迄（ic 保留 both；km 清空方向與里程，FR-023、FR-025）；「改用路段查詢」→ mode=ic、起迄空、both=false、highway＝已判定國道或空（FR-035）。

### 3.3 ResultState（結果資料狀態機，resultStore；路段與前方共用）
```ts
type ResultState =
  | { kind: 'loading' }
  | { kind: 'error' }                                              // 從未取得資料
  | { kind: 'ready'; data: Snapshot; updating: boolean;
      failedSince: Date | null }                                   // failedSince≠null → 「更新失敗」
```
| 事件 | 從 | 到 | 規則 |
|---|---|---|---|
| 查詢／重試 | 任一 | loading | 重試只在 error 可按（FR-014） |
| 取得成功 | loading | ready(updating=false, failedSince=null) | 回傳「重啟計時」效果，由 `useUpdateCycle` 啟動 60 s 計時 |
| 取得失敗（含 429、503、網路） | loading | error | FR-055；error 不自動更新 |
| 自動／手動更新觸發 | ready(updating=false) | ready(updating=true) | loading、error、updating=true 時**忽略**，不計一次嘗試（FR-013） |
| 更新成功 | ready(updating) | ready(新 data, failedSince=null) | diff 出新事件 id（FR-017）；計時重起算（FR-012） |
| 更新失敗 | ready(updating) | ready(舊 data, failedSince ??= now) | 資料時間不動（FR-015）；計時重起算 |

衍生值（純函式、依 Clock）：`ageMin = floor((now − dataTime)/60s)`；`failBanner = failedSince ? ageMin : null`；`stale = now − dataTime > 10 min`（FR-011，與 failBanner 可並存）。

**計時擁有者**：狀態機與 `resultStore` 只做狀態轉換、回傳效果，**不持有任何計時器**；60 s 自動更新、手動重新整理、更新完成後重新起算、離開結果頁清除計時，全部由 `frontend/src/composables/useUpdateCycle.ts` 負責（S3／S4 共用；S4 以 `beforeFetch` 先重新定位，自動與手動皆同，research R-8 #2；回報觸發來源 auto／manual 供 FR-048）。

### 3.4 LocateState（定位狀態機，locateStore）
```ts
type LocateState =
  | { kind: 'idle' }                                                  // 未定位
  | { kind: 'geometryError' }                                         // 國道折線資料載入失敗（FR-062）
  | { kind: 'acquiring'; step: 'position' | 'direction' }             // 正在取得位置…／正在判定行進方向…
  | { kind: 'denied' } | { kind: 'unsupported' } | { kind: 'unavailable' }   // 定位被拒／不支援／逾時或取不到（FR-037）
  | { kind: 'offRoad' }                                               // 距主線 > 150 m
  | { kind: 'pickDirection'; highway: HighwayId; km: number }          // 無法判定方向
  | { kind: 'located'; pos: Position; lastFixAt: Date;
      locFailedSince: Date | null; offRoadStreak: 0 | 1 };            // 前方結果頁
type Position = { highway: HighwayId; direction: Direction; km: number;
                  nearName: string; overlap: boolean };               // overlap → 重疊註記（FR-060）
```
| 事件 | 從 | 到 |
|---|---|---|
| 開始定位／重新定位 | idle、denied、unavailable、offRoad | 不支援→unsupported（直接）；折線未載入時先載入 `/api/v1/geometry`：失敗（含 429）→ geometryError；已載入或載入成功 → acquiring(position) |
| 重試（國道資料） | geometryError | 重新載入折線：成功 → 直接 acquiring(position)，接續定位流程（不需再按「開始定位」）；失敗 → 維持 geometryError（FR-062） |
| 第一次取位：有方位角且判得出 | acquiring | located |
| 第一次取位：無方位角 | acquiring(position) | acquiring(direction)，6 s 後第二次取位 |
| 第二次：位移 ≥ 0.1 km | acquiring(direction) | located |
| 第二次：位移不足 | acquiring(direction) | 自動再取一次；仍不足 → pickDirection（FR-034） |
| 拒絕／逾時、取不到或 accuracy > 150 m／距主線 > 150 m | acquiring | denied／unavailable／offRoad（皆先顯示 acquiring，FR-034、FR-037） |
| 點方向 | pickDirection | located |
| 離開「前方路況」分頁、點「前方路況」分頁、按「← 結束前方路況」 | 任一 | idle（取消進行中取位、停止自動更新、重新定位與播報；FR-036、FR-059） |
| **結果頁更新週期的重新定位**（自動與手動皆是，R-8 #2） | located | 見下 |

結果頁重新定位（FR-038、FR-057、R-8 #1）：
- 有效定位（accuracy ≤ 150 m）且距主線 ≤ 150 m、同國道 → 更新 km，**沿用方向**，`offRoadStreak=0`、`locFailedSince=null`。
- 有效定位落在另一條國道 → 重判方向（方位角，否則與上一個有效定位的位移）；判不出 → pickDirection，並停止自動更新、重新定位與播報（R-8 #3）。
- 有效定位且距主線 > 150 m → `offRoadStreak` 0→1：留在結果頁、`locFailedSince ??= lastFixAt`；已是 1 → offRoad（離開結果頁）。
- 無效定位（逾時、取不到、accuracy > 150 m）→ 留在結果頁、`locFailedSince ??= lastFixAt`；**不改** `offRoadStreak`。
- 權限被撤銷（PERMISSION_DENIED）→ denied（離開結果頁）。
- 「定位失敗，顯示 n 分鐘前的位置」n＝`floor((now − lastFixAt)/60s)`，不足 1 分鐘為 0（FR-058）。

### 3.5 Prefs（prefsStore，記憶體，跨查詢保留）
`selectedCats: Set<Category>`（預設五類全選，FR-043；跨更新與重新查詢保留）、`aheadKm: 1|3|5|10`（預設 1）、`autoSpeak: boolean`（預設關；路段與前方共用、離開結果頁不重置，FR-048）。
**不持久化**到 localStorage（spec 未要求跨工作階段保留）。

### 3.6 Favorite（favoritesStore，localStorage）
```ts
type Favorite = { id: string; name: string /* 1–20 字 */; query: RouteQuery; createdAt: string };
// localStorage key: "freeway.favorites.v1"，值：{ version: 1, items: Favorite[] }
```
- 上限 10 筆；滿 10 筆收藏按鈕不可按（FR-050）。
- 讀取（FR-053、G-4）：storage 不可用或整體 JSON 解析失敗 → 0 筆；`items` 中個別無法通過 schema 驗證者丟棄，保留其餘（最多前 10 筆）。
- 寫入失敗（QuotaExceeded、SecurityError）→ 不新增、對話框內提示失敗（FR-053）。
- 改名：同 1–20 字規則；刪除需確認（FR-051）。

### 3.7 Snapshot（前端由 API 回應組成）
`dataTime`、`events: Event[]`、`messages: OtherMessage[]`；雙向查詢時一份 snapshot 供兩區。

### 3.8 衍生檢視模型（domain 純函式輸出）
| 函式 | 輸入 | 輸出 | 規則來源 |
|---|---|---|---|
| `routeView` | Snapshot, RouteQuery, selectedCats, Interchanges | 每區（單向 1 區、雙向 2 區）：刻度、色段、事件卡（排序）、其他看板訊息、空狀態種類、件數 | FR-039～FR-044、FR-010、FR-018 |
| `aheadView` | Snapshot, Position, aheadKm, selectedCats | 主區事件（距離、`inside`）、更前方最近一件（篩選後）、其他看板訊息（前方 0–N km）、已通過（−3–0 km）、件數（主範圍） | FR-031、FR-032、FR-043 |
| `composeSummary` | view, mode, 篩選, ageMin, stale | 摘要句（＝播報文字） | FR-045～FR-047 |
| `newEventsForAutoSpeak`（`domain/autoSpeak.ts`） | 前後 Snapshot、view | 主範圍＋篩選中類別的新事件 | FR-048 |
| `ahead distance` | 事件 kmFrom/kmTo、目前 km、sign | 0＝位於此段內（含端點）、負＝已通過 | 移植 `cmd_ahead.ahead_dist` |

## 4. 驗證規則摘要（對應 FR）

| 規則 | 位置 | FR |
|---|---|---|
| highway ∈ {1,2,3,5} | API query（Pydantic）、前端表單 | FR-001 |
| 里程輸入只接受數字與小數點、即時截一位小數 | 前端 `sanitizeKm` | FR-026 |
| 里程 ∈ [0, maxKm]（maxKm 由主資料） | 前端 | FR-027 |
| 收藏名稱 1–20 字（trim 後） | 前端 | FR-050 |
| 收藏 ≤ 10 筆 | 前端 | FR-050 |
| 座標不出瀏覽器 | API 不提供任何接收座標的端點 | FR-007、R-5 |
