# Research: 路段路況查詢 API（008）

**Feature**: `008-conditions-api` | **Date**: 2026-12-18 | **Plan**: [plan.md](./plan.md)

每項為 Decision／Rationale／Alternatives considered。引用的程式位置以 repo 根為基準。

前置實測（主對話提供，直接採用）：

- `uvicorn` 預設的存取日誌會印出含 query 與來源 IP 的網址；專案自己的 JSON request log（`backend/app/transport/request_log.py`）不含 query。
- `domain/events.py` 的 `build_status` 會把同一交流道區間內不相連的路段併成一件；`Source`（API 的 `EventSource`）沒有標明屬於哪一段。

---

## R-1 技術選型

- **Decision**：沿用 Python 3.12、FastAPI、pydantic v2、pytest（unit、contract、integration、differential）、ruff；單一 Cloud Run 服務、單一映像；不新增執行期或 dev 依賴。
- **Rationale**：使用者確認「沿用既有專案」。與 `.specify/memory/baseline/tech-standards.md` 的 Python API 建議（FastAPI）一致，無偏離。契約驗證所需的 `openapi-schema-validator`、`pyyaml` 已由 dev 群組的 `openapi-core` 帶入，既有契約測試即在使用。
- **Alternatives considered**：拆出獨立的 agent 服務（DEC-1 已否決）；以 `jsonschema` 或 pydantic 從契約產生模型（多一套工具，契約只有兩個端點）。

## R-2 兩群 API 的程式組織

- **Decision**：transport 層分群：既有 `app/transport/routers.py`、`schemas.py` 是 web 群組，維持不動；新增子套件 `app/transport/agent/`（`routers.py`、`params.py`、`schemas.py`、`errors.py`），兩邊互不 import 對方的 schema。application、domain 共用。agent 的 service 容器 `AgentServices` 放在 `app.state.agent_services`，web 的 `Services` 不改。
  - 共用的 handler 與中介層（`ApiError`、`UpstreamUnavailable`、404、405、500、429）產生 `{code, message, details}`，兩份契約的 `Error` 形狀相同，由兩個契約測試分別驗證，不需依路徑分流。
- **Rationale**：FR-020 要求格式各自定義、服務共用；只在 transport 分群，最少檔案就能讓兩群各自演進版本（FR-018）。web 的 `routers.py`、`schemas.py`、`errors.py` 不動，SC-005 的風險只剩 domain 抽函式一處。
- **Alternatives considered**：
  - 在 `routers.py` 加第二個 router、`schemas.py` 加 agent 模型：同檔混放，日後改版容易互相引用，違反 FR-020 的精神。
  - agent schema 繼承 web schema（例如共用 `ApiModel` 的 camelCase 設定以外的模型）：FR-020 明文禁止以另一群的格式為基礎。agent 自己定義 `AgentModel`（同樣的 camelCase 設定，各寫一份，約 3 行）。
  - 依路徑前綴分流共用的錯誤 handler：兩份契約的 `Error` 相同，多寫分流沒有好處；日後真的分歧時再分。

## R-3 agent 參數如何接收與驗證

- **Decision**：agent 路由的參數全部宣告為 `Annotated[str | None, Query(alias=…)]`（`highway`、`from`、`to`、`at`、`radiusKm`、`direction`；places 為 `highway`、`name`、`km`）。這些宣告只為了讓開發模式的 OpenAPI 列出參數名稱；路由函式另取 `Request`，交 `transport/agent/params.py` 依 `request.query_params.multi_items()` 做 FR-007 檢查，通過後把原始字串交 application／domain。
- **Rationale**：
  - FR-007 要偵測不認得與重複的參數。FastAPI 對純量參數只取最後一個值、忽略多餘參數，必須讀原始 query。
  - 型別全為 `str | None` 時 FastAPI 不會產生 `RequestValidationError`，全域 handler（web 用，回「參數不合法」）完全不經過 agent 路由，web 的錯誤處理不必改，也不會被 agent 的錯誤碼影響（plan 項目 4）。
  - 檢查順序（R-4）跨越「組合 → 國道 → 方向 → 名稱 → 範圍」，需要逐步在同一個函式依序執行；交給 pydantic 驗證會一次回報多個錯誤、順序由欄位宣告決定。
- **Alternatives considered**：
  - pydantic 參數模型（`Annotated[Model, Query()]`，`extra="forbid"`）：偵測不到重複，錯誤會進全域 `RequestValidationError` handler，需在 handler 內依路徑分流兩種錯誤格式。
  - 改全域 handler 依路徑前綴回不同格式：web 的錯誤路徑要改，SC-005 風險增加。
  - 自訂 `APIRoute` 類別攔截：比一個檢查函式複雜，沒有額外好處。

## R-4 檢查順序的細化

- **Decision**：
  1. 通用（transport，FR-007）：不認得的名稱 → 重複 → 空值或超過 20 字。值先去頭尾空白，只有空白視為空值。
  2. 組合（domain）：`at` 與 `from`／`to` 併用 → `from`、`to`、`at` 皆無 → `radiusKm` 與 `from`／`to` 併用（未給 `at`）→ 缺一端。接著是範圍寫法的值：`from`、`to`、`at` 依序檢查里程格式，再檢查 `radiusKm`。
  3. 國道：`highway` 值 → 省略時推定。
  4. 方向：`direction` 值與國道可用方向。
  5. 名稱。
  6. 里程範圍。
  - 同一步驟內同類的多個參數合併成一個錯誤（例：兩個不認得的參數 → `fields` 兩個）；不同步驟一次只回第一個。
- **Rationale**：spec 只排定「參數組合 → 國道 → 方向 → 名稱 → 里程範圍」。FR-007 的檢查與參數內容無關，放最前面；里程格式必須先判定，才知道哪幾端是名稱，國道推定（FR-005）才能進行，所以放在組合之後、國道之前；`radiusKm` 屬於範圍寫法，與 `from`／`to`／`at` 同一步。這樣 spec 的五步相對順序不變，US3-9（方向錯誤先於名稱錯誤）、US3-10、US3-11 都成立。
  - 「`from` 加 `radiusKm`」同時符合「`radiusKm` 與 `from` 併用」與「缺 `to`」：先回 `["radiusKm"]`，因為 `radiusKm` 表示呼叫端可能想查單點，提示改用 `at` 更有用；移除後再查會得到 `["to"]`。
- **Alternatives considered**：把所有單值格式（含 `highway`、`direction` 的值）放在組合之前：會讓「`direction=X`、國道省略且名稱有歧義」先回方向錯誤，違反 spec「國道 → 方向」的順序。

## R-5 「只合併重疊或端點相同的路段」如何共用合併程式

- **Decision**：
  - `domain/events.py` 抽出 `event_candidates(msgs)`（原 `build_status` 內建立 `Candidate` 的 list comprehension，含 `is_event_candidate` 篩選），`build_status` 改呼叫它。
  - 新增 `merge_contiguous(cands)`：呼叫既有 `merge_candidates(cands, stops={})`。`_merge_by_section` 在國道沒有交流道表時本來就只依「範圍重疊或端點相接」以 union-find 遞移合併，這正是 FR-010 的規則。函式名稱與 docstring 明示意圖，不讓呼叫端依賴「傳空 dict」這個細節。
  - web 的 `build_status` 照舊以 `menu_stops` 交流道表呼叫，另依交流道區間合併（002 CR-03）。
- **Rationale**：FR-010 要求「判讀沿用既有規則，不得另寫一份」。分類、位置、層別、候選條件、合併鍵（類別、國道、層別、方向）、端點相接的判斷全部是同一份程式，兩群只差一個參數。skill 的 `build_events`（依起點排序、`lo <= 前一段 hi` 即併）與 union-find 的「區間有交集（端點含入）即連通」結果相同。
  - web 輸出不變：`build_status` 只把同一段程式搬進函式，回傳值相同；由 `test_api_snapshots`（後端輸出對照提交的前端快照）、`test_events`、`test_legacy_diff`、前端單元測試與 E2E 守住（SC-005）。
- **Alternatives considered**：
  - 把 skill 的 `build_events` 移植進後端：第二份合併程式，違反 FR-010。
  - 從 web 的 `Event.segments` 拆回各段：`Source` 沒有標明屬於哪一段（前置實測），各段原文無法正確分配；且 `segments` 經過交流道區間合併後的里程是聯集，不等於逐段合併。
  - 給 `_merge_by_section` 加 `join_sections: bool`：效果相同，但要改動 web 正在用的函式簽章；現有「無交流道表」分支已提供同樣行為，不必動。

## R-6 分段事件的原文順序與看板數

- **Decision**：每組 `MergedGroup` 的成員（訊息索引）依 `(-(hi - lo), lo, 訊息索引)` 排序後取原文、依序去重、取前 5 則（FR-011、US1-9）；`boards` 為成員看板 `id` 的不重複數。事件的 `level`、`direction` 取該組的值；`near` 由 `near_places` 取得，`(a, None)` 轉為 `[a]`。
- **Rationale**：等同 skill：skill 先依 `(lo, hi)` 穩定排序，再依範圍長度遞減穩定排序；範圍長度相同時起點小者在前，起點與長度都相同時依訊息出現順序。明確寫成排序鍵，不依賴 `MergedGroup.members` 的內部順序。
- **Alternatives considered**：沿用 `MergedGroup.text`（範圍最長的單一原文）：只有一則，無法滿足「去重後最多 5 則」。

## R-7 判讀結果的記憶

- **Decision**：`ConditionsService` 以（即時資料物件、交流道表、高架範圍）身分記憶 `segment_events` 的結果（分段事件＋非事件訊息的候選），沿用 `Memo`；判讀呼叫既有的 `make_message`。每次查詢只篩選與排序。web 的 `StatusService` 不改。
- **Rationale**：FR-020 要求判讀程式共用，不要求計算結果共用。實測每則約 11 微秒，一份快照約 1,005 則，合計約 11 毫秒，每 60 秒最多多算一次；不值得為此改動 web 的程式（SC-005）。
- **Alternatives considered**：新增 `LiveMessages` 讓兩群共用記憶：要改 `StatusService`，使用者於 2026-12-18 analyze review 否決。每次查詢都重新判讀：沒有必要，`Memo` 已有現成做法。

## R-8 存取控制與限流的群組接縫（FR-021）

- **Decision**：
  - `RateLimitMiddleware(app, rules, trusted_proxy_hops)`：`rules` 為 `(前綴, SlidingWindowLimiter)` 的 tuple，依序比對 `scope["path"]`，第一個符合者生效，皆不符則放行。`main.py` 設定 `(("/api/agent/", shared), ("/api/", shared))`，兩群共用同一個 limiter，維持合計限制（FR-016、US4-5）。429 回應與 `client_ip` 不變。
  - 存取控制：兩群各自的 `APIRouter` 就是接縫，日後加 `dependencies=[...]` 只影響該群組。本 feature 不寫任何驗證程式。
  - 不新增環境變數：群組各自的限額等到真的需要時再加。
- **Rationale**：FR-021 要「能以群組為單位分別設定」而目前不啟用差異。規則表讓「分開設定」變成 `main.py` 一行的變更，且現在就由測試證明兩群走同一個 limiter。
- **Alternatives considered**：維持只計 `/api/`，日後再改：現在沒有接縫可測，FR-021 無法驗證。新增 `RATE_LIMIT_AGENT_PER_MINUTE` 等環境變數：用不到的設定（任務原則禁止）。在 router 層用 dependency 限流：429 要在路由解析前回應，且會與既有中介層重複計數。

## R-9 日誌不含查詢參數的做法（FR-017）

- **Decision**：`configure_logging` 停用 `uvicorn.access` logger（`disabled = True`）。不改 Dockerfile、compose 與各處的啟動指令。
- **Rationale**：
  - uvicorn 的存取日誌 logger 是 `uvicorn.access`，自帶 handler 且不往 root 傳。uvicorn 在 `Config` 建立時設定 logging，之後才載入 `app.main:app`；本專案以 PEP 562 在第一次存取 `app` 時執行 `create_app` → `configure_logging`，所以停用會在 uvicorn 設定之後生效。
  - 一處修改涵蓋 Dockerfile `CMD`、README 本機指令、`compose.yaml`、Playwright 的 `webServer` 指令；這些地方都不必加旗標，日後新增啟動方式也不會漏。
  - `uvicorn.error` 的訊息（啟動、關閉、無效的 HTTP 請求）不含網址；未預期例外由 `_unexpected` handler 只記例外型別。
- **Alternatives considered**：
  - Dockerfile `CMD` 加 `--no-access-log`：只涵蓋容器；其他啟動方式各自要改，漏一處就違反 FR-017（FR-017 涵蓋「服務自身輸出的任何日誌」）。
  - 自訂存取日誌格式只印 path：既有 JSON request log 已記 method、path、status、耗時，重複。
  - 改用 POST：DEC-3 已否決。

## R-10 以實際行程驗證日誌（US4-6）

- **Decision**：`tests/integration/test_no_query_in_logs.py`：
  1. 讀根目錄 `Dockerfile` 最後一個 `CMD` 的 JSON 陣列，取得「正式的啟動方式」（目前為 `sh -c "exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080}"`）。
  2. 在 `backend/` 以該指令啟動子行程，環境：`APP_ENV=test`、`TDX_MODE=fixture`、`PORT=<空閒埠>`、`STATIC_DIR` 指向暫存目錄；stdout、stderr 導到暫存檔。輪詢 `/api/v1/health` 直到 200（逾時即失敗）。
  3. 送出含特徵值的請求：`conditions` 的 `highway=1&from=987.25&to=987.75`（400 `KM_OUT_OF_RANGE`）、`highway=1&at=汐止&radiusKm=4.125`（200）、拼錯參數（400）、`places?name=關西`（200）、`places?highway=3&km=33.125`（200）。
  4. 送 SIGTERM、等待結束後讀取輸出。斷言：每個特徵值的原文與 URL 編碼形式（`%E6%B1%90%E6%AD%A2` 等）都不出現；且有 `"path": "/api/agent/v1/conditions"` 的 JSON request log 行。
- **Rationale**：US4-6 要「以正式的啟動方式執行並檢視全部輸出」。從 Dockerfile 讀指令，日後改 `CMD` 會自動被測到；用 fixture 模式避免需要 TDX 金鑰（`APP_ENV=production` 會拒絕 fixture）。存取日誌的行為與 `APP_ENV` 無關。特徵值用不常見的小數，避免與 fixture 資料或時間戳碰撞。
- **Alternatives considered**：在測試內以 `TestClient` 擷取 logging：不經過 uvicorn，測不到存取日誌。建置 Docker 映像再跑：慢且需要 Docker，非所有環境都有。

## R-11 SC-001、SC-002、SC-006 的比對方式

- **Decision**：`tests/differential/test_agent_vs_skill.py`。
  - **skill 來源**：環境變數 `TW_FREEWAY_CMS_SKILL_PATH` 指向 skill 的 `scripts/` 目錄（`chengfulin/skills` commit `6ad45f6`；skill 改接 API 後這些腳本會刪除，屆時以該 commit 的 checkout 執行）。以 `importlib` 從該目錄載入 `boards.py`、`tw_freeway_cms.py`（加入 `sys.path` 後以唯一模組名載入，測試結束移除）。比照 `test_legacy_diff.py` 的 `LEGACY_FREEWAY_CMS_PATH`：未設定或檔案不存在即 skip，並在 skip 訊息說明需要什麼。
  - **歷史資料**：`backend/.tdx-history/static-2026-12-14.json`、`cmslive-2026-12-14.jsonl`（`tools/tdx_history.py fetch` 產生，已在 `.gitignore`）。缺任一檔即 skip。快照依 `InfoTime` 分組（同 `tdx_history._snapshots`），共 720 個。
  - **相同輸入**：靜態資料以後端 adapter 解析一次（`parse_cms_static`、`load_places`、`elevated_ranges`），再轉成 skill 的 `static` 形狀（`boards` 為 `[road, elevated, dir, km]`、`places`、`elevated_ranges`）。每個快照以 `parse_cms_live` 取得 `LiveRecord`，雙方對同一批（看板、原文、Type）各自呼叫自己的 `make_message`。不經 skill 的 `parse_live`：skill 的 `board_of` 會用看板代碼補出靜態表沒有的看板，而後端一直略過這類看板（BASE 行為）；比對的是判讀、選取與合併，不是取數。
  - **SC-001 查詢集合**：四條國道，各自從 `ceil(min)` 起每 20 公里一段（最後一段截到 `max`），每段查雙向與兩個單向，共約 3×45 次查詢／快照。後端側呼叫 `domain.conditions.select_conditions` 與 agent schema 的 body 產生函式；skill 側呼叫 `select(msgs, table, road, directions, lo, hi)`。欄位改名（`road`→`highway`、`km_from`→`kmFrom`、`board_km`→`boardKm`、`place_km`→`placeKm`、`about_road`→`aboutRoad`，skill 省略的 `placeKm`／`aboutRoad` 補 `null`）後以**有順序的清單**比對 `events` 與 `messages`，差異必須為 0。為控制時間，每個快照的分段事件只算一次（後端本就記憶；skill 側以快照為單位記憶 `build_events` 的結果，`build_events` 是純函式）。
  - **SC-002**：同一查詢集合只取雙向，量測 `json.dumps(body, ensure_ascii=False, separators=(",", ":"))` 的字元數；斷言 p95 ≤ 1,500、最大 ≤ 3,000，並於輸出印出各國道的 p95 與最大值。只需歷史資料，不需 skill。
  - **SC-001 名稱換算**：四條國道的每個地點名稱，各以「省略國道」與「指定國道」查單點；後端 `resolve_conditions`、skill `resolve_query`，比對國道與中心里程，或同為需指定國道且候選相同。
  - **SC-006**：以歷史資料的交流道表，對四條國道全部名稱各查一次 `name`（後端 `find_places`，skill `cmd_places`），對每條國道 `ceil(min)`～`floor(max)` 每一整數公里查一次 `highway`＋`km`。skill 的 `cmd_places` 會讀自己的 `data/static.json`，測試以 monkeypatch 替換該模組的 `load_static`，改回傳歷史資料轉換的 `static`。名稱查詢以排序後的（國道、名稱、里程）集合比對；里程查詢比對前後兩個交流道。
  - **比對層級**：在 application＋schema 層比對（與路由共用同一個 body 產生函式），不經 HTTP。HTTP 參數解析由整合、契約測試覆蓋。
- **Rationale**：SC-001 與 SC-006 的目的是證明「改接後回答不變」；固定同一份輸入，差異只可能來自判讀、選取、合併、排序。不經 HTTP 讓 720 個快照 × 約 135 次查詢能在數分鐘內跑完。
- **Alternatives considered**：經 `TestClient` 逐一查詢：約 10 萬次 HTTP，太慢。把歷史資料或 skill 複製進 repo：約 260 MB 且屬外部資料；skill 是另一個 repo。只比對抽樣快照：SC-001 明訂全部快照。

## R-12 平時沒有 repo 外檔案時，哪些測試守住行為

- **Decision**：
  - **提交的 skill 期望檔**：`tests/differential/gen_skill_expected.py`（需 `TW_FREEWAY_CMS_SKILL_PATH`）以 `fixtures/prototype-v7` 經 `FakeTdxTransport` 產生的 TDX 資料跑 skill 的 `select` 與 `cmd_places`，寫成 `skill_expected.json` 並提交（查詢集合同 R-11，另加 US1～US5 涉及的查詢）。`test_fixture_matches_committed_skill_expected` 永遠執行，期望檔缺檔即失敗（比照 `legacy_expected.json`）。設了 skill 路徑時，`test_live_fixture_matches_skill` 另外即時比對，確認期望檔沒有過期。
  - **單元測試**：`test_query.py`（里程格式、名稱比對、國道推定、組合、方向、截斷、檢查順序）、`test_conditions.py`（選取、端點含入、方向 `null`、`placeKm` 與看板位置、排序、原文 5 則與順序、看板數、相接與間隔）、`test_events.py`（`event_candidates` 與原 comprehension 相同、`merge_contiguous` 與區間合併在 US1-1 資料上的差異）、`test_places.py`（`find_places`、`places_around`、`highway_range`）。檔頭附 ISP 分割表（§TR-7）。
  - **整合測試** `test_agent_api.py`：以 prototype-v7 靜態資料、`tests/agent_places.py` 的測試用地點表（涵蓋驗收情境的名稱與里程，含服務區與轉接道），加上測試內組的即時資料（US1-1 的國 5 兩段施工、US1-6 的入口封閉等），經 `TestClient` 跑 US1～US5 每一條驗收情境與 SC-003。
  - **契約測試**：兩群各自的端點、參數、回應 schema。
  - **web 群組**：`test_api_snapshots`、`test_events`、`test_legacy_diff`、前端測試不變（SC-005）。
- **Rationale**：歷史資料與 skill 都在 repo 外，不能作為常態把關；以 repo 內的 fixture 產生期望檔，是專案既有的差分測試做法。

## R-13 既有契約測試的改法（`test_openapi_contract.py`）

- **Decision**：
  - `test_routes_match_contract_paths`：web router（`api`）的路由集合斷言不變；開發模式 OpenAPI 的路徑改為「先取 `/api/v1/` 開頭者」再去前綴比對 002 契約。另斷言每個 `/api/` 路徑恰屬 `/api/v1/` 或 `/api/agent/v1/` 之一（不會出現第三群或漏掛）。
  - `test_no_coordinate_parameters_anywhere`：座標名稱與 request body 的檢查擴及 008 契約與開發模式 OpenAPI 的全部路徑；「參數集合＝`{"highway"}`」改為只取 web 群組路徑的參數。
  - `test_fixture_scenario_header_not_in_contracts`：同時檢查 008 契約。
  - 新檔 `test_agent_openapi_contract.py`：agent router 路由集合與開發模式 OpenAPI 中 `/api/agent/v1/` 路徑＝008 契約路徑；逐端點參數名稱集合＝契約；回應以 008 契約驗證：`conditions` 與 `places` 的 200（含各 schema 欄位）、契約每個 400 範例對應的情境（`code` 與 `details` 欄位）、429（`Retry-After`）、503（無快取）、未知路徑 404。
- **Rationale**：web 群組的每一項斷言內容保留，只是取樣範圍限縮到 web 路徑；不分群的話，新路徑會讓原斷言失敗，而直接放寬會降低對 web 的檢查。
- **Alternatives considered**：把兩群的斷言放同一檔：檔案混雜，日後兩群契約改版時不易對照。

## R-14 資料時間與過舊判定（FR-014）

- **Decision**：`data.time` 為即時資料的資料時間（沒有時用取數時間，同 web 的 `dataTime`），以 `+08:00` 輸出；`stale = 快取結果為沿用舊資料（即時或靜態）、即時資料沒有資料時間，或 (clock.now() − data.time) > 600 秒`（沿用舊資料不設年限，DEC-11）。時鐘取自注入的 `Datasets.clock`。`STALE_AFTER_SEC = 600` 放在 `application/conditions_service.py`。
- **Rationale**：web 回傳 `staleFromCache`，10 分鐘過舊由前端判斷；agent 群組由後端判斷（spec 背景第 3 點）。測試可用 `FakeClock` 固定時間（US4-1）。
- **Alternatives considered**：以 `datetime.now()`：測試無法固定，違反 AGENTS.md「目前時間從注入的 Clock 取得」。

## R-15 國道範圍與端點截斷（FR-009、DEC-5）

- **Decision**：國道範圍為該國道交流道表（含服務區等全部地點）的最小與最大里程，以 domain 函式 `highway_range` 計算（與 `/api/v1/highways` 的 `minKm`／`maxKm` 同一定義）。
  - `from`／`to`：兩端里程 `a`、`b`；若 `[min(a,b), max(a,b)]` 與國道範圍沒有交集 → `KM_OUT_OF_RANGE`，`details.km` 為 `from` 的里程；否則截到端點。
  - `at`：中心點在範圍外 → `KM_OUT_OF_RANGE`（`details.km` 為中心點）；否則 `[中心−半徑, 中心+半徑]` 截到端點。
  - `query.km` 為截斷後、取到小數 3 位的 `[lo, hi]`。名稱一定在範圍內。
- **Rationale**：等同契約「完全在國道外才回 400」與 US3-5。spec Edge Cases 的「起迄皆超出」在一端低於起點、另一端高於終點時字面上不同，但四條國道起點皆為 0K、里程不接受負數，這種情況不會發生；以「沒有交集」實作同時符合兩種寫法（見疑點）。
- **Alternatives considered**：沿用 skill 任一端超出即報錯：DEC-5 已否決。

## R-16 `33K+500` 的 `+` 編碼（使用者已裁決）

- **發現**：`application/x-www-form-urlencoded` 解碼會把 `+` 轉成空白；`?from=33K+500` 在服務端是 `33K 500`，依 FR-003 屬「以數字開頭但不合格式」→ 400。契約只提醒非 ASCII 參數要編碼。
- **Decision (A)**（使用者，2026-12-18）：不改 spec；契約 `from` 說明補「`+` 須寫成 `%2B`，或以 `curl --get --data-urlencode` 送出」；里程格式錯誤的 `message` 附同一提示（SC-003 可只憑回應修正）。skill 改接時一律 `--data-urlencode`。
- **否決 (B)**：接受 `33K 500`：改 FR-003、US2-8、契約，多一種寫法。
- 契約描述已補上提醒。

## R-17 名稱比對與 places 的細節（FR-004、FR-019）

- **Decision**：
  - `conditions` 的名稱：輸入去頭尾空白、「臺」換「台」；依序為完全相同 → 去掉結尾「交流道」「端」（保留「系統」，例：「新竹系統交流道」→「新竹系統」）後完全相同 → 名稱包含該文字且唯一。包含多個 → `PLACE_AMBIGUOUS`；零個 → `PLACE_NOT_FOUND`（`foundOn` 列出其他國道的候選）。比對對象是該國道的全部地點（含服務區）。
  - 國道推定：對每條國道，看每個名稱是否至少有一個候選（含有歧義者）；恰一條 → 採用；零條 → `PLACE_NOT_FOUND`（各名稱的 `foundOn`）；多條 → `HIGHWAY_REQUIRED`（`candidates` 為各國道的候選聯集，排序）。
  - `places` 的 `name`：「臺」換「台」、去掉結尾「交流道」（不去「端」，FR-019 只列「臺」「交流道」），列出名稱包含該文字的所有地點，去尾後為空時沒有符合（DEC-12，與 skill 不同）；`places` 的 `km`：`menu_stops` 中里程 ≤ km 的最後一個與 > km 的第一個。排序為國道（1、2、3、5）、里程、名稱。
- **Rationale**：與 skill 的 `find_place`、`resolve_road`、`cmd_places` 一致（SC-006）；`menu_stops` 與 skill 的 `stops_of` 排除的名稱相同（服務區、休息站、轉接、高公局、高架）。

## R-18 效能（SC-004）

- **Decision**：分段事件與候選訊息依快照記憶（R-7），查詢為線性篩選；`test_perf.py` 新增 agent 案例：fixture 模式、快取命中，`conditions`（20 公里雙向與整條國道）與 `places` 各連續 200 次，p95 < 1,000 ms。
- **Rationale**：SC-004 的門檻遠高於 web 既有的 150 ms 量測；沿用同一量法即可。

## R-19 agent 群組不讀 `X-Fixture-Scenario`

- **Decision**：agent 路由不讀此 header；US4 的情境以注入的 transport（失敗、無快取）與 `FakeClock`（過舊）測試。
- **Rationale**：該 header 是 web E2E 專用、非公開契約；agent 的測試都是後端測試，可直接注入。避免 agent 契約出現測試專用行為。

## R-20 未知路徑與方法

- **Decision**：不為 agent 群組另寫 catch-all。`/api/agent/v1/nope` 由既有 SPA router 回 404 `NOT_FOUND`；`POST /api/agent/v1/conditions` 由既有 405 handler 回 `INVALID_ARGUMENT`「不支援的方法」。
- **Rationale**：行為與 web 群組一致，格式符合 008 契約的 `Error`；契約測試涵蓋 404。

## R-21 文件更新內容

- **Decision**：README 與 AGENTS.md 的更新如 plan「關鍵設計 9」。範例一律用 `$API_URL`（或本機 `http://localhost:8080`）佔位；`curl` 範例用 `--get --data-urlencode`，同時解決中文與 `+` 的編碼。AGENTS.md 的「後端固定有 1 個 skip」改為列出會 skip 的測試與所需的環境變數或檔案（`LEGACY_FREEWAY_CMS_PATH`、`TW_FREEWAY_CMS_SKILL_PATH`、`backend/.tdx-history/` 的 2026-12-14 資料）。
- **Rationale**：DEC-2 不寫死伺服器位置；AGENTS.md 是 agent 判斷「skip 是否正常」的依據，skip 數會因機器上有無這些檔案而不同。
