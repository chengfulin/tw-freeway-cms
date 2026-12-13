# tw-freeway-cms
網頁查詢行車方向（定位/路段名稱/里程），前方是否有路況、事故、施工與障礙公告訊息。

## SDD 導入宣告

| 項目 | 值 |
|------|-----|
| 目前導入階段 | 第 1 階段（對齊基礎）|
| 服務風險分級 | Standard（暫定；階段一 TR 與應用延伸僅供參考）|
| 應用類型 | 前端網頁應用＋對外 API（同一 GCP Cloud Run 服務）|
| 憲章基線 | chengfulin/sdd-baseline v5.7.0@fb34a5a |

## 部署（Cloud Run）

前端 production build 與 FastAPI 打包成單一映像（根目錄 `Dockerfile`），以單一 Cloud Run 服務提供網頁與 `/api/v1`。
本節只是操作說明：`gcloud run deploy` 會建立／更新雲端資源並產生費用，請確認 GCP 專案與金鑰後**自行手動執行**。

### 0. 本機先驗證容器（不需 TDX 金鑰）

```bash
docker compose up --build            # 無 .env 時預設 APP_ENV=development、TDX_MODE=fixture
curl -s -o /dev/null -w '%{http_code}\n' localhost:8080/api/v1/health   # 200
curl -s localhost:8080/ | grep '<div id="app">'                         # SPA
docker compose down
```

### 1. 前置

```bash
gcloud config set project <你的專案 ID>
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com secretmanager.googleapis.com
```

### 2. Secret Manager 建立 TDX 金鑰（值由你自行輸入，不寫入 repo 或指令歷史）

```bash
read -rs TDX_CLIENT_ID && read -rs TDX_CLIENT_SECRET     # 互動輸入，不回顯
printf %s "$TDX_CLIENT_ID"     | gcloud secrets create tdx-client-id     --replication-policy=automatic --data-file=-
printf %s "$TDX_CLIENT_SECRET" | gcloud secrets create tdx-client-secret --replication-policy=automatic --data-file=-
unset TDX_CLIENT_ID TDX_CLIENT_SECRET
# 之後輪替金鑰：printf %s "$NEW" | gcloud secrets versions add tdx-client-id --data-file=-
```

服務以專屬服務帳戶執行：`runtime-sa`（執行，需讀取這兩個 secret）、`build-sa`（Cloud Build 建置）、
`agent-sa`（部署者，actAs 前兩者）。各帳戶的角色、授權指令與本機以 agent-sa token 部署的方式見
[docs/deploy-cloud-run.md](docs/deploy-cloud-run.md)。

```bash
RUNTIME=runtime-sa@<你的專案 ID>.iam.gserviceaccount.com
for s in tdx-client-id tdx-client-secret; do
  gcloud secrets add-iam-policy-binding "$s" --member="serviceAccount:$RUNTIME" --role=roles/secretmanager.secretAccessor
done
```

### 3. 部署

```bash
# 務必在 repo 根目錄執行（--source . 為目前目錄；在子目錄執行會改用 Buildpacks 而失敗）
gcloud run deploy tw-freeway-cms --source . --region asia-east1 \
  --service-account runtime-sa@<你的專案 ID>.iam.gserviceaccount.com \
  --build-service-account projects/<你的專案 ID>/serviceAccounts/build-sa@<你的專案 ID>.iam.gserviceaccount.com \
  --allow-unauthenticated \
  --min-instances 0 --max-instances 1 --concurrency 80 \
  --set-env-vars APP_ENV=production,TDX_MODE=live,TRUSTED_PROXY_HOPS=1 \
  --set-secrets TDX_CLIENT_ID=tdx-client-id:latest,TDX_CLIENT_SECRET=tdx-client-secret:latest
```

- `--source .` 由 Cloud Build 依根目錄 `Dockerfile` 建置；`.env` 已列於 `.gitignore` 與 `.dockerignore`，不會進入映像。
- `PORT` 由 Cloud Run 注入（預設 8080），容器以該埠啟動；`STATIC_DIR` 已在映像內設為 `/app/frontend/dist`，不需另設。
- `TRUSTED_PROXY_HOPS=1`：限流以 `X-Forwarded-For` 右數第 1 段（Cloud Run 前端附加的真實用戶端 IP）計數；不設時預設 0、改用連線 IP，在 Cloud Run 上所有使用者會共用同一個額度。前面再加外部 HTTPS 負載平衡器時改為 2。
- 其餘環境變數（`LIVE_TTL_SEC`、`RATE_LIMIT_PER_MINUTE`、`LOG_LEVEL`…）見 `.env.example`，需要調整時加進 `--set-env-vars`。
- `APP_ENV=production` 會拒絕 `TDX_MODE=fixture` 並關閉 `/docs`；缺 TDX 金鑰時啟動即失敗（不會帶著錯誤設定上線）。
- **為何 `--allow-unauthenticated`**：本服務是公開網頁、無使用者登入，API 只回公開路況資料、不含任何機密（TDX 金鑰只在後端經 Secret Manager 取用），故允許匿名存取；濫用由後端限流（每 IP 每分鐘）約束。
- **為何 `--max-instances 1`（plan C-5）**：路況快取放在行程記憶體、不加 Redis；多個實例會各自向 TDX 取數，
  畫面上的資料時間可能不一致，也會增加 TDX 呼叫量。代價是沒有水平擴展、冷啟動後快取需重新取數，個人工具可接受。
  `--min-instances 0` 讓閒置時不計費（代價為冷啟動延遲）。

### 4. 部署後驗證清單

以 `URL=$(gcloud run services describe tw-freeway-cms --region asia-east1 --format='value(status.url)')` 取得網址：

- [ ] `curl -s -o /dev/null -w '%{http_code}' "$URL/api/v1/health"` 為 `200`，且回應中各 upstream 的 `lastError` 為 `null`
- [ ] `curl -s -o /dev/null -w '%{http_code}' "$URL/docs"` 為 `404`（`/redoc`、`/openapi.json` 亦同）
- [ ] `curl -sI "$URL/"` 含 `x-content-type-options: nosniff` 與 `content-security-policy: default-src 'self'; …`
- [ ] `curl -s "$URL/" | grep '<div id="app">'` 有輸出（SPA 由同一服務提供）
- [ ] Cloud Run 日誌無 TDX 金鑰原值、無 5xx 連續出現

### 5. 手機實機走查清單（使用者手動項）

FR-019、SC-003、SC-006 的驗收證據以本清單為準（Playwright 行動裝置模擬只是冒煙）。
於 **iOS Safari** 與 **Android Chrome** 各取最近 2 個主要版本，以手機開啟 run.app 網址逐項走查，每項記錄裝置／版本／結果：

| # | 流程 | 檢查重點 |
|---|---|---|
| 1 | US1 交流道查詢（例：國 1 北向 頭份→新竹） | 結果頁顯示資料時間、摘要、事件卡；「← 修改查詢」還原條件 |
| 2 | US4 里程查詢（例：國 5 南向 15–30K） | 里程輸入彈出數字鍵盤（含小數點）；示意條兩端顯示「起／迄」 |
| 3 | US2 定位前方路況 | 按「開始定位」後才詢問權限：允許 → 顯示目前位置與前方事件；拒絕 → 顯示「無法取得位置：你未允許定位權限」與「重新定位」；切換前方距離 |
| 4 | US3 檢視結果 | 展開／收合原文；點示意條色段捲動到並高亮對應卡；更新失敗／過舊橫幅文案 |
| 5 | US5 類別篩選 | 取消全部類別出現「未選擇任何類別」與「全選」；件數同步 |
| 6 | US6 語音播報 | 播報／停止可用（不支援語音的瀏覽器隱藏按鈕）；切篩選立即停止 |
| 7 | US7 收藏重查 | 結果頁「收藏」→ 命名 → 首頁出現；點收藏直達結果；改名、刪除需確認 |
| 8 | 窄螢幕版面（≤ 420 px 直向、橫向各一次） | 無水平捲動、文字不重疊、按鈕可點（≥ 44 px） |

紀錄格式（每列一個裝置）：

| 裝置 | OS／瀏覽器版本 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 備註 |
|---|---|---|---|---|---|---|---|---|---|---|
| （例）iPhone 15 | iOS 18.x／Safari | | | | | | | | | |
| （例）Pixel 8 | Android 15／Chrome 1xx | | | | | | | | | |
