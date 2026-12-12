---

description: "國道即時路況查詢 Web App（freeway-road-status）實作任務清單"
---

# Tasks: 國道即時路況查詢 Web App（freeway-road-status）

**Input**: Design documents from `specs/001-freeway-road-status/`

**Prerequisites**: plan.md、spec.md、research.md（R-1～R-12、設計 token）、data-model.md、contracts/openapi.yaml、contracts/ui-contracts.md、quickstart.md

**Tests**: 必寫。憲章 §CP-4（核心邏輯有測試）＋ plan「測試對照（必列項）」＋ SC-004（59 項 AC 全數通過）。核心判讀邏輯（後端 domain、前端 domain 純函式、狀態機）**測試先行**：同一 phase 內「測試」小節的任務先完成且先失敗（red），才做對應「實作」任務。

**Organization**: 依 user story 分 phase（spec Priority：US1、US2、US3 為 P1；US4、US5 為 P2；US6、US7 為 P3）。前端任務以畫面為單位，標註畫面 `S<n>`、所屬 `US<k>` 與 `contracts/ui-contracts.md` 對應章節（下稱「UIC §…」）。

## Format: `[ID] [P?] [Story] [S<n>] Description`

- **[P]**：可並行（不同檔案、不依賴未完成任務）
- **[USk]**：所屬 user story（Setup／Foundational／Polish 不標；其前端共用任務於描述內註明服務的畫面與 US）
- **[S<n>]**：前端畫面（ui-contracts §0 畫面對照）
- 路徑以 repo 根為基準：`backend/`、`frontend/`、`fixtures/`、`tools/`

## 全域約束（每個任務皆適用）

- **機密不入版控（§CP-2、FR-007）**：TDX `TDX_CLIENT_ID`／`TDX_CLIENT_SECRET` 只從環境變數讀取；不得寫入任何檔案、fixture、log、測試快照或 commit；`.env` 必在 `.gitignore`。
- **設定外部化（§CP-3）**：環境變數清單見 quickstart §2；業務常數（150 m、100 m、10 s、6 s、60 s、10 分鐘、20 km、3 km）為程式常數，不作環境設定。
- **視覺只用 token**：元件樣式只用 `frontend/src/styles/tokens.css` 的組 P／組 D token，不寫死色碼與行內樣式（權威劃分第 4 條）；禁止 `v-html`。
- **區塊標記**：每個 ui-contracts 列出的區塊根元素加 `data-region="<區塊 id>"`（research R-12）。
- **文案**：UI 文案逐字依 ui-contracts；領域術語依 StoryBoard。
- **測試替身**：AC-P／AC-S 一律以 fixture（`fixtures/prototype-v3/`）＋ FakeTdxTransport／FakeApi／FakeGeolocation／FakeClock／FakeSpeech／MemoryStorage 驗收；真實 TDX 只做冒煙。

---

## Phase 1: Setup（共用基礎）

**Purpose**: 先以真實 TDX 定案端點與欄位（research R-2 風險項），再建立專案骨架、fixture 與設計 token。

- [ ] T001 建立 TDX 端點／欄位冒煙腳本 `backend/tools/tdx_smoke.py`（research R-2、quickstart §7）：以 httpx 依 `TDX_AUTH_URL` 取 OIDC token（`grant_type=client_credentials`），再對 `TDX_BASE_URL` 下 CMS 靜態 `/v2/Road/Traffic/CMS/Freeway?$format=JSON`、CMS 即時 `/v2/Road/Traffic/Live/CMS/Freeway?$format=JSON`、Section `/v2/Road/Traffic/Section/Freeway?$format=JSON`、VD 靜態 `/v2/Road/Traffic/VD/Freeway?$format=JSON` 各取一次；輸出每個資料集的實際 HTTP 狀態、根層鍵、欄位大小寫（`CMSID`、`RoadID`、`RoadName`、`RoadDirection`、`LocationMile`、`PositionLat/Lon`、`RoadSection.Start/End`、`SectionMile.StartKM/EndKM`、`VDID`、`Messages` 巢狀結構、`UpdateTime` 在根層或每筆）、國 2／3／5 `RoadName` 字串；並截取各資料集小樣本（國 1／2／3／5 各數筆，Live 含有訊息的看板）存為去識別化樣本 `backend/tests/fixtures/tdx_samples/{cms_static,cms_live,section,vd_static}.json`（**不得含 token、Authorization header、client id／secret**；寫檔前以程式斷言樣本字串不含兩個環境變數值）。結論寫入 `backend/tests/fixtures/tdx_samples/README.md`（端點是否 200、欄位差異、`UpdateTime` 取法定案），與 research R-2 不符處列為「待回寫 research R-2」清單交主對話。**需使用者提供環境變數** `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET`（於執行該腳本的 shell 設定，不寫入 `.env.example`、不寫入任何檔案）；未提供時本任務標記「阻塞：待使用者提供金鑰」並繼續其他不依賴樣本的任務（後續 adapter 契約測試 T027 依此樣本）。
- [ ] T002 建立 repo 層設定：`.gitignore`（`.env`、`.env.*`（保留 `!.env.example`）、`backend/.venv/`、`__pycache__/`、`frontend/node_modules/`、`frontend/dist/`、`test-results/`、`playwright-report/`）與 `.env.example`（只列 quickstart §2 變數名與非機密預設值；`TDX_CLIENT_ID=`、`TDX_CLIENT_SECRET=` 留空）
- [ ] T003 [P] 建立後端專案 `backend/pyproject.toml`（Python 3.12；依賴 fastapi、uvicorn、httpx、pydantic v2；dev：pytest、pytest-asyncio、hypothesis、respx、openapi-core 或 schemathesis 擇一做契約驗證、ruff）與目錄 `backend/app/{transport,application,domain,infrastructure}/__init__.py`、`backend/tests/{unit,differential,contract,integration,fixtures}/`、`backend/pytest.ini`（asyncio_mode=auto）
- [ ] T004 [P] 建立前端專案 `frontend/`（Vite＋Vue 3＋TypeScript 5、Pinia、Vue Router、Vitest、@vue/test-utils、fast-check、@playwright/test、ESLint＋`eslint-plugin-vue`（`vue/no-v-html`: error）、vue-tsc）；`frontend/package.json` scripts：`dev`、`build`、`test`、`e2e`、`e2e:compare`、`lint`、`typecheck`；`frontend/vite.config.ts` 設 dev proxy `/api → http://localhost:8080`，production build 以 `define` 讓 `services/fakes/` 被 tree-shake（research R-6）
- [ ] T005 撰寫 fixture 轉換腳本 `tools/extract_prototype_fixtures.mjs`（research R-11）：以 Playwright 開本機 Prototype `.specify/context/freeway-cms-web/v3/prototype/index.html`，讀內嵌常數 `HW`、`EV`、`BOARDS`、`SCN`、`PRESET`，輸出 `fixtures/prototype-v3/hw.json`、`events.json`、`boards.json`、`scenarios.json`、`presets.json`，另輸出 **依情境分組的非事件看板** `fixtures/prototype-v3/scenario_boards.json`（`SCN.*.passed` 中不屬於 `EV[].src`／`BOARDS` 的看板，以 `{ "A": [...], "B": [...], "D": [...], "H": [...], "I": [...] }` 分組，含情境 A／B 的「注意側風 減速慢行」30.6K、情境 B 的「注意車距 減速慢行」29.5K）；每個 JSON 檔頭欄位 `_source` 記 Prototype 路徑與 sha256 `9b326ccd26e3807fd20870dbfd0cf67afd9bf020f59a32cd6e1c3f3fefa9e46e`，腳本開頭驗證 sha256 不符即中止；執行一次並提交產出 JSON（之後以 JSON 為準，不再讀 Prototype）
- [ ] T006 [P] 撰寫舊工具期望值產生器 `backend/tests/differential/gen_legacy_expected.py`：以 `importlib` 載入 `LEGACY_FREEWAY_CMS_PATH` 指定的舊 `freeway_cms.py`，對一組固定輸入（`fixtures/prototype-v3/` 全部看板原文＋`backend/tests/fixtures/tdx_samples/` 樣本訊息＋手寫邊界句）離線產生 `classify`／`interpret`／`build_events`／`near_places`／`parse_mile` 輸出到 `backend/tests/differential/legacy_expected.json`，並對 `project`／`locate` 以 Prototype 情境 A–I 座標與折線產生 `frontend/tests/unit/fixtures/legacy_geometry_expected.json`（前端 TS 差分用，research R-3）；未設環境變數時印出說明並結束（產出檔提交，CI 不依賴 repo 外檔案）
- [ ] T007 [P] 建立設計 token `frontend/src/styles/tokens.css`（research「設計 token」組 P 原名＋組 D `--ds-` 前綴，含 `:root:not([data-theme="light"])` 的 `prefers-color-scheme: dark` 值、`@media (min-width: 960px)`／`(max-width: 420px)` 字面值）與 `frontend/src/styles/tokens.ts`（同值匯出：斷點、寬度、`--ds-dur-new` 1.6s；類別對照 acc／obs／jam／con／wx 與 `CATS`、`PRI` 順序）；`frontend/src/styles/base.css` 只引用 token
- [ ] T008 [P] 建立「無寫死色碼」檢查腳本 `frontend/scripts/check-no-hardcoded-colors.mjs`（掃 `src/**/*.vue`、`src/**/*.css`，除 `styles/tokens.css` 外出現 `#[0-9a-fA-F]{3,8}`、`rgb(`、`hsl(` 即失敗），接入 `npm run lint`

**Checkpoint**: TDX 欄位定案（或已標阻塞）、fixture JSON 與 token 就緒、前後端可安裝與執行空測試。

---

## Phase 2: Foundational（阻塞所有 story 的前置）

**Purpose**: 後端判讀 domain（移植＋差分）、TDX 取數與快取、`/api/v1` 四端點、前端 ports／fakes／結果狀態機／共用元件與 E2E 骨架。**本 phase 完成前不得開始任何 user story。**

### 後端：判讀 domain 測試先行（§CP-4，先寫、先失敗）

- [ ] T009 [P] 單元測試 `backend/tests/unit/test_mileage.py`：`parse_mile`（「110K+400」「31.2K」等）、`road_of`（RoadID 對照；國 2／3／5 以 RoadName 排除聯絡道，字串依 T001 樣本）、`norm_text`（NFKC、去「(圖)」、合併空白）；hypothesis 性質：`norm_text` 冪等
- [ ] T010 [P] 單元測試 `backend/tests/unit/test_classify.py`：五類＋`travel_time`＋`advisory`；事故（事故、火燒車、車禍）與障礙（散落物、掉落物、故障車）拆分且排除字（死、傷、年、月）兩者皆適用（D-5 b）；旅行時間另認「往新竹 8分鐘」「安坑-中和 4分鐘」句型（D-5 f）；「注意車距 減速慢行」→ advisory、「注意側風 減速慢行」→ weather（D-6）
- [ ] T011 [P] 單元測試 `backend/tests/unit/test_interpret.py`：里程單點／範圍、方向字、層別（平面／高架）、天候判讀位置（D-5 c，例「國1南向39-41K 強風」成事件）、只命中單一出入口 → `place_only=True`（D-5 d，例「新竹出口車多」）、「甲至乙」區間仍成事件、內容講別條國道 → `other_highway=True`（D-5 e）
- [ ] T012 [P] 單元測試 `backend/tests/unit/test_summarize.py`：以 `fixtures/prototype-v3/events.json` 17 筆 `EV[].src` → `EV[].sum` 逐字相等（例「車速30以下」→「車速 30 以下」）；hypothesis 性質：輸出不含國道前綴、方向字、里程樣式、類別詞，空字串時不顯示（research R-3 i）
- [ ] T013 [P] 單元測試 `backend/tests/unit/test_events.py`：成為事件條件「category ∈ 五類 ∧ where.highway＝看板所在國道 ∧ km_from 非 None ∧ ¬place_only ∧ ¬other_highway」；同 (category, highway, level, direction, km_from, km_to) 併一筆、同 (category, highway, level, direction) 且 `lo ≤ 前一筆 hi` 再併、摘要取範圍最長者、單點事件不參與範圍合併；`id = sha1(category|highway|direction|level|lo|hi)` 前 12 碼（lo／hi 取到 0.1 km）且穩定；`sources` 長度＝面數（FR-005）；`kmFrom/kmTo` 保留行進順序（北向 kmFrom > kmTo）
- [ ] T014 [P] 單元測試 `backend/tests/unit/test_places.py`：`load_places` 只取平面 Section 端點、同名取第一個；`near_places` 排除含「轉接道」「高架」的名稱、`nearFrom == nearTo` 時 nearTo＝None；`load_polylines` 依 km 排序去重、剔除台灣範圍外與「與前後錨點直線距離都 > 里程差×1500＋300 m」的錨點、少於 2 點不輸出；高架折線里程範圍 → `elevatedRanges`
- [ ] T015 差分測試 `backend/tests/differential/test_legacy_diff.py`（**SC-005**）：(1) 讀 `legacy_expected.json` 比對新 `classify`／`interpret`／`build_events`／`near_places`／`parse_mile` 輸出；(2) 設 `LEGACY_FREEWAY_CMS_PATH` 時以 hypothesis 產生看板文字（國道前綴 × 方向字 × 里程單點／範圍 × 地名出入口 × 類別關鍵字）即時比對新舊 `classify`／`interpret`，未設則 `pytest.skip`；D-5 a～i 差異以 `KNOWN_DEVIATIONS` 對照表逐條排除（每條註明 D-5 子項），表外差異一律失敗

### 後端：判讀 domain 實作（移植 `freeway_cms.py`）

- [ ] T016 [P] 領域型別 `backend/app/domain/models.py`：`HighwayId`（"1"、"2"、"3"、"5"）、`Direction`（N／S／E／W）、`Level`（surface／elevated／None）、`Category`（accident／obstacle／congestion／work／weather；內部另有 travel_time、advisory 不出 API）、`INC_DIR`（1→S、2→E、3→S、5→S）、`Board`、`BoardMessage`、`Where`（含 `place_only`、`other_highway`）、`Event`、`Source`（不含 boardHighway）、`OtherMessage`、`Polyline`、`LiveSnapshot`（data-model §1、§2）
- [ ] T017 實作 `backend/app/domain/mileage.py`（`parse_mile`、`road_of`、`norm_text`、`dist_m`）使 T009 通過
- [ ] T018 實作 `backend/app/domain/classify.py` 使 T010 通過
- [ ] T019 實作 `backend/app/domain/interpret.py`（含 `match_places`、`place_only`、`other_highway`）使 T011 通過
- [ ] T020 [P] 實作 `backend/app/domain/summarize.py` 使 T012 通過
- [ ] T021 實作 `backend/app/domain/events.py`（`build_events` 含重疊合併、`OtherMessage` 產生：只出五類且 ¬other_highway，旅行時間與宣導不出（D-6））使 T013 通過
- [ ] T022 [P] 實作 `backend/app/domain/places.py`（`load_places`、`near_places`）與 `backend/app/domain/polylines.py`（`load_polylines`、`elevated_ranges`）使 T014 通過；之後跑 T015 至通過

### 後端：基礎設施、快取與 API

- [ ] T023 [P] 測試 `backend/tests/unit/test_config.py`：必要變數缺漏時啟動失敗（production 需 `TDX_CLIENT_ID`／`TDX_CLIENT_SECRET`）、`TDX_MODE=fixture` 於 `APP_ENV=production` 被拒、預設值（`LIVE_TTL_SEC`=60、`STATIC_TTL_SEC`=86400、`RATE_LIMIT_PER_MINUTE`=120、`PORT`=8080）、設定物件 `repr` 不含 secret
- [ ] T024 實作 `backend/app/config.py`（pydantic-settings 或手寫；quickstart §2 全部變數；secret 以 `SecretStr`）使 T023 通過
- [ ] T025 [P] 測試 `backend/tests/unit/test_cached_dataset.py`（FakeClock）：TTL 內回快取；過期 single-flight（並發 N 個 `get()` 只發 1 次取數）；TDX 失敗回舊快取並標 `stale_from_cache=True`；無舊快取拋 `UpstreamUnavailable`；失敗後 20 秒內不重試直接回舊快取（`now − failed_at < 20 s`）；`last_error` 不含機密
- [ ] T026 實作 `backend/app/infrastructure/clock.py`（`Clock` port＋SystemClock＋FakeClock）與 `backend/app/application/cached_dataset.py` 使 T025 通過
- [ ] T027 [P] 契約測試 `backend/tests/contract/test_tdx_adapters.py`：以 `backend/tests/fixtures/tdx_samples/*.json`（T001 產出）驗證四個 adapter 解析成 `Board`／`BoardMessage`／交流道／折線錨點，`dataTime` 依 T001 定案（根層 `UpdateTime` 或各筆最大值）、轉 Asia/Taipei；以 respx 驗證 token 取得、`expires_in − 300 s` 提前更新、401 時重取一次 token；樣本未就緒時 `pytest.skip("待 T001")` 並於報告列出
- [ ] T028 [P] **FR-056** 失敗記錄測試 `backend/tests/unit/test_logging_no_secrets.py`：以 respx 模擬 TDX 5xx／逾時／401／429，斷言 (1) 產生單行 JSON log `severity=WARNING`、`event=tdx_fetch_failed`，含 dataset、HTTP 狀態、耗時、是否沿用舊快取；(2) 全部 log 輸出（caplog＋stdout）不含測試注入的 `TDX_CLIENT_ID`／`TDX_CLIENT_SECRET` 值、access token 值、`Authorization` 字樣；(3) 例外訊息與 `/api/v1/health` 的 `upstream` 欄位亦不含上述值
- [ ] T029 實作 `backend/app/infrastructure/tdx_client.py`（httpx.AsyncClient、OIDC token 快取、429／5xx 單次失敗不重試風暴）、`backend/app/infrastructure/tdx_adapters.py`（四資料集 → 領域物件，輸出形狀同舊 `load_boards`／`load_places`／`load_polylines`／`load_live`）與 `backend/app/infrastructure/logging.py`（JSON 單行 stdout、遮罩 token／secret／Authorization）使 T027、T028 通過
- [ ] T030 實作 `backend/app/infrastructure/fake_tdx.py` `FakeTdxTransport`（research R-11）：由 `fixtures/prototype-v3/*.json` 生成 TDX 形狀回應——`EV[].src` 與 `BOARDS` 轉 Live CMS 訊息（看板位置解析自「北向 108.5K」字串）、`HW` 轉 Section、`SCN` 座標錨點產生 VD 靜態；`scenario_boards.json` 依啟用情境（A／B／D／H／I）注入、其他情境不注入；支援資料狀態控制（正常、更新失敗、從未取得、429、恢復、新增事件、事件解除）供整合測試與前端快照使用
- [ ] T031 實作 Application 層 `backend/app/application/master_data_service.py`（highways：label、shortLabel、directions、incDirection、minKm、maxKm、interchanges 依里程排序、elevatedRanges）、`status_service.py`（以國道切片回 dataTime、events、messages，兩個方向全部）、`geometry_service.py`（折線）
- [ ] T032 [P] 測試 `backend/tests/contract/test_openapi_contract.py`：四端點（`/api/v1/highways`、`/api/v1/highways/{highway}/status`、`/api/v1/geometry`、`/api/v1/health`）回應符合 `specs/001-freeway-road-status/contracts/openapi.yaml`（camelCase）；`highway ∉ {1,2,3,5}` 回 400 `INVALID_ARGUMENT`；無舊快取時 503 `UPSTREAM_UNAVAILABLE`；錯誤格式 `{code,message,details}`；API 不提供任何接收座標的參數（FR-007、R-5）
- [ ] T033 [P] 測試 `backend/tests/integration/test_transport.py`：速率限制（`RATE_LIMIT_PER_MINUTE` 超過回 429 `RATE_LIMITED`；IP 取 `X-Forwarded-For` 最右一段；limiter key LRU 上限 10,000）；安全標頭（`X-Content-Type-Options: nosniff`、CSP `default-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'`＋`CSP_EXTRA_SOURCES`、`Referrer-Policy: same-origin`、`Permissions-Policy: geolocation=(self)`）；`/docs`、`/redoc`、`/openapi.json` 在 production 回 404、development 可用；無 CORS 標頭；非 `/api` 路徑回 `index.html`（SPA fallback）、hash 資產 `Cache-Control: public, max-age=31536000, immutable`、`index.html` `no-cache`
- [ ] T034 實作 `backend/app/transport/{schemas.py,routers.py,errors.py,rate_limit.py,security_headers.py,request_log.py}` 與 `backend/app/main.py`（lifespan 背景預熱不阻塞就緒、依 `TDX_MODE` 注入 TdxClient 或 FakeTdxTransport、靜態檔與 SPA fallback、`/geometry` 的 `ETag`＋`Cache-Control: max-age=3600`）使 T032、T033 通過
- [ ] T035 整合測試 `backend/tests/integration/test_fixture_end_to_end.py`（FakeTdxTransport → API）：E1–E17、N1 的類別、國道、方向、層別、里程、nearFrom／nearTo、面數、summary 與 `fixtures/prototype-v3/events.json` 相同；`BOARDS` 中 `kind:'xhw'`（別條國道）不出現在 messages；**D-6**：啟用情境 B 時「注意車距 減速慢行」不出 API、已通過候選（情境 B 位置 −3–0 km 的 messages）只剩「注意側風 減速慢行」1 則（AC-P7）；未啟用情境時 S3-10 國 3 木柵→安坑的 messages 不含情境看板
- [ ] T036 撰寫前端假資料快照工具 `backend/tools/snapshot_api_fixtures.py`：以 `TDX_MODE=fixture` 啟動 app（TestClient），把各情境／資料狀態下 `/api/v1/highways`、`/api/v1/highways/{1,2,3,5}/status`、`/api/v1/geometry` 回應寫入 `frontend/src/services/fakes/snapshots/*.json`（檔名含情境，如 `status-3-scnA.json`、`status-1-added-jam.json`），並提交

### 前端：ports、fakes 與 domain 基礎（S1–S5 共用，服務 US1–US7）

- [ ] T037 [P] 定義 ports `frontend/src/services/ports.ts`（`ApiPort`、`GeolocationPort`（含 accuracy、heading、speed、錯誤碼 PERMISSION_DENIED／TIMEOUT／POSITION_UNAVAILABLE、不支援）、`SpeechPort`（speak、cancel、isSupported、onend）、`StoragePort`、`ClockPort`）與 `frontend/src/services/apiClient.ts`（唯一 fetch 出口，相對路徑 `/api/v1`；非 2xx 含 429／503／網路錯誤一律轉為 `FetchFailed`，FR-055）
- [ ] T038 [P] 瀏覽器 adapter `frontend/src/services/adapters/{geolocation.ts,speech.ts,storage.ts,clock.ts}`（geolocation：`timeout: 10000, maximumAge: 0, enableHighAccuracy: true`；方位角可用條件 `heading` 非 null／NaN 且 `speed` > 0，research R-7）
- [ ] T039 [P] 測試替身 `frontend/src/services/fakes/{fakeApi.ts,fakeGeolocation.ts,fakeClock.ts,fakeSpeech.ts,memoryStorage.ts,fixtureBootstrap.ts}`：讀 `window.__FIXTURE__`（定位情境 A–I／拒絕／不支援／逾時／精度差、資料狀態（正常、更新失敗起始 n 分鐘前、從未取得、429、恢復、新增事件、事件解除）、時鐘起點 08:45 Asia/Taipei 與推進、語音支援、收藏預設組 0／1／10 筆、storage 不可用／毀損）；`FakeSpeech` 記錄 speak／cancel 序列供斷言；`frontend/src/main.ts` 依 `import.meta.env.MODE !== 'production'` 且 `?fixture=1` 或 `__FIXTURE__` 才注入 fakes（production build 不含 fakes 模組）
- [ ] T040 [P] 單元測試 `frontend/tests/unit/format.spec.ts`：方向顯示（N 北向、S 南向、E 東向、W 西向）、里程格式（「31.2K」「106–100K」）、位置「里程起迄＋最近交流道」（FR-018，例「31–34K（安坑–中和）」）、`ageMin = floor((now − dataTime)/60s)`（不足 1 分鐘為 0）、資料時間「08:43（2 分鐘前）」Asia/Taipei（FR-009）、從未取得「—」
- [ ] T041 實作 `frontend/src/domain/format.ts` 與 `frontend/src/domain/categoryMeta.ts`（類別 key、名稱、token 色、圖示；`CATS` 顯示順序、`PRI` 播報順序，FR-010）使 T040 通過
- [ ] T042 **FR-013／FR-012／FR-014／FR-015** 狀態機單元測試 `frontend/tests/unit/resultMachine.spec.ts`（FakeClock；data-model §3.3）：loading／error／`ready(updating=true)` 時自動與手動觸發一律忽略且**不計為一次更新嘗試**（嘗試計數器不變、不呼叫 ApiPort）；成功 → ready 並回傳「重啟 60 s 計時」指令；error 不排程自動更新、只接受重試；更新失敗沿用舊資料、`failedSince ??= now`、dataTime 不動、計時重起算；手動重新整理也重起算；衍生值 `failBanner`、`stale = now − dataTime > 10 min` 可並存；fast-check 性質：任意事件序列下 updating 期間 ApiPort 呼叫數為 0
- [ ] T043 實作 `frontend/src/domain/resultMachine.ts`（純函式轉換）與 `frontend/src/stores/result.ts`（Pinia，包裝狀態機、60 s 計時以 ClockPort 排程、離開結果頁清除計時）使 T042 通過
- [ ] T044 [P] 實作 `frontend/src/stores/masterData.ts`（載入 `/api/v1/highways`，狀態 loading／ready／error 可重試，供 S1 選單與 S4 重疊段；`/api/v1/geometry` 僅於開始定位時載入）
- [ ] T045 [P] 實作 `frontend/src/stores/prefs.ts`（`selectedCats` 預設五類全選、`aheadKm: 1|3|5|10` 預設 1、`autoSpeak` 預設 false；記憶體保存、不持久化，data-model §3.5）

### 前端：路由與共用元件（S1–S5，UIC §0、§1）

- [ ] T046 [S1][S2][S3][S4] 路由 `frontend/src/router/index.ts`（UIC §0：`/` S1（`?mode=km` 里程子模式）、`/ahead` S2、`/route` S3（`hw`、`from`、`to`、`both` 或 `hw`、`dir`、`a`、`b`）、`/ahead/result` S4（無有效定位直接載入時導回 `/ahead`））與 `frontend/src/App.vue`；views 先建立空殼 `frontend/src/views/{HomeRouteView,HomeAheadView,RouteResultView,AheadResultView}.vue`（服務 US1–US7）
- [ ] T047 [P] [S1][S2][S3][S4][S5] 共用基礎元件（UIC §1）`frontend/src/components/{AppHeader,HomeTabs,AppButton,IconButton,HintText,Spinner,SkeletonLoader,FootNote,StatusBanner,EmptyState,ErrorState,AppToast,AppDialog,CategoryBadge}.vue`：`HomeTabs` `role=tablist` aria-label「首頁分頁」、選中 `aria-selected=true`；`AppButton` variant primary／default／danger／link、size md／sm、block；`StatusBanner` tone fail／warn；`FootNote` 文案「資料僅為看板顯示文字，無訊息不代表一定順暢」；`AppToast` `role=status aria-live=polite`；`AppDialog` 支援 `role=dialog|alertdialog`、Esc／點背景關閉；僅用 token（服務 US1–US7）
- [ ] T048 [P] 元件測試 `frontend/tests/unit/components/base.spec.ts`：上列元件的 aria 屬性、variant class、Esc 關閉 AppDialog、StatusBanner tone 對應 token class
- [ ] T049 E2E 骨架 `frontend/playwright.config.ts`（chromium、viewport 1440×900、webServer 啟動後端 `APP_ENV=test TDX_MODE=fixture` 與前端 preview）與 `frontend/e2e/helpers/fixture.ts`（`page.addInitScript` 設 `window.__FIXTURE__`、推進 FakeClock、讀 FakeSpeech 紀錄的 helper）、`frontend/e2e/helpers/regions.ts`（讀 `data-region` 序列）

**Checkpoint**: `cd backend && pytest` 全綠（含 SC-005 差分、FR-056）；`/api/v1/*` 在 fixture 模式可用；前端 fakes 可注入；可開始 user story。

---

## Phase 3: User Story 1 - 以交流道起迄查詢路段路況（Priority: P1）🎯 MVP

**Goal**: S1 交流道子模式選國道與起迄、自動推定方向、可勾雙向，查詢進 S3 看到結果；「← 修改查詢」還原。

**Independent Test**: 選國 1 頭份→新竹查詢，看到「國 1 北向 頭份→新竹」結果頁；勾選雙向後看到北向、南向兩區（AC-01、AC-03）。

### Tests for User Story 1（先寫、先失敗）

- [ ] T050 [P] [US1] 單元測試 `frontend/tests/unit/route.spec.ts`（data-model §3.8 `routeView`）：起迄先後推定方向（國 1 頭份→新竹＝北向，FR-020）；路段範圍篩選（含端點）、依行進方向排列刻度；事件排序 事故 > 障礙 > 壅塞 > 施工封閉管制 > 天候、同類由近到遠（FR-010）；`direction=None` 事件兩向都列；雙向兩區各自計算（FR-021）；國 1 汐止→林口平面／高架兩層都列（FR-003）；其他看板訊息只列範圍內；fast-check 性質：起迄互換後雙向兩區對調
- [ ] T051 [P] [US1] 單元測試 `frontend/tests/unit/queryStore.spec.ts`：引導文字序列「請先選擇國道」→「請選擇起點與終點交流道」→ 起迄相同「起點與終點需選不同交流道」且查詢 disabled（FR-022）；換國道清空起迄、保留雙向（FR-023）；`lastQuery` 還原（FR-024）；方向顯示「方向：—」／「方向：北向」／雙向「方向：雙向」（FR-061）；「改用路段查詢」重設規則（FR-035，供 US2 使用）
- [ ] T052 [US1] E2E `frontend/e2e/us1.spec.ts`：AC-01、AC-02、AC-03、AC-P4、AC-P27；AC-S5（主資料錯誤：查詢區錯誤說明＋「重試」、查詢 disabled、「前方路況」分頁與常用路段可用、重試成功恢復，FR-054）

### Implementation for User Story 1

- [ ] T053 [US1] 實作 `frontend/src/domain/route.ts`（`routeView`、方向推定、範圍與排序）使 T050 通過
- [ ] T054 [US1] 實作 `frontend/src/stores/query.ts`（HomeForm：`tab`、`mode`、ic 欄位、`lastQuery`；RouteQuery `{ mode: 'ic'; highway; from; to; both }`，from≠to）使 T051 通過
- [ ] T055 [P] [US1] [S1] 表單元件 `frontend/src/components/{ModeSwitch,SelectField,CheckboxField}.vue`（UIC §1；`ModeSwitch` `role=group` aria-label「查詢方式」、`aria-pressed`）
- [ ] T056 [US1] [S1] 首頁路段查詢 `frontend/src/views/HomeRouteView.vue` 交流道子模式（UIC §S1：區塊順序 `app-header` → `home-tabs` → `mode-switch` → `ic-form` → `favorites`（本 story 先放空殼 FavoritesPanel 佔位））：國道選單〔請選擇國道／國道 1 號／國道 2 號／國道 3 號／國道 5 號〕、起迄選單只列該國道交流道並依里程排序、方向列、雙向、查詢、HintText；`master-error` 區塊（G-5：「目前無法取得交流道資料」＋「重試」，FR-054）；截圖對照 S1-01、S1-02、S1-03、S1-09
- [ ] T057 [P] [US1] [S3] 結果呈現元件 `frontend/src/components/{ResultHeader,MileStrip,StripSegment,EventCard,BoardMessageList}.vue` 基本版（UIC §1、§S3：`ResultHeader` 含「← 修改查詢」、查詢條件「國 1 北向 頭份→新竹」／「國 1 雙向 頭份↔新竹」、資料時間、「重新整理」；`MileStrip` 「里程示意條」「行進方向 →」、刻度「頭份 110.4K」、色段 aria-label「壅塞 106–100K（頭份–新竹系統）」；`EventCard` 類別、層別「平面」「高架」、位置、摘要（收合狀態）；`BoardMessageList` 標題「其他看板訊息」）；類別色三處共用 `categoryMeta`
- [ ] T058 [US1] [S3] 路段結果頁 `frontend/src/views/RouteResultView.vue`（UIC §S3 區塊順序：`result-header` → `banners` → `result-grid`〔左欄 `category-tags`（US5 前先佔位）→ `broadcast`（US6 前先佔位）→ `mile-strip`；右欄 `events` → `other-messages`〕→ `foot`；雙向右欄分兩區各含區標題＋mile-strip＋events＋other-messages；≥960px 左欄 440px sticky、<960px 單欄）：由 URL 參數建立 RouteQuery、經 resultStore 載入 `/api/v1/highways/{hw}/status`、loading 顯示 SkeletonLoader、無事件「此範圍目前沒有狀況」（FR-041）、「← 修改查詢」回 `/` 並還原；截圖對照 S3-01、S3-02、S3-06、S3-07、S3-09

**Checkpoint**: US1 可獨立展示（MVP）：`npm run test` 與 `npx playwright test e2e/us1.spec.ts` 綠。

---

## Phase 4: User Story 2 - 以定位查詢前方路況（Priority: P1）

**Goal**: S2 定位流程（含各例外）、S4 前方結果（主範圍、更前方、已通過、其他看板訊息、距離切換、重疊註記）、結果頁更新週期重新定位與失敗分流。

**Independent Test**: 國 3 南向允許定位後按「開始定位」，看到「國 3 南向 約 31.2K（安坑附近）」與前方 1 公里內事件；拒絕定位時看到原因與「改用路段查詢」（AC-06、AC-07）。

### Tests for User Story 2（先寫、先失敗）

- [ ] T059 [P] [US2] 單元測試 `frontend/tests/unit/geometry.spec.ts`：`project`／`locate` 對 `frontend/tests/unit/fixtures/legacy_geometry_expected.json`（T006 產出）差分一致；距主線 > 150 m 判離道；情境 A 座標 → 國 3 約 31.2K（安坑附近）、情境 I → 約 40.0K（土城附近）；fast-check 性質：折線上任一點投影距離 ≈ 0
- [ ] T060 [P] [US2] 單元測試 `frontend/tests/unit/direction.spec.ts`：方位角與折線方位差 ≤ 60° 為里程遞增方向、≥ 120° 為遞減、其餘視為無方位角；兩點投影里程差 ≥ 0.1 km 判方向、不足判不出（FR-030，research R-3 g）；國 2 為 E／W
- [ ] T061 [P] [US2] 單元測試 `frontend/tests/unit/ahead.spec.ts`（`aheadView`）：主範圍含端點「位於此段內」（單點事件里程等於目前位置也算、越過終點移出，FR-032）；更前方＝查詢距離外、前方 20 km 內最近一件（FR-031）；已通過＝−3–0 km 且只列五類訊息（含事件來源原文），情境 B 已通過 1 則（D-6、AC-P7）；其他看板訊息只列前方 0–N km、切距離增減；情境 A 1／10／3 公里主區結果；32.0K 時 E9 位於此段內、32.2K 時 E9 移出並列於已通過（AC-P18）
- [ ] T062 [P] [US2] **FR-060** 單元測試 `frontend/tests/unit/overlap.spec.ts`：國 1 且里程落在 `elevatedRanges` 內 → `overlap=true`；範圍外 → false；非國 1 → false；與有無事件無關（事件清單空與非空結果相同）；端點含入
- [ ] T063 [US2] 狀態機單元測試 `frontend/tests/unit/locateMachine.spec.ts`（FakeGeolocation＋FakeClock；data-model §3.4）：FR-034 主流程與例外（不支援直接 unsupported；被拒、不在國道先經 acquiring(position)；無方位角 → acquiring(direction)，6 s 後第二次取位；位移不足自動再取一次仍不足 → pickDirection）；FR-037（單次取位逾時 10 s、POSITION_UNAVAILABLE、初次 accuracy > 150 m → unavailable）；FR-036／FR-059（離開分頁、點分頁、「← 結束前方路況」→ idle，取消進行中取位且之後不會自行進 located）；AC-S9（結果頁停等位移 < 100 m 沿用方向、不進 pickDirection）
- [ ] T064 [P] [US2] **FR-038(b)** 離道計數單元測試 `frontend/tests/unit/locateMachine.offroad.spec.ts`：有效離道（accuracy ≤ 150 m 且距主線 > 150 m）→ `offRoadStreak` 1、留在結果頁並 `locFailedSince ??= lastFixAt`；再一次有效離道 → offRoad；中間夾無效定位（逾時、取不到、accuracy > 150 m）**不重置也不計入**（R-8 #1）；有效在道上 → 歸零並移除標示；權限撤銷 PERMISSION_DENIED → denied
- [ ] T065 [P] [US2] **FR-057** 跨國道重判方向單元測試 `frontend/tests/unit/locateMachine.crosshw.spec.ts`：同國道沿用已判定方向；落在另一條國道且有方位角 → 以方位角重判；無方位角 → 以與上一個有效定位的位移重判；判不出 → pickDirection，且回傳「停止自動更新、重新定位與播報」指令（R-8 #3）
- [ ] T066 [P] [US2] **FR-058** 定位失敗 n 單元測試 `frontend/tests/unit/locateFailMinutes.spec.ts`（FakeClock）：n＝`floor((now − lastFixAt)/60s)` 自上次成功定位起算；不足 1 分鐘為 0；隨時間遞增；手動重新整理也走重新定位，暫時失敗且距上次成功不足 1 分鐘時出現 n＝0（R-8 #2）；下次成功即移除
- [ ] T067 [US2] E2E `frontend/e2e/us2.spec.ts`：AC-06、AC-07、AC-08、AC-P6（只驗主區與摘要首句，摘要全文於 US6 驗）、AC-P7、AC-P8、AC-P9、AC-P10、AC-P11、AC-P12、AC-P13、AC-P14、AC-P15、AC-P16、AC-P17、AC-P18、AC-S1、AC-S2、AC-S3、AC-S8、AC-S9；**FR-060 E2E**：情境 D（S4-09）顯示「此處平面與高架重疊，兩層事件都會列出」，情境 A（國 3）不顯示，國 1 重疊段外不顯示

### Implementation for User Story 2

- [ ] T068 [P] [US2] 實作 `frontend/src/domain/geometry.ts`（`project`、`locate`、150 m 離道、`overlap` 判定依 `elevatedRanges`）使 T059、T062 通過
- [ ] T069 [P] [US2] 實作 `frontend/src/domain/direction.ts` 使 T060 通過
- [ ] T070 [P] [US2] 實作 `frontend/src/domain/ahead.ts`（`aheadView`、`aheadDist`（移植 `cmd_ahead.ahead_dist`：0＝位於此段內含端點、負＝已通過））使 T061 通過
- [ ] T071 [US2] 實作 `frontend/src/domain/locateMachine.ts`（常數：逾時 10 s、間隔 6 s、方向門檻 0.1 km、離道 150 m、精度 150 m）與 `frontend/src/stores/locate.ts`（`located` 含 `pos`、`lastFixAt`、`locFailedSince`、`offRoadStreak: 0 | 1`）使 T063、T064、T065、T066 通過
- [ ] T072 [P] [US2] [S2] `frontend/src/components/LocatePanel.vue`（UIC §S2 狀態表逐字：idle「按下後才會要求定位權限，用於判定你所在的國道、里程與行進方向」＋「開始定位」；acquiring「正在取得位置…」／「正在判定行進方向…」＋Spinner；denied「無法取得位置：你未允許定位權限」＋附註「請先於瀏覽器允許定位」；unavailable「無法取得位置：目前無法取得位置」無附註（D-1）；unsupported「此瀏覽器不支援定位」只有「改用路段查詢」；offRoad「目前不在支援的國道上」；pickDirection「已定位在國 3 約 31.2K，但無法判定行進方向，請選擇：」＋方向鍵（國 2 東向／西向）＋「改用路段查詢」）
- [ ] T073 [US2] [S2] 首頁前方路況 `frontend/src/views/HomeAheadView.vue`（UIC §S2 區塊順序 `app-header` → `home-tabs` → `locate-panel`）：點「前方路況」分頁一律回 idle、離開分頁取消定位（FR-036）；「改用路段查詢」呼叫 queryStore 重設並導向 `/`（FR-035，S1-07、S1-08）；located 時導向 `/ahead/result`；截圖對照 S2-01～S2-06（S2-07 不實作，D-3）
- [ ] T074 [P] [US2] [S4] `frontend/src/components/{DistanceSegmented,PassedList}.vue`（UIC §1、§S4：「前方距離」＋「1 公里」「3 公里」「5 公里」「10 公里」`role=group`；`PassedList` 標題「已通過」、列「已通過」標籤＋「0.2 公里前」＋「國 3 南向 31.0K」＋原文）
- [ ] T075 [US2] [S4] 前方結果頁 `frontend/src/views/AheadResultView.vue`（UIC §S4 區塊順序：`result-header`（「← 結束前方路況」、位置「國 3 南向 約 31.2K（安坑附近）」、重疊註記、資料時間＋重新整理、DistanceSegmented）→ `banners`（含「定位失敗，顯示 n 分鐘前的位置」，tone fail，D-2）→ `result-grid`〔左欄 `category-tags` → `broadcast` → `mile-strip`（「目前位置 31.2K」「前方 1 公里 32.2K」、重疊段層別列）；右欄 `main-heading`「前方 N 公里內」→ `events`（距離「前方 0.8 公里」／「位於此段內」）→ `ahead-beyond`「更前方」（距離「前方 8 公里」；無則隱藏）→ `other-messages` → `passed`〕→ `foot`）；無事件「前方 N 公里內沒有狀況」；更新週期（自動與手動）先重新定位再取資料，取資料失敗時位置仍前進（FR-033）；「← 結束前方路況」→ idle 並停止計時與定位（FR-059）；截圖對照 S4-01、S4-03、S4-06、S4-07、S4-08、S4-09、S4-12

**Checkpoint**: US1＋US2 皆可獨立運作；`e2e/us2.spec.ts` 綠。

---

## Phase 5: User Story 3 - 檢視路況查詢結果（Priority: P1）

**Goal**: S3／S4 共用的資料狀態（自動／手動更新、錯誤、更新失敗、資料過舊、新事件提示、事件消失）與示意條點色段、事件卡展開。

**Independent Test**: 國 1 北向頭份→新竹查詢，示意條壅塞色段、點色段展開看到「3 面看板」與 3 則原文；模擬更新失敗與從未取得資料，確認標示與「重試」（AC-09、AC-10、AC-12、AC-P20）。

### Tests for User Story 3（先寫、先失敗）

- [ ] T076 [P] [US3] 單元測試 `frontend/tests/unit/eventDiff.spec.ts`：前後 Snapshot 以 Event.id diff 出新事件（FR-017）、消失事件移除不保留歷史（S3-22）；展開狀態以 id 保存，跨更新與篩選保留（FR-040）
- [ ] T077 [P] [US3] 單元測試 `frontend/tests/unit/updateCycle.spec.ts`（FakeClock＋FakeApi）：每 60 s 自動更新、完成後（含手動）重新計時（FR-012）；更新中不清空畫面；AC-P22 序列（最後成功 2 分鐘前、每分鐘失敗共 9 次：第 8 次 n＝10 無過舊、第 9 次 n＝11 加過舊、恢復後全部移除）；429 視同失敗（FR-055：從未取得 → error、已有資料 → 更新失敗）
- [ ] T078 [US3] E2E `frontend/e2e/us3.spec.ts`：AC-09、AC-10、AC-11、AC-12、AC-P19、AC-P20、AC-P22、AC-S6；S3-22 事故解除卡片移除；新事件底色 `--ds-dur-new` 存在後淡出；錯誤狀態頁首無「重新整理」、只有「重試」（FR-014）

### Implementation for User Story 3

- [ ] T079 [P] [US3] 實作 `frontend/src/domain/eventDiff.ts` 使 T076 通過
- [ ] T080 [US3] 實作 `frontend/src/composables/useUpdateCycle.ts`（S3／S4 共用：自動 60 s、手動重新整理、離開結果頁停止；S4 時先呼叫 locateStore 重新定位；回報觸發來源 auto／manual 供 US6 自動播報判斷）使 T077 通過
- [ ] T081 [US3] [S3][S4] 結果頁資料狀態呈現（UIC §S3、§S4 `banners`、`error`、`loading`、`result-header`）：`ResultHeader` 資料時間「資料時間 08:43（2 分鐘前）」、從未取得「資料時間 —」、過舊時警示色 token、錯誤狀態隱藏「重新整理」；`banners` 「更新失敗，顯示 n 分鐘前的資料」（fail 在上）與「資料可能過舊」（warn）可並存，n 與頁首括號同步遞增；`ErrorState`「目前無法取得路況資料」＋「重試」取代 tags 以下；修改 `frontend/src/views/RouteResultView.vue`、`frontend/src/views/AheadResultView.vue`、`frontend/src/components/ResultHeader.vue`；截圖對照 S3-01、S3-13～S3-17、S4-04、S4-13
- [ ] T082 [US3] [S3][S4] 事件卡與示意條互動（UIC §S3 `events`、`mile-strip`）：`EventCard` 「展開原文」／「收合原文」、「3 面看板」、原文列「國 1 北向 111.2K」＋原文（Vue 插值輸出）、新事件底色動畫用 `--ds-dur-new`；`MileStrip` 點色段 → 捲動到並展開、高亮對應卡（FR-039）；修改 `frontend/src/components/{EventCard,MileStrip,StripSegment}.vue`；截圖對照 S3-03、S3-22

**Checkpoint**: P1 三個 story 完成；`e2e/us1～us3` 綠，可作為第一個可部署版本。

---

## Phase 6: User Story 4 - 以里程範圍查詢路段路況（Priority: P2）

**Goal**: S1 里程子模式（國道 → 方向 → 起迄里程、即時最近交流道、範圍檢核），查詢進 S3「國 5 南向 15–30K」。

**Independent Test**: 國 5 南向輸入 30 與 15 查詢，看到「國 5 南向 15–30K」；輸入 60 離開欄位看到範圍錯誤且查詢不可按（AC-04、AC-05）。

### Tests for User Story 4（先寫、先失敗）

- [ ] T083 [P] [US4] 單元測試 `frontend/tests/unit/km.spec.ts`：`sanitizeKm` 只接受數字與小數點、即時截一位小數（12.345 → 12.3，FR-026）；起迄順序不限取小到大；範圍 [0, maxKm]（maxKm 由主資料，國 5 0–54.2）；最近交流道（FR-028，國 5 12.3 → 坪林）；引導文字依序「請先選擇國道」「請選擇方向」「請填入起點與終點里程」「里程超出範圍，請修正」「起迄里程需不同」（FR-025、FR-027、FR-029）；換國道清空方向與里程（FR-025）；國 2 方向選項東向／西向；km RouteQuery `{ mode: 'km'; highway; direction; a; b }` 一位小數
- [ ] T084 [US4] E2E `frontend/e2e/us4.spec.ts`：AC-04、AC-05、AC-P28、AC-P29

### Implementation for User Story 4

- [ ] T085 [US4] 實作 `frontend/src/domain/km.ts` 並擴充 `frontend/src/stores/query.ts` 的 km 欄位（含 `touchedA/B`：離開欄位後才顯示紅框，FR-027）使 T083 通過
- [ ] T086 [P] [US4] [S1] `frontend/src/components/{RadioGroupField,KmInput}.vue`（UIC §1：`fieldset` legend「方向」；`KmInput` 輸入框＋後綴「K」、placeholder「例如 15」／「例如 30」、欄位說明「最近交流道：坪林」、錯誤「超出國道 5 號里程範圍（0–54.2K）」紅框用 `--err`）
- [ ] T087 [US4] [S1] 修改 `frontend/src/views/HomeRouteView.vue` 加入 `km-form`（UIC §S1 `km-form`；`?mode=km`）；超出範圍輸入當下查詢 disabled、離開欄位才出紅框；截圖對照 S1-04、S1-05
- [ ] T088 [US4] [S3] 修改 `frontend/src/views/RouteResultView.vue` 與 `frontend/src/domain/route.ts` 支援 `/route?hw=5&dir=S&a=30&b=15`：標題「國 5 南向 15–30K」、範圍取小到大、「← 修改查詢」還原里程子模式（FR-024）；截圖對照 S3-21

**Checkpoint**: US4 可獨立驗證；`e2e/us4.spec.ts` 綠。

---

## Phase 7: User Story 5 - 依類別篩選事件（Priority: P2）

**Goal**: S3／S4 類別標籤列篩選示意條、事件卡與「更前方」，件數只計主範圍，篩選跨更新與重新查詢保留。

**Independent Test**: 事故 1、壅塞 2 的結果頁取消「壅塞」，示意條與列表只剩事故、壅塞標籤仍顯示 2 件且為未選；自動更新後仍未選（AC-13、AC-14）。

### Tests for User Story 5（先寫、先失敗）

- [ ] T089 [P] [US5] 單元測試 `frontend/tests/unit/filter.spec.ts`：件數只計主範圍、雙向兩向合計（FR-043）；未選類別從示意條與卡片移除但件數保留；更前方先篩選再取最近一件、篩選後無事件隱藏（情境 D 取消施工封閉管制後更前方改 E8 天候，S4-10）；空狀態種類：「此範圍目前沒有狀況」vs「篩選的類別目前沒有狀況」vs「未選擇任何類別」（前方「前方 N 公里內，篩選的類別目前沒有狀況」），雙向各區分別判斷（FR-041、FR-044）
- [ ] T090 [US5] E2E `frontend/e2e/us5.spec.ts`：AC-13、AC-14、AC-P2（只驗畫面篩選與件數；結論句於 US6 驗）、AC-P23（畫面部分）；S4-10、S4-11；重新查詢後篩選保留

### Implementation for User Story 5

- [ ] T091 [US5] 實作 `frontend/src/domain/filter.ts` 並接入 `routeView`／`aheadView` 使 T089 通過
- [ ] T092 [P] [US5] [S3][S4] `frontend/src/components/{CategoryTagBar,CategoryTag}.vue`（UIC §1、§S3 `category-tags`：`role=group`、`button.tag[aria-pressed]`＋件數膠囊；事故／障礙／壅塞／施工封閉管制／天候；選中時件數膠囊底 `--ds-count-bg`）
- [ ] T093 [US5] [S3][S4] 修改 `frontend/src/views/RouteResultView.vue`、`frontend/src/views/AheadResultView.vue`、`frontend/src/components/EmptyState.vue`：接 prefsStore `selectedCats`；EmptyState「未選擇任何類別」＋「全選」（雙向兩區各一組）；截圖對照 S3-04、S3-08、S3-11、S3-12、S4-10、S4-11

**Checkpoint**: US5 可獨立驗證；`e2e/us5.spec.ts` 綠。

---

## Phase 8: User Story 6 - 語音播報路況摘要（Priority: P3）

**Goal**: 摘要組句（＝播報文字）、播報／停止、自動播報新事件、停止時機、不支援語音。

**Independent Test**: 前方結果頁（3 公里、範圍內有事故）按「播報」，聽到「前方 3 公里有事故。」開頭且按鈕變「停止」；開自動播報後自動更新新增壅塞會唸出，手動重新整理不唸（AC-15、AC-16、AC-17）。

### Tests for User Story 6（先寫、先失敗）

- [ ] T094 [P] [US6] 單元測試 `frontend/tests/unit/summary.spec.ts`（`composeSummary`，FR-045～FR-047）：ui-contracts §S3／§S4「摘要文字範例」全部逐字相等（S3-02、S3-07 雙向、S3-08、S3-09、S3-15「這是 12 分鐘前的資料。」、S3-10、S3-11、S4-01、S4-07、S4-08、S4-09、S4-12、AC-P1、AC-P2 兩句、AC-P5、AC-P6 三種開頭、AC-P18「你正位於 32K 安坑的事故路段。」、AC-P22「這是 11 分鐘前的資料。」、AC-P23）；播報順序 事故 > 壅塞 > 障礙 > 施工封閉管制 > 天候；最多三件、同類併一句；「你正位於…」排最前並計入三件；國 1 層別置於里程前；天候以看板內容稱呼（「濃霧路段」）；更前方不佔名額另一句；fast-check 性質：只含篩選中類別、事件句數 ≤ 3（不含更前方句）
- [ ] T095 [P] [US6] 單元測試 `frontend/tests/unit/autoSpeak.spec.ts`（`newEventsForAutoSpeak`，FR-048）：只取主範圍且篩選中類別的新事件；更前方或未選類別不唸；觸發來源 manual 不唸；AC-P24 文字「新狀況，前方不到 1 公里，32.3 到 33.6K 安坑到中和塞車。」；摘要維持「新狀況，…」直到下次更新或篩選、距離變更
- [ ] T096 [P] [US6] **FR-049** 單元測試 `frontend/tests/unit/broadcastController.spec.ts`（BroadcastController＋FakeSpeech）：播報中切換篩選 → 立即 `cancel`；切換前方距離 → 立即 `cancel`；離開結果頁（route leave、「← 結束前方路況」）→ 立即 `cancel`；`speak` 後按鈕狀態 speaking、`onend` 後回 idle；FakeSpeech `isSupported=false` 時控制器回報 hidden（按鈕與開關不渲染）；全部類別取消時播報 disabled（FR-046）
- [ ] T097 [US6] E2E `frontend/e2e/us6.spec.ts`：AC-15、AC-16、AC-17、AC-P1、AC-P2（結論句）、AC-P3、AC-P5、AC-P23（摘要與播報不可按）、AC-P24、AC-P25、AC-P26；**FR-049 E2E**：播報中切篩選、切距離、離開結果頁，FakeSpeech 記錄立即出現 cancel；S3-19 不支援語音隱藏按鈕與開關、只留摘要文字；AC-S8 結束前方路況後不再播報

### Implementation for User Story 6

- [ ] T098 [US6] 實作 `frontend/src/domain/summary.ts`（`composeSummary`、`newEventsForAutoSpeak`）使 T094、T095 通過
- [ ] T099 [US6] 實作 `frontend/src/services/broadcastController.ts`（包 SpeechPort；監聽 prefs 篩選／距離變更與 route leave 即 cancel）使 T096 通過
- [ ] T100 [P] [US6] [S3][S4] `frontend/src/components/BroadcastBar.vue`（UIC §1、§S3 `broadcast`：「播報」／「停止」、開關「有新狀況自動播報」（預設關、路段與前方共用、離開結果頁不重置）、標籤「播報摘要」＋`p.bc-sum` 摘要文字；不支援語音時隱藏按鈕與開關）
- [ ] T101 [US6] [S3][S4] 修改 `frontend/src/views/RouteResultView.vue`、`frontend/src/views/AheadResultView.vue`：接 BroadcastBar、摘要、自動播報（useUpdateCycle 的 auto 觸發才唸）；截圖對照 S3-18、S3-19、S4-02、S4-05

**Checkpoint**: US6 可獨立驗證；`e2e/us6.spec.ts` 綠。

---

## Phase 9: User Story 7 - 收藏常用路段（Priority: P3）

**Goal**: S3 收藏（S5 對話框）、S1 常用路段列表一鍵重查、改名、刪除；本機儲存容錯。

**Independent Test**: 查國 1 北向頭份→新竹後收藏為「回新竹」，回首頁看到該筆並點它直接進結果頁；滿 10 筆時收藏不可按並提示上限（AC-18、AC-19、AC-20）。

### Tests for User Story 7（先寫、先失敗）

- [ ] T102 [P] [US7] 單元測試 `frontend/tests/unit/favorites.spec.ts`（domain，data-model §3.1、§3.6）：同一筆判定（ic 雙向 {from,to} 無序相等、ic 非雙向有序相等、km 的 highway、direction 相等且 {a,b} 無序相等，FR-052）；預設名稱「國 1 北向 頭份→新竹」、雙向「國 1 雙向 頭份↔新竹」、里程「國 5 南向 15–30K」（FR-050）；名稱「1–20 字（trim 後）」驗證
- [ ] T103 [US7] **FR-051 改名／刪除**、FR-053 單元測試 `frontend/tests/unit/favoritesStore.spec.ts`（MemoryStorage；localStorage key `"freeway.favorites.v1"`，值 `{ version: 1, items: Favorite[] }`）：新增、上限 10 筆；**改名**：1–20 字可存、空名（trim 後）不可存、超過 20 字被拒，改名後列表名稱與計數「n / 10」正確；**刪除**：需確認——取消不刪、確定才刪，計數遞減，刪到 0 筆列表顯示「查詢路段後可按收藏」；storage 不可用或整體 JSON 解析失敗 → 0 筆；`items` 個別不通過 schema 者丟棄、保留其餘最多 10 筆（AC-S7「2 / 10」）；寫入失敗（QuotaExceeded、SecurityError）不新增並回傳失敗
- [ ] T104 [US7] E2E `frontend/e2e/us7.spec.ts`：AC-18、AC-19、AC-20、AC-P21、AC-P30、AC-S4、AC-S7；**FR-051 E2E 改名**：S1 點「改名：通勤」→「修改名稱」對話框預填目前名稱 → 改為「上班」儲存，列表顯示「上班」、計數不變；清空時「儲存」disabled；**FR-051 E2E 刪除**：點「刪除：通勤」→「確定刪除「通勤」？」按「取消」仍在、再按「刪除」後消失、計數遞減，刪到 0 筆顯示「查詢路段後可按收藏」

### Implementation for User Story 7

- [ ] T105 [P] [US7] 實作 `frontend/src/domain/favorites.ts` 使 T102 通過
- [ ] T106 [US7] 實作 `frontend/src/stores/favorites.ts`（StoragePort；`Favorite = { id; name /* 1–20 字 */; query: RouteQuery; createdAt }`）使 T103 通過
- [ ] T107 [P] [US7] [S5] 對話框 `frontend/src/components/{FavoriteNameDialog,ConfirmDialog}.vue`（UIC §S5：新增「收藏路段」與改名「修改名稱」`role=dialog`、條件列、欄位「名稱」maxlength 20、「取消」「儲存」，清空時「儲存」disabled、Enter 儲存（空名不儲存）、Esc／點背景取消、寫入失敗對話框內提示「儲存失敗，請稍後再試」（G-4）；刪除確認 `role=alertdialog`「確定刪除「通勤」？」＋「取消」「刪除」（danger））；截圖對照 S5-01～S5-05
- [ ] T108 [P] [US7] [S1] `frontend/src/components/{FavoritesPanel,FavoriteItem}.vue`（UIC §S1 `favorites`：標題「常用路段」、計數「n / 10」、每筆名稱＋條件（「通勤」「國 3 南向 木柵→安坑」）＋IconButton「改名：<名稱>」「刪除：<名稱>」、註記「收藏存在本機瀏覽器」、無收藏「查詢路段後可按收藏」）並替換 `frontend/src/views/HomeRouteView.vue` 的佔位；點名稱直接查詢進 S3（FR-051）；截圖對照 S1-06、S1-10
- [ ] T109 [US7] [S3] 修改 `frontend/src/components/ResultHeader.vue`、`frontend/src/views/RouteResultView.vue`：「收藏」／「已收藏」（disabled）、滿 10 筆「收藏」disabled＋`fav-hint`「常用路段已達 10 筆上限，請先刪除」、錯誤狀態仍可收藏（FR-052）、儲存成功 Toast「已加入常用路段」；截圖對照 S3-05、S3-10、S3-17、S3-20

**Checkpoint**: 全部 user story 完成；`npm run e2e` 全綠（SC-004：59 項 AC）。

---

## Phase 10: Polish & Cross-Cutting Concerns

**Purpose**: Prototype 並列比對、憑證外洩檢查、容器與部署說明、效能與窄螢幕驗證。

- [ ] T110 [P] 截圖索引對照 `frontend/e2e/helpers/screens.ts`：handoff「截圖索引」57 列中排除 S2-07（D-3）的 **56 列**，每列：檔名（同 `prototype/screens/` 檔名）、路由、`__FIXTURE__` 設定、到達該狀態的操作步驟、預期 `data-region` 序列（UIC §S1～§S5 區塊順序）、逐字文案斷言清單（UIC 文案表）、已登記偏離（D-1、D-2、D-6：S4-07 已通過 1 則）
- [ ] T111 **SC-007** Prototype 並列比對 E2E `frontend/e2e/compare.spec.ts`（research R-12）：依 T110 逐列重現 56 個狀態，viewport 1440×900、full-page 截圖輸出 `test-results/compare/<同名>.png`；DOM 斷言區塊順序與逐字文案；像素差不判失敗（供 validator 並列目視）；`npm run e2e:compare` 執行並在結尾斷言 `test-results/compare/` 下恰有 56 張圖
- [ ] T112 **FR-007** 前端無憑證驗證 `frontend/e2e/no-credentials.spec.ts`＋`frontend/scripts/check-dist-secrets.mjs`：(1) `npm run build` 後掃 `frontend/dist/**` 不含 `tdx.transportdata.tw`、`client_secret`、`client_id`、`TDX_`、`Bearer`，且若環境有設 `TDX_CLIENT_ID`／`TDX_CLIENT_SECRET` 則不含其值；(2) Playwright 走完 US1、US2、US4 主要流程，記錄全部 request：主機皆為同源、無 `Authorization` header、無任何請求帶座標參數（lat／lon）；全部 response body 與 header 不含上列字串；接入 `npm run lint`
- [ ] T113 [P] 窄螢幕驗證（G-1、FR-019）`frontend/e2e/responsive.spec.ts`：420px、960px 寬度下 S1、S3、S4 主要流程可完成、結果頁單欄依區塊順序堆疊、≤420px 時 h1 為 `--ds-fs-h2` 對應尺寸
- [ ] T114 [P] 效能檢查（SC-002、R-9）`backend/tests/integration/test_perf.py`：fixture 模式快取命中時 `/api/v1/highways/{1,2,3,5}/status` 連續 200 次 p95 < 150 ms、gzip 後回應 < 50 KB；`request_log` 含 `data_age_sec`（SC-001 抽查用）
- [ ] T115 多階段 `Dockerfile`（node 22 建置 `frontend/dist` → python 3.12-slim runtime，複製 dist 至 FastAPI 靜態目錄；非 root 使用者；`PORT` 環境變數；不 COPY `.env`）、`.dockerignore`（`.env*`、`node_modules`、`.venv`、`test-results`）與 `compose.yaml`（單服務、`env_file: .env`、埠 8080）；驗證 `docker compose up --build` 後 `/api/v1/health` 200、`/` 回 SPA（以 `TDX_MODE=fixture`、`APP_ENV=development`）
- [ ] T116 撰寫 Cloud Run 部署說明 `README.md`「部署（Cloud Run）」章節（quickstart §8）：Secret Manager 建立 `tdx-client-id`、`tdx-client-secret`（由使用者自行輸入，不寫入 repo）、`gcloud run deploy tw-freeway-cms --source . --region asia-east1 --min-instances 0 --max-instances 1 --concurrency 80 --set-env-vars APP_ENV=production --set-secrets ...`、部署後驗證清單（`/api/v1/health` 200、`/docs` 404、`nosniff` 與 CSP 標頭、手機開 run.app 完成主要流程，SC-003、SC-006）、max-instances=1 的理由（C-5）；**本任務只寫說明，不執行部署**
- [ ] T117 依 `specs/001-freeway-road-status/quickstart.md` §5 全部指令與 §6 手動走查 9 項逐一執行並記錄結果（fixture 模式）；`npm run lint && npm run typecheck`（含無寫死色碼、`vue/no-v-html`、dist 憑證掃描）全綠
- [ ] T118 真實 TDX 端到端冒煙（quickstart §7）：**需使用者提供** `TDX_CLIENT_ID`／`TDX_CLIENT_SECRET` 環境變數（只在 shell 設定，不寫入檔案）；以 `TDX_MODE=live` 啟動，驗證四條國道交流道數 > 0、國 5 `maxKm` ≈ 54.2、`dataTime` 與現在差 ≤ 2 分鐘（SC-001）、log 無 token；交流道里程與 fixture 不符時列出差異交主對話登記偏離（research R-11），不改資料
- [ ] T119 彙整實作期間發現的來源差異（T001 的 R-2 待回寫清單、T118 的 fixture 不符、比對 E2E 的版面差異）為清單交主對話，供 sdd-harness 完成報告整理 `handback-to-sa.md`（source-package §6）；本任務不修改 spec.md／plan 產物

> **實際部署（不列為自動執行任務，需使用者確認）**：`gcloud run deploy` 會建立／更新雲端資源並產生費用，implement 階段**不得自動執行**。由使用者確認 GCP 專案、Secret Manager 金鑰已建立後，依 T116 的 README 章節手動執行或明示授權後執行。

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup（Phase 1）**：無前置。T001 為第一個任務；需使用者金鑰，未提供時標阻塞、其餘 Setup 照做（T027 屆時 skip）。
- **Foundational（Phase 2）**：依賴 Setup（T005、T006、T003、T004、T007）；**阻塞所有 user story**。
- **US1（P1）**：Foundational 後即可開始；MVP。
- **US2（P1）**：Foundational 後；`改用路段查詢`（FR-035）使用 US1 的 queryStore 與 S1（T054、T056），可先以 queryStore 介面並行開發。
- **US3（P1）**：依賴 US1 的 S3（T058、T057）與 US2 的 S4（T075）殼層；資料狀態機已在 Foundational（T043）。
- **US4（P2）**：依賴 US1（S1、S3、queryStore）。
- **US5（P2）**：依賴 US1／US2 結果頁（S3、S4）；可與 US4 並行。
- **US6（P3）**：依賴 US3（T080 的 auto／manual 觸發來源）與 US5（篩選變更即停止）。
- **US7（P3）**：依賴 US1（S1、S3）；與 US5／US6 可並行。
- **Polish**：依賴全部 story；T111 需 S1～S5 全部畫面。

### Within Each User Story

- 「測試」小節先寫且先失敗（§CP-4），再做「實作」；domain → store → 元件 → view；E2E 最後轉綠。
- 同檔案的多個任務依序（例：`RouteResultView.vue` 在 US1、US3、US4、US5、US6、US7 皆有修改，須依 phase 順序）。

### Parallel Opportunities

- Setup：T003、T004、T006、T007、T008 可並行（T005 需 T004 的 Playwright）。
- Foundational：後端 7 個 domain 測試可並行；前端 T037、T038、T039、T044、T045 可並行；後端與前端兩條線可並行（T036 需後端完成）。
- US2：T059、T060、T061、T062、T064、T065、T066 可並行；T068、T069、T070 可並行。
- US4 與 US5、US7 在 US1 完成後可由不同人並行（注意 `RouteResultView.vue`、`HomeRouteView.vue` 合併衝突）。

## Parallel Example: User Story 2

```bash
# 測試先行（並行）
Task: "T059 frontend/tests/unit/geometry.spec.ts"
Task: "T061 frontend/tests/unit/ahead.spec.ts"
Task: "T062 frontend/tests/unit/overlap.spec.ts"
Task: "T064 frontend/tests/unit/locateMachine.offroad.spec.ts"
Task: "T065 frontend/tests/unit/locateMachine.crosshw.spec.ts"
Task: "T066 frontend/tests/unit/locateFailMinutes.spec.ts"
# domain 實作（並行）
Task: "T068 frontend/src/domain/geometry.ts"
Task: "T069 frontend/src/domain/direction.ts"
Task: "T070 frontend/src/domain/ahead.ts"
```

## Implementation Strategy

### MVP First（US1）

1. Phase 1 Setup（T001 先跑；缺金鑰則標阻塞）→ 2. Phase 2 Foundational → 3. Phase 3 US1 → **停下驗證** `e2e/us1.spec.ts`。

### Incremental Delivery

1. Setup＋Foundational → 後端 API 與差分測試就緒。
2. US1 → MVP；US2 → 前方路況；US3 → 資料狀態完整（P1 完成，可部署第一版，部署需使用者確認）。
3. US4、US5（P2）→ US6、US7（P3）→ Polish（並列比對 56 狀態、FR-007 檢查、容器）。

## 必列測試對照（plan「測試對照（必列項）」＋額外要求）

| 對象 | 測試任務 |
|---|---|
| FR-049 播報停止 | T096（單元）、T097（E2E） |
| FR-051 改名 | T103（單元）、T104（E2E） |
| FR-051 刪除 | T103（單元）、T104（E2E） |
| FR-057 跨國道重判方向 | T065 |
| FR-058 定位失敗 n | T066 |
| FR-060 重疊註記 | T062（單元）、T067（E2E S4-09） |
| FR-038(b) 離道計數 | T064 |
| SC-005 判讀一致 | T015（差分＋hypothesis）、T006 |
| FR-013 更新守衛 | T042 |
| FR-056 失敗記錄不含憑證 | T028 |
| FR-007 前端無憑證 | T112、T032（無座標參數） |
| SC-007 並列比對 56 狀態 | T111 |
