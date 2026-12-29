# Cloud Run 部署：服務帳戶、權限與本機 agent 部署方式

README「部署（Cloud Run）」說明一般部署步驟；本文件記錄本專案（Cloud Run 服務 `tw-freeway-cms`，`asia-east1`）實際採用的
**三個專屬服務帳戶分工**、各自需要的權限，以及在本機以 `agent-sa` 的短期 access token 驗證與部署的方式。

文中 `<你的專案 ID>` 代表 GCP 專案 ID，`tw-freeway-cms` 一律指 Cloud Run 服務名稱。

## 1. 架構總覽

```
本機（人或 AI agent）
  │  gcloud（CLOUDSDK_AUTH_ACCESS_TOKEN_FILE = agent-sa 的 access token）
  ▼
agent-sa ──gcloud run deploy --source .──▶ 上傳原始碼 zip 至 gs://run-sources-<專案>-<region>
  │                                        │
  │ actAs                                  ▼
  ├──────────▶ build-sa   ── Cloud Build 依根目錄 Dockerfile 建置 ──▶ Artifact Registry
  │                                                                   asia-east1/cloud-run-source-deploy
  │ actAs
  └──────────▶ runtime-sa ── Cloud Run 服務執行身分 ──▶ Secret Manager（tdx-client-id／tdx-client-secret）
                                                     ──▶ TDX API（對外）
匿名使用者 ──(allUsers: roles/run.invoker)──▶ Cloud Run 服務 tw-freeway-cms
```

| 服務帳戶 | 用途 | 誰使用 |
|---|---|---|
| `agent-sa@<你的專案 ID>.iam.gserviceaccount.com` | 部署者：上傳原始碼、觸發建置、建立 revision | 本機 gcloud（人或 AI agent），以短期 token 授權 |
| `build-sa@<你的專案 ID>.iam.gserviceaccount.com` | Cloud Build 執行建置、推映像 | Cloud Build（部署時以 `--build-service-account` 指定） |
| `runtime-sa@<你的專案 ID>.iam.gserviceaccount.com` | 容器執行身分，讀取 TDX 金鑰 | Cloud Run 服務（`--service-account`） |

不使用 Compute Engine 預設服務帳戶（`<專案編號>-compute@…`）：預設帳戶權限過大，且建置與執行身分混在一起。

## 2. 權限設定

> 角色依專案擁有者在 Console「IAM」頁面的實際授予（2026-12-13）。agent-sa 無法讀取專案 IAM policy
>（未啟用 Cloud Resource Manager API），角色有異動時請同步更新本節。

### 2.1 需啟用的 API

`run`、`cloudbuild`、`artifactregistry`、`secretmanager`、`iam`、`iamcredentials`（均已啟用）。

### 2.2 agent-sa（部署者）

| 角色 | 用途 |
|---|---|
| Cloud Run Source Developer（`roles/run.sourceDeveloper`） | `gcloud run deploy --source`：上傳原始碼到 `run-sources-*` bucket、建立 Cloud Build 建置、建立／更新服務與 revision、查詢服務 |
| Service Account User（`roles/iam.serviceAccountUser`），授予在 **build-sa、runtime-sa 兩個服務帳戶上** | actAs build-sa（以其執行建置）與 runtime-sa（作為 revision 執行身分） |
| Service Usage Consumer（`roles/serviceusage.serviceUsageConsumer`） | 以專案配額與計費呼叫 GCP API |
| Logs Viewer（`roles/logging.viewer`） | 讀取 Cloud Run／Cloud Build 日誌，自行診斷啟動或建置失敗、做部署後日誌檢查 |

Service Account User 授予在服務帳戶層級而非專案層級，agent-sa 只能 actAs 這兩個帳戶，不能冒用 Compute 預設帳戶等其他帳戶。
專案層級**不授予** Service Account User（2026-12-13 已移除先前的專案層級授予）；之後若在 Console「IAM」頁看到，應移除。

agent-sa **刻意沒有**的權限（最小權限；需要時由專案擁有者以個人帳號處理）：

| 缺少的權限 | 影響 |
|---|---|
| Secret Manager 任何權限 | 無法列出／建立／讀取 secret；`--set-secrets` 引用既有 secret 仍可部署（讀取的是 runtime-sa） |
| `run.services.setIamPolicy` | 部署時帶 `--allow-unauthenticated` 會出現警告「Setting IAM policy failed」，既有的 `allUsers` 綁定不受影響 |
| `iam.serviceAccounts.getIamPolicy`、專案 IAM 讀取 | 無法查看 IAM 綁定，角色清單以本文件為準 |

### 2.3 build-sa（建置）

| 角色 | 用途 |
|---|---|
| Cloud Run Builder（`roles/run.builder`） | 讀取原始碼 bucket、推映像到 Artifact Registry（`asia-east1/cloud-run-source-deploy`）、寫建置日誌 |

### 2.4 runtime-sa（執行）

| 範圍 | 角色 | 用途 |
|---|---|---|
| secret `tdx-client-id`、`tdx-client-secret` | `roles/secretmanager.secretAccessor` | 啟動時注入 `TDX_CLIENT_ID`／`TDX_CLIENT_SECRET` |

只授予這兩個 secret 的存取，不給專案層級的 secretAccessor。runtime-sa 不需要其他 GCP 權限（快取在行程記憶體、不寫 GCS／DB）。

### 2.5 服務本身

| 範圍 | 成員 | 角色 | 理由 |
|---|---|---|---|
| Cloud Run 服務 `tw-freeway-cms` | `allUsers` | `roles/run.invoker` | 公開網頁、無登入；理由見 README「為何 `--allow-unauthenticated`」 |

### 2.6 設定指令參考（專案擁有者以個人帳號執行）

```bash
PROJECT='<你的專案 ID>'
AGENT=agent-sa@$PROJECT.iam.gserviceaccount.com
BUILD=build-sa@$PROJECT.iam.gserviceaccount.com
RUNTIME=runtime-sa@$PROJECT.iam.gserviceaccount.com

# 部署者
for r in roles/run.sourceDeveloper roles/serviceusage.serviceUsageConsumer roles/logging.viewer; do
  gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$AGENT" --role=$r
done
# actAs：只在 build-sa、runtime-sa 上授予（不在專案層級）
for sa in $RUNTIME $BUILD; do
  gcloud iam service-accounts add-iam-policy-binding $sa --member="serviceAccount:$AGENT" --role=roles/iam.serviceAccountUser --project=$PROJECT
done

# 讓專案擁有者的個人帳號能產生 agent-sa 的短期 token（見 3.2）
gcloud iam service-accounts add-iam-policy-binding $AGENT --member="user:<擁有者的 Google 帳號>" --role=roles/iam.serviceAccountTokenCreator

# 建置
gcloud projects add-iam-policy-binding $PROJECT --member="serviceAccount:$BUILD" --role=roles/run.builder

# 執行
for s in tdx-client-id tdx-client-secret; do
  gcloud secrets add-iam-policy-binding $s --member="serviceAccount:$RUNTIME" --role=roles/secretmanager.secretAccessor
done

# 公開存取（agent-sa 無權設定，需由擁有者執行一次）
gcloud run services add-iam-policy-binding tw-freeway-cms --region asia-east1 --member=allUsers --role=roles/run.invoker
```

## 3. 本機以 agent-sa token 驗證與部署

### 3.1 環境變數

gcloud 會把 `CLOUDSDK_` 開頭的環境變數當成設定值。使用者在啟動 Claude Code（或任何要執行 gcloud 的 shell）之前設定以下四個變數，之後在該 shell 執行的 gcloud 就會：

- 以 token 檔授權為 agent-sa：不必 `gcloud auth login`，也不需要下載 SA 金鑰檔；
- 使用專案專用的設定目錄，不會用到個人帳號；
- 預設專案與 Cloud Run region：省略 `--project`，`gcloud run` 指令可省略 `--region`；其他指令（如 `gcloud builds`）仍須自行帶 `--region`。

| 變數 | 內容 | 本專案值 |
|---|---|---|
| `CLOUDSDK_CONFIG` | gcloud 設定目錄，與個人 `~/.config/gcloud` 隔離 | 專案專用目錄（例如 `~/.gcloud-agents/<專案目錄>`） |
| `CLOUDSDK_AUTH_ACCESS_TOKEN_FILE` | 存放 agent-sa access token 的文字檔（有效 1 小時） | `$CLOUDSDK_CONFIG/token.txt` |
| `CLOUDSDK_CORE_PROJECT` | 專案 ID | `<你的專案 ID>` |
| `CLOUDSDK_RUN_REGION` | Cloud Run region | `asia-east1` |

隔離的 `CLOUDSDK_CONFIG` 確保 agent 的 gcloud 指令永遠以 agent-sa 身分執行，不會用到個人帳號的憑證。
token 檔屬機密，不得進版控、不得輸出到終端或日誌。

### 3.2 取得／更新 token（使用者以個人帳號執行）

token 只有 1 小時效期；過期後 gcloud 會回 401，重新產生即可。由專案擁有者以個人帳號模擬（impersonate）agent-sa 產生；
個人帳號已在 agent-sa 上授予 Service Account Token Creator（`roles/iam.serviceAccountTokenCreator`，見 2.6），
不需要也不應建立 agent-sa 的長期金鑰檔：

```bash
# 用個人的 gcloud 設定（不要帶 agent 的 CLOUDSDK_CONFIG）
CLOUDSDK_CONFIG= gcloud auth print-access-token \
  --impersonate-service-account=agent-sa@<你的專案 ID>.iam.gserviceaccount.com \
  > "$HOME/.gcloud-agents/<專案目錄>/token.txt"
chmod 600 "$HOME/.gcloud-agents/<專案目錄>/token.txt"
```

### 3.3 確認授權有效

```bash
gcloud config list                       # auth/access_token_file、core/project、run/region 應為上述值
gcloud run services list --quiet         # 能列出服務即代表 token 有效且有 Cloud Run 權限
```

注意：`gcloud auth list` 顯示「No credentialed accounts」是正常的（token 檔不算登入帳號）；
`gcloud projects describe` 會失敗（未啟用 Cloud Resource Manager API），不代表授權有問題。
所有指令加 `--quiet`，避免 gcloud 跳出「要不要啟用 API」等互動提示卡住 agent。

### 3.4 部署

**務必在 repo 根目錄執行**（`--source .` 指的是目前目錄）。若在 `backend/` 等子目錄執行，上傳內容沒有 `Dockerfile`，
Cloud Build 會改用 Buildpacks（輸出會顯示「Building using Buildpacks」）並建置失敗；正確時應顯示「Building using Dockerfile」。

```bash
cd "$(git rev-parse --show-toplevel)"
gcloud run deploy tw-freeway-cms --source . --quiet \
  --service-account runtime-sa@<你的專案 ID>.iam.gserviceaccount.com \
  --build-service-account projects/<你的專案 ID>/serviceAccounts/build-sa@<你的專案 ID>.iam.gserviceaccount.com \
  --min-instances 0 --max-instances 1 --concurrency 80 \
  --set-env-vars APP_ENV=production,TDX_MODE=live,TRUSTED_PROXY_HOPS=1 \
  --set-secrets TDX_CLIENT_ID=tdx-client-id:latest,TDX_CLIENT_SECRET=tdx-client-secret:latest
```

- region 由 `CLOUDSDK_RUN_REGION` 提供，不需 `--region`。
- `TRUSTED_PROXY_HOPS=1` 不可省略：未設定時限流改用連線 IP，Cloud Run 上所有使用者共用一個額度（見 README）。
  `--set-env-vars` 會覆蓋全部環境變數，三個值須一起帶。
- `--service-account`、`--build-service-account` 在服務上已設定，更新時省略也會沿用；明確寫出是為了首次部署與可讀性。
- 不帶 `--allow-unauthenticated`：agent-sa 無權設定服務 IAM，帶了只會產生警告；`allUsers` 綁定已由擁有者設定並會保留。

### 3.5 部署後驗證

依 README「4. 部署後驗證清單」逐項檢查，agent-sa 均可直接完成：

```bash
URL=$(gcloud run services describe tw-freeway-cms --quiet --format='value(status.url)')
curl -s "$URL/api/v1/health"                                  # status=ok，各 upstream lastError 為 null
for p in /docs /redoc /openapi.json; do curl -s -o /dev/null -w "$p %{http_code}\n" "$URL$p"; done   # 皆 404

# 日誌：近期錯誤與 5xx
gcloud logging read 'resource.type="cloud_run_revision" AND resource.labels.service_name="tw-freeway-cms" AND (severity>=ERROR OR httpRequest.status>=500)' \
  --freshness 1h --limit 50 --quiet
```

「日誌無 TDX 金鑰原值」的檢查：把日誌存成檔案後，在本機比對 `.env` 中的金鑰是否出現，只輸出是否命中、不輸出值本身。
### 3.6 常見失敗

| 現象 | 原因 | 處理 |
|---|---|---|
| `Building using Buildpacks` … `Build failed` | 不在 repo 根目錄執行 | `cd` 回 repo 根目錄重跑 |
| revision `HealthCheckContainerError`（容器未監聽 PORT） | 未帶 `--set-secrets`，`APP_ENV=production`＋`TDX_MODE=live` 缺金鑰時啟動即失敗（`backend/app/config.py`；日誌為 `TDX_MODE=live 需設定環境變數`） | 補上 `--set-secrets`；確認 runtime-sa 對 secret 有 accessor |
| 建置失敗、原因不明 | — | `gcloud builds list --region asia-east1 --limit 3 --quiet` 取得 build ID，再 `gcloud builds log <ID> --region asia-east1 --quiet` |
| 401／`Request had invalid authentication credentials` | token 過期（1 小時） | 依 3.2 重新產生 |
| `Setting IAM policy failed` 警告 | 帶了 `--allow-unauthenticated`，agent-sa 無 `setIamPolicy` | 可忽略（既有綁定保留）；或拿掉該旗標 |
| `/api/v1/health` 各 upstream 的 `lastError` 為 `TdxError status=400`，`/status` 回 503；沒有新部署，新舊 revision 都一樣 | TDX 帳號當月點數用完（基礎會員每月 3 點，同帳號所有金鑰合併計算）。2026-12-18 曾因 `tdx_history.py fetch` 一次抓 3 天歷史資料（約 3.1 點）而發生。金鑰無效時也是 400，日誌只記狀態碼，兩者從日誌分不出來 | 先到 TDX 會員中心看當月點數用量。確定是額度用完時不需換金鑰、不需重新部署，等次月重置或升級方案；用量正常才檢查 Secret Manager 的金鑰 |
