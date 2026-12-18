# Data Model: 路段路況查詢 API（008）

**Feature**: `008-conditions-api` | **Date**: 2026-12-18 | **Plan**: [plan.md](./plan.md)

JSON 形狀以 [contracts/openapi.yaml](./contracts/openapi.yaml) 為準，本檔不重複欄位定義，只記：參數如何轉成查詢條件、檢查順序與錯誤內容、domain 型別、以及型別與契約欄位的對應。web 群組（`/api/v1`）的資料模型不變（001、002、003 data-model）。

## 1. 原始參數（transport → domain）

transport 完成 FR-007 檢查後，把字串原樣（已去頭尾空白）交給 domain。

| 型別 | 欄位（皆為 `str \| None`） | 允許的參數名稱 |
|---|---|---|
| `ConditionsArgs` | `highway`、`from_`、`to`、`at`、`radius_km`、`direction` | `highway`、`from`、`to`、`at`、`radiusKm`、`direction` |
| `PlacesArgs` | `highway`、`name`、`km` | `highway`、`name`、`km` |

## 2. 值的規則

| 規則 | 定義 | 來源 |
|---|---|---|
| 里程寫法 | 去頭尾空白後完全符合其一：`<數字>`、`<數字>K`（`K` 大小寫皆可，前面可有空白），數字為非負、可帶小數；或 `<整數>K+<整數公尺>`（`33K+500` → 33.5）。以數字或 `+`、`-` 開頭但不符合者為格式錯誤；其餘視為名稱 | FR-003 |
| 名稱正規化（conditions） | 「臺」→「台」；比對順序：完全相同 → 去掉結尾「交流道」「端」（保留「系統」）後完全相同 → 包含且唯一 | FR-004、research R-17 |
| 名稱正規化（places） | 「臺」→「台」、去掉結尾「交流道」；列出所有包含者，去尾後為空時沒有符合 | FR-019 |
| `radiusKm` | 有限正數；預設 3 | FR-002 |
| `direction` | `N`、`S`、`E`、`W`、`both`；國 2 只能 `E`、`W`，其餘只能 `N`、`S` | FR-006 |
| 國道範圍 | 該國道全部地點里程的最小、最大值（`highway_range`；四條國道皆從 0K 起） | research R-15 |
| 單值上限 | 去頭尾空白後 1～20 字 | FR-007 |

## 3. 檢查順序與錯誤內容

一次只回一個錯誤；同一步驟的同類參數合併在 `fields`。所有錯誤皆為 400，格式 `{code, message, details}`。

### 3.1 `GET /conditions`

| # | 步驟 | 條件 | `code` | `details` | `message`（範例） |
|---|---|---|---|---|---|
| 1a | 通用 | 有不認得的參數名稱 | `INVALID_ARGUMENT` | `fields`：不認得的名稱（出現順序） | 不認得的參數：radius。 |
| 1b | 通用 | 同一參數出現多次 | `INVALID_ARGUMENT` | `fields`：重複者 | 參數重複：from。 |
| 1c | 通用 | 空值或超過 20 字 | `INVALID_ARGUMENT` | `fields`：該參數 | from 不可為空，且不可超過 20 字。 |
| 2a | 組合 | `at` 與 `from`／`to` 併用 | `INVALID_ARGUMENT` | `fields`：`["at", …併用者依 from、to 順序]` | 範圍請擇一：from＋to，或 at。 |
| 2b | 組合 | `from`、`to`、`at` 皆無（不論有無 `radiusKm`） | `INVALID_ARGUMENT` | `fields`：`["from","to","at"]` | 請以 from＋to 或 at 指定範圍。 |
| 2c | 組合 | `radiusKm` 與 `from`／`to` 併用（無 `at`） | `INVALID_ARGUMENT` | `fields`：`["radiusKm"]` | radiusKm 只能與 at 併用。 |
| 2d | 組合 | 只有 `from` 或只有 `to` | `INVALID_ARGUMENT` | `fields`：`["to"]` 或 `["from"]` | 只給了起點，請加上迄點 to；查單點請改用 at。 |
| 2e | 範圍寫法 | `from`、`to`、`at` 依序，以數字或正負號開頭但不合里程格式 | `INVALID_ARGUMENT` | `fields`：該參數 | from 的里程寫法不正確，請寫成 33 或 33.5K（33K+500 即 33.5K；直接寫在網址裡的 + 須編碼為 %2B，否則會變成空白）。 |
| 2f | 範圍寫法 | `radiusKm` 不是有限正數 | `INVALID_ARGUMENT` | `fields`：`["radiusKm"]` | radiusKm 須為大於 0 的數字。 |
| 3a | 國道 | `highway` 不是 1、2、3、5 | `INVALID_ARGUMENT` | `fields`：`["highway"]`，`allowed`：`["1","2","3","5"]` | 國道只能是 1、2、3、5。 |
| 3b | 國道 | 省略 `highway` 且沒有任何一端是名稱 | `HIGHWAY_REQUIRED` | `candidates`：`{}` | 只給里程時必須指定國道 highway。 |
| 3c | 國道 | 省略且沒有國道具備全部名稱；或指定國道，而起迄名稱各自查得到、卻沒有共同的國道（在步驟 5 比對名稱之前檢查） | `PLACE_NOT_FOUND` | `places`：每個名稱 `{name, foundOn}` | 沒有一條國道同時有「坪林」與「林口」。 |
| 3d | 國道 | 省略且多條國道具備全部名稱 | `HIGHWAY_REQUIRED` | `candidates`：`{國道: [候選名稱]}` | 「新竹系統」在多條國道都有，請指定國道。 |
| 4a | 方向 | `direction` 不在列舉內，或不屬於該國道 | `INVALID_ARGUMENT` | `fields`：`["direction"]`，`allowed`：`[遞減方向, 遞增方向]` | 國道 2 號的方向只有 W、E。 |
| 5a | 名稱 | 該國道有多個包含者 | `PLACE_AMBIGUOUS` | `name`、`candidates`：名稱清單 | 「中壢轉接」在國道 1 號有多個符合，請指定其一。 |
| 5b | 名稱 | 該國道沒有（不屬於 3c 的情況） | `PLACE_NOT_FOUND` | `places`：`[{name, foundOn: {其他國道: [候選]}}]`；起迄名稱有共同的國道時只列共同的國道，讓改查一次就成功；有名稱在各國道都查不到時先回報它 | 國道 1 號沒有「大溪」。 |
| 6a | 里程範圍 | `from`～`to` 整段在國道範圍外 | `KM_OUT_OF_RANGE` | `km`：`from` 的里程，`range`：`[min, max]` | 國道 5 號的里程範圍是 0–54.3K。 |
| 6b | 里程範圍 | `at` 的中心點在國道範圍外 | `KM_OUT_OF_RANGE` | `km`：中心點，`range` | 同上 |

步驟 1 在 `transport/agent/params.py`；步驟 2～6 在 `domain/query.py` 的 `resolve_conditions`；其中不需要地點表的 2、3a、3b 與指定國道時的 4a 由 `check_conditions_args` 在取靜態資料之前先檢查，`places` 的步驟 2、3 同理（`check_places_args`），所以 TDX 取數失敗時這些錯誤仍回 400。2e 的訊息含 `%2B` 提示依 research R-16。

### 3.2 `GET /places`

| # | 步驟 | 條件 | `code` | `details` |
|---|---|---|---|---|
| 1a～1c | 通用 | 同 conditions（允許名稱為 `highway`、`name`、`km`） | `INVALID_ARGUMENT` | `fields` |
| 2a | 組合 | `name` 與 `km` 都給或都沒給 | `INVALID_ARGUMENT` | `fields`：`["name","km"]` |
| 2b | 寫法 | `km` 不合里程格式（含以文字開頭者） | `INVALID_ARGUMENT` | `fields`：`["km"]` |
| 3a | 國道 | `highway` 不是 1、2、3、5 | `INVALID_ARGUMENT` | `fields`：`["highway"]`，`allowed` |
| 3b | 國道 | 給 `km` 卻沒給 `highway` | `HIGHWAY_REQUIRED` | `candidates`：`{}` |
| 4a | 里程範圍 | `km` 在國道範圍外 | `KM_OUT_OF_RANGE` | `km`、`range` |

沒有符合的名稱不是錯誤：200，`places` 為空（US5-4）。

## 4. 解析結果（domain）

### `ResolvedQuery`（`domain/query.py`）

| 欄位 | 型別 | 說明 |
|---|---|---|
| `highway` | `HighwayId` | 指定或推定 |
| `directions` | `tuple[Direction, ...]` | 1 或 2 個；雙向時遞減方向（N 或 W）在前（FR-008） |
| `lo`、`hi` | `float` | 截到國道端點後的範圍，`lo ≤ hi`，取到小數 3 位 |

方向決定（FR-006）：`direction=both` → 雙向；指定單向 → 該方向；未指定且 `from`、`to` 皆為名稱、里程不同 → `to` 里程較大取遞增方向、較小取遞減方向；其餘雙向。

### `QueryError`（`domain/query.py`）

domain 例外：`code`（`INVALID_ARGUMENT`、`HIGHWAY_REQUIRED`、`PLACE_NOT_FOUND`、`PLACE_AMBIGUOUS`、`KM_OUT_OF_RANGE`）、`message`（中文，可直接轉述）、`details`（dict，鍵為契約的 camelCase 名稱）。transport 的 FR-007 檢查也拋同一例外。

### `PlacesQuery`（`domain/query.py` 的 `resolve_places_query` 結果）

`ByName(highway: HighwayId | None, text: str)` 或 `ByKm(highway: HighwayId, km: float)`。

## 5. 路況（domain/conditions.py）

### `SegmentEvent`

一段連續里程上的同類狀況；由 `merge_contiguous` 的一組 `MergedGroup` 產生，沒有 id。

| 欄位 | 型別 | 對應契約 `ConditionEvent` | 規則 |
|---|---|---|---|
| `category` | `Category` | `category` | |
| `direction` | `Direction \| None` | `direction` | 判讀方向；`None`＝雙向或不明 |
| `level` | `Level` | `level` | |
| `km_from`、`km_to` | `float` | `kmFrom`、`kmTo` | 依行進方向排序（`travel_order`） |
| `near` | `tuple[str, ...]` | `near` | `near_places(km_from, km_to)`，相同時 1 個 |
| `boards` | `int` | `boards` | 成員看板 id 不重複數 |
| `texts` | `tuple[str, ...]` | `texts` | 成員依（範圍長度遞減、起點遞增、訊息順序）排序、去重、取前 5（research R-6） |

### `RoadMessage`

沒有成為事件的五類訊息（FR-013）。

| 欄位 | 型別 | 對應契約 `ConditionMessage` | 規則 |
|---|---|---|---|
| `category` | `Category` | `category` | |
| `direction` | `Direction \| None` | `direction` | 看板方向 |
| `text` | `str` | `text` | 正規化後原文 |
| `board_km` | `tuple[float, ...]` | `boardKm` | 同（類別、看板方向、原文）且通過訊息篩選的看板里程，不重複，依查詢方向排序 |
| `place_km` | `float \| None` | `placeKm` | 判讀國道＝本國道且里程判得出時取較小端；否則 `None` |
| `about_road` | `str \| None` | `aboutRoad` | 判讀國道為 `None` 時取 `Where.road_label`（如「台61」「其他道路」）；否則 `None` |

### `SnapshotConditions`（記憶單位）

`segment_events(msgs, places) -> SnapshotConditions`：一個即時快照的全部分段事件（未篩選）與非事件訊息的候選（`BoardMessage` 中類別屬五類、`is_event_candidate` 為否、非別條國道者）。依來源物件身分記憶。

### `select_conditions(snapshot, query) -> (list[SegmentEvent], list[RoadMessage])`

| 項目 | 規則 | FR |
|---|---|---|
| 事件篩選 | `highway` 相同；方向為 `None` 或在 `query.directions`；`[min, max]` 與 `[lo, hi]` 有交集（端點含入） | FR-009 |
| 訊息篩選 | 看板國道相同；看板方向為 `None` 或在 `query.directions`；`place_km` 有值時以判讀里程範圍、否則以看板里程判斷交集；逐則篩選後才併為一筆 | FR-013 |
| 排序 | 類別序（事故、障礙、壅塞、施工、天候），再依里程：`directions` 只有遞減方向時由大到小，其餘由小到大；事件用 `km_from`，訊息用第一個 `boardKm`；同鍵維持產生順序 | FR-012、FR-013 |

## 6. 應用層結果

### `ConditionsResult`（`application/conditions_service.py`）

| 欄位 | 對應契約 | 規則 |
|---|---|---|
| `query: ResolvedQuery`＋`near` | `query.highway`、`directions`、`km`、`near` | `near` 為 `near_places(lo, hi)` |
| `data_time: datetime` | `data.time` | 即時資料時間，無則取數時間（此時 `stale` 為 `true`）；Asia/Taipei |
| `stale: bool` | `data.stale` | 沿用舊快取、即時資料沒有資料時間，或距 `clock.now()` 超過 600 秒（FR-014） |
| `events`、`messages` | `events`、`messages` | §5 |

`data.source` 為契約常數「交通部運輸資料流通服務平臺（TDX）」，由 `transport/agent/schemas.py` 填入。

### `PlacesResult`（`application/places_service.py`）

`places: tuple[Place, ...]`，`Place(highway, name, km)`；排序國道、里程、名稱。`source` 同上。

| 查法 | 來源 | 規則 |
|---|---|---|
| `name`（可加 `highway`） | 全部地點（含服務區、轉接道） | 名稱包含正規化後的文字 |
| `highway`＋`km` | `menu_stops`（排除服務區、休息站、轉接、高公局、高架） | 里程 ≤ km 的最後一個、> km 的第一個；端點外側沒有時只列一個 |

## 7. 共用與不共用

| 項目 | web 群組 | agent 群組 |
|---|---|---|
| 取數與快取 | `Datasets` | 同 |
| 看板判讀（`make_message`） | `StatusService` 呼叫並記憶 | 同一函式；`ConditionsService` 自行記憶 |
| 事件候選 | `event_candidates` | 同 |
| 合併 | `merge_candidates(cands, menu_stops)`：範圍相接或同交流道區間 | `merge_contiguous`＝`merge_candidates(cands, {})`：只有範圍相接 |
| 事件 id、摘要、`segments`、`sources` | 有 | 無 |
| 回應 schema、錯誤碼型別 | `transport/schemas.py` | `transport/agent/schemas.py` |
| 速率限制 | 規則表 `"/api/"` → `shared` | 規則表 `"/api/agent/"` → `shared`（同一個） |
