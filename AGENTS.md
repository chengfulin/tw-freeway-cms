# tw-freeway-cms：agent 指引

國道即時路況查詢 Web App：FastAPI 向 TDX 取看板（CMS）訊息，從原文判讀成事件；Vue 3 SPA 呈現。兩者打包成單一 Cloud Run 服務。
文件、註解、commit 與畫面文案用台灣繁體中文。

## 先讀哪裡

| 要做的事 | 先讀 |
|---|---|
| 改判讀結果（類別、里程、層別、合併、摘要） | `README.md`「看板訊息判讀」，含已知限制 |
| 碰 TDX 資料集、欄位、快取 | `README.md`「資料來源」：`Type` 欄位與文件定義不符，事件一律從 `Text` 判讀 |
| 改任何使用者可見行為 | 下方「變更流程」，再以 ID 找到對應的 spec 條目 |
| 改畫面 | `specs/003-vertical-mileage-v7/contracts/ui-contracts.md`（結果頁）、`specs/001-freeway-road-status/contracts/ui-contracts.md`（首頁） |
| 改 `/api/v1` 回應（web 群組） | `specs/002-requirement-refinement/contracts/openapi.yaml`（現行契約，取代 001 的版本） |
| 改 `/api/agent/v1` 回應（agent 群組） | `specs/008-conditions-api/contracts/openapi.yaml` |
| 部署、查日誌、發布版本 | `docs/deploy-cloud-run.md` §3（agent 的授權方式）與 `README.md`「3a. 版本發布」 |
| 判斷能否合併、例外怎麼記 | `.specify/memory/constitution.md` §CP-1～§CP-6、§GV（其餘標【參考】的章節不是合併條件） |

## 變更流程

採規格驅動開發（spec-kit）：**先改 spec，再改程式**。程式與測試註解裡的 `FR-`、`CR-`、`R-`、`DEC-`、`D-` 編號都指向 `specs/`，前面的三位數字是 feature 編號（`006 DEC-11`）；沒有前綴的多半出自 001。

- **後面的 feature 覆蓋前面的。** 查現行規則時，從編號最大的 `specs/NNN-*/spec.md` 往回找「對基準的影響」表。
- **已發布的 feature 是凍結的**，連同它的 plan、contracts、data-model。0.x 版之後的小修正登錄到以該版本為基準的 `NNN-requirement-refinement`；該基準之後已有新的 git tag 就另開一個。版本對照見 `README.md`「規格與版本」，目前的 feature 見 `.specify/feature.json`。
- **一筆修正兩個 commit**：登錄 `docs(sdd): 登錄 CR-nn <標題>（NNN）`，經使用者 review 後實作 `fix|feat(sdd): <標題>（NNN, CR-nn）`。有 `sdd-harness` skill 時照它的變更流程走。
- 新功能另開 feature。不影響使用者可見行為的重構、工具、文件可直接改，commit 用一般 Angular 格式。
- 走分支與 PR，PR 連結對應的 spec；合併由人執行。
- `.specify/context/` 是需求方交付的唯讀來源，以 sha256 鎖定。要偏離時寫進 spec，來源檔維持原樣。

## 完成條件

從 repo 根目錄執行；改到哪一側就跑哪一側，改 API 或判讀兩側都跑。

```bash
(cd backend  && uv run pytest && uv run ruff check .)
(cd frontend && npm run test && npm run typecheck && npm run lint && npm run e2e)
```

沒有設定 CI，本機結果就是唯一的把關。全程不需 TDX 金鑰。首次跑 E2E 前執行 `npx playwright install chromium webkit`。

後端有幾個測試需要 repo 外的檔案，缺少時 skip，skip 訊息會說明缺什麼。下列條件都齊備時後端沒有 skip；兩個環境變數都不設、但有歷史資料時固定 skip 5 個：

| 需要 | 缺少時 skip 的測試（路徑相對於 `backend/tests/`） |
|---|---|
| `LEGACY_FREEWAY_CMS_PATH`：舊工具 `freeway_cms.py` 的路徑 | `differential/test_legacy_diff.py::test_live_legacy_hypothesis` |
| `TW_FREEWAY_CMS_SKILL_PATH`：`tw-freeway-cms` skill 的 `scripts/` 目錄，版本須是 `test_agent_vs_skill.py` 記載的 commit | `differential/test_agent_vs_skill.py` 的 `test_hist_conditions_match_skill`、`test_hist_names_match_skill`、`test_hist_places_match_skill`、`test_live_fixture_matches_skill` |
| `backend/.tdx-history/` 的 2026-12-14 資料（`static-2026-12-14.json`、`cmslive-2026-12-14.jsonl`，在 `backend/` 執行 `uv run python tools/tdx_history.py fetch 2026-12-14` 取得，需金鑰） | `differential/test_agent_vs_skill.py` 的 `test_hist_*` 四個（含只需歷史資料的 `test_hist_response_size`）、`unit/test_places.py::test_008_agent_places_match_tdx_history` |

skip 數因此依機器而異：兩個環境變數與歷史資料都沒有時為 7 個。`differential/skill_expected.json` 是提交的期望檔，缺檔時測試失敗而不是 skip。

測試失敗時的處理：

- **`test_api_snapshots`**：前端單元測試吃的是後端產生的快照。確認差異是預期的，再於 `backend/` 執行 `uv run python tools/snapshot_api_fixtures.py` 重產，連同前端測試一起提交。
- **`test_legacy_diff`**：判讀與舊工具不同。差異要有 spec 依據，登記到該檔的 `KNOWN_DEVIATIONS` 並註明條目；`legacy_expected.json` 是舊工具的輸出，維持不動。
- **E2E 結果像是舊程式**：8181 埠已有伺服器時 Playwright 會直接沿用，不重新建置。改用 `E2E_PORT=<其他埠> npm run e2e`。
- **E2E 只有 webkit、iphone14 的點擊全部逾時**：先看 macOS 螢幕是否關閉（`pmset -g log | grep "Display is turned" | tail -1`）。曾在螢幕關閉期間全部失敗，螢幕亮起後不改任何東西就通過。讓螢幕亮著，以 `caffeinate -d npm run e2e` 重跑，再判斷是不是程式問題。

## 程式邊界

後端 `backend/app/`：
- `domain/` 是純函式，只 import `domain/`。I/O 放 `infrastructure/`，組裝在 `main.py`。
- API 分兩群：web 群組（`/api/v1`）在 `transport/` 的 `routers.py`、`schemas.py`、`errors.py`；agent 群組（`/api/agent/v1`）在 `transport/agent/`。兩群的 schema 互不 import，只共用錯誤外框 `{code, message, details}`。看板判讀與事件合併只寫在 `domain/`；判讀與成為事件的條件兩群共用，合併規則則不同（見 `README.md`「看板訊息判讀」）；agent 的參數規則（組合、名稱比對、里程寫法、檢查順序）在 `domain/query.py`。改 web 群組的程式會影響網頁，前端快照與 E2E 都要重跑。
- 目前時間從注入的 `Clock` 取得，測試才能固定時間。
- 看板原文的判讀規則放在 `domain/`，同一個 pattern 只定義一次（例如改走句在 `interpret.py`，`summarize.py` 匯入使用）。
- 事件 id 由類別、國道、方向、層別與路段算出，前端靠它辨認新事件；動到這些欄位就是改變 id。

前端 `frontend/src/`：
- `domain/` 是純 TypeScript；`components/` 只靠 props 與 emits。兩者都不 import `stores/`、`services/`。
- API、定位、語音、storage、時鐘一律經 `services/ports.ts` 的介面，由 `services/registry.ts` 注入。
- 顏色用 `styles/tokens.css` 的變數，lint 會擋寫死的色碼。`tokens.ts` 是同值的 TS 匯出，改尺寸時兩邊一起改。
- `data-region` 是 E2E 斷言區塊順序的契約，增刪或搬移前先查 ui-contracts。
- 看板原文以文字節點輸出（`v-html` 被 lint 禁止）。

測試資料：`fixtures/prototype-v7` 是現行假資料，app、E2E、快照都用它；`prototype-v3` 只供既有後端測試與差分測試。

## 硬性限制

- **資料來源標示**：四個畫面底部的「資料來源：交通部運輸資料流通服務平臺（TDX）」是授權條件，逐字保留（「臺」不寫成「台」）。只放文字：前端產物出現 `tdx.transportdata.tw`、`client_id`、`TDX_` 等字串時 lint 會失敗。
- **機密**：TDX 金鑰只從環境變數進後端。檢查 `.env` 或 token 檔時只回報有無，不輸出內容。新增環境變數時同步更新 `backend/app/config.py` 與 `.env.example`。
- **TDX 有限流（429）**：日常開發用 `TDX_MODE=fixture`。需要真實資料時用 `backend/tools/tdx_history.py`（`fetch` 已內建請求間隔與重試）；驗證判讀修正用它的 `check <日期>`，只讀已下載的檔案。
- **TDX 點數有月額度，`tdx_history.py fetch` 執行前須經使用者同意**：點數依傳輸量計，`fetch` 每抓一天約 1 點（傳輸約 20 MB）；基礎會員（免費）每月只有 3 點（2026-12 的方案）。同一帳號的所有金鑰合併計算，本機工具與正式站用的是同一個額度，用完後正式站到次月重置前都取不到資料（現象見 `docs/deploy-cloud-run.md` §3.6）。優先重複使用 `backend/.tdx-history/` 已有的日期；`check` 不耗點數。
- **部署、切流量、打 tag、發 Release** 會影響正式站或產生費用，只在使用者明確要求時執行。`gcloud run deploy` 在 repo 根目錄執行；新 revision 不會自動接正式流量。
- **Cloud Run 維持 `--max-instances 1`**：路況快取在行程記憶體內，多實例會各自取數、資料時間不一致。
