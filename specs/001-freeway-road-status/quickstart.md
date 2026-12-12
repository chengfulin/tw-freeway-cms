# Quickstart：國道即時路況查詢 Web App（驗證指南）

**對應**：[plan.md](./plan.md)、[contracts/openapi.yaml](./contracts/openapi.yaml)、[contracts/ui-contracts.md](./contracts/ui-contracts.md)、[data-model.md](./data-model.md)

本檔是「怎麼跑起來、怎麼證明它對」的指南；實作細節見 tasks.md。

## 1. 前置

- Python 3.12、Node 22 LTS、Docker（含 compose）。
- Playwright 瀏覽器：`cd frontend && npx playwright install chromium`。
- 真實 TDX 冒煙才需要：TDX 一般會員的 client id／secret（不入版控）。

## 2. 環境變數（`.env.example` 列名稱，`.env` 不入版控）

| 變數 | 必要 | 預設 | 說明 |
|---|---|---|---|
| `APP_ENV` | 是 | — | `development`／`test`／`production`；production 關閉 `/docs`、拒絕 fixture 模式 |
| `TDX_CLIENT_ID`、`TDX_CLIENT_SECRET` | production 必要 | — | 機密；Cloud Run 由 Secret Manager 注入 |
| `TDX_BASE_URL` | 否 | `https://tdx.transportdata.tw/api/basic` | |
| `TDX_AUTH_URL` | 否 | TDX OIDC token 端點 | |
| `TDX_MODE` | 否 | `live` | `fixture`＝以 `fixtures/prototype-v3` 產生 TDX 回應（僅非 production） |
| `LIVE_TTL_SEC`／`STATIC_TTL_SEC` | 否 | 60／86400 | |
| `RATE_LIMIT_PER_MINUTE` | 否 | 120 | 每 IP |
| `CSP_EXTRA_SOURCES` | 否 | 空 | |
| `LOG_LEVEL` | 否 | `INFO` | |
| `PORT` | 否 | 8080 | |
| `LEGACY_FREEWAY_CMS_PATH` | 否 | — | 舊 `freeway_cms.py` 路徑，設了才跑即時差分測試 |

## 3. 本機開發（fixture 模式，不需 TDX 金鑰）

```bash
# 後端
cd backend && python -m venv .venv && . .venv/bin/activate && pip install -e '.[dev]'
APP_ENV=development TDX_MODE=fixture uvicorn app.main:app --reload --port 8080
# 前端（另一個終端）
cd frontend && npm ci && npm run dev        # Vite proxy /api → :8080
```

開 `http://localhost:5173/?fixture=1`，前端改用 fake 定位／時鐘／語音（預設情境 A、時鐘 08:45）。

## 4. 容器（與 Cloud Run 相同映像）

```bash
docker compose up --build          # 讀 .env；服務於 http://localhost:8080
curl -s localhost:8080/api/v1/health
```

## 5. 自動化驗證

| 指令 | 驗證 |
|---|---|
| `cd backend && pytest` | 判讀單元＋hypothesis、快取與失敗沿用、API 契約（對 openapi.yaml）、fixture 端到端（原文→EV） |
| `cd backend && LEGACY_FREEWAY_CMS_PATH=~/Documents/Personal/skills/skills/deprecated/freeway-cms/scripts/freeway_cms.py pytest tests/differential` | 與舊工具差分（SC-005；D-5 差異除外） |
| `cd frontend && npm run test` | domain 純函式＋fast-check、stores 狀態機、元件 |
| `cd frontend && npm run e2e` | US1～US7 的 AC／AC-P／AC-S（Playwright，fixture 模式） |
| `cd frontend && npm run e2e:compare` | Prototype 並列比對：56 個狀態截圖輸出到 `test-results/compare/`，DOM 斷言區塊順序與逐字文案 |
| `cd frontend && npm run lint && npm run typecheck` | ESLint（含 `vue/no-v-html`）、vue-tsc |

## 6. 關鍵情境手動走查（fixture 模式，1440×900）

| # | 操作 | 預期 | 對照 |
|---|---|---|---|
| 1 | 首頁選國道 1 號、頭份→新竹，按查詢 | 「國 1 北向 頭份→新竹」，事故 1、壅塞 1、施工封閉管制 1 | AC-01、S3-02 |
| 2 | 點示意條壅塞色段 | 壅塞卡展開，「3 面看板」與 3 則原文 | AC-10、S3-03 |
| 3 | 「← 修改查詢」→ 勾雙向 → 查詢 | 北向、南向兩區，壅塞件數 2 | AC-03、S3-07 |
| 4 | 里程子模式國 5 南向輸入 60 後離開欄位 | 紅框「超出國道 5 號里程範圍（0–54.2K）」、查詢不可按 | AC-05、S1-04 |
| 5 | 前方路況（情境 A、無方位角）按開始定位 | 「正在取得位置…」→「正在判定行進方向…」→「國 3 南向 約 31.2K（安坑附近）」 | AC-P17、S4-01 |
| 6 | 情境 A 切 3 公里並按播報 | 播報「前方 3 公里有事故。」開頭，按鈕「停止」；切距離即停止 | AC-15、AC-P26 |
| 7 | fake 資料設「從未取得資料」查詢 | 「資料時間 —」「目前無法取得路況資料」「重試」，頁首無「重新整理」 | AC-P20、S3-17 |
| 8 | 收藏「回新竹」→ 回首頁 | 常用路段「2 / 10」含「回新竹」 | AC-18、S1-10 |
| 9 | fake 定位：結果頁自動更新時逾時 | 留在結果頁、「定位失敗，顯示 0 分鐘前的位置」 | AC-S2、D-2 |

## 7. 真實 TDX 冒煙（部署前一次）

```bash
APP_ENV=development TDX_CLIENT_ID=... TDX_CLIENT_SECRET=... uvicorn app.main:app --port 8080
curl -s localhost:8080/api/v1/highways | jq '.highways[] | {id, n: (.interchanges|length), maxKm}'
curl -s localhost:8080/api/v1/highways/1/status | jq '{dataTime, events: (.events|length)}'
```
預期：四條國道交流道數 > 0、國 5 `maxKm` ≈ 54.2、`dataTime` 與現在差 ≤ 2 分鐘（SC-001）；log 無 token。交流道里程與 fixture 不符時登記偏離，不改資料（research R-11）。

## 8. 部署（Cloud Run）

```bash
gcloud run deploy tw-freeway-cms --source . --region asia-east1 \
  --min-instances 0 --max-instances 1 --concurrency 80 \
  --set-env-vars APP_ENV=production \
  --set-secrets TDX_CLIENT_ID=tdx-client-id:latest,TDX_CLIENT_SECRET=tdx-client-secret:latest
```
驗證：`/api/v1/health` 200；`/docs` 404（§API-3）；回應含 `X-Content-Type-Options: nosniff` 與 CSP（§FE-2）；手機開 run.app 網址完成主要流程（SC-003、SC-006）。
