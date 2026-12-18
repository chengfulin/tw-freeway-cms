# tw-freeway-cms
網頁查詢行車方向（定位/路段名稱/里程），前方是否有路況、事故、施工與障礙公告訊息。

## SDD 導入宣告

| 項目 | 值 |
|------|-----|
| 目前導入階段 | 第 1 階段（對齊基礎）|
| 服務風險分級 | Standard（暫定；階段一 TR 與應用延伸僅供參考）|
| 應用類型 | 前端網頁應用＋對外 API（同一 GCP Cloud Run 服務）|
| 憲章基線 | chengfulin/sdd-baseline v5.7.0@fb34a5a |

## 架構

- **前端**：Vue 3＋Vite＋TypeScript SPA（`frontend/`），以交流道、里程或定位查詢，並顯示事件卡、縱向里程示意與語音播報。
- **後端**：FastAPI（`backend/`），向 TDX 取數，判讀成事件後提供兩群 API。兩群各有自己的路徑、契約檔與版本，格式互不相依；取數、快取、看板判讀與交流道主資料則共用同一份。

  web 群組 `/api/v1`：給本專案網頁使用，契約為 `specs/002-requirement-refinement/contracts/openapi.yaml`。

  | 路徑 | 用途 |
  |---|---|
  | `GET /api/v1/highways` | 國道與交流道主資料 |
  | `GET /api/v1/highways/{highway}/status` | 國道（兩個方向）的事件與其他看板訊息 |
  | `GET /api/v1/geometry` | 國道折線 |
  | `GET /api/v1/health` | 健康檢查與上游快取狀態 |

  agent 群組 `/api/agent/v1`：給 agent skill 或命令列直接呼叫，契約為 `specs/008-conditions-api/contracts/openapi.yaml`，用法見下方「agent 群組」。

  | 路徑 | 用途 |
  |---|---|
  | `GET /api/agent/v1/conditions` | 一段路此刻的事件與看板訊息 |
  | `GET /api/agent/v1/places` | 交流道名稱與里程互查 |

- **部署**：前後端打包成單一映像，部署為一個 Cloud Run 服務，見下方「部署」。
- 分層：`transport`（HTTP）→ `application`（快取與服務）→ `domain`（純判讀邏輯）← `infrastructure`（TDX client、adapter）。

### agent 群組

兩個端點都只接受 GET 與查詢字串，免登入，與網頁共用快取（即時資料 60 秒）及每個 IP 的速率限制（兩群合計）。不接收座標；不認得、重複、空白或超過 20 字的參數一律回 400。以下範例的 `$API_URL` 是服務根網址，不含路徑，請換成你自己部署或在本機啟動的服務，例如本機為 `http://localhost:8080`。

```bash
API_URL=http://localhost:8080

# 里程範圍：國 1 的 10K 到 40K，未指定方向時查雙向
curl -s --get "$API_URL/api/agent/v1/conditions" \
  --data-urlencode highway=1 --data-urlencode from=10 --data-urlencode to=40

# 交流道名稱：國道與方向可由名稱推定（汐止在林口北邊，所以是南向）
curl -s --get "$API_URL/api/agent/v1/conditions" \
  --data-urlencode from=汐止 --data-urlencode to=林口

# 中心點加半徑：新竹前後 5 公里（radiusKm 省略時為 3）
curl -s --get "$API_URL/api/agent/v1/conditions" \
  --data-urlencode highway=1 --data-urlencode at=新竹 --data-urlencode radiusKm=5

# 公里加公尺：33K+500 即 33.5K
curl -s --get "$API_URL/api/agent/v1/conditions" \
  --data-urlencode highway=3 --data-urlencode from=33K+500 --data-urlencode to=35

# 互查：名稱包含「新竹」的地點；國 3 的 33.5K 前後各一個交流道
curl -s --get "$API_URL/api/agent/v1/places" --data-urlencode name=新竹
curl -s --get "$API_URL/api/agent/v1/places" --data-urlencode highway=3 --data-urlencode km=33.5
```

- **一律用 `--get --data-urlencode`**：名稱是中文，必須做 URL 編碼；`33K+500` 的 `+` 直接寫在網址裡會被解碼成空白，服務會回 400 並提示改寫成 `%2B`。
- **`conditions` 的範圍**擇一指定：`from`＋`to`，或 `at`（可加 `radiusKm`）。三者都可填里程或交流道名稱。超出國道端點的部分會截掉，實際採用的範圍在回應的 `query.km`；整段在國道外才回 400。範圍沒有上限，但整條國道的回應可能接近 1 萬字元，只查需要的路段。
- **`events` 為空不等於路況順暢**：它只代表範圍內的看板此刻沒有顯示事故、障礙、壅塞、施工或天候狀況。看板沒有涵蓋的地方、或看板尚未更新的狀況都不會出現。沒有成為事件的看板訊息另列在 `messages`。
- **`data.stale` 為 `true` 表示資料可能過舊**，有三種情況：資料時間距今超過 10 分鐘；本次向 TDX 取數失敗而沿用先前的快取（沿用不設年限）；TDX 沒有提供資料時間，此時 `data.time` 改填取數時間，因為無法確認資料多新，一律視為過舊。從未成功取數時回 503 `UPSTREAM_UNAVAILABLE`，不會回空的 `events`。
- **名稱比對**：兩個端點都把「臺」視同「台」。`conditions` 依序比對完全相同、去掉結尾的「交流道」或「端」後相同（保留「系統」）、名稱包含輸入文字且唯一；比對到多個時回 `PLACE_AMBIGUOUS` 並列出候選。`places` 的 `name` 只去掉結尾的「交流道」，不去「端」，接著列出名稱包含該文字的所有地點，含服務區與轉接道；只輸入「交流道」時視為沒有符合。
- **`places` 的 `highway`＋`km`** 只列交流道，不含服務區、休息站、高公局，以及名稱含「轉接」或「高架」的地點；國道端點外側沒有交流道時只列一個。
- **錯誤**：400 的回應為 `{code, message, details}`，`code` 為 `INVALID_ARGUMENT`、`HIGHWAY_REQUIRED`、`PLACE_NOT_FOUND`、`PLACE_AMBIGUOUS` 或 `KM_OUT_OF_RANGE`。`details` 列出要修正的參數或候選名稱，依它修正後重查即可；參數的檢查順序為參數組合、國道、方向、名稱、里程範圍，一次只回一種錯誤。
- **資料來源標示**：回應附有 `source`（`conditions` 在 `data.source`，`places` 在頂層），值固定為「交通部運輸資料流通服務平臺（TDX）」。依 TDX 授權條款，轉述或展示查詢結果時須一併標示此資料來源。
- 服務自己輸出的日誌不含查詢參數（請求日誌只記方法與路徑，網頁伺服器的存取日誌已停用）；雲端平台自行產生的請求日誌不在此限。

## 資料來源（TDX，高速公路局）

資料來源為「交通部運輸資料流通服務平臺（TDX）」。依[交通部運輸資料流通服務平臺資料授權利用條款](https://tdx.transportdata.tw/term)第五點第 2 款（公開展示或加值衍生物應清楚標示資料來源，未標示視為自始未取得授權），首頁兩個分頁與兩種結果頁底部一律標示「資料來源：交通部運輸資料流通服務平臺（TDX）」（007 CR-01；條文存證 `specs/007-requirement-refinement/evidence/2026-12-16-tdx-term.pdf`）。畫面只放文字、不放連結：前端建置檢查禁止 TDX 主機名稱出現在產物中。

Base URL `https://tdx.transportdata.tw/api/basic`，以 OIDC client credentials 取 token（`TDX_CLIENT_ID`／`TDX_CLIENT_SECRET`）。

| 資料集 | 路徑 | 快取 |
|---|---|---|
| CMS 即時訊息 | `/v2/Road/Traffic/Live/CMS/Freeway` | `LIVE_TTL_SEC`（預設 60 秒） |
| CMS 看板靜態資料 | `/v2/Road/Traffic/CMS/Freeway` | `STATIC_TTL_SEC`（預設 1 天） |
| 路段（交流道里程） | `/v2/Road/Traffic/Section/Freeway` | 同上 |
| VD 靜態資料（折線錨點） | `/v2/Road/Traffic/VD/Freeway` | 同上 |

使用時要注意的資料特性：
- 每則訊息是 `{Text, Type, Priority}`。
- **事件的類別、里程、方向、層別都要從 `Text` 判讀**。高公局實際只使用 `Type` 1（旅行時間）、6（政令宣導，約 4% 是實際路況）、7（其他未定義，涵蓋全部路況）。swagger 雖然定義了 2 壅塞、3 事故、4 施工，但一整天的資料都沒出現過。因此 `Type` 只用來判定旅行時間（[分析](specs/006-requirement-refinement/evidence/2026-12-14-tdx-history-type-analysis.md)、006 DEC-11）。
- `Image` 欄位為空。圖形看板的圖示以「名稱(圖)」寫在原文開頭，例如「交通事故(圖)」「施工維護(圖)」「國1(圖)」。
- 歷史資料：`https://tdx.transportdata.tw/api/historical/v2/Historical/Road/Traffic/Live/CMS/Freeway?Dates=yyyy-MM-dd&$format=JSONL`。
  - 可查 2021-07 至前一天，每天 08:00 更新，一次最多 7 天；一天約 260 MB、72 萬筆（約每 2 分鐘一個快照）。
  - TDX 有限流，連續請求會回 429，Meta 查詢也計入。請用下方「工具」的 `tdx_history.py`，它已內建請求間隔與重試。

## 看板訊息判讀

一則看板原文經過以下步驟成為事件卡（`backend/app/domain/`）：

```
norm_text → classify → interpret → make_message → is_event_candidate → build_status → summarize
整理空白    類別        國道/方向/   看板高架旗標、   能否成為事件      合併、編 id     摘要
                       層別/里程    平面推定
```

- **類別**（`classify.py`）：事故 → 障礙 → 壅塞 → 施工 → 天候 → 宣導。旅行時間另外判定。
- **里程**（`interpret.py`）：依序認「n-nK」區間、無 K 但後接壅塞或車道詞的區間、單點「nK」、地名（甲至乙、某出口）。日期與時段（「15-17日」「22-6時」）不算里程。
- **層別**：國 1 汐止–楊梅有平面與高架兩層，判定順序如下：
  1. 原文寫的層別，取先出現者；「改走高架／平面」是改道建議，不算層別。
  2. 原文沒寫時，看板若是高架看板，事件里程要與高架段重疊才判高架。
  3. 其餘與高架段重疊的國 1 事件推定為平面。
- **只寫出口、沒有里程的訊息**：「某出口壅塞」「某出口事故」以交流道里程成為事件；「出入口」「入口」，以及「遠離二次事故」這類宣導句不算。
- **合併**：同類別、國道、方向、層別且里程相鄰的事件合併為一件；事件 id 由這些欄位與路段算出，所以層別改變時 id 也會變。
  - 兩群的合併規則不同：web 群組另依交流道區間合併，同一交流道區間內不相連的路段也會併成一件；agent 群組只合併里程重疊或端點相接的路段，不相連的路段分開列，也不附事件 id。
- **摘要**：移除開頭的圖示標籤、國道、層別、方向、里程、類別詞與行車提醒，保留其餘描述，顯示在事件卡上。
- **播報句**：由前端依事件的看板原文另外組句，不沿用上面的摘要。
  - 施工封閉管制類別依原文說「封閉」「管制」或「施工」：任一面看板含「封」說封閉，否則含「管制」說管制，其餘說施工。
  - 施工封閉管制、事故、障礙類別會在交流道名稱之後說出原文的車道位置（照原文的寫法）；原文有「僅剩 1 車道」「僅開放內側車道」這類說明時接在句末。
  - 開放通行的路肩、匝道上的車道、「請靠」「勿」之後的車道不說。
- **已知限制與待辦**（細節見各 feature 的 spec 決策紀錄）：
  - 夜間出口封閉預告不成事件；
  - 高架道路出口（環北、堤頂）不在地名表；
  - 合併後摘要只留一則描述；
  - 「其它事件(圖)」前綴會殘留在摘要；
  - 「某服務區出口」會以交流道里程成為事件。

## 本機開發與測試

```bash
cp .env.example .env                                    # 填 TDX 金鑰；離線開發改 TDX_MODE=fixture
cd backend && uv sync && uv run --env-file ../.env uvicorn app.main:app --port 8080
cd frontend && npm ci && npm run dev                    # Vite 開發伺服器，/api 代理到 :8080
```

| 範圍 | 指令 |
|---|---|
| 後端單元／整合／契約／差分測試 | `cd backend && uv run pytest` |
| 後端 lint | `cd backend && uv run ruff check .` |
| 差分測試（與舊 `freeway_cms.py` 比對，含 hypothesis） | 設 `LEGACY_FREEWAY_CMS_PATH` 後跑 `uv run pytest tests/differential` |
| agent 群組與 skill 比對 | 設 `TW_FREEWAY_CMS_SKILL_PATH`（skill 的 `scripts/` 目錄）並備妥 `backend/.tdx-history/` 的 2026-12-14 資料後跑 `uv run pytest tests/differential/test_agent_vs_skill.py -s` |
| 前端單元測試／型別／lint | `cd frontend && npm run test`、`npm run typecheck`、`npm run lint` |
| E2E（Playwright） | `cd frontend && npm run e2e` |

## 工具（`backend/tools/`，於 `backend/` 執行）

| 工具 | 用途 |
|---|---|
| `tdx_history.py fetch <日期>` | 取 TDX 一整天的歷史 CMS 即時資料，以及當下的靜態資料，存到 `backend/.tdx-history/`（不入版控）。需 TDX 金鑰；檔案已存在就不重取（`--force` 才重取），請求間隔 ≥ 5 秒，遇 429 等待後重試 |
| `tdx_history.py check <日期>` | 用整天資料逐快照跑正式判讀流程，檢查摘要殘留、無 K 區間、層別、出口事故，並列出 Type 與分類的對照。不需金鑰。可用來在部署前後驗證判讀修正 |
| `tdx_smoke.py` | TDX 四個端點的冒煙測試；會截取小樣本，寫入 `backend/tests/fixtures/tdx_samples/` |
| `snapshot_api_fixtures.py [--check]` | 以 Prototype fixture 產生或比對前端測試用的 API 快照 |

## 規格與版本

以 spec-kit 進行規格驅動開發（SDD）。規格在 `specs/`；版本發布後的修正，記錄在以該版本為基準的「需求釐清與修正」feature。

| feature | 內容 | 發布版本 |
|---|---|---|
| `001-freeway-road-status` | 主功能：查詢、判讀、事件卡、播報、收藏 | 0.1.0 |
| `002-requirement-refinement` | 0.1.0 之後的修正（合併鍵、事件 id、多段里程等） | 0.2.0 |
| `003-vertical-mileage-v7` | 需求來源升版 v7：縱向里程示意 | 0.3.0 |
| `004-requirement-refinement` | 0.2.0 之後的修正（出口壅塞成事件、空括號等） | 0.3.0 |
| `005-requirement-refinement` | 0.3.0 之後的修正（撤回別名施工定位） | 0.3.1 |
| `006-requirement-refinement` | 0.3.1 之後的修正：摘要標籤、無 K 區間、層別、出口事故 | 0.4.0 |
| `007-requirement-refinement` | 0.4.0 之後的修正：依 TDX 資料授權條款標示資料來源 | 0.4.1 |
| `008-conditions-api` | agent 群組 API：路段路況查詢與交流道里程互查 | 0.5.0 |
| `009-requirement-refinement` | 0.5.0 之後的修正：播報句依看板原文說封閉、管制或施工，並說出車道位置 | 0.5.1 |

## 部署（Cloud Run）

前端 production build 與 FastAPI 打包成單一映像（根目錄 `Dockerfile`），以單一 Cloud Run 服務提供網頁與兩群 API（`/api/v1`、`/api/agent/v1`）。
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

### 3a. 版本發布：預覽 revision → 切換正式流量

正式流量以版本 tag 固定在特定 revision（如 `v050`、`v051`），`gcloud run deploy` 建立的新 revision **不會自動接流量**。發布新版時先部署成不接流量的預覽 revision，驗證後再切換：

```bash
# 1. 部署預覽：沿用上方參數，另加 --no-traffic 與預覽 tag（如 PR 編號）
gcloud run deploy tw-freeway-cms --source . --region asia-east1 --no-traffic --tag pr<N> …
#    → 預覽網址 https://pr<N>---<服務網址主機>，依下方「4. 部署後驗證清單」與畫面走查驗證

# 2. 切換正式流量並加上版本 tag（例：0.4.1 → v041）
gcloud run services update-traffic tw-freeway-cms --region asia-east1 --to-revisions <revision>=100
gcloud run services update-traffic tw-freeway-cms --region asia-east1 --update-tags v041=<revision>

# 3. 確認：status.traffic 中新 revision 為 100%
gcloud run services describe tw-freeway-cms --region asia-east1 --format='yaml(status.traffic)'
```

- 回滾：`--to-revisions <上一版 revision>=100`（舊版 tag 保留，例如 `v040`）。
- 版本 tag 對應 git tag：在發布 PR 的 merge commit 打 git tag（如 `0.4.1`）並建立 GitHub Release。

### 4. 部署後驗證清單

以 `API_URL=$(gcloud run services describe tw-freeway-cms --region asia-east1 --format='value(status.url)')` 取得網址（只在終端機設定，不寫進任何檔案）：

- [ ] `curl -s -o /dev/null -w '%{http_code}' "$API_URL/api/v1/health"` 為 `200`，且回應中各 upstream 的 `lastError` 為 `null`
- [ ] `curl -s -o /dev/null -w '%{http_code}' "$API_URL/docs"` 為 `404`（`/redoc`、`/openapi.json` 亦同）
- [ ] `curl -sI "$API_URL/"` 含 `x-content-type-options: nosniff` 與 `content-security-policy: default-src 'self'; …`
- [ ] `curl -s "$API_URL/" | grep '<div id="app">'` 有輸出（SPA 由同一服務提供）
- [ ] `curl -s -D - --get "$API_URL/api/agent/v1/conditions" --data-urlencode from=汐止 --data-urlencode to=林口` 為 `200`、含 `cache-control: no-store`，回應的 `query.directions` 為 `["S"]`、`data.source` 為資料來源全名；同一端點加上不認得的參數（例如 `--data-urlencode radius=5`）回 `400` `INVALID_ARGUMENT`
- [ ] Cloud Run 日誌無 TDX 金鑰原值、無 5xx 連續出現
- [ ] 服務日誌（容器的 stdout／stderr）不含查詢參數：上一項查詢的名稱「汐止」與 `?from=` 都不出現，只有記錄方法與路徑的 JSON request log；Cloud Run 平台自己的請求日誌不在此限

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
