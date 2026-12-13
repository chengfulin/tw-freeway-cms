# Quickstart：國道即時路況查詢 Web App（驗證指南）

**對應**：[plan.md](./plan.md)、[contracts/openapi.yaml](./contracts/openapi.yaml)、[contracts/ui-contracts.md](./contracts/ui-contracts.md)、[data-model.md](./data-model.md)

本檔是「怎麼跑起來、怎麼證明它對」的指南；實作細節見 tasks.md。

## 1. 前置

- Python 3.12（以 uv 管理依賴，`backend/uv.lock`）、Node 22 LTS、Docker（含 compose）。
- Playwright 瀏覽器：`cd frontend && npx playwright install chromium webkit`（webkit 供跨瀏覽器與 iPhone 模擬冒煙）。
- 真實 TDX 冒煙才需要：TDX 一般會員的 client id／secret（不入版控）。

## 2. 環境變數（`.env.example` 列名稱，`.env` 不入版控）

| 變數 | 必要 | 預設 | 說明 |
|---|---|---|---|
| `APP_ENV` | 是 | — | `development`／`test`／`production`；production 關閉 `/docs`、拒絕 fixture 模式 |
| `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET` | production 必要 | — | 機密；Cloud Run 由 Secret Manager 注入 |
| `TDX_BASE_URL` | 否 | `https://tdx.transportdata.tw/api/basic` | |
| `TDX_AUTH_URL` | 否 | TDX OIDC token 端點 | |
| `TDX_MODE` | 否 | `live` | `fixture`＝以 `fixtures/prototype-v3` 產生 TDX 回應（僅非 production）；`APP_ENV=test` 時另接受請求 header `X-Fixture-Scenario` 逐請求選擇定位情境看板 |
| `TDX_HTTP_TIMEOUT_SEC` | 否 | 10 | TDX HTTP 請求逾時（秒） |
| `TDX_RETRY_BACKOFF_SEC` | 否 | 20 | TDX 失敗後不重試、直接回舊快取的退避秒數（research R-4） |
| `LIVE_TTL_SEC`／`STATIC_TTL_SEC` | 否 | 60／86400 | |
| `RATE_LIMIT_PER_MINUTE` | 否 | 120 | 每 IP |
| `TRUSTED_PROXY_HOPS` | 否 | 0 | 前方可信代理層數，限流取 `X-Forwarded-For` 右數第 N 段；0＝用連線 IP（compose 直連）；Cloud Run 部署須設 1（§DEP-7） |
| `STATIC_DIR` | 否 | `frontend/dist` | FastAPI 提供的 SPA 產物目錄；E2E 設為 `frontend/dist-test`，容器內指向 production build |
| `CSP_EXTRA_SOURCES` | 否 | 空 | |
| `LOG_LEVEL` | 否 | `INFO` | |
| `PORT` | 否 | 8080 | |
| `LEGACY_FREEWAY_CMS_PATH` | 否 | — | 舊 `freeway_cms.py` 路徑（repo 外）：產生 legacy 期望檔與 hypothesis 即時差分需要；已提交的期望檔比對不需要（缺期望檔即失敗） |

## 3. 本機開發（fixture 模式，不需 TDX 金鑰）

```bash
# 後端
cd backend && uv sync
APP_ENV=development TDX_MODE=fixture uv run uvicorn app.main:app --reload --port 8080
# 前端（另一個終端）
cd frontend && npm ci && npm run dev        # Vite proxy /api → :8080
```

開 `http://localhost:5173/?fixture=1`：前端只把**定位、時鐘、語音、storage** 換成替身（預設情境 A、時鐘 08:45）；路況資料一律經 `/api/v1/*` 取自後端 fixture 模式（`TDX_MODE=fixture` 為唯一基礎資料來源，前端不使用 FakeApi）。更新失敗、從未取得等資料狀態不由 `?fixture=1` 提供，手動走查時以瀏覽器 DevTools 封鎖請求製造，E2E 則以 Playwright `page.route` 製造。development 環境不接受情境 header，定位情境的已通過看板（情境 A／B 等）只在 E2E（`APP_ENV=test`）出現。

## 4. 容器（與 Cloud Run 相同映像）

```bash
docker compose up --build          # 讀 .env；服務於 http://localhost:8080
curl -s localhost:8080/api/v1/health
```

## 5. 自動化驗證

| 指令 | 驗證 |
|---|---|
| `cd backend && uv run pytest` | 判讀單元＋hypothesis、快取與失敗沿用、API 契約（對 openapi.yaml）、fixture 端到端（原文→EV）、已提交 legacy 期望檔比對（缺檔即失敗） |
| `cd backend && LEGACY_FREEWAY_CMS_PATH=~/Documents/Personal/skills/skills/deprecated/freeway-cms/scripts/freeway_cms.py uv run pytest tests/differential` | 與舊工具 hypothesis 即時差分（SC-005；D-5 差異除外）；無舊檔環境此部分 skip，implement 期間至少本機實跑一次並記錄 |
| `cd frontend && npm run test` | domain 純函式＋fast-check、stores 狀態機、`useUpdateCycle`、元件（FakeApi＋API 快照只用於此層） |
| `cd frontend && npm run e2e` | 先 `vite build --mode test`（輸出 `frontend/dist-test/`），由 FastAPI（`APP_ENV=test TDX_MODE=fixture STATIC_DIR=frontend/dist-test`）同源提供；US1～US7 的 AC／AC-P／AC-S（chromium 1440×900）、`@smoke` 子集另跑 webkit、Pixel 7、iPhone 14 模擬並量測 SC-002；資料狀態以 `page.route` 改寫 `/api/v1/*`；每個測試斷言 console 無 CSP 違規 |
| `cd frontend && npm run e2e:compare` | Prototype 並列比對（chromium）：56 個狀態截圖輸出到 `test-results/compare/`，DOM 斷言區塊順序與逐字文案 |
| `cd frontend && npm run lint && npm run typecheck` | ESLint（含 `vue/no-v-html`）、vue-tsc |

## 6. 關鍵情境手動走查（fixture 模式，1440×900）

| # | 操作 | 預期 | 對照 |
|---|---|---|---|
| 1 | 首頁選國道 1 號、頭份→新竹，按查詢 | 「國 1 北向 頭份→新竹」，事故 1、壅塞 1、施工封閉管制 1 | AC-01、S3-02 |
| 2 | 點示意條壅塞色段 | 壅塞卡展開，「3 面看板」與 3 則原文 | AC-10、S3-03 |
| 3 | 「← 修改查詢」→ 勾雙向 → 查詢 | 北向、南向兩區，壅塞件數 2 | AC-03、S3-07 |
| 4 | 里程子模式國 5 南向輸入 60 後離開欄位 | 紅框「超出國道 5 號里程範圍（0–54.2K）」、查詢不可按 | AC-05、S1-04 |
| 5 | 前方路況（情境 A、無方位角）按開始定位，再於 DevTools 執行 `__fixtureControls.clock.advance(6000)`（FakeClock 不自走） | 「正在取得位置…」→「正在判定行進方向…」→「國 3 南向 約 31.2K（安坑附近）」 | AC-P17、S4-01 |
| 6 | 情境 A 切 3 公里並按播報 | 播報「前方 3 公里有事故。」開頭，按鈕「停止」；切距離即停止 | AC-15、AC-P26 |
| 7 | DevTools 封鎖 `/api/v1/highways/*/status` 後查詢（從未取得資料） | 「資料時間 —」「目前無法取得路況資料」「重試」，頁首無「重新整理」 | AC-P20、S3-17 |
| 8 | 收藏「回新竹」→ 回首頁 | 常用路段「2 / 10」含「回新竹」 | AC-18、S1-10 |
| 9 | fake 定位：結果頁自動更新時逾時 | 留在結果頁、「定位失敗，顯示 1 分鐘前的位置」（自動更新間隔 60 秒） | AC-S2、D-2 |

## 7. 真實 TDX 冒煙（部署前一次）

```bash
APP_ENV=development TDX_CLIENT_ID=... TDX_CLIENT_SECRET=... uv run uvicorn app.main:app --port 8080
curl -s localhost:8080/api/v1/highways | jq '.highways[] | {id, n: (.interchanges|length), maxKm}'
curl -s localhost:8080/api/v1/highways/1/status | jq '{dataTime, events: (.events|length)}'
```
預期：四條國道交流道數 > 0、國 5 `maxKm` ≈ 54.2、`dataTime` 等於 TDX 當下根層 `UpdateTime` 或至多落後一個發布步進（SC-001，D-13；TDX 上游本身延遲約 4–6 分鐘）；log 無 token。交流道里程與 fixture 不符時登記偏離，不改資料（research R-11、D-14）；交流道清單不含服務區、休息站、高公局、轉接道、「高架…端」（D-14）。

## 8. 部署（Cloud Run）

```bash
gcloud run deploy tw-freeway-cms --source . --region asia-east1 \
  --min-instances 0 --max-instances 1 --concurrency 80 \
  --set-env-vars APP_ENV=production \
  --set-secrets TDX_CLIENT_ID=tdx-client-id:latest,TDX_CLIENT_SECRET=tdx-client-secret:latest
```
驗證：`/api/v1/health` 200；`/docs` 404（§API-3）；回應含 `X-Content-Type-Options: nosniff` 與 CSP（§FE-2）；手機開 run.app 網址完成主要流程（SC-003、SC-006）。

**手機實機走查（使用者手動項，不阻塞自動流程）**：部署後於 iOS Safari、Android Chrome（近 2 版）依 README「部署（Cloud Run）」的實機清單走查交流道查詢、里程查詢、定位前方、收藏重查與窄螢幕版面，記錄裝置／版本／結果；FR-019／SC-006 的驗收證據以此清單為準，Playwright 行動裝置模擬僅為冒煙。
