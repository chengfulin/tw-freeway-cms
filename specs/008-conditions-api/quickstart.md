# Quickstart: 路段路況查詢 API（008）驗證指南

**Feature**: `008-conditions-api` | **Plan**: [plan.md](./plan.md) | **契約**: [contracts/openapi.yaml](./contracts/openapi.yaml)

本檔只說明怎麼驗證；欄位定義見契約，規則見 [data-model.md](./data-model.md)。指令皆從 repo 根目錄執行。全程不需 TDX 金鑰。

## 0. 前置

- `backend/` 已 `uv sync`；前端依 README 安裝（只為跑 SC-005 的前端測試）。
- 選用（缺少時相關測試 skip）：
  - skill 腳本：`chengfulin/skills` commit `6ad45f6` 的 `skills/tw-freeway-cms/scripts/`，以 `TW_FREEWAY_CMS_SKILL_PATH` 指向該目錄。
  - 歷史資料：`backend/.tdx-history/static-2026-12-14.json`、`cmslive-2026-12-14.jsonl`（`backend/tools/tdx_history.py fetch 2026-12-14`，需金鑰；不入版控）。

## 1. 完成條件（AGENTS.md）

```bash
(cd backend  && uv run pytest && uv run ruff check .)
(cd frontend && npm run test && npm run typecheck && npm run lint && npm run e2e)
```

預期：全數通過。skip 只會來自缺少 repo 外檔案的測試（`LEGACY_FREEWAY_CMS_PATH`、`TW_FREEWAY_CMS_SKILL_PATH`、`backend/.tdx-history/`），skip 訊息會說明缺什麼。

## 2. 分項測試

| 範圍 | 指令（於 `backend/`） | 預期 |
|---|---|---|
| 參數規則、選取、合併（單元） | `uv run pytest tests/unit/test_query.py tests/unit/test_conditions.py tests/unit/test_events.py tests/unit/test_places.py` | 通過 |
| US1～US5、SC-003（整合） | `uv run pytest tests/integration/test_agent_api.py` | 通過 |
| 兩群契約 | `uv run pytest tests/contract/` | 通過；web 群組斷言內容不變 |
| 限流合計（US4-5、FR-021） | `uv run pytest tests/integration/test_transport.py` | 通過 |
| 日誌不含查詢參數（US4-6） | `uv run pytest tests/integration/test_no_query_in_logs.py` | 通過（會以 Dockerfile 的 `CMD` 啟動真實 uvicorn 行程，約數秒） |
| 效能（SC-004） | `uv run pytest tests/integration/test_perf.py` | agent 查詢 p95 < 1,000 ms |
| 提交的 skill 期望檔 | `uv run pytest tests/differential/test_agent_vs_skill.py -k committed` | 通過；期望檔缺檔即失敗 |

## 3. 與現行 skill 比對（SC-001、SC-002、SC-006）

```bash
cd backend
TW_FREEWAY_CMS_SKILL_PATH=<skills repo>/skills/tw-freeway-cms/scripts \
  uv run pytest tests/differential/test_agent_vs_skill.py -s
```

預期：

- `test_hist_conditions_match_skill`（SC-001）：720 個快照、四條國道每 20 公里一段（雙向與兩個單向），`events`、`messages` 差異 0。
- `test_hist_response_size`（SC-002）：輸出各國道 p95 與最大字元數；p95 ≤ 1,500、最大 ≤ 3,000（試算 p95 最高 1,190、最大 2,522）。
- `test_hist_places_match_skill`（SC-006）：全部名稱與每一整數公里差異 0。
- `test_live_fixture_matches_skill`：以 prototype-v7 即時跑 skill，結果等於提交的 `skill_expected.json`。

期望檔需要重產時（skill 或 fixture 改變，且差異有 spec 依據）：

```bash
cd backend
TW_FREEWAY_CMS_SKILL_PATH=… uv run python tests/differential/gen_skill_expected.py
```

## 4. 手動走查（本機 fixture）

```bash
cd backend
APP_ENV=test TDX_MODE=fixture uv run uvicorn app.main:app --port 8080
# 另一個終端機
API_URL=http://localhost:8080
```

| 驗證 | 指令 | 預期 |
|---|---|---|
| 里程範圍 | `curl -s --get "$API_URL/api/agent/v1/conditions" --data-urlencode highway=1 --data-urlencode from=10 --data-urlencode to=40` | 200；`query.km` 為 `[10, 40]`、`directions` 為 `["N","S"]`；`data.source` 為資料來源全名；`Cache-Control: no-store` |
| 名稱與方向推定 | `… --data-urlencode from=汐止 --data-urlencode to=林口` | 200；`query.highway` 為 `"1"`、`directions` 為 `["S"]` |
| 公里加公尺 | `… --data-urlencode highway=3 --data-urlencode from=33K+500 --data-urlencode to=35` | 200；`query.km[0]` 為 33.5 |
| `+` 未編碼 | `curl -s "$API_URL/api/agent/v1/conditions?highway=3&from=33K+500&to=35"` | 400 `INVALID_ARGUMENT`，`fields` 為 `["from"]`，`message` 提示 `+` 要編碼 |
| 截到端點 | `… --data-urlencode highway=5 --data-urlencode from=50 --data-urlencode to=60` | 200；`query.km` 為 `[50, 54.2]`（fixture 的國 5 終點是 54.2，真實資料為 54.3） |
| 拼錯參數 | `… --data-urlencode highway=1 --data-urlencode at=台中 --data-urlencode radius=5` | 400 `INVALID_ARGUMENT`，`fields` 為 `["radius"]` |
| 互查 | `curl -s --get "$API_URL/api/agent/v1/places" --data-urlencode name=新竹` | 200；`places` 依國道、里程排序 |
| 兩群並存 | `curl -s "$API_URL/api/v1/highways/1/status" \| head -c 200` | 200；web 群組回應形狀不變 |
| 日誌 | 檢視啟動 uvicorn 的終端機輸出 | 只有 JSON request log（`path` 無 query）；沒有 `GET /api/agent/v1/conditions?...` 這種存取日誌 |

## 5. SC-005：web 群組零變動

```bash
git diff --stat main -- specs/002-requirement-refinement/contracts/openapi.yaml \
  frontend/tests/fixtures/api-snapshots/ frontend/src/ frontend/tests/ frontend/e2e/
```

預期：無輸出。另 `uv run pytest tests/integration/test_api_snapshots.py` 通過（後端輸出等於提交的前端快照）。

## 6. 部署後（使用者明確要求部署時才進行）

以預覽 revision 的網址設 `API_URL`（不寫進任何檔案），執行 §4 的前兩列與「拼錯參數」，並在 Cloud Run 日誌確認服務輸出不含查詢參數（平台自己的請求日誌不在此限，DEC-3）。
