# Research：國道即時路況查詢 Web App（001-freeway-road-status）

**日期**：2026-12-12　**對應**：[plan.md](./plan.md)、[spec.md](./spec.md)

本檔收斂 plan 的技術決策（Decision／Rationale／Alternatives）、spec「延後釐清」4 點的決定、判讀移植的差異盤點，以及 Prototype v3 萃取的設計 token。
技術選型由使用者授權確認（2026-12-12，見 plan.md Technical Context），此處只記理由與替代方案。

---

## R-1 技術選型總覽

| # | 決策 | 理由 | 替代方案（未採用） |
|---|---|---|---|
| R-1.1 | 後端 Python 3.12 + FastAPI（uvicorn 單程序） | 判讀邏輯直接自 `freeway_cms.py`（Python）移植，可逐函式差分測試；FastAPI 為憲章 §API-4 建議框架、原生產 OpenAPI 3.1（§API-2） | NestJS：須把判讀重寫成 TS，失去與舊檔差分的能力 |
| R-1.2 | 前端 Vue 3 + Vite + TypeScript SPA、Pinia、Vue Router；無元件庫 | §FE-1 建議 Vue 3／Vite／TS／Pinia；5 個畫面、無 SSR 需求、與 API 同源；Prototype 是自訂視覺，元件庫反而要覆寫樣式 | Nuxt 3（見 plan Complexity Tracking C-1）；Vuetify／PrimeVue（視覺與 Prototype 差距大，覆寫成本高於自建 ~15 個元件） |
| R-1.3 | 測試：pytest＋hypothesis（後端）、Vitest＋Vue Test Utils＋fast-check（前端）、Playwright（E2E＋Prototype 並列比對） | §CP-4／§FE-7；判讀與幾何是輸入空間大的純函式，以性質測試（PBT）補邊界；§TR-7 分割表用於 AC 層 | Cypress（Playwright 已用於萃取 token 與截圖，單一工具） |
| R-1.4 | 部署：單一多階段 Dockerfile（node build → python runtime），FastAPI 同源提供 `/api/v1/*` 與 SPA 靜態檔；Cloud Run asia-east1，min-instances=0、max-instances=1；本機 docker compose | HO Q7 同源免 CORS；max=1 讓記憶體快取為「全服務共用」，避免多實例各自打 TDX（見 R-4） | Nginx 前置靜態檔（多一個程序、Cloud Run 單容器不划算）；Cloud Storage＋CDN 分離前端（跨源、需 CORS） |
| R-1.5 | 機密：TDX client id／secret 由 Secret Manager 掛為環境變數 `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET` | §CP-2、憲章專案備註、HO Q11 | 映像內 `.env`（違反 §DEP-2） |
| R-1.6 | 觀測：Python `logging` 輸出單行 JSON 到 stdout（Cloud Logging 自動收）；TDX 失敗記 `severity=WARNING`、`event=tdx_fetch_failed`，含 dataset、HTTP 狀態、耗時、是否沿用舊快取；不記 token、secret、Authorization header | FR-056、HO Q12、§TR-4、§CP-2 | Cloud Error Reporting／告警（HO Q12 不設告警） |

## R-2 TDX 取數（新寫，**風險項**）

舊工具取 `tisvcloud.freeway.gov.tw/history/motc20/*.xml`（交通部 MOTC 2.0 XML）；本專案改取 TDX（HO Q2）。TDX 的 Freeway 資料沿用同一份 MOTC 2.0 標準，欄位名稱（`CMSID`、`RoadID`、`RoadName`、`RoadDirection`、`LocationMile`、`PositionLat/Lon`、`RoadSection.Start/End`、`SectionMile.StartKM/EndKM`、`VDID`、Live 的 `Messages`／`UpdateTime`）預期一致，但格式由 XML 改 JSON。

| 資料集 | 端點（相對 `TDX_BASE_URL`，預設 `https://tdx.transportdata.tw/api/basic`） | 快取 TTL | 用途 |
|---|---|---|---|
| CMS 靜態 | `/v2/Road/Traffic/CMS/Freeway?$format=JSON` | 24 h | 看板國道／方向／里程／座標／層別、主線判定 |
| CMS 即時 | `/v2/Road/Traffic/Live/CMS/Freeway?$format=JSON` | 60 s | 看板訊息、資料時間 |
| Section | `/v2/Road/Traffic/Section/Freeway?$format=JSON` | 24 h | 交流道名稱與里程（`load_places`） |
| VD 靜態 | `/v2/Road/Traffic/VD/Freeway?$format=JSON` | 24 h | 折線錨點（`load_polylines`） |
| Token | `TDX_AUTH_URL`（預設 `https://tdx.transportdata.tw/auth/realms/TDXConnect/protocol/openid-connect/token`），`grant_type=client_credentials` | `expires_in`（約 86400 s）提前 5 分鐘更新 | OIDC Bearer |

- **Decision**：以 `httpx.AsyncClient` 實作 `TdxClient`（Infrastructure 層），每個資料集一個「取數＋解析成領域 dict」的 adapter；解析輸出與舊 `load_boards`／`load_places`／`load_polylines`／`load_live` 的回傳形狀相同，判讀層因此可不改簽章地移植。
- **風險與緩解**：
  1. 端點路徑、JSON 欄位大小寫、`Messages` 巢狀結構、`UpdateTime` 位置（根節點或每筆）須以真實金鑰驗證 → Setup 階段第一個任務為「TDX 冒煙腳本」：抓四個資料集各一次，存成去識別化樣本（`backend/tests/fixtures/tdx_samples/`，不含 token），adapter 的契約測試以該樣本為準。
  2. 國 2／3／5 的 `RoadID` 與聯絡道共用（舊檔 `ROAD_NAMES` 以 `RoadName` 排除）→ 移植時保留此規則，並以樣本測試確認 TDX 的 `RoadName` 字串。
  3. TDX 配額：本服務每分鐘至多 1 次 Live 請求、每日 3 次靜態＋1 次 token，遠低於一般會員限制；仍於 429／5xx 時不重試風暴（單次失敗即沿用舊快取，下次請求再試）。
  4. 資料時間：取 Live 回應根層 `UpdateTime`（HO Q4「TDX 回傳的資料更新時間」）；若樣本顯示根層無此欄，改取各筆 `UpdateTime` 的最大值，於冒煙任務定案並回寫本節。
  5. 金鑰未到前：以手寫最小 TDX 形狀樣本（`tdx_samples/provisional/`，檔內標明「暫定」）讓 adapter 契約測試先跑；**手寫樣本只依本節預期欄位撰寫，不算本節驗證完成**。取得真實樣本後替換並重產舊工具期望值；到最後回報任務仍未取得時列為未結風險。
  6. 逾時：TDX HTTP 請求逾時由環境變數 `TDX_HTTP_TIMEOUT_SEC`（預設 10）設定（§CP-3）。
- **Alternatives**：沿用 tisvcloud XML（HO Q2 指定 TDX，且 tisvcloud 為歷史資料路徑）；TDX 官方 SDK（無 Python 官方 SDK）。

## R-3 判讀移植與舊工具差異（SC-005）

**移植（保留行為，差分測試）**：`parse_mile`、`road_of`、`norm_text`、`load_boards`／`load_places`／`load_polylines`（解析來源改 JSON）、`classify`、`match_places`、`interpret`、`build_events`（含重疊合併）、`near_places`、`dist_m`。
`project`、`locate` 移植到前端 TypeScript（見 R-5），以「同一組輸入在 Python 舊檔與 TS 新函式輸出一致」的差分測試把關（測試時以 Python 舊檔離線產生期望值 JSON，提交為 fixture）。

**差分測試做法**：舊檔路徑只由環境變數 `LEGACY_FREEWAY_CMS_PATH` 提供（不寫死；不可得時產生期望值的任務標阻塞）。以舊檔離線產生並提交期望輸出 `legacy_expected.json`（後端）與 `legacy_geometry_expected.json`（前端幾何），CI 以此比對，**已提交的期望檔缺檔即測試失敗、不得 skip**。另以 hypothesis 產生看板文字（國道前綴 × 方向字 × 里程單點／範圍 × 地名出入口 × 類別關鍵字）即時比對新舊 `interpret`／`classify`（扣除下表已登記差異）；此部分在無舊檔環境（含 CI）可 skip，但 implement 期間須至少本機實跑一次，結果記入最後回報任務。

**與舊工具的行為差異**（依 spec 權威劃分以 StoryBoard 為準，登記於 spec 偏離 **D-5**）：

| # | 舊工具 | 本專案 | 依據 |
|---|---|---|---|
| a | 資料源 tisvcloud XML | TDX JSON | HO Q2 |
| b | `classify` 把事故與散落物／故障車合為 `incident`（事故／障礙） | 拆為 `accident`（事故、火燒車、車禍）與 `obstacle`（散落物、掉落物、故障車）；排除字（死、傷、年、月）兩者皆適用 | [SB 資料關聯 9]、FR-004 |
| c | 只對 incident／congestion／work 判讀位置；天候不成事件 | 天候也判讀位置；判得出里程者成為天候事件（如 E8「國1南向39-41K 強風」），判不出者列「其他看板訊息」 | [SB 資料關聯 8、9]、FR-006 |
| d | `match_places` 命中「某某出口／入口」時以交流道里程成為單點事件 | 只命中單一出入口（無里程、無「甲至乙」）的訊息**不成事件**，列「其他看板訊息」；「甲至乙」區間仍成事件 | [SB 資料關聯 8]「某出口壅塞」、Prototype BOARDS「新竹出口車多」 |
| e | 內容講別條國道（如國 1 看板上的「國3南向31-34K」）時成為該國道事件 | 不成事件、也不列「其他看板訊息」 | [SB US-04 規則 7]、FR-006、Prototype BOARDS `kind:'xhw'` |
| f | 旅行時間只認 `Type=1` 或「至…約 n 分」 | 另認「n 分鐘」「n分」結尾的往某地／甲-乙 句型（Prototype「往新竹 8分鐘」「安坑-中和 4分鐘」） | [SB 資料關聯 9] |
| g | 方向判定：兩次定位投影里程差 ≥ 0.03 km（30 m） | ≥ 0.1 km（100 m）；有方位角時與折線方位差 ≤ 60° 為里程遞增方向、≥ 120° 為遞減，其餘視為無方位角 | FR-030、HO Q10 |
| h | 座標投影（`project`／`locate`）在 CLI（伺服器端）執行 | 在前端執行，座標不送後端 | FR-033、AC-P19（後端失敗時位置仍須前進）、FR-007 |
| i | 輸出整則原文 | 另產「判讀摘要」（`summarize`：去掉國道、方向、里程、類別詞後的剩餘描述，數字與中文間補空白，如「車速30以下」→「車速 30 以下」）；新寫，fixture 以 Prototype `EV[].sum` 為期望值 | [SB US-04 規則 4]、FR-040 |

**「已通過」與宣導訊息（spec 偏離 D-6，plan 閘門 2026-12-12 裁決採建議，AC-P7 已改 1 則）**：Prototype 情境 B 的已通過看板含「注意車距 減速慢行」（`classify` 歸為宣導），AC-P7 原要求「已通過 2 則」；但 [SB 資料關聯 9] 規定宣導訊息不顯示。plan 建議依 StoryBoard：已通過只列五類訊息（含事件來源原文），宣導與旅行時間不列，情境 B 的已通過為 1 則（「注意側風 減速慢行」為天候、保留；「注意車距 減速慢行」為宣導、濾除）。

**天候與宣導的關鍵字分界**（`classify`；與 D-5 b／c、D-6 一致）：
- 「注意側風 減速慢行」→ **天候**（側風為天候現象；判不出里程時列「其他看板訊息」，情境 A／B 的已通過保留）。
- 「注意車距 減速慢行」→ **宣導**（行為提醒，無天候或路況事實）→ 不出 API、不列已通過（D-6）。
- 「天雨路滑」→ **天候**，但無里程 → 不成事件，列「其他看板訊息」（D-5 c：天候判得出里程者才成事件）。
- 原則：含天候現象詞（霧、雨、風、側風、強風、豪雨、路滑等）者為天候；只有「注意車距」「減速慢行」「請勿…」等行為提醒、無天候或路況詞者為宣導；兩者並存時以天候為準。

**判讀摘要為新寫函式**：Prototype 的 `sum` 由人工撰寫，`summarize` 無法保證對任意真實訊息都得到同樣精煉的摘要；以 Prototype 17 筆 fixture 為驗收、真實樣本只要求「不含國道／方向／里程／類別詞、非空時才顯示」。


**implement 補充（2026-12-12，D-5 j／k、D-8）**：國 1 看板非高架、事件里程與 elevatedRanges 重疊、原文未寫層別 → surface（D-5 j）；kmFrom／kmTo 依行進方向排序（D-5 k，差分以 lo／hi 或登記差異比對）；天候詞改詞組判定（大雨、豪雨、起霧、大霧、濃霧、強風、陣風、側風、颱風、路滑、雨…），不用裸字「霧」「風」；E10 依原文 39–41K（D-8）。

## R-4 快取、速率限制與單實例

- **Decision**：Application 層 `CachedDataset`（每資料集一個）：`get()` 於 TTL 內回快取；過期時以 `asyncio.Lock`（single-flight）只發一個 TDX 請求，其餘等待同一結果；TDX 失敗時回舊快取並標 `stale_from_cache=true`（記 log），無舊快取則拋 `UpstreamUnavailable` → API 回 503。**失敗退避**：TDX 失敗後記 `failed_at`，`TDX_RETRY_BACKOFF_SEC` 秒內（環境變數，預設 20；`now − failed_at < TDX_RETRY_BACKOFF_SEC`）不再重試、不進鎖，直接回舊快取（無舊快取則直接 503）；避免 TTL 過期後每個請求都在鎖內重打 TDX（R-2 風險 3「不重試風暴」的具體做法）。快取以 `Clock` port 判斷時間，可注入。
- **單實例**：Cloud Run `max-instances=1`、`concurrency=80`。理由：HO Q6 共用快取＋「不加 Redis」；多實例會各自打 TDX 並出現不同資料時間。代價：冷啟動（min=0）首請求需等 TDX（見 R-9）。
- **速率限制**：Transport 層 middleware，in-memory 滑動視窗，用戶端 IP 取 `X-Forwarded-For` **最右一段**（Cloud Run 由 Google Front End 附加在最右端；最左段由用戶端自帶、可被偽造，不採用），無此標頭時用連線 client IP【code review 2026-12-13 修訂（§DEP-7）：改由 `TRUSTED_PROXY_HOPS` 外部化可信代理層數，取右數第 N 段；預設 0＝不信任 XFF、用連線 IP（compose 直連時 XFF 可被偽造）；Cloud Run 部署設 1，外部 LB→Cloud Run 設 2；段數不足 N 時用連線 IP】；limiter key（IP）數量設上限，以 LRU 保留最多 10,000 個（超過時淘汰最久未用者，避免偽造／大量 IP 撐爆記憶體）；`RATE_LIMIT_PER_MINUTE`（預設 120）；超過回 `429` 統一錯誤格式（code `RATE_LIMITED`）。前端視同一次取得失敗（FR-055）。
- **Alternatives**：Redis／Memorystore（HO Q6 排除）；Cloud Run 多實例＋各自快取（違背「共用快取」）。

## R-5 前後端邏輯分界

| 後端（Domain，Python） | 前端（`src/domain/`，TS 純函式） |
|---|---|
| 看板解析、`classify`、`interpret`、`summarize`、`build_events`（合併）、`near_places`、交流道／里程主資料、折線主資料（`load_polylines`，24 h 快取） | `project`／`locate`（座標→國道里程）、150 m 離道判定、方向判定（方位角／兩點位移）、前方距離與「位於此段內」、路段範圍篩選、更前方最近一件、已通過、其他看板訊息範圍、類別篩選、件數、排序、播報摘要組句、新事件 diff、n 分鐘計算、收藏比對與預設名稱 |

- **理由**：FR-033／AC-P19 要求後端失敗時位置仍前進 → 投影必須在前端；座標不送後端也符合最小資料原則。後端只送與位置無關、可被所有使用者共用快取的資料。
- **契約**：後端以國道為單位回傳**全部**事件與看板訊息（兩個方向），前端自行取範圍；每條國道的資料量（數十筆事件、數百則訊息）在 gzip 後 < 50 KB。

## R-6 前端架構

- 分層（§FE-4）：`components/`（展示元件，不打 API）→ `views/`（S1–S4 頁面，編排）→ `stores/`（Pinia：`query`、`result`、`locate`、`prefs`、`favorites`、`masterData`）→ `services/`（`apiClient` 唯一的 fetch 出口；`geolocation`、`speech`、`storage`、`clock` 四個 port＋瀏覽器 adapter）→ `domain/`（純函式）。
- 測試替身：`services/ports.ts` 定義介面；`main.ts` 依 `import.meta.env.MODE` 與 URL 參數 `?fixture=1`（僅非 production build 生效）注入**定位／時鐘／語音／storage** 替身，API 一律走真實 `apiClient`。E2E 統一跑在 FastAPI（`APP_ENV=test TDX_MODE=fixture`）提供的 `vite build --mode test` 產物（輸出到獨立目錄 `frontend/dist-test/`，Dockerfile 只用 production build）：Playwright `page.addInitScript` 設定 `window.__FIXTURE__`（只含定位情境、時鐘偏移、語音支援、收藏預設組／storage 狀態）；資料狀態（更新失敗、從未取得、429、恢復、新增／解除事件）由 Playwright `page.route` 攔截或改寫 `/api/v1/*`；後端不設可變全域狀態。FakeApi 與 API 快照只供 Vitest 單元／元件測試，放在 `frontend/tests/`，不進任何 build。production build 以 `define` 移除 fake 模組（tree-shake），不出貨。因 E2E 走真實伺服，CSP 與安全標頭在 E2E 中一併驗證（每個測試斷言 console 無 CSP 違規）。
- 路由（Vue Router，history mode，FastAPI 對非 `/api` 路徑回 `index.html`）：見 contracts/ui-contracts.md「畫面對照」。
- 狀態機：`resultStore` 與 `locateStore` 以明確的 discriminated union 狀態實作（見 data-model.md §3），轉換函式為純函式、單元測試涵蓋 FR-012～FR-015、FR-034～FR-038、FR-057～FR-059。

## R-7 定位參數（FR-030、FR-034、FR-037、FR-038、FR-057）

| 參數 | 值 | 設定方式 |
|---|---|---|
| 單次取位逾時 | 10 s（`timeout: 10000, maximumAge: 0, enableHighAccuracy: true`） | 前端常數（非環境相依） |
| 兩次取位間隔 | 6 s（5–10 s 區間內） | 常數 |
| 方向判定位移門檻 | 0.1 km（投影里程差） | 常數 |
| 離道門檻 | 150 m（投影距離） | 常數 |
| 精度門檻 | `accuracy > 150 m` 視為暫時性失敗 | 常數 |
| 方位角可用條件 | `coords.heading` 非 null、非 NaN，且 `coords.speed` 非 null 且 > 0 | 常數 |
| 平面／高架重疊段 | 國 1 且目前里程落在高架折線（汐五、五楊）里程範圍內 | 不寫死：後端由高架折線（VD 靜態＋主線 CMS，`elevated=true`）的里程範圍推得，經 `/api/v1/highways` 的 `elevatedRanges` 提供；前端直接使用 |

- **初次定位精度差**（spec 未定義）：`accuracy > 150 m` 在初次定位流程比照 FR-037「位置暫時無法取得」進入「無法取得位置：目前無法取得位置」例外畫面。屬 FR-037 的適用解釋，非新規則。
- **重疊註記判定**：舊工具以「兩層折線皆在 100 m 內」判定；本專案改以「國 1 且里程落在高架折線的里程範圍」判定（FR-060「目前位置在重疊段內」），結果不受 GPS 水平誤差影響、可單元測試。

## R-8 spec「延後釐清」4 點的決定

（analyze 閘門 2026-12-12：#1～#3 已寫回 spec FR-038、FR-058、FR-057，spec「延後釐清」已結案。）

| # | 問題 | 決定 | 理由 |
|---|---|---|---|
| 1 | FR-038(b)「連續 2 次有效定位」中間夾一次精度差或逾時是否重置計數 | **不重置也不計入**：計數器只在「有效定位且距主線 ≤ 150 m」時歸零；無效定位（逾時、取不到、accuracy > 150 m）略過。即「有效定位序列中連續 2 次離道」 | 隧道、高架下常出現無效定位，若重置會讓已離開國道的使用者遲遲回不到例外畫面；無效定位本身不構成「回到國道」的證據。狀態欄位見 data-model.md `offRoadStreak` |
| 2 | 手動「重新整理」是否也重新定位 | **是**：前方結果頁的手動重新整理與自動更新走同一個更新週期（重新定位＋取資料）；差別只在手動不觸發自動播報（FR-048）。因此重新定位暫時失敗而距上次成功定位不足 1 分鐘時，會出現「定位失敗，顯示 0 分鐘前的位置」（FR-058 n＝0） | 使用者按重新整理期望看到最新位置與距離；與 FR-033「更新時同時重新定位」一致，避免兩種更新的位置語意不同 |
| 3 | FR-057 跨國道判不出方向進入選方向畫面時，自動更新與自動播報是否停止 | **停止**：比照 FR-059，離開結果頁即停止自動更新、重新定位與播報（含自動播報；FR-049 離開結果頁停止播報）。使用者在選方向畫面點方向後重新進入前方結果頁，以新方向重新起算 | 選方向畫面不是結果頁，無可更新的結果；持續背景定位違背 US-03 範圍外「背景持續追蹤」 |
| 4 | plan／tasks 須為 FR-049、FR-051（改名、刪除）、FR-057 跨國道、FR-058、FR-060 各列至少一個測試 | 已列入 plan.md「測試對照（必列項）」表，tasks 階段須逐列展開成測試任務 | clarify 閘門要求 |

## R-9 效能（SC-001、SC-002）

> implement 補充（2026-12-12）：真實 TDX 冒煙實測上游 UpdateTime 每 2 分鐘前進、發布時已延遲 4–6 分鐘，SC-001 依 spec D-13 改量 app 自身延遲（後端 60 秒內取得、顯示至多落後一個發布步進）。

- SC-002（命中共用快取 ≤ 2 s）：API 回應為記憶體物件序列化＋gzip，目標 p95 < 150 ms；SPA 初次載入以 route-level code splitting、Vite 預設 hash 檔名＋`Cache-Control: public, max-age=31536000, immutable`（`index.html` 為 `no-cache`）。
- 冷啟動（min=0）：首請求需取 token＋靜態 3 集＋Live，預估 3–8 s，不在 SC-002 範圍（「共用資料已就緒時」）；可用啟動時背景預熱（`lifespan` 觸發，不阻塞就緒）縮短。
- 折線主資料（`/api/v1/geometry`）只在進入「前方路況」按「開始定位」時取，`ETag`＋`Cache-Control: max-age=3600`。
- SC-001（資料延遲 ≤ 2 分鐘）：Live TTL 60 s＋TDX 每分鐘更新 → 最壞約 2 分鐘；以 log 的 `data_age_sec` 抽查。

## R-10 安全（§FE-2、§FE-5、§API-3、§API-5、§API-9）

- 安全標頭由 FastAPI middleware 單一負責（Cloud Run 前無 Nginx，§DEP-7 責任歸屬＝app）：`X-Content-Type-Options: nosniff`、`Content-Security-Policy: default-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'`（無 inline script；Vite build 不產 inline），`Referrer-Policy: same-origin`、`Permissions-Policy: geolocation=(self)`。CSP 額外來源由 `CSP_EXTRA_SOURCES` 環境變數提供（§FE-2 不寫死）。
- CORS：同源，不掛 CORSMiddleware（瀏覽器預設拒絕跨源讀取）＝明確政策「不允許跨源」；若日後需要，`CORS_ALLOWED_ORIGINS` 開啟（§API-9）。
- `/docs`、`/redoc`、`/openapi.json` 只在 `APP_ENV=development` 啟用，有測試驗證 production 回 404（§API-3）。
- 輸入驗證：Pydantic 驗證 query 參數（`highway ∈ {1,2,3,5}`），不合法回 422→統一錯誤格式 400 `INVALID_ARGUMENT`。
- 看板原文以文字節點輸出（Vue 插值），全專案禁止 `v-html`（ESLint `vue/no-v-html` error）。
- 收藏存在 `localStorage`，只含查詢條件與名稱，無憑證、無個資（§FE-5 風險評估：XSS 竊取影響僅限收藏清單）。

## R-11 Fixture 與測試替身（Clarifications「AC-P 與 AC-S 以測試替身驗收」）

- **單一來源**：Prototype v3 `index.html` 內嵌常數 `HW`（交流道里程）、`EV`（E1–E17、N1）、`BOARDS`（其他看板訊息與須被濾掉的訊息）、`SCN`（定位情境 A–I 與已通過看板）、`PRESET`（收藏預設組 0／1／10 筆）。
- **轉換**：一支一次性腳本 `tools/extract_prototype_fixtures.mjs`（Playwright 開本機 Prototype、讀上述常數、輸出 JSON 到 `fixtures/prototype-v3/*.json`；檔頭記 Prototype sha256），之後以 JSON 為準，不再讀 Prototype。
- **兩層替身**：
  1. **後端**：`FakeTdxTransport` 以 fixture 生成 TDX 形狀的回應——每筆 `EV[].src` 與 `BOARDS` 轉成 Live CMS 訊息（看板位置解析自「北向 108.5K」字串）、`HW` 轉成 Section、以 `SCN` 座標錨點產生 VD 靜態；後端整合測試驗證「fixture 原文 → 判讀 → 合併」得到與 `EV` 相同的類別、里程、交流道、面數與摘要（即 Prototype 假資料對後端判讀的端到端驗收）。
     - **情境分組注入已通過看板**：Prototype `SCN.*.passed` 中不屬於 `EV[].src`／`BOARDS` 的非事件看板（如情境 A／B 的「注意側風 減速慢行」30.6K、情境 B 的「注意車距 減速慢行」29.5K）以「情境 → 看板訊息」分組存入 fixture，`FakeTdxTransport` **逐請求**依情境注入：只在 `APP_ENV=test` 時接受請求 header `X-Fixture-Scenario`（A／B／D／H／I），其他環境忽略、未帶則不注入，情境納入快取鍵；不設可變全域狀態，避免汙染其他情境（如 S3-10 國 3 木柵→安坑的「其他看板訊息」）。該 header 為測試專用，不列入 openapi.yaml。
     - **不模擬資料狀態**：更新失敗、從未取得、429、恢復、新增／解除事件不由後端模擬（E2E 以 `page.route` 製造，後端單元／整合測試以 respx 與替身注入）。
     - **宣導過濾驗證（D-6）**：情境 B 注入的宣導看板「注意車距 減速慢行」須被後端濾除、不出 API；整合測試斷言情境 B 已通過候選只剩 1 則（「注意側風 減速慢行」），對應 AC-P7。
  2. **前端單元／元件（Vitest）**：`FakeApi` 直接回 `/api/v1/*` 形狀的 JSON（由上一層後端在 fixture 模式產出並快照，存於 `frontend/tests/`），**只供 Vitest**，E2E 不使用。
  3. **E2E（Playwright）**：基礎資料一律來自真實 FastAPI（`TDX_MODE=fixture`）；前端只替換 `FakeGeolocation`（情境 A–I：座標、accuracy、heading、拒絕／不支援／逾時）、`FakeClock`（可推進）、`FakeSpeech`（記錄唸出文字、可設不支援）、`MemoryStorage`（可設毀損、不可用），由 `window.__FIXTURE__` 設定；資料狀態以 `page.route` 改寫 `/api/v1/*`。
- **時間基準**：fixture 資料時間 08:43（「2 分鐘前」）→ FakeClock 起點 08:45 Asia/Taipei。
- **真實資料不遷就 fixture**：真實 TDX Section 的交流道里程（如頭份、新竹）可能與 Prototype `HW` 不同；以真實資料為準，冒煙測試發現與 fixture 不符時於 implement 階段登記偏離（Clarifications 2026-12-12），不改資料。

## R-12 Prototype 並列比對 E2E（SC-007）

- `frontend/e2e/compare.spec.ts`（只在 chromium project 執行；webkit 與行動裝置模擬只跑 `@smoke` 冒煙子集）：依 handoff「截圖索引」56 列（排除 S2-07，D-3），以 fixture（後端情境 header＋`__FIXTURE__`＋`page.route`）重現狀態、1440×900、隱藏無；輸出 `test-results/compare/<同名>.png`。
- 每列另有 DOM 斷言：區塊順序（`data-region` 屬性序列）與逐字文案（contracts/ui-contracts.md 的文案表）。像素差不判失敗，供 validator 並列目視。

---

## 設計 token（設計系統模式 B：自 Prototype v3 導入）

**萃取方式**：Playwright（chromium headless，1440×900）開本機 Prototype（`python3 -m http.server 8765 -d <來源目錄>/prototype`），讀 `:root` 自訂屬性與 S1、S3（含展開事件卡）、S5 對話框所有可見元素的 computed style（font-size、font-weight、line-height、padding、gap、border-radius、背景色、文字色、邊框、陰影、字型）；深色模式以 `emulateMedia({colorScheme:'dark'})` 重讀。日期 2026-12-12，Prototype sha256 `9b326ccd…e9e46e`。

**命名規則**：兩組不交錯。
- **組 P（Prototype 原名）**：Prototype `:root` 已有名稱者，沿用原名（`--bg`、`--c-acc`…）。
- **組 D（plan 命名）**：只有數值、沒有名稱者，以 `--ds-` 前綴依用途命名。

### 組 P：色彩與陰影（Prototype `:root`，沿用原名）

| Token | 淺色 | 深色（`prefers-color-scheme: dark`） | 用途 |
|---|---|---|---|
| `--bg` | #f3f5f8 | #0e1419 | 頁面底色 |
| `--surface` | #ffffff | #18212a | 卡片、面板、頁首 |
| `--ink` | #14202b | #e8eef3 | 主要文字 |
| `--muted` | #566573 | #9fb0bf | 次要文字、提示、註記 |
| `--line` | #d3dbe3 | #2e3c49 | 邊框、示意條軸線 |
| `--chip` | #e9eef3 | #222f3a | 子模式切換底、次要按鈕底、件數徽章 |
| `--accent` | #0b5cad | #6db3f2 | 連結、選中分頁 |
| `--btn-bg` | #0b5cad | #4f9de0 | 主要按鈕底 |
| `--btn-ink` | #ffffff | #04182a | 主要按鈕字 |
| `--danger` | #c62828 | #ef5350 | 刪除按鈕 |
| `--err` | #b3261e | #ff8a80 | 欄位錯誤紅框與錯誤字 |
| `--warn-bg`／`--warn-ink`／`--warn-line` | #fff1c9／#5f4300／#e6b800 | #3d3000／#ffe08a／#b38600 | 「資料可能過舊」橫幅；新事件底色起點 |
| `--fail-bg`／`--fail-ink`／`--fail-line` | #ffd9b0／#5a2a00／#e07b00 | #4a2600／#ffcf9e／#c76a00 | 「更新失敗」「定位失敗」橫幅 |
| `--shadow` | 0 1px 3px rgba(20,32,43,.14) | 0 1px 3px rgba(0,0,0,.5) | 卡片陰影 |
| `--c-acc` | #D32F2F | 同左 | 類別色：事故 |
| `--c-obs` | #EF6C00 | 同左 | 類別色：障礙 |
| `--c-jam` | #F9A825 | 同左 | 類別色：壅塞 |
| `--c-con` | #6A1B9A | 同左 | 類別色：施工封閉管制 |
| `--c-wx` | #0277BD | 同左 | 類別色：天候 |

`:root:not([data-theme="light"])` 才套深色（Prototype 原樣保留此切換鉤子，無 UI）。

### 組 D：plan 命名（Prototype 只有數值）

| Token | 值 | 來源（computed style 所見元素） |
|---|---|---|
| `--ds-font-family` | "Noto Sans TC", system-ui, -apple-system, "PingFang TC", "Microsoft JhengHei", sans-serif | body 全域 |
| `--ds-fs-2xs` | 10px | 示意條色段標籤 |
| `--ds-fs-xs` | 11px | 示意條刻度里程 |
| `--ds-fs-sm` | 12px | 「播報摘要」標籤、件數徽章 |
| `--ds-fs-note` | 13px | 示意條標題、看板位置、常用路段註記 |
| `--ds-fs-body-sm` | 14px | 引導提示、件數、頁尾註記 |
| `--ds-fs-control` | 15px | 頁首資料時間列、小按鈕、開關、摘要文字、輸入框 |
| `--ds-fs-body` | 16px | 內文、分頁、按鈕 |
| `--ds-fs-ev-cat` | 17px | 事件卡類別名 |
| `--ds-fs-h2` | 18px | 面板標題（常用路段） |
| `--ds-fs-title` | 20px | 頁首標題（國道即時路況、查詢條件）；≤420px 時 h1 為 18px |
| `--ds-lh-base` | 1.6 | 多數文字（25.6/16、24/15、22.4/14…） |
| `--ds-lh-tight` | 1.25 | 示意條刻度（13.75/11、12.5/10） |
| `--ds-fw-regular`／`--ds-fw-medium`／`--ds-fw-bold` | 400／500／700 | 內文／分頁與勾選標籤／標題、按鈕、類別標籤 |
| `--ds-space-1`…`--ds-space-10` | 2、3、4、6、8、10、12、14、16、20px | padding／gap 出現值（另 24px 為 `--ds-space-12`） |
| `--ds-radius-xs` | 3px | 示意條軸線 |
| `--ds-radius-sm` | 4px | 「播報摘要」標籤 |
| `--ds-radius-seg` | 6px | 示意條色段 |
| `--ds-radius-mode` | 9px | 子模式按鈕 |
| `--ds-radius-control` | 10px | 按鈕、下拉、圖示按鈕 |
| `--ds-radius-count` | 11px | 類別標籤內件數膠囊 |
| `--ds-radius-card` | 12px | 事件卡、播報區、示意條區、看板區、子模式外框 |
| `--ds-radius-panel` | 14px | 首頁面板、結果頁首 |
| `--ds-radius-dialog` | 16px | 對話框 |
| `--ds-radius-pill` | 22px | 類別標籤 |
| `--ds-radius-round` | 50% | 類別圖示徽章 |
| `--ds-shadow-dialog` | 0 8px 30px rgba(0,0,0,.35) | 對話框 |
| `--ds-c-jam-ink` | #2b1d00 | 壅塞（黃底）上的文字／圖示色（其餘類別為白） |
| `--ds-count-bg` | rgba(255,255,255,.28) | 選中類別標籤內件數膠囊底 |
| `--ds-w-narrow` | 600px | 首頁內容最大寬 |
| `--ds-w-wrap` | 1120px | 結果頁內容最大寬 |
| `--ds-w-res-left` | 440px | ≥960px 時結果頁左欄寬（左欄 sticky top 12px） |
| `--ds-bp-wide` | 960px（min-width） | 結果頁雙欄 |
| `--ds-bp-narrow` | 420px（max-width） | 窄手機：h1 18px、類別標籤 padding 4px 10px |
| `--ds-dur-new` | 1.6s ease-out | 新事件底色 `--warn-bg` → `--surface`（FR-017） |
| `--ds-dur-spin` | 0.8s／1s linear | 定位中、載入中轉圈 |

斷點與寬度在 CSS 以自訂屬性＋`@media` 字面值（960px、420px）並列，TS 端 `tokens.ts` 匯出同值供版面比對測試使用。

**類別對照（展示元件 `CategoryBadge`／`CategoryTag`／`StripSegment` 共用）**：事故 `acc`、障礙 `obs`、壅塞 `jam`、施工封閉管制 `con`、天候 `wx`；底色 `--c-<k>`、前景白色（壅塞為 `--ds-c-jam-ink`）。顯示順序 `CATS`＝事故、障礙、壅塞、施工封閉管制、天候；播報順序 `PRI`＝事故、壅塞、障礙、施工封閉管制、天候（FR-010、FR-045）。
