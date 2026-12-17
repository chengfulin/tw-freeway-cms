---

description: "008 路段路況查詢 API（agent 群組）實作任務清單"
---

# Tasks: 路段路況查詢 API（供 agent skill 使用）

**Input**: Design documents from `specs/008-conditions-api/`

**Prerequisites**: plan.md、spec.md（US1～US5、FR-001～FR-021、SC-001～SC-006）、research.md（R-1～R-21）、data-model.md、contracts/openapi.yaml、quickstart.md

**Tests**: 必寫（憲章 §CP-4）。每個 phase 內「測試」小節的任務先完成且先失敗（red），才做對應「實作」任務。驗收情境的測試名稱必含情境編號（如 `us1_1`、`sc_003`），`-k` 篩選依此；其餘測試在名稱或註解標 `008 FR-nnn`（§CP-1 可追溯）。

**Organization**: 依 user story 分 phase（spec Priority：US1、US2 為 P1；US3、US4 為 P2；US5 為 P3）。實作 agent 逐 phase 進行，每個 story 完成後以該 story 的 Checkpoint 驗收，再審查與 commit。

## Format: `[ID] [P?] [Story] Description`

- **[P]**：可並行（不同檔案、不依賴未完成任務）
- **[USn]**：所屬 user story（Setup、Foundational、Polish 不標）
- 括號內為對應的 FR／US／SC。路徑以 repo 根為基準：`backend/`、`specs/008-conditions-api/`

## 全域約束（每個任務皆適用）

- **不改**：`specs/002-requirement-refinement/contracts/openapi.yaml`、`frontend/` 全部、`frontend/tests/fixtures/api-snapshots/`、`fixtures/`、`backend/app/transport/routers.py`、`transport/schemas.py`、`transport/errors.py`、`Dockerfile`、`compose.yaml`、`config.py`、`.env.example`（SC-005、plan「不受影響」）。
- **不新增依賴與環境變數**（plan Technical Context；FR-021）。
- **不寫入正式站網址**；文件範例以 `$API_URL` 或 `http://localhost:8080` 佔位（DEC-2）。
- **分層**：`domain/` 只 import `domain/`；目前時間從注入的 `Clock` 取得；兩群 schema 互不 import（FR-020）。
- **共用判讀不得另寫一份**（FR-010）：事件候選與合併只在 `domain/events.py`。
- **Constants**：10 分鐘過舊（600 秒）、預設半徑 3 公里、字數上限 20、原文上限 5 則為程式常數，不作環境設定（§CP-3）。
- 測試檔 `test_query.py`、`test_conditions.py` 檔頭附 ISP 分割表（特徵／blocks／base，§TR-7）；每個 story 新增的案例補進該表。

---

## Phase 1: Setup（共用基礎）

**Purpose**: 確認基準與外部測試輸入可用，建立套件目錄。

- [X] T001 在 `backend/` 執行 `uv run pytest` 與 `uv run ruff check .`，並在 `frontend/` 執行 `npm run test`，確認改動前基準全綠；記下後端 skip 數與原因，供 Polish 的 AGENTS.md 更新使用（不改檔）。
- [X] T002 [P] 建立套件 `backend/app/transport/agent/__init__.py`（空檔，FR-018、FR-020）。
- [X] T003 [P] 確認差分測試的外部輸入可取得（不改檔）：`backend/.tdx-history/static-2026-12-14.json`、`cmslive-2026-12-14.jsonl` 存在且 `backend/.gitignore` 或根 `.gitignore` 已忽略 `.tdx-history/`；skill 腳本目錄（`chengfulin/skills` commit `6ad45f6` 的 `skills/tw-freeway-cms/scripts/`）可由 `TW_FREEWAY_CMS_SKILL_PATH` 指到。任一不可得就在 US1／US5 的差分任務標阻塞，不得手寫期望檔。

**Checkpoint**: 基準全綠，套件目錄就緒，外部輸入可用或已標阻塞。

---

## Phase 2: Foundational（阻塞所有 story 的前置）

**Purpose**: 抽出共用判讀、建立 agent 群組骨架（路由、參數通用檢查、錯誤 handler、schema、限流規則表、服務組裝），並**立即**驗證 web 群組零變動（SC-005）。骨架的 domain／service 函式先定簽章，行為由各 story 填入。**本 phase 完成前不得開始任何 user story。**

### 測試先行

- [X] T004 [P] 單元測試 `backend/tests/unit/test_events.py` 加入（FR-010、US1-1、US1-10）：`event_candidates(msgs)` 與原 `build_status` 內 list comprehension 在 prototype-v7 全部訊息上結果相同；`merge_contiguous` 只依範圍重疊或端點相同遞移合併（45–50 與 51–53 分開、同方向 45–50 與 50–53 併為 45→53、50.1–53 分開）；同一組候選在 `merge_candidates(cands, menu_stops)`（web）併為一件、在 `merge_contiguous` 分為兩件。
- [X] T005 單元測試 `backend/tests/unit/test_places.py` 加入 `highway_range`（research R-15）：四條國道都從 0K 起；最大值取全部地點（含服務區）最大里程；與 `/api/v1/highways` 的 `minKm`／`maxKm` 同值（以 fixture 的實際值為準）；以 T012 的地點表驗證國 5 為 `[0, 54.3]`。
- [X] T006 [P] 整合測試 `backend/tests/integration/test_transport.py` 加入限流規則表案例（FR-021）：規則 `(前綴, limiter)` 第一個符合者生效；皆不符不限制；`/api/agent/` 與 `/api/` 指向同一個 limiter 時合計計數；既有 web 限流案例不變。
- [X] T007 [P] 契約測試 helper `backend/tests/contract/agent_contract.py`（以既有測試所用的 `openapi-schema-validator`、`pyyaml` 載入 `specs/008-conditions-api/contracts/openapi.yaml`，提供「回應符合契約某路徑／狀態碼」的斷言函式）與新檔 `backend/tests/contract/test_agent_openapi_contract.py` 骨架（FR-018、FR-017、R-13）：開發模式 OpenAPI 中 `/api/agent/v1/` 路徑集合＝契約路徑、逐端點參數名稱集合＝契約（含 `radiusKm`、`from` 別名）；兩群都無座標類參數與 request body；無 `X-Fixture-Scenario`；未知 `/api/agent/v1/nope` 回 404 `NOT_FOUND`、`POST /api/agent/v1/conditions` 回 405，兩者符合契約 `Error`（R-20）。
- [X] T012 [P] 測試用地點表 `backend/tests/agent_places.py`：常數 `AGENT_PLACES`（國道 → 名稱 → 里程），里程取自 TDX 2026-12-14 靜態資料，只收驗收情境需要的地點，並保留會造成歧義的鄰近名稱（汐止／汐止系統、新竹系統、中壢轉接一／二、台中、林口、大溪、關西／關西服務區、安坑、中和、坪林交控、宜蘭、羅東、蘇澳，以及各國道起點與終點）。`fixtures/prototype-v7` 沒有服務區與轉接道、里程也略有不同，**不改 `fixtures/`**；凡驗收情境引用 spec 里程數字的單元與整合測試一律用此表。
- [X] T008 測試輔助 `backend/tests/integration/agent_support.py`：組出可注入即時看板資料與 `FakeClock` 的 `TestClient`（以 `create_app(..., transport=FakeTdxTransport 衍生, prewarm=False, configure_logs=False)`，沿用 `test_fixture_v7_end_to_end.py` 的組法與 `app/infrastructure/fake_tdx.py`），提供「在指定國道、方向、里程放一則看板原文」的 builder，供 US1～US5 整合測試使用。衍生的 transport 另須能：以 T012 的地點表覆寫交流道靜態資料、計算各資料集的取數次數、指定某資料集取數失敗、省略即時資料的資料時間（相依 T012）。
- [X] T009 整合測試新檔 `backend/tests/integration/test_agent_api.py` 的「通用檢查」類別（FR-007、FR-015、US3-7；相依 T008）：`conditions` 與 `places` 皆有：不認得的參數名稱（`radius`）→ 400 `INVALID_ARGUMENT`、`details.fields`＝`["radius"]`；重複參數（`from=1&from=2`）；空字串；去頭尾空白後超過 20 字；一次只回一種錯誤；格式為 `{code, message, details}`。另斷言 200 回應帶 `Cache-Control: no-store` 的檢查留到 US1（路由骨架尚無 200）。
- [X] T010 [P] 修改既有契約測試 `backend/tests/contract/test_openapi_contract.py`（R-13、FR-018）：路徑比對先取 `/api/v1/` 開頭者，斷言內容不變（路由＝002 契約、參數＝`{"highway"}`、無座標、無 `X-Fixture-Scenario`）；新增「每個 `/api/` 路徑恰屬 `/api/v1/` 或 `/api/agent/v1/` 之一」；座標與 body 檢查擴及 008 契約。

### 共用判讀抽出（web 行為不變）

- [X] T011 修改 `backend/app/domain/events.py`（FR-010，research R-5）：抽出 `event_candidates(msgs) -> list[Candidate]`（原樣搬出 `build_status` 內的 list comprehension），`build_status` 改呼叫它；新增 `merge_contiguous(cands) -> list[MergedGroup]`＝`merge_candidates(cands, stops={})`，docstring 寫明「只依範圍重疊或端點相接」。使 T004 通過。
- [X] T013 **SC-005 立即驗證**（相依 T011；不改檔）：於 `backend/` 執行 `uv run pytest tests/integration/test_api_snapshots.py tests/unit/test_events.py tests/differential/test_legacy_diff.py tests/integration/test_fixture_end_to_end.py tests/integration/test_fixture_v7_end_to_end.py`；於 `frontend/` 執行 `npm run test`；於 repo 根執行 `git diff --stat main -- specs/002-requirement-refinement/contracts/openapi.yaml frontend/tests/fixtures/api-snapshots/ frontend/src/ frontend/tests/ frontend/e2e/ backend/app/transport/routers.py backend/app/transport/schemas.py backend/app/transport/errors.py`。預期全通過且 diff 無輸出。失敗即停，先修到 web 輸出逐位元不變再往下。

### agent 群組骨架

- [X] T014 [P] 修改 `backend/app/domain/places.py` 新增 `highway_range(places, highway) -> tuple[float, float]`（國道全部地點里程的最小、最大值，R-15）。使 T005 通過。
- [X] T015 [P] 新增 `backend/app/domain/query.py` 型別與簽章（data-model §1、§4）：`QueryError(code, message, details)`（code 為 `INVALID_ARGUMENT`、`HIGHWAY_REQUIRED`、`PLACE_NOT_FOUND`、`PLACE_AMBIGUOUS`、`KM_OUT_OF_RANGE`，details 鍵用契約 camelCase）、`ConditionsArgs`（`highway`、`from_`、`to`、`at`、`radius_km`、`direction`，皆 `str | None`）、`PlacesArgs`（`highway`、`name`、`km`）、`ResolvedQuery`（`highway`、`directions: tuple[Direction, ...]`、`lo`、`hi: float`，`lo ≤ hi`，取到小數 3 位）、`ByName`／`ByKm`；`resolve_conditions(args: ConditionsArgs, places: dict[str, dict[str, float]]) -> ResolvedQuery`、`resolve_places_query(args: PlacesArgs, places) -> ByName | ByKm`（國道範圍在函式內以 `highway_range` 由 `places` 算出）只有簽章與 `NotImplementedError`，行為由 US1～US5 填入。
- [X] T016 [P] 新增 `backend/app/domain/conditions.py` 型別與簽章（data-model §5）：`SegmentEvent`（`category`、`direction`、`level`、`km_from`、`km_to`、`near`、`boards`、`texts`）、`RoadMessage`（`category`、`direction`、`text`、`board_km`、`place_km`、`about_road`）、`SnapshotConditions`；`segment_events`、`select_conditions` 只有簽章與 `NotImplementedError`。
- [X] T017 [P] 新增 `backend/app/transport/agent/schemas.py`（FR-018、FR-020）：依 `contracts/openapi.yaml` 定義 `ConditionsResponse`（`query`、`data`、`events`、`messages`）、`PlacesResponse`、`AgentErrorResponse`、`AgentErrorCode`（agent 自有，不 import `transport/schemas.py`）；資料來源常數（conditions 為 `data.source`，places 為頂層 `source`）「交通部運輸資料流通服務平臺（TDX）」；欄位別名為契約的 camelCase（`kmFrom`、`kmTo`、`boardKm`、`placeKm`、`aboutRoad`）。body 產生函式留到 US1、US5。
- [X] T018 [P] 新增 `backend/app/transport/agent/params.py`（FR-007，data-model §3.1 步驟 1、§3.2 步驟 1）：讀 `request.query_params.multi_items()`，依序檢查不認得的名稱（`details.fields` 依出現順序）→ 重複 → 空值（去頭尾空白）或超過 20 字，拋 `QueryError("INVALID_ARGUMENT", …)`；`message` 用 data-model 範例中文（不認得的參數：radius。）；通過時回傳去頭尾空白的 `ConditionsArgs`／`PlacesArgs`。允許名稱：conditions 為 `highway`、`from`、`to`、`at`、`radiusKm`、`direction`；places 為 `highway`、`name`、`km`。
- [X] T019 [P] 新增 `backend/app/transport/agent/errors.py`（FR-015）：安裝 `QueryError` handler，以 `AgentErrorResponse` 序列化為 400 `{code, message, details}`，帶 `Cache-Control: no-store`（FR-016）；不改全域 `RequestValidationError` handler。
- [X] T020 [P] 修改 `backend/app/transport/rate_limit.py`（FR-016、FR-021，research R-8）：`RateLimitMiddleware` 改接收 `rules: tuple[tuple[str, SlidingWindowLimiter], ...]`，前綴第一個符合者生效、皆不符不限制；web 行為不變。使 T006 通過。
- [X] T021 [P] 新增 `backend/app/application/conditions_service.py`、`backend/app/application/places_service.py` 的類別骨架（`ConditionsService`、`PlacesService`，建構子只接 `Datasets`，時鐘用 `Datasets.clock`；方法 `NotImplementedError`；不碰 HTTP 物件）。
- [X] T022 新增 `backend/app/transport/agent/routers.py`（FR-001、FR-018、FR-019；相依 T015～T019、T021）：`agent_api = APIRouter(prefix="/api/agent/v1")`；`GET /conditions`（`operation_id="getConditions"`）、`GET /places`（`findPlaces`）；參數以 `Annotated[str | None, Query(alias=…)]` 宣告，讓開發模式 OpenAPI 列出契約同名參數；實際檢查走 `params.py`；200 以 `JSONResponse` 輸出並帶 `Cache-Control: no-store`；agent 路由不讀 `X-Fixture-Scenario`（R-19）；`AgentServices` 容器（`conditions`、`places`）定義於此檔。
- [X] T023 修改 `backend/app/main.py`（plan「組裝」）：建立 `ConditionsService`、`PlacesService` 放 `app.state.agent_services`；`StatusService` 不改；在 SPA router 之前掛 `agent_api`；安裝 agent 錯誤 handler；限流規則表 `(("/api/agent/", shared), ("/api/", shared))`，`shared` 為同一個 `SlidingWindowLimiter(settings.rate_limit_per_minute)`。
- [X] T024 驗證 Foundational（不改檔）：`uv run pytest tests/unit/test_events.py tests/unit/test_places.py tests/integration/test_transport.py tests/integration/test_agent_api.py tests/contract/ tests/integration/test_api_snapshots.py` 與 `uv run ruff check .` 全綠；**再次執行 T013 的 SC-005 檢查**（`main.py`、`rate_limit.py` 已改動），確認 web 群組契約檔、回應快照、前端零變動。

**Checkpoint**: 兩群路由並存；agent 的通用參數檢查（FR-007）、404／405、`Error` 格式與兩份契約測試通過；web 群組 SC-005 檢查在 `events.py` 與 `main.py`／`rate_limit.py` 兩次改動後皆通過；可開始 user story。

---

## Phase 3: User Story 1 - 以里程範圍查一段路（Priority: P1）🎯 MVP

**Goal**: Agent 帶國道與起迄里程，只拿到範圍內的事件（不相連路段分開、原文屬該段）與看板訊息。

**Independent Test**: `uv run pytest tests/unit/test_query.py tests/unit/test_conditions.py tests/integration/test_agent_api.py -k "US1 or us1"` 通過；`quickstart.md` §4「里程範圍」一列 200，`query.km` 為 `[10, 40]`、`directions` 為 `["N","S"]`。

### Tests for User Story 1（先寫、先失敗）

- [ ] T025 [P] [US1] 新增單元測試 `backend/tests/unit/test_query.py`（檔頭附 ISP 分割表；FR-002、FR-006、FR-008）：給 `highway`、`from`、`to` 皆為純數字里程時，起迄對調結果相同、`lo`／`hi` 為由小到大（107 到 108 與 108 到 107 → `[107, 108]`，US1-3）；未指定方向 → 兩個方向且遞減方向（N 或 W）在前（US1-4）；`direction=S` 或 `N` → 單一方向；`direction=both` → 雙向；起迄相同 → 查該點、雙向。
- [ ] T026 [P] [US1] 新增單元測試 `backend/tests/unit/test_conditions.py`（檔頭附 ISP 分割表；FR-009～FR-013）：US1-1（國 5 南向 45–50K 外線施工與 51–53K 內側封閉 → 兩件 `work`，「內側封閉」只在後者的 `texts`）；US1-2（範圍外不列）；US1-5（方向為 `None` 的事件在單向查詢仍列入）；US1-6（30K 看板的「某入口封閉」，入口 34K，查 33–35 → `messages` 有一筆，`placeKm`＝34、`boardKm` 含 30）；US1-7（空範圍 → 兩個空陣列）；US1-8（一施工兩壅塞 → 壅塞在前；北向里程由大到小、南向由小到大）；US1-9（6 則不同原文 → `texts` 5 則、涵蓋範圍最大者第一、`boards` 計入全部看板）；US1-10（45–50 與 50–53 併為 45→53、50.1–53 分開）；端點只碰到（事件 33→35、查 35–40）視為在範圍內；看板談台 61 → `aboutRoad`、談別條國道不列；類別、看板方向、原文相同者併為一筆；無方向看板在單向查詢仍列入；`boardKm` 依同一里程順序；同一則訊息的看板只有部分在範圍內時只列範圍內的，文字能定位時全部列出（FR-013）。
- [ ] T027 [P] [US1] 整合測試 `backend/tests/integration/test_agent_api.py` 加入 US1-1～US1-10（經 `TestClient`＋`agent_support.py` 組即時資料；FR-001、FR-009～FR-013）：逐條驗收情境；200 回應以 `agent_contract.py` 驗證符合契約；斷言 `Cache-Control: no-store`（FR-016）；`query.km`、`query.directions`、`query.near` 欄位。
- [ ] T028 [P] [US1] 契約測試 `backend/tests/contract/test_agent_openapi_contract.py` 加入 `conditions` 200 回應（含 `events`、`messages` 各欄位、`texts` 上限 5）符合 008 契約（FR-011）。
- [ ] T029 [P] [US1] 新增差分測試 `backend/tests/differential/test_agent_vs_skill.py` 與產生器 `backend/tests/differential/gen_skill_expected.py`（research R-11、R-12；SC-001、SC-002）：`test_hist_conditions_match_skill`（720 個快照、四條國道每 20 公里一段、雙向與兩個單向，`events`／`messages` 以有順序的清單比對，差異 0；缺 `TW_FREEWAY_CMS_SKILL_PATH` 或歷史資料即 skip 並說明缺什麼）；`test_hist_response_size`（雙向、不含多餘空白的 JSON，各國道 p95 ≤ 1,500、最大 ≤ 3,000，輸出各國道 p95 與最大值；只需歷史資料）；`test_fixture_matches_committed_skill_expected`（讀提交的 `skill_expected.json`，**缺檔即失敗**）；`test_live_fixture_matches_skill`（設了 skill 路徑才即時比對）。比對在 application＋schema 層，不經 HTTP。`gen_skill_expected.py` 以 `fixtures/prototype-v7` 經 `FakeTdxTransport` 產生資料跑 skill 的 `select`，寫 `skill_expected.json`（查詢集合同 R-11，加上 US1-1～US1-10 涉及的查詢）。
- [ ] T030 [US1] 執行 `gen_skill_expected.py`（需 `TW_FREEWAY_CMS_SKILL_PATH`，相依 T029）產生並提交 `backend/tests/differential/skill_expected.json`（conditions 部分；places 於 US5 補）。skill 不可得時標阻塞，此時 `test_fixture_matches_committed_skill_expected` 失敗，US1 不得宣告完成。

### Implementation for User Story 1

- [ ] T031 [US1] 實作 `backend/app/domain/query.py` 的 `resolve_conditions` 與 `parse_km` 的最小版（FR-002、FR-006、FR-008）：`highway` 已給、`from`／`to` 為非負純數字；起迄取由小到大；方向依 `direction` 或預設雙向；`directions` 雙向時遞減方向在前；起迄相同查該點。名稱、`at`、`K` 寫法、推定、截斷與各錯誤碼留給 US2、US3。使 T025 通過。
- [ ] T032 [US1] 實作 `backend/app/domain/conditions.py` 的 `segment_events(msgs, places) -> SnapshotConditions`（FR-010、FR-011，research R-5、R-6）：呼叫 `event_candidates`→`merge_contiguous`，每組成為一件 `SegmentEvent`；`direction`、`level` 取該組值；`km_from`／`km_to` 依行進方向（`travel_order`）；`near` 由 `near_places` 取得（相同時 1 個）；`boards` 為成員看板 id 不重複數；`texts` 成員依（範圍長度遞減、起點遞增、訊息順序）排序、去重、取前 5。另收集非事件訊息的候選（五類、`is_event_candidate` 為否、非別條國道者）。
- [ ] T033 [US1] 實作 `backend/app/domain/conditions.py` 的 `select_conditions(snapshot, places, query)`（FR-009、FR-012、FR-013；相依 T032）：事件篩選＝國道相同、方向為 `None` 或在 `query.directions`、`[min,max]` 與 `[lo,hi]` 有交集（端點含入）；訊息篩選依 `place_km`（本國道且判得出時取較小端）或看板里程；逐則篩選後，訊息才依（類別、看板方向、原文）併為一筆並列出不重複 `board_km`（以看板位置判斷者只含範圍內的看板）、`place_km`、`about_road`；排序＝類別序（事故、障礙、壅塞、施工、天候）再依里程（`directions` 只有遞減方向時由大到小，其餘由小到大；事件用 `km_from`、訊息用第一個 `board_km`），同鍵維持產生順序。使 T026 通過。
- [ ] T034 [US1] 實作 `backend/app/application/conditions_service.py`（FR-009、FR-014 的資料時間部分、research R-7）：取 `Datasets` 快取資料，以既有 `make_message` 判讀，並以來源物件身分（`Memo`）記憶 `segment_events` 結果，每次查詢只做 `resolve_conditions`＋`select_conditions`；`query.near` 為 `near_places(lo, hi)`；`data_time` 取即時資料時間（無則取數時間，Asia/Taipei）；`stale` 暫為 `False`（US4 實作判定）。
- [ ] T035 [US1] 實作 conditions 回應：`backend/app/transport/agent/schemas.py` 新增 body 產生函式（`query`、`data`、`events`、`messages` 對應契約欄位，`near` 的 `(a, None)` 轉為 `[a]`；與路由共用，供差分測試直接呼叫）；`backend/app/transport/agent/routers.py` 的 `/conditions` 串起 params → service → body。使 T027、T028、T029 通過。
- [ ] T036 [US1] 驗證 US1（不改檔）：執行 Independent Test 的指令；以 HIST 資料跑 `TW_FREEWAY_CMS_SKILL_PATH=<skill scripts> uv run pytest tests/differential/test_agent_vs_skill.py -s`，確認 SC-001 差異 0、SC-002 p95 ≤ 1,500、最大 ≤ 3,000；`uv run ruff check .`；`quickstart.md` §4「里程範圍」走查。

**Checkpoint**: US1 可獨立展示（MVP）：以里程查一段路，US1-1～US1-10 全數通過，SC-001、SC-002 達成，web 群組測試仍綠。

---

## Phase 4: User Story 2 - 以交流道名稱查詢（Priority: P1）

**Goal**: 只以交流道名稱查詢，服務換算里程、推定國道與方向，並接受 `33K+500` 等寫法。

**Independent Test**: `uv run pytest tests/unit/test_query.py tests/integration/test_agent_api.py -k "US2 or us2"` 通過；`quickstart.md` §4「名稱與方向推定」與「公里加公尺」兩列符合預期。

### Tests for User Story 2（先寫、先失敗）

- [ ] T037 [P] [US2] 單元測試 `backend/tests/unit/test_query.py` 加入（FR-002～FR-006、FR-009）：`parse_km` 的 `33.5`、`33.5K`、`33.5 k`、`33K+500`（→ 33.5）四者相同（US2-8）；名稱比對順序＝完全相同 → 去尾「交流道」「端」（保留「系統」）後相同 → 包含且唯一，「臺中」「台中交流道」＝「台中」（US2-6）；省略 `highway` 時只有一條國道具備全部名稱即推定（汐止＋林口 → 國 1；林口＋里程 50 → 國 1 且雙向，US2-1、US2-4）；方向推定（起迄皆名稱且里程不同，依順序：汐止到林口 → `["S"]`，對調 → `["N"]`；指定 `both` → 雙向，US2-1～US2-3）；`at`＋`radiusKm`（預設 3，台中 178.6K 半徑 5 → `[173.6, 183.6]` 雙向，US2-5）；範圍有一端超出國道端點時截到端點（國 5 的 50 到 60 → `[50, 54.3]`，US2-7，用 `highway_range`）。
- [ ] T038 [P] [US2] 差分測試 `backend/tests/differential/test_agent_vs_skill.py` 加入 `test_hist_names_match_skill`（SC-001 名稱換算，research R-11），並在 `gen_skill_expected.py` 與 committed 測試加入名稱查詢、重新產生 `skill_expected.json`（既有部分不得改變；需指定國道的情況待 US3 補錯誤後比對）；整合測試 `backend/tests/integration/test_agent_api.py` 加入 US2-1～US2-8：逐條驗收情境，含 `query.highway`、`query.directions`、`query.km`、`query.near`；200 回應符合契約。

### Implementation for User Story 2

- [ ] T039 [US2] 擴充 `backend/app/domain/query.py` 的 `parse_km` 與 `resolve_conditions`（FR-002～FR-006、FR-009；相依 US1）：`parse_km` 支援 `K` 結尾（大小寫、前面可有空白）與 `<整數>K+<整數公尺>`；`from`／`to`／`at` 可為里程或名稱（里程格式以外為名稱）；`match_place` 三段比對與「臺→台」；省略 `highway` 時的推定；方向推定；`at`＋`radiusKm`（有限正數，預設 3）；截到國道端點（`highway_range`）。無交集、推定失敗、歧義等錯誤碼與 `details` 留給 US3。使 T037、T038 通過。
- [ ] T040 [US2] 驗證 US2（不改檔）：執行 Independent Test 的指令與 `uv run ruff check .`；US1 的測試仍通過；設 `TW_FREEWAY_CMS_SKILL_PATH` 跑 `test_agent_vs_skill.py`，可唯一換算的名稱差異 0。

**Checkpoint**: US1＋US2 皆可獨立運作；只用交流道名稱可正確查到國道、方向、里程。

---

## Phase 5: User Story 3 - 參數有誤時能自行修正（Priority: P2）

**Goal**: 不存在、歧義、超出範圍或組合錯誤的參數，從 400 回應就能組出下一次正確查詢。

**Independent Test**: `uv run pytest tests/unit/test_query.py tests/integration/test_agent_api.py tests/contract/test_agent_openapi_contract.py -k "US3 or us3 or SC-003"` 通過；`quickstart.md` §4「`+` 未編碼」與「拼錯參數」兩列符合預期。

### Tests for User Story 3（先寫、先失敗）

- [ ] T041 [P] [US3] 單元測試 `backend/tests/unit/test_query.py` 加入（FR-002、FR-003、FR-005、FR-015；data-model §3.1 步驟 2～6）：每一列錯誤的 `code`、`details`、`message` 關鍵字——2a～2f 組合與寫法（只有 `from` → `["to"]`、只有 `to` → `["from"]`、三者皆無（不論有無 `radiusKm`）→ `["from","to","at"]`、`at` 與 `from` 併用 → `["at","from"]`、`radiusKm` 與 `from`／`to` 併用 → `["radiusKm"]`（只有 `from` 時也先報這個）、`from=-5`、`from=33-35`、`radiusKm=0`／`abc`）；3a～3d（`highway=4` → `allowed`＝`["1","2","3","5"]`；只給里程 → `HIGHWAY_REQUIRED`；坪林＋林口 → `PLACE_NOT_FOUND`，`places` 列出各自所在國道；新竹系統 → `HIGHWAY_REQUIRED`，`candidates`）；4a（國 2 指定 `N` → `allowed`＝`["W","E"]`）；5a（中壢轉接 → `PLACE_AMBIGUOUS`，`candidates` 兩個名稱）；5b（國 1 大溪 → `PLACE_NOT_FOUND`，`places` 指出在國 3）；6a、6b（國 5 的 60 到 70、中心點 60 → `KM_OUT_OF_RANGE`，`km`＝60、`range`＝`[0, 54.3]`）；US3-9 檢查順序「參數組合 → 國道 → 方向 → 名稱 → 里程範圍」，一次只回一種錯誤；`from=33K+500` 未編碼成 `33K 500` 時 2e 的 `message` 含「`%2B`」與「+ 須編碼」提示（research R-16）。
- [ ] T042 [P] [US3] 整合測試 `backend/tests/integration/test_agent_api.py` 加入 US3-1～US3-11 與 SC-003：逐條驗收情境（US3-7、US3-11 中空值、過長、重複的部分已由 T009 覆蓋，此處補 `highway=4`、`radiusKm=0`／`abc`、`from=-5`、`from=33-35`）；SC-003 案例＝每種錯誤把 `details` 的候選名稱、國道、可用值或範圍端點代回原查詢後，下一次回 200；只有 `fields` 的錯誤照 `message` 補上、移除或改正所列參數後回 200；兩種例外（只給里程、起迄名稱不在同一條國道）只檢查 `message` 含「國道」或含兩個名稱。
- [ ] T043 [P] [US3] 契約測試 `backend/tests/contract/test_agent_openapi_contract.py` 加入 008 契約每個 400 範例對應的情境（`code` 與 `details` 欄位）符合契約 `Error`（FR-015）。

### Implementation for User Story 3

- [ ] T044 [US3] 在 `backend/app/domain/query.py` 實作全部錯誤與檢查順序（FR-002～FR-005、FR-015；data-model §3.1 步驟 2～6；相依 US2）：組合與寫法檢查（含 FR-003「以數字或正負號開頭但不合格式者回 `INVALID_ARGUMENT`」、2e 訊息提醒 `%2B`）；`highway` 值與 `allowed`；省略 `highway` 時的 `HIGHWAY_REQUIRED`、跨國道 `PLACE_NOT_FOUND`（`foundOn`）、多國道候選；方向與 `allowed`；名稱 `PLACE_AMBIGUOUS`／`PLACE_NOT_FOUND`；里程範圍無交集或中心點在外 → `KM_OUT_OF_RANGE`（`km` 取 `from` 或中心點，`range`＝`[min, max]`；`message` 為可直接轉述的中文）。使 T041～T043 通過。
- [ ] T045 [US3] 驗證 US3：執行 Independent Test 的指令與 `uv run ruff check .`；`test_hist_names_match_skill` 補上「需指定國道」的候選比對，全部名稱差異 0（SC-001）；US1、US2 測試仍綠；`quickstart.md` §4「`+` 未編碼」「拼錯參數」走查。

**Checkpoint**: US1～US3 可獨立運作；SC-003 達成，每種 400 都可只憑回應修正。

---

## Phase 6: User Story 4 - 分辨資料是否可信（Priority: P2）

**Goal**: Agent 能分辨「資料過舊」「沿用舊快取」與「完全查不到」；兩群共用快取與限流；服務日誌不含查詢參數。

**Independent Test**: `uv run pytest tests/integration/test_agent_api.py tests/integration/test_transport.py tests/integration/test_no_query_in_logs.py tests/integration/test_perf.py -k "US4 or us4 or SC-004"` 通過。

### Tests for User Story 4（先寫、先失敗）

- [ ] T046 [P] [US4] 整合測試 `backend/tests/integration/test_agent_api.py` 加入 US4-1～US4-5（FR-014、FR-016；以 `FakeClock` 固定時間）：US4-1 資料時間 11 分鐘前 → 200、`data.stale` 為 `true`、`data.time` 為該資料時間；US4-2 TDX 取數失敗但有舊快取 → 200、`stale` 為 `true`（超過 30 分鐘也相同，DEC-11）；即時資料沒有資料時間 → `data.time` 為取數時間、`stale` 為 `true`；US4-3 取數失敗且從未取得 → 503 `UPSTREAM_UNAVAILABLE`、不回空 `events`；US4-4 `data.source` 為「交通部運輸資料流通服務平臺（TDX）」；US4-5 快取有效時連續查詢 `conditions` 與 web `/api/v1/highways/1/status` 不再向 TDX 取數（以 T008 衍生 transport 的取數計數斷言）；200 回應 `Cache-Control: no-store`。
- [ ] T047 [P] [US4] 整合測試 `backend/tests/integration/test_transport.py` 加入兩群合計限流（US4-5、FR-021）：把每分鐘上限設小，混合呼叫 `/api/agent/v1/conditions` 與 `/api/v1/highways/1/status`，合計超過即回 429 且帶 `Retry-After`、格式符合契約 `Error`。
- [ ] T048 [P] [US4] 新增整合測試 `backend/tests/integration/test_no_query_in_logs.py`（US4-6、FR-017，research R-10）：讀根目錄 `Dockerfile` 的 `CMD`，以相同指令在 `backend/` 啟動真實 uvicorn 行程（`APP_ENV=test TDX_MODE=fixture`、隨機埠），送出帶特徵值的 `conditions`、`places` 查詢（請求清單見 R-10，`conditions` 都帶 `highway`；含 200、400 與 URL 編碼的中文名稱），結束行程後檢查 stdout＋stderr：特徵值的原文與 URL 編碼形式都不出現，且確實有這些請求的 JSON request log 行（證明有在記錄）。
- [ ] T049 [P] [US4] 效能測試 `backend/tests/integration/test_perf.py` 加入 agent `conditions` 查詢案例（SC-004、research R-18）：fixture 模式、快取命中時連續查詢，p95 < 1,000 ms。
- [ ] T050 [P] [US4] 契約測試 `backend/tests/contract/test_agent_openapi_contract.py` 加入 429（`Retry-After`）與 503（無快取）符合契約 `Error`、`data` 欄位（`time`、`stale`、`source`）符合契約。

### Implementation for User Story 4

- [ ] T051 [US4] 在 `backend/app/application/conditions_service.py` 實作 `stale` 判定（FR-014、research R-14）：`STALE_AFTER_SEC = 600`；快取結果為沿用舊資料（即時或靜態）、即時資料沒有資料時間，或 `clock.now() − data.time > 600 秒` 時為 `True`；時鐘取自注入的 `Datasets.clock`。
- [ ] T052 [P] [US4] 修改 `backend/app/infrastructure/logging.py` 的 `configure_logging`：停用 `uvicorn.access` logger（FR-017，research R-9）；專案自己的每請求一行 JSON log（method、path、status、耗時）不變。
- [ ] T053 [US4] 驗證 US4（不改檔）：執行 Independent Test 的指令；`uv run pytest tests/unit/test_logging_no_secrets.py tests/integration/test_transport.py tests/integration/test_api_snapshots.py` 與 `uv run ruff check .` 通過（logging、限流改動不影響 web）；`quickstart.md` §4「日誌」走查。

**Checkpoint**: US4 可獨立驗證；SC-004 達成；服務自身日誌（含 uvicorn 存取日誌）找不到查詢參數值。

---

## Phase 7: User Story 5 - 交流道與里程互查（Priority: P3）

**Goal**: 不查路況就能以名稱查國道與里程，或以國道與里程查前後交流道，結果與現行 skill 的 `places` 相同。

**Independent Test**: `uv run pytest tests/unit/test_places.py tests/unit/test_query.py tests/integration/test_agent_api.py -k "US5 or us5 or places"` 通過；`quickstart.md` §4「互查」一列符合預期。

### Tests for User Story 5（先寫、先失敗）

- [ ] T054 [P] [US5] 單元測試 `backend/tests/unit/test_places.py` 加入（FR-019）：`find_places`（名稱包含正規化後文字；「臺」→「台」、去結尾「交流道」；含服務區與轉接道；新竹系統在國 1 與國 3 各一筆，US5-1；關西與關西服務區兩筆，US5-2；給 `highway` 時只列該國道，US5-6；無符合 → 空，US5-4；依國道、里程、名稱排序）；`places_around`（里程 ≤ km 的最後一個與 > km 的第一個；不含服務區、休息站、轉接道、高公局、高架；端點外側沒有時只列一個，US5-3）。
- [ ] T055 [P] [US5] 單元測試 `backend/tests/unit/test_query.py` 加入 `resolve_places_query`（data-model §3.2；US5-5）：`name` 與 `km` 恰給一個，都給或都沒給 → `INVALID_ARGUMENT`、`fields`＝`["name","km"]`；`km` 不合格式 → `["km"]`；`highway` 非 1、2、3、5 → `allowed`；給 `km` 沒給 `highway` → `HIGHWAY_REQUIRED`；`km` 超出國道範圍 → `KM_OUT_OF_RANGE`（`km`、`range`）；`km` 格式與 FR-003 相同（含 `33K+500`）。
- [ ] T056 [P] [US5] 整合測試 `backend/tests/integration/test_agent_api.py` 加入 US5-1～US5-7：逐條驗收情境；每筆含 `highway`、`name`、`km`，附頂層 `source`；200 與 400 回應符合契約。
- [ ] T057 [P] [US5] 契約測試 `backend/tests/contract/test_agent_openapi_contract.py` 加入 `places` 200 與其 400 範例情境符合 008 契約。
- [ ] T058 [P] [US5] 在 `backend/tests/differential/test_agent_vs_skill.py` 加入 `test_hist_places_match_skill`（SC-006、research R-11）：以歷史資料的交流道表，四條國道全部名稱各查一次 `name`（後端 `find_places`、skill `cmd_places`，以排序後的（國道、名稱、里程）集合比對），每條國道 `ceil(min)`～`floor(max)` 每一整數公里查一次 `highway`＋`km`（比對前後兩個交流道），差異 0；skill 的 `cmd_places` 以 monkeypatch 替換 `load_static`；並擴充 `gen_skill_expected.py` 與 committed 測試涵蓋 `places` 查詢（含 US5-1～US5-4 涉及者）。
- [ ] T059 [US5] 重新執行 `gen_skill_expected.py`（需 `TW_FREEWAY_CMS_SKILL_PATH`，相依 T058）更新並提交 `backend/tests/differential/skill_expected.json`（加入 places 部分，conditions 部分不得改變）；skill 不可得時標阻塞。

### Implementation for User Story 5

- [ ] T060 [US5] 在 `backend/app/domain/places.py` 實作 `find_places(places, text, highway)` 與 `places_around(menu_stops, highway, km)`（FR-019；相依 T014）。使 T054 通過。
- [ ] T061 [US5] 在 `backend/app/domain/query.py` 實作 `resolve_places_query`（FR-019、FR-003、FR-007；data-model §3.2 步驟 2～4），回 `ByName` 或 `ByKm`，錯誤以 `QueryError` 表達；`km` 重用 US1、US2 的 `parse_km`。使 T055 通過。
- [ ] T062 [US5] 實作 `backend/app/application/places_service.py`（FR-019，data-model §6）：`PlacesResult(places: tuple[Place, ...])`；`name` 查全部地點、`highway`＋`km` 查 `menu_stops`；排序國道、里程、名稱；資料取自共用 `Datasets` 靜態資料。
- [ ] T063 [US5] 實作 places 回應：`backend/app/transport/agent/schemas.py` 新增 places body 產生函式（`places`、頂層 `source`；與路由共用供差分測試呼叫）；`backend/app/transport/agent/routers.py` 的 `/places` 串起 params → `resolve_places_query` → service → body。使 T056、T057、T058 通過。
- [ ] T064 [US5] 驗證 US5（不改檔）：執行 Independent Test 的指令；`TW_FREEWAY_CMS_SKILL_PATH=<skill scripts> uv run pytest tests/differential/test_agent_vs_skill.py -s` 確認 SC-006 差異 0；`uv run ruff check .`；`quickstart.md` §4「互查」走查。

**Checkpoint**: 全部 user story 完成；`places` 與現行 skill 結果一致（SC-006）。

---

## Phase 8: Polish & Cross-Cutting Concerns

**Purpose**: 文件、走查、追溯檢查與完整測試。部署、push、打 tag、改寫 skill 都不是本 feature 的任務。

- [ ] T065 [P] 更新 `README.md`（plan 關鍵設計 9、research R-21）：「架構」的端點表改為兩群並各附契約檔路徑；新增「agent 群組」小節，`curl --get --data-urlencode` 範例以 `$API_URL` 佔位（例：本機 `http://localhost:8080`），註明 `33K+500` 的 `+` 須編碼、`events` 為空不等於順暢、資料來源標示；「看板訊息判讀」加一行兩群合併規則的差異（web 另依交流道區間合併，agent 只合併重疊或相接）；部署後驗證清單加一項 agent 端點檢查與「服務日誌不含查詢參數」。不寫入任何正式站網址。
- [ ] T066 [P] 更新 `AGENTS.md`（FR-018、research R-21）：「先讀哪裡」加「改 `/api/agent/v1` 回應 → `specs/008-conditions-api/contracts/openapi.yaml`」，原「改 `/api/v1` 回應」列註明是 web 群組；「程式邊界」加分群規則（agent 群組在 `transport/agent/`，兩群 schema 互不 import，判讀與合併只在 `domain/`，參數規則在 `domain/query.py`）；「完成條件」的「固定有 1 個 skip」改為列出會 skip 的測試與各自所需的環境變數或檔案（`LEGACY_FREEWAY_CMS_PATH`、`TW_FREEWAY_CMS_SKILL_PATH`、`backend/.tdx-history/` 的 2026-12-14 資料），數字依 T001 記下的基準更新。
- [ ] T067 追溯性與邊界檢查（不改產品程式碼，必要時補測試註解）：每個新增或修改的測試都有 `008 FR-nnn`／`US n-m` 標註；`git diff -U0 main | grep "^+" | grep -E "https?://[a-z0-9.-]+\.run\.app"` 無結果，確認本 feature 沒有寫入正式站網址（DEC-2）；`rg -n "from app.transport.schemas" backend/app/transport/agent` 無結果（FR-020）；`rg -n "NotImplementedError" backend/app` 無殘留；agent 程式沒有座標類參數。
- [ ] T068 依 `quickstart.md` §4 完整手動走查（本機 fixture：`APP_ENV=test TDX_MODE=fixture uv run uvicorn app.main:app --port 8080`）：九列指令逐一比對預期，含 web 群組 `/api/v1/highways/1/status` 形狀不變與啟動終端機輸出沒有帶 query 的存取日誌；結束後停掉自己啟動的行程。
- [ ] T069 後端完整測試（完成條件，SC-001～SC-006）：於 `backend/` 執行 `uv run pytest`（設 `TW_FREEWAY_CMS_SKILL_PATH` 與歷史資料，讓 SC-001、SC-002、SC-006 的差分測試實際執行而非 skip）與 `uv run ruff check .`，全綠；回報 skip 的測試與原因是否與 T001 基準加上 AGENTS.md 所列相符。
- [ ] T070 前端完整測試（SC-005）：於 `frontend/` 執行 `npm run test && npm run typecheck && npm run lint && npm run e2e`，全綠；E2E 若沿用 8181 埠舊伺服器，改用 `E2E_PORT=<其他埠>`。
- [ ] T071 **SC-005 最終檢查**（不改檔）：於 repo 根執行 `git diff --stat main -- specs/002-requirement-refinement/contracts/openapi.yaml frontend/tests/fixtures/api-snapshots/ frontend/src/ frontend/tests/ frontend/e2e/ backend/app/transport/routers.py backend/app/transport/schemas.py backend/app/transport/errors.py` 無輸出，且 `uv run pytest tests/integration/test_api_snapshots.py` 通過；`git status` 只有本 feature 預期的檔案（見 plan「Source Code」）。
- [ ] T072 對照本檔「驗收情境與 SC 對照」表，確認 US1-1～US5-7 與 SC-001～SC-006 的每一項都有測試實際執行並通過（不是 skip）；把結果與未決事項整理給主對話（不改 spec／plan／contracts）。

**Checkpoint**: 完成條件全綠；文件已更新；web 群組零變動；未決事項已交主對話。

---

## Dependencies & Execution Order

### Phase 相依

- **Setup（Phase 1）**：無前置。T003 的外部輸入不可得時，只影響 T029／T030（US1）與 T058／T059（US5）。
- **Foundational（Phase 2）**：相依 Setup；阻塞所有 story。內部順序：測試 T004～T010、T012 → T011 → **T013（SC-005）** → T014～T021 → T022 → T023 → T024（再驗 SC-005）。T013 必須在 T011 之後立即執行，不得延到 T024 之後。
- **US1（P1）**：相依 Foundational。MVP。
- **US2（P1）**：相依 US1（共用 `resolve_conditions` 與回應產生；擴充同一函式）。
- **US3（P2）**：相依 US2（在同一檔補全錯誤與檢查順序；測試需要名稱路徑）。
- **US4（P2）**：相依 US1（需有 `conditions` 回應才能測 `stale`、限流合計、效能）；與 US2、US3 無檔案相依，只有 `conditions_service.py`（US1 建立）與 `test_agent_api.py` 共用，順序依 phase 進行。
- **US5（P3）**：相依 Foundational（`highway_range`、`params.py`、`places_service` 骨架、路由骨架）與 US1（`parse_km`）；`resolve_places_query` 重用 US2 補完的 `parse_km` 寫法，故排在 US2 之後。
- **Polish（Phase 8）**：相依全部 story。

### 共用檔案（同一檔被多個 story 修改，依 phase 順序，不可跨 story 並行）

| 檔案 | 骨架 | 各 story 加入的行為 |
|---|---|---|
| `backend/app/domain/query.py` | Foundational T015 型別與簽章 | US1 最小版 → US2 名稱／推定／截斷 → US3 全部錯誤與順序 → US5 `resolve_places_query` |
| `backend/app/domain/conditions.py` | Foundational T016 型別與簽章 | US1 `segment_events`、`select_conditions` |
| `backend/app/transport/agent/routers.py` | Foundational T022 兩條路由 | US1 串 `/conditions`、US5 串 `/places` |
| `backend/app/transport/agent/schemas.py` | Foundational T017 模型 | US1 conditions body、US5 places body |
| `backend/app/application/conditions_service.py` | Foundational T021 骨架 | US1 取數與選取（`stale=False`）→ US4 `stale` 判定 |
| `backend/tests/integration/test_agent_api.py` | Foundational T009 通用檢查 | 每個 story 各加自己的驗收情境 |
| `backend/tests/contract/test_agent_openapi_contract.py` | Foundational T007 骨架 | US1 200、US3 400 範例、US4 429／503、US5 places |

### Story 內順序

- 測試先寫、先失敗，再實作；domain → application → transport。
- 每個 story 完成並通過 Checkpoint 後，才審查與 commit，再進下一個 story。

### Parallel Opportunities

- Foundational 測試：T004、T006、T007、T010、T012 可並行（不同檔；T005、T008 相依 T012，T009 相依 T008）。
- Foundational 實作：T014～T021 可並行（不同檔；T022 相依其結果，T023 相依 T022）。
- 每個 story 的測試任務（標 [P]）可並行，因為各寫不同檔。
- US4 的實作 T051（`conditions_service.py`）與 T052（`logging.py`）可並行。
- Polish 的 T065、T066 可並行。

### Parallel Example: User Story 1 測試

```text
T025 backend/tests/unit/test_query.py
T026 backend/tests/unit/test_conditions.py
T027 backend/tests/integration/test_agent_api.py
T028 backend/tests/contract/test_agent_openapi_contract.py
T029 backend/tests/differential/test_agent_vs_skill.py + gen_skill_expected.py
```

---

## 驗收情境與 SC 對照

| 項目 | 測試任務 | 實作任務 |
|---|---|---|
| US1-1、US1-2 | T026、T027 | T032、T033、T035 |
| US1-3、US1-4 | T025、T027 | T031 |
| US1-5～US1-9 | T026、T027 | T032、T033 |
| US1-10 | T004、T026、T027 | T011、T032 |
| US2-1～US2-4 | T037、T038 | T039 |
| US2-5 | T037、T038 | T039 |
| US2-6、US2-8 | T037、T038 | T039 |
| US2-7 | T037、T038 | T039 |
| US3-1～US3-6、US3-8 | T041、T042、T043 | T044 |
| US3-7 | T009（通用檢查）、T042 | T018、T044 |
| US3-9、US3-10 | T041、T042 | T044 |
| US3-11 | T009（空值、過長、重複）、T041、T042 | T018、T044 |
| US4-1、US4-2、US4-3、US4-4 | T046、T050 | T051 |
| US4-5 | T046、T047 | T020、T023 |
| US4-6 | T048 | T052 |
| US5-1～US5-4 | T054、T056、T057 | T060、T062、T063 |
| US5-5、US5-7 | T009（通用檢查）、T055、T056、T057 | T061 |
| US5-6 | T054、T056 | T060、T062 |
| SC-001 | T029（`test_hist_conditions_match_skill`、committed 期望檔）、T030、T038（`test_hist_names_match_skill`）、T045 | T031～T035、T039、T044 |
| SC-002 | T029（`test_hist_response_size`） | T035 |
| SC-003 | T042 | T044 |
| SC-004 | T049 | T034 |
| SC-005 | T010、T013、T024、T070、T071 | T011 |
| SC-006 | T058、T059 | T060～T063 |

---

## Implementation Strategy

### MVP First（US1）

1. Phase 1 Setup → Phase 2 Foundational（含 T013 的 SC-005 立即驗證）。
2. Phase 3 US1：以里程查一段路；通過 Checkpoint 後即可獨立展示，SC-001、SC-002 達成。

### Incremental Delivery

1. US1 → US2（名稱查詢，P1 兩個 story 完成即涵蓋 skill 的主要查法）。
2. US3（錯誤可自行修正）→ US4（資料可信度、限流合計、日誌）→ US5（互查）。
3. 每個 story 通過 Checkpoint、審查後單獨 commit，不破壞前一個 story。
4. Polish 完成文件與完整測試；之後的部署、skill 改接不在本任務清單。

### Notes

- [P] 只標在不同檔且無相依的任務；共用檔案的任務依 phase 順序進行。
- 先確認測試失敗再實作；每個任務或邏輯群組完成後可 commit（由主對話決定）。
- 避免：模糊任務、同檔衝突、跨 story 的相依破壞獨立性。
