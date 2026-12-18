# Implementation Plan: 路段路況查詢 API（供 agent skill 使用）

**Branch**: `008-conditions-api` | **Date**: 2026-12-18 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/008-conditions-api/spec.md`（Approved，DEC-1～DEC-8）；agent 群組契約 [contracts/openapi.yaml](./contracts/openapi.yaml)（已通過 review；plan 階段只補 `from` 的 `+` 編碼提醒）

## Summary

在同一個 FastAPI 服務新增 **agent 群組** `/api/agent/v1`：`GET /conditions`（一段路的事件與看板訊息）與 `GET /places`（交流道與里程互查）。web 群組 `/api/v1` 的路由、schema、錯誤與回應逐位元不變。

技術做法：

- **分群只在 transport 層**：新子套件 `app/transport/agent/`（路由、參數檢查、回應與錯誤 schema 各自定義）；取數、快取、看板判讀、交流道主資料走既有 `Datasets` 與 `domain/`（FR-018、FR-020；research R-2）。
- **不另寫判讀**：事件候選與合併沿用 `domain/events.py` 的 `is_event_candidate`、`merge_candidates`；agent 群組只是以「不依交流道區間合併」的參數呼叫同一個 union-find（FR-010；research R-5）。
- **參數規則寫在 domain**：里程格式、名稱比對、國道推定、方向、端點截斷與固定檢查順序放在新的純函式模組 `domain/query.py`，以 domain 例外 `QueryError` 表達五種 400 錯誤碼；transport 只做 HTTP 專屬的 FR-007 檢查（不認得、重複、空值、長度）。agent 路由的參數一律宣告為 `str | None`，不會觸發全域的 `RequestValidationError` handler，web 的錯誤處理不動（research R-3、R-4）。
- **群組接縫**：速率限制改為「路徑前綴 → limiter」規則表，兩群目前指向同一個 limiter（合計限制）；存取控制以各群組獨立的 `APIRouter` 作為日後掛 `dependencies` 的位置。不新增環境變數（FR-021；research R-8）。
- **日誌**：`configure_logging` 關閉 `uvicorn.access`，涵蓋 Dockerfile、compose、README 與 Playwright 的所有啟動方式；以 Dockerfile `CMD` 啟動真實行程驗證（FR-017、US4-6；research R-9、R-10）。
- **與現行 skill 的比對**：差分測試以 repo 外的 skill 腳本（`TW_FREEWAY_CMS_SKILL_PATH`）與本機 `backend/.tdx-history/` 的 2026-12-14 資料比對 SC-001、SC-002、SC-006，缺檔即 skip；平時由提交的 skill 期望檔（以 `fixtures/prototype-v7` 產生）與單元、整合、契約測試把關（research R-11、R-12）。

## Technical Context

**Language/Version**: Python 3.12（後端）；前端不變

**Primary Dependencies**: 沿用 FastAPI、uvicorn、httpx、pydantic v2、pydantic-settings。**不新增執行期依賴**；dev 依賴也不新增（契約驗證沿用既有測試所用的 `openapi-schema-validator`、`pyyaml`，由 dev 群組的 `openapi-core` 帶入；`hypothesis` 已在 dev 群組）

**Storage**: 無；沿用行程內記憶體快取（即時 60 秒、靜態 24 小時），兩群共用（FR-016）

**Testing**: pytest（unit、contract、integration、differential）、ruff；新增測試見「Project Structure」

**Target Platform**: GCP Cloud Run 單一服務、單一容器映像、`--max-instances 1`（不變，DEC-1）

**Project Type**: web application（`backend/`＋`frontend/`）；本 feature 只動 `backend/` 與文件

**Performance Goals**: 有快取時 95% 查詢 < 1 秒（SC-004）；20 公里雙向回應 p95 ≤ 1,500 字元、最大 ≤ 3,000（SC-002）

**Constraints**: web 群組契約檔、回應快照、前端測試零變動（SC-005）；服務自身日誌不含查詢參數（FR-017）；不收座標；不寫死伺服器網址（DEC-2）

**Scale/Scope**: 個人少量使用（SA-2）；2 個新端點、5 個 user story、21 個 FR、6 個 SC

**已確認的技術選型**（使用者確認，主對話轉達）：沿用現行 Python 3.12、FastAPI、pydantic、pytest（含 contract、differential、integration）、ruff、單一 Cloud Run 服務與單一容器映像；不新增執行期依賴。與 `.specify/memory/baseline/tech-standards.md` 對照：Python API 服務建議 FastAPI，一致，**無偏離**；理由仍記為「沿用既有專案」（research R-1）。無 NEEDS CLARIFICATION。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

導入階段 1：§CP-1～§CP-6 與 §GV 的 MUST 為合併條件；TR／API／DEP 標【參考】，列出供審查對照。

| 條款（MUST） | 設計落點 | Phase 0 前 | Phase 1 後 |
|---|---|---|---|
| §CP-1 變更可追溯至 spec | 每個新增／修改檔案對應 FR／US（下方「FR／SC 對照」）；測試名稱或註解標 `008 FR-nnn`／`US n-m` | PASS | PASS |
| §CP-1 spec 至少含目的與驗收 | spec Approved，含 US1～US5 驗收情境與 SC | PASS | PASS |
| §CP-1 行為與 spec 一致；發現 spec 不足先改 spec | 規劃中發現的疑點列於「使用者裁決」與 research R-16，不在實作中自行偏離 | PASS | PASS |
| §CP-2 機密不寫死、不入版控 | 無新機密；skill 路徑、歷史資料路徑都不是機密，且只在測試用；`.tdx-history/` 已在 `.gitignore` | PASS | PASS |
| §CP-2 機密只經環境變數 | 不變（TDX 金鑰） | PASS | PASS |
| §CP-2 機密不得出現在 log、回應、測試輸出 | 不變；新增的 FR-017 日誌測試另外確認查詢參數不出現 | PASS | PASS |
| §CP-3 環境設定不得寫死 | 不新增設定；文件範例以 `$API_URL` 佔位，不寫正式站網址（DEC-2）；10 分鐘過舊門檻、預設半徑 3 公里、字數上限 20、原文上限 5 則為規格常數，放 domain／application | PASS | PASS |
| §CP-3 明確定義環境別 | 沿用 `APP_ENV` | PASS | PASS |
| §CP-4 核心邏輯有自動化測試，涵蓋正常與主要錯誤 | `domain/query.py`、`domain/conditions.py`、places 互查都有附 ISP 分割表的單元測試；US1～US5 整合測試；US3 每種錯誤皆有案例 | PASS | PASS |
| §CP-4 測試可獨立重複、不依賴外部服務 | 全部用 fixture 或測試內建的 transport；需 repo 外檔案的比對缺檔即 skip（同 `test_legacy_diff`） | PASS | PASS |
| §CP-5 PR 審查、人為核准、連結 spec | 流程面；PR 連結 `specs/008-conditions-api/` | PASS | PASS |
| §CP-6 例外可追蹤 | 本 feature 的設計無 MUST 例外（Complexity Tracking 空白）。DEC-7（修改凍結的 006 證據檔）已記於 spec 決策紀錄 | PASS | PASS |
| §GV-2 例外經審查並記錄 | 同上 | PASS | PASS |
| §GV-3 B 人工審查清單 | 分層（「分層與程式邊界」）、變更範圍宣告（§TR-8）、分割表（§TR-7）、可觀測性（request log 不變）都已列出供審查 | PASS | PASS |
| §GV-3 最終合併由人核准，不得由 AI 自動合併 | 流程面 | PASS | PASS |

【參考】條款：

| 條款 | 對照 |
|---|---|
| §API-1 RESTful、§API-2 契約文件 | 兩個唯讀 GET；agent 群組契約 `specs/008-conditions-api/contracts/openapi.yaml`，web 群組沿用 002 |
| §API-3 互動式文件 | 不變：`/docs`、`/openapi.json` 只在 `APP_ENV=development` 開啟，兩群都會列入 |
| §API-4 責任分離 | transport（HTTP 參數、序列化）／application（取數組裝、過舊判定）／domain（規則）；見下方 |
| §API-5 認證 | 兩群都免登入（FR-021）；接縫在各群組的 `APIRouter` |
| §API-6 統一錯誤 | 沿用 `{code, message, details}`；agent 群組多 4 個錯誤碼，只出現在 agent 群組 |
| §API-8 分頁 | 不適用：回應以查詢範圍界定，不設範圍上限（spec Clarifications、SC-002） |
| §API-9 CORS | 不開放（spec 不在範圍；呼叫端非瀏覽器） |
| §TR-4 日誌 | 每請求一行 JSON（不含 query）不變；關閉含網址的 uvicorn 存取日誌 |
| §TR-7 ISP | `test_query.py`、`test_conditions.py` 檔頭附分割表（特徵／blocks／base） |
| §TR-8 影響範圍宣告 | 見「變更影響範圍」 |

**Gate 結果**：無 MUST 違反，通過（Phase 1 後重檢亦通過）。

## 變更影響範圍（§TR-8）

```text
受影響模組：後端 API（新增 agent 群組）、看板事件合併（抽出共用函式，行為不變）、速率限制（規則表）、日誌設定
變更分層：Transport（新增 agent 子套件；rate_limit 改規則表）／Application（新增 2 個 service；既有檔案不動）／
         Domain（新增 query、conditions；events、places 加共用函式）／Infrastructure（logging 關閉 uvicorn.access）
不受影響：frontend/ 全部、web 群組 4 個端點與 transport/routers.py、transport/schemas.py、transport/errors.py、
         specs/002 契約、frontend/tests/fixtures/api-snapshots/、fixtures/、Dockerfile、compose.yaml、config.py、.env.example
```

## 分層與程式邊界

| 層 | 新增／修改 | 職責 | 不做 |
|---|---|---|---|
| transport/agent | `routers.py`、`params.py`、`schemas.py`、`errors.py` | 路由與 OpenAPI 參數宣告；FR-007（不認得、重複、空值、長度）；domain／application 結果 → 契約 JSON；`QueryError` → 400 | 不判讀、不解析里程或名稱 |
| application | `conditions_service.py`、`places_service.py`（皆新；`status_service.py` 不動） | 取快取資料、記憶分段事件、算資料時間與 `stale`、呼叫 domain | 不碰 HTTP 物件 |
| domain | `query.py`（新）、`conditions.py`（新）、`events.py`（抽 `event_candidates`、加 `merge_contiguous`）、`places.py`（加 `highway_range`、`find_places`、`places_around`） | 純函式：參數規則與檢查順序、選取、合併、排序 | 只 import `domain/`（AGENTS.md） |
| infrastructure | `logging.py` | 關閉 `uvicorn.access` | — |
| 組裝 | `main.py` | 建立 service、掛 agent router（在 SPA router 前）、速率限制規則表、安裝 agent 錯誤 handler | — |

兩群的邊界（FR-018、FR-020）：

- **各自定義**：路由（`transport/routers.py` 的 `api` 與 `transport/agent/routers.py` 的 `agent_api`）、回應 schema（`transport/schemas.py` 與 `transport/agent/schemas.py`，互不 import 對方的類別）、錯誤碼型別（web 的 `ErrorCode` 不變；agent 另有 `AgentErrorCode`）、契約檔與契約測試、service 容器（web 的 `Services` 不變；agent 另有 `AgentServices`，放在 `app.state.agent_services`）。
- **共用**：`Datasets`（取數與快取）、`domain/` 的看板判讀（`make_message`）、分類、位置判讀、層別推定、事件候選與合併、交流道主資料、`near_places`、`menu_stops`；`ApiError`／`UpstreamUnavailable`／404／405／500／429 的共用 handler 與中介層（產生的 `{code, message, details}` 同時符合兩份契約的 `Error`，由兩個契約測試分別驗證；research R-2）。

## 關鍵設計

### 1. 路由、schema、錯誤（FR-001、FR-015、FR-018～FR-020）

- `agent_api = APIRouter(prefix="/api/agent/v1")`，兩條 GET：`/conditions`（`operation_id="getConditions"`）、`/places`（`findPlaces`）。參數以 `Annotated[str | None, Query(alias=...)]` 宣告（含 `radiusKm`、`from` 的別名），讓開發模式的 OpenAPI 列出與契約相同的參數名稱；實際檢查讀 `request.query_params.multi_items()`（research R-3）。
- 200 回應 `Cache-Control: no-store`（FR-016）；JSON 由 `JSONResponse` 輸出（無多餘空白，即 SC-002 的量測基準）。
- 錯誤：domain 拋 `QueryError(code, message, details)`；`transport/agent/errors.py` 安裝其 handler，以 agent 的 `AgentErrorResponse` 序列化為 400。只有 agent 程式路徑會拋 `QueryError`；全域 `RequestValidationError` handler 不改，agent 路由也不會觸發它。
- agent 群組不讀 `X-Fixture-Scenario`（測試改注入 transport 與時鐘；research R-19）。
- 未知的 `/api/agent/v1/*` 由既有 SPA router 回 404 `NOT_FOUND`；非 GET 由既有 405 handler 處理，兩者格式符合 agent 契約的 `Error`（research R-20）。

### 2. 參數檢查與固定順序（FR-002～FR-007、FR-015、FR-019）

每一步的錯誤碼、`details`、訊息見 [data-model.md](./data-model.md) §3。順序：

1. **通用（transport，FR-007）**：不認得的名稱 → 重複 → 空值（去頭尾空白後）或超過 20 字。
2. **參數組合（domain，FR-002、US3-10）**：`at` 與 `from`／`to` 併用 → 三者皆無 → `radiusKm` 與 `from`／`to` 併用 → 缺一端。接著檢查範圍寫法的值：`from`／`to`／`at` 以數字或正負號開頭但不合里程格式（FR-003）、`radiusKm` 不是有限正數。
3. **國道**：`highway` 值 → 省略時的推定（`HIGHWAY_REQUIRED`、跨國道的 `PLACE_NOT_FOUND`，FR-005）。
4. **方向**：`direction` 值與該國道可用方向（FR-006）。
5. **名稱**：在該國道比對（`PLACE_AMBIGUOUS`、`PLACE_NOT_FOUND`，FR-004）。
6. **里程範圍**：截到端點；整段在國道外，或中心點在外 → `KM_OUT_OF_RANGE`（FR-009、DEC-5）。

spec 的順序「參數組合 → 國道 → 方向 → 名稱 → 里程範圍」完整保留；第 1 步與第 2 步後半是 spec 沒有排定的 FR-007、FR-003 檢查，放在需要它們的步驟（research R-4）。`places` 的順序：通用 → 組合（`name` 與 `km` 恰給一個）→ `km` 格式 → `highway` 值 → 以 `km` 查卻沒給國道（`HIGHWAY_REQUIRED`）→ 里程範圍。

### 3. 合併規則共用（FR-010、SC-005）

- `domain/events.py`：
  - 抽出 `event_candidates(msgs) -> list[Candidate]`（`build_status` 內原本的 list comprehension，原樣搬出），`build_status` 改呼叫它。
  - 新增 `merge_contiguous(cands) -> list[MergedGroup]`：呼叫 `merge_candidates(cands, stops={})`，即既有 `_merge_by_section` 在沒有交流道表時的路徑（只依範圍重疊或端點相接，union-find 遞移）。web 的 `build_status` 照舊傳入交流道表，另依交流道區間合併。
- web 群組的程式路徑除了「把 list comprehension 換成函式呼叫」外不變；輸出逐位元不變由既有 `test_api_snapshots`（對照提交的前端快照）、`test_events`、`test_legacy_diff` 與前端測試共同把關（SC-005）。
- agent 的事件組裝在 `domain/conditions.py`：每組 `MergedGroup` 成為一件 `SegmentEvent`；`texts` 依（範圍長度遞減、起點遞增、訊息出現順序）排序後去重取前 5；`boards` 為不重複看板數（research R-6）。

### 4. 判讀結果共用（FR-016、FR-020、SC-004）

- `ConditionsService` 取 `Datasets` 的快取資料，自己呼叫 `make_message` 與 `segment_events`，以來源物件身分記憶「整份快照的分段事件與候選訊息」（沿用 `Memo`）；每次查詢只做範圍、方向篩選與排序。
- 判讀程式與 web 同一份，記憶各自一份。實測整份快照約 1,005 則、判讀約 11 毫秒，每次即時資料更新最多多算一次；web 的 `StatusService` 因此不用改（使用者裁決，research R-7）。

### 5. 存取控制與限流接縫（FR-016、FR-021）

- `RateLimitMiddleware` 由「只計 `/api/`」改為接收規則表 `rules: tuple[tuple[str, SlidingWindowLimiter], ...]`（前綴 → limiter，第一個符合者生效，皆不符則不限制）。`main.py` 設定 `(("/api/agent/", shared), ("/api/", shared))`，`shared` 為同一個 `SlidingWindowLimiter(settings.rate_limit_per_minute)`，兩群合計計數（US4-5）。日後要分開時只改 `main.py` 這一處。
- 存取控制：兩群各為獨立 `APIRouter`，日後在 `agent_api` 加 `dependencies=[...]` 即只套用到 agent 群組。本 feature 不新增驗證程式或環境變數。

### 6. 日誌不含查詢參數（FR-017、US4-6）

- `infrastructure/logging.py` 的 `configure_logging` 停用 `uvicorn.access` logger。uvicorn 在載入 app 之前設定自己的 logger，`create_app` 於載入時才執行，因此對所有以 `uvicorn app.main:app` 啟動的方式都生效。專案自己的 request log（method、path、status、耗時）不變。
- 驗證：`tests/integration/test_no_query_in_logs.py` 讀根目錄 `Dockerfile` 的 `CMD`，以相同指令在 `backend/` 啟動真實的 uvicorn 行程（`APP_ENV=test TDX_MODE=fixture`、隨機埠），送出帶特徵值的 `conditions`、`places` 查詢（含 200、400 與 URL 編碼的中文名稱），結束行程後檢查 stdout＋stderr：特徵值的原文與 URL 編碼形式都不出現，且確實有這些請求的 JSON request log 行（證明有在記錄）（research R-10）。

### 7. 與現行 skill 的比對（SC-001、SC-002、SC-006）

詳見 research R-11、R-12。

| 測試（`tests/differential/test_agent_vs_skill.py`） | 需要 | 缺少時 |
|---|---|---|
| `test_hist_conditions_match_skill`（SC-001） | `TW_FREEWAY_CMS_SKILL_PATH`（skill 的 `scripts/` 目錄，commit `6ad45f6`）＋ `backend/.tdx-history/static-2026-12-14.json`、`cmslive-2026-12-14.jsonl` | skip |
| `test_hist_names_match_skill`（SC-001 名稱換算） | skill 路徑＋歷史資料 | skip |
| `test_hist_response_size`（SC-002） | 歷史資料 | skip |
| `test_hist_places_match_skill`（SC-006） | skill 路徑＋歷史資料 | skip |
| `test_fixture_matches_committed_skill_expected` | 提交的 `skill_expected.json`（由 `gen_skill_expected.py` 以 prototype-v7 跑 skill 產生） | **缺檔即失敗** |
| `test_live_fixture_matches_skill` | skill 路徑 | skip |

比對在 application＋schema 層進行（與路由共用同一個 body 產生函式，不經 HTTP），雙方吃同一份看板與訊息輸入；HTTP 參數解析由整合與契約測試覆蓋。

### 8. 契約測試（FR-017、FR-018）

`tests/contract/test_openapi_contract.py`（web）只改「端點集合」與「參數集合」兩項的取樣範圍：開發模式 OpenAPI 的路徑先依前綴分群，web 群組的斷言內容不變（路由＝002 契約路徑、參數＝`{"highway"}`、無座標、無 `X-Fixture-Scenario`），另加「所有 `/api/` 路徑恰屬兩群之一」。agent 群組新檔 `tests/contract/test_agent_openapi_contract.py`：路由與參數逐端點等於 008 契約；兩群都不得有座標類參數或 request body；各回應（200、契約所列每個 400 範例情境、429、503、404）以 008 契約驗證（research R-13）。

### 9. 文件（FR-018、DEC-2）

- `README.md`：「架構」的端點表改為兩群（各附契約檔路徑）；新增「agent 群組」小節，`curl --get --data-urlencode` 範例以 `$API_URL` 佔位（例：本機 `http://localhost:8080`），註明 `+` 要編碼、`events` 為空不等於順暢、資料來源標示；「看板訊息判讀」加一行說明兩群的合併差異；部署後驗證清單加一項 agent 端點檢查與「日誌不含查詢參數」。
- `AGENTS.md`：「先讀哪裡」加「改 `/api/agent/v1` 回應 → `specs/008-conditions-api/contracts/openapi.yaml`」，原「改 `/api/v1` 回應」列註明是 web 群組；「程式邊界」加分群規則（agent 群組在 `transport/agent/`，兩群 schema 互不 import，判讀與合併只在 `domain/`，參數規則在 `domain/query.py`）；「完成條件」的 skip 說明改為列出需要 repo 外檔案的測試與各自的環境變數。
- 不寫入任何正式站網址。

## FR／SC 對照

| ID | 設計落點 | 驗證 |
|---|---|---|
| FR-001 | `transport/agent/routers.py` `/conditions` | 契約、整合 US1 |
| FR-002 | `domain/query.py` 組合檢查 | `test_query`、整合 US3-10 |
| FR-003 | `domain/query.py` `parse_km` | `test_query`、整合 US2-8、US3-11 |
| FR-004 | `domain/query.py` `match_place` | `test_query`、整合 US2-6、US3-3 |
| FR-005 | `domain/query.py` 國道推定 | `test_query`、整合 US2-1、US2-4、US3-1、US3-2、US3-8 |
| FR-006 | `domain/query.py` 方向 | 整合 US1-4、US2-1～US2-3、US3-6 |
| FR-007 | `transport/agent/params.py` | 整合 US3-7、US3-11、US5-5 |
| FR-008 | `domain/query.py` `ResolvedQuery`＋`near_places` | 整合 US1-3、US2-1、US2-5 |
| FR-009 | `domain/conditions.py` 篩選；`domain/query.py` 截斷 | 整合 US1-2、US1-5、US2-7 |
| FR-010 | `domain/events.py` `event_candidates`、`merge_contiguous` | `test_conditions` US1-1、US1-10；SC-001 |
| FR-011 | `domain/conditions.py` `SegmentEvent` | `test_conditions` US1-9 |
| FR-012 | `domain/conditions.py` 排序 | `test_conditions` US1-8 |
| FR-013 | `domain/conditions.py` `RoadMessage` | `test_conditions` US1-6；SC-001 |
| FR-014 | `application/conditions_service.py` 資料時間與 `stale` | 整合 US4-1、US4-2、US4-4 |
| FR-015 | `QueryError`＋`transport/agent/errors.py` | 整合 US3 全部、契約 400 範例 |
| FR-016 | 共用 `Datasets`；限流規則表指向同一 limiter；`no-store` | 整合 US4-3、US4-5 |
| FR-017 | 停用 `uvicorn.access`；無座標參數 | `test_no_query_in_logs`（US4-6）、契約座標斷言 |
| FR-018 | 兩個 router、兩份契約、兩個契約測試 | 契約測試、SC-005 |
| FR-019 | `/places`；`domain/places.py` `find_places`、`places_around`；`domain/query.py` `resolve_places_query` | 整合 US5、SC-006 |
| FR-020 | `transport/agent/schemas.py` 獨立；共用 application／domain | 契約測試、code review |
| FR-021 | 限流規則表、群組 router | 整合 US4-5（合計）、`test_transport` 規則表案例 |
| SC-001 | 差分測試（HIST）＋提交的 skill 期望檔 | `test_agent_vs_skill` |
| SC-002 | 差分測試量測字元數 | `test_hist_response_size` |
| SC-003 | 錯誤 `details` 可代回 | `test_agent_api.py` 的 SC-003 案例（每種錯誤代回後 200；兩種例外檢查 `message`） |
| SC-004 | 記憶分段事件，查詢只篩選 | `test_perf.py` 新增 agent 案例（p95 < 1 秒） |
| SC-005 | web 程式路徑不變 | `test_api_snapshots`、前端測試、quickstart 的 `git diff` 檢查 |
| SC-006 | places 差分 | `test_hist_places_match_skill`＋提交期望檔 |

## Project Structure

### Documentation (this feature)

```text
specs/008-conditions-api/
├── spec.md              # Approved
├── plan.md              # 本檔
├── research.md          # Phase 0：決策、理由、否決方案
├── data-model.md        # Phase 1：參數、檢查順序、domain 型別、回應對照
├── quickstart.md        # Phase 1：驗證指令與預期結果
├── contracts/
│   └── openapi.yaml     # agent 群組契約（已 review）
└── tasks.md             # Phase 2（/speckit-tasks 產出）
```

### Source Code (repository root)

只列 008 變動處；其餘同 001／003 plan。

```text
backend/
├── app/
│   ├── main.py                              # 改：建立 ConditionsService、PlacesService；掛 agent_api；限流規則表；安裝 agent 錯誤 handler
│   ├── domain/
│   │   ├── query.py                         # 新：QueryError、parse_km、match_place、resolve_conditions、resolve_places_query
│   │   ├── conditions.py                    # 新：SegmentEvent、RoadMessage、segment_events、select_conditions
│   │   ├── events.py                        # 改：抽出 event_candidates；新增 merge_contiguous（web 行為不變）
│   │   └── places.py                        # 改：新增 highway_range、find_places、places_around
│   ├── application/
│   │   ├── conditions_service.py            # 新：資料時間、stale、呼叫 domain
│   │   └── places_service.py                # 新
│   ├── transport/
│   │   ├── agent/__init__.py、routers.py、params.py、schemas.py、errors.py   # 新：agent 群組
│   │   └── rate_limit.py                    # 改：前綴規則表
│   └── infrastructure/logging.py            # 改：停用 uvicorn.access
└── tests/
    ├── agent_places.py                                        # 新：測試用地點表（驗收情境引用的里程；不改 fixtures/）
    ├── unit/test_query.py、test_conditions.py                 # 新（檔頭附 ISP 分割表）
    ├── unit/test_events.py、test_places.py                    # 改：加 event_candidates、merge_contiguous、互查函式
    ├── integration/test_agent_api.py                          # 新：US1～US5、SC-003
    ├── integration/test_no_query_in_logs.py                   # 新：US4-6（真實行程）
    ├── integration/test_transport.py                          # 改：限流規則表、兩群合計（US4-5）
    ├── integration/test_perf.py                               # 改：加 agent 查詢 p95（SC-004）
    ├── contract/test_openapi_contract.py                      # 改：路徑與參數依群組分開斷言
    ├── contract/test_agent_openapi_contract.py                # 新
    └── differential/
        ├── test_agent_vs_skill.py                             # 新：SC-001、SC-002、SC-006
        ├── gen_skill_expected.py                              # 新：以 prototype-v7 跑 skill，產生期望檔
        └── skill_expected.json                                # 新：提交的期望檔

README.md、AGENTS.md                                          # 改：兩群 API 與各自契約檔
```

**Structure Decision**：沿用雙目錄 web application；本 feature 只動 `backend/` 與根目錄文件。agent 群組以 `transport/agent/` 子套件與 web 群組並列，application／domain 共用。

## 使用者裁決（2026-12-18 plan review）

1. **`33K+500` 在網址中的 `+`**（FR-003、契約 `from` 說明）：查詢字串的 `+` 會被解碼成空白，未編碼的 `?from=33K+500` 會回 `INVALID_ARGUMENT`。**決定**：spec 不變，不接受空白寫法；契約 `from` 的說明與里程格式錯誤的 `message` 都提醒 `+` 須編碼，skill 改接時一律用 `--data-urlencode`。否決「也接受 `33K 500`」（research R-16）。

## Complexity Tracking

無憲章 MUST 違反，無須記錄。
