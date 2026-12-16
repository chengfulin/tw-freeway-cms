# Feature Specification: 需求釐清與修正（0.4.0 之後）

**Feature Branch**: `007-requirement-refinement`

**Created**: 2026-12-16

**Status**: Approved（2026-12-16 C3 通過：使用者，CR-01）

**Input**: User description: "根據 TDX 資料授權規章：https://tdx.transportdata.tw/term 要補上`標示資料來源為「交通部運輸資料流通服務平臺」`"

## 範圍與基準

- **基準**：tag `0.4.0`（commit 6becbcd）的規格與實作，即 feature 001（`specs/001-freeway-road-status/`）加上 002～006（`specs/00{2..6}-*/`）。這些文件凍結於 0.4.0，不再修改；與本 feature 衝突處一律以本 feature 為準。006 因 tag 0.4.0 已封口（change-flow §2）。
- **收錄範圍**：0.4.0 之後經實機檢查、使用者裁決或外部規範要求的需求釐清與修正。
- **不收錄**：新功能（另開 feature）、不改變使用者可見行為的重構與部署調整。
- **流程**：精簡變更流程（sdd-harness `references/change-flow.md`）：登錄 → `sdd-spec-clarifier` 一致性檢核 → review → 登錄 commit → 實作（一次一筆）→ 驗收與審查 → 實作 commit。

## 編號慣例

變更 `CR-nn`、需求 `R-nn`、驗收情境 `CR-nn-n`，避免與基準的 FR／SC 混淆。引用基準條目一律加前綴，如 `001 FR-016`。

## 規格來源

| 簡稱 | 來源 | 權威範圍 |
|---|---|---|
| 001 | `specs/001-freeway-road-status/`（tag 0.4.0） | 結果頁底部註記（FR-016）、首頁與結果頁區塊順序（ui-contracts §S1～§S4） |
| 003 | `specs/003-vertical-mileage-v7/`（tag 0.4.0） | 結果頁區塊順序（ui-contracts §3.1、§4.1，以 `foot` 結尾）、首頁沿用 001（§5） |
| REF-1 | 交通部運輸資料流通服務平臺資料授權利用條款（112 年 10 月 26 日訂頒，https://tdx.transportdata.tw/term）第五點第 2 款：「使用者利用該資料，其於公開發行、公開展示時或加值衍生物上，應以適當方式清楚標示資料來源為「交通部運輸資料流通服務平臺」或其資料來源單位。未盡標示義務者，視為自始未取得該資料之授權」。使用者 2026-12-16 提供頁面 PDF：`specs/007-requirement-refinement/evidence/2026-12-16-tdx-term.pdf` | CR-01 |
| SA-1 | 使用者 2026-12-16：「根據 TDX 資料授權規章…要補上標示資料來源為『交通部運輸資料流通服務平臺』」 | CR-01 |
| DEC-n | 本檔「決策紀錄」第 n 項 | 細節規則 |

## 變更登錄總表

| ID | 標題 |
|---|---|
| CR-01 | 各畫面標示資料來源「交通部運輸資料流通服務平臺」 |

## User Scenarios & Testing *(mandatory)*

### CR-01 各畫面標示資料來源「交通部運輸資料流通服務平臺」（Priority: P1）

本服務的交流道主資料、國道折線、看板即時訊息全部取自 TDX。TDX 資料授權規章要求標示資料來源為「交通部運輸資料流通服務平臺」，基準畫面沒有任何來源標示：結果頁底部只有 001 FR-016 的註記「資料僅為看板顯示文字，無訊息不代表一定順暢」，首頁兩個分頁沒有頁尾；README「資料來源（TDX，高速公路局）」一節也沒有這個字樣。`[REF-1][SA-1]`

**Why this priority**：屬資料授權的使用條件，未標示即不符規章；改動只加一行文字，不影響既有功能。

**Independent Test**：開啟首頁「前方路況」與「路段查詢」分頁，以及兩種結果頁，各自確認可見全文「資料來源：交通部運輸資料流通服務平臺（TDX）」；跑既有前端單元與端對端測試確認區塊順序與 FR-016 註記不變。

**Acceptance Scenarios**:

1. **CR-01-1** **Given** 首頁「路段查詢」分頁（`/route`） **When** 頁面載入 **Then** `<main>` 之後可見「資料來源：交通部運輸資料流通服務平臺（TDX）」。`[REF-1]`
2. **CR-01-2** **Given** 首頁「前方路況」分頁（`/ahead`），任一定位狀態（未定位、定位中、被拒、不支援、不在國道上、無法判定方向） **When** 頁面顯示 **Then** `<main>` 之後可見同一字樣。`[REF-1]`
3. **CR-01-3** **Given** 路段查詢結果頁（S3），載入中、有結果、錯誤從未取得資料任一狀態 **When** 頁面顯示 **Then** 001 FR-016 註記之後可見同一字樣；註記原文與 `foot` 區塊位置不變。`[REF-1][001]`
4. **CR-01-4** **Given** 前方路況結果頁（S4） **When** 頁面顯示 **Then** 同 CR-01-3。`[REF-1][001]`
5. **CR-01-5** **Given** 寬度 360px（responsive 測試的最小 viewport） **When** 顯示 S1、S2、S3、S4 任一畫面 **Then** 字樣可換行，不產生水平捲動。`[DEC-1]`
6. **CR-01-6** **Given** README「資料來源（TDX，高速公路局）」一節 **When** 閱讀 **Then** 載明資料來源為「交通部運輸資料流通服務平臺（TDX）」，並說明畫面已依 TDX 資料授權規章標示。`[REF-1]`

### Edge Cases

- 字樣只放文字、不加 TDX 網址連結：`tdx.transportdata.tw` 在 `frontend/scripts/check-dist-secrets.mjs` 與 `frontend/e2e/no-credentials.spec.ts` 的禁止清單中，加連結會使建置檢查與憑證外洩測試失敗。（CR-01，DEC-2）
- 來源行在各 view 無條件渲染（不放在任何 `v-if`／狀態分支內），以此保證涵蓋 R-01 的所有狀態；首頁「路段查詢」的來源行位於 `</main>` 之後、`FavoriteNameDialog`／`ConfirmDialog` 之前。（CR-01，DEC-1）
- 「臺」為正式名稱用字，不得寫成「台」。（CR-01）
- 來源行不帶 `data-region`，不屬任何既有區塊；001／003 ui-contracts 的區塊順序與截圖比對的 region 清單不變。（CR-01，DEC-1）

## Requirements *(mandatory)*

- **R-01**（CR-01）：首頁兩個分頁與兩種結果頁，在所有狀態下都 MUST 於 `<main>` 之後（結果頁為 FootNote 之後）無條件顯示「資料來源：交通部運輸資料流通服務平臺（TDX）」，字樣逐字一致，不加連結。
- **R-02**（CR-01）：結果頁的 001 FR-016 註記 MUST 維持原文與原位置；來源行 MUST 位於該註記之後，且為獨立元素、不帶 `data-region`。
- **R-03**（CR-01）：README「資料來源」一節 MUST 載明資料來源為「交通部運輸資料流通服務平臺（TDX）」。

### Key Entities

無變動。

## 對基準的影響

| 基準條目 | 影響 | 來源 |
|---|---|---|
| 001 FR-016（結果頁底部固定註記） | 擴充：註記之後另加一行資料來源；註記原文與 `foot` 區塊不變 | CR-01 |
| 001 `contracts/ui-contracts.md` §S1、§S2（首頁畫面） | 擴充：`<main>` 之後加資料來源行（無 `data-region`，區塊順序不變） | CR-01 |
| 001 `contracts/ui-contracts.md` §S3、§S4（結果頁區塊順序以 `foot` 結尾，含 S3 載入中與錯誤狀態） | 擴充：`foot` 之後另有無 `data-region` 的來源行；以 `data-region` 為準的區塊順序不變 | CR-01 |
| 003 `contracts/ui-contracts.md` §3.1、§3.2、§4.1、§4.2（結果頁區塊順序、foot「永遠顯示」） | 擴充：同上；來源行與 foot 一樣永遠顯示 | CR-01 |
| 003 `contracts/ui-contracts.md` §5（首頁 S1、S2 沿用 001） | 擴充：同 001 §S1、§S2 | CR-01 |
| 001 Prototype 截圖（S1～S4 各畫面） | 畫面底部多一行文字；截圖比對只比 DOM region，不判像素差 | CR-01 |

## 實作影響

| CR | 做法 | 程式 | 測試 | 回歸範圍 |
|---|---|---|---|---|
| CR-01 | 新增 `SourceNote.vue`（只放來源字樣，樣式比照 FootNote 的 `--ds-fs-body-sm`／`--muted`／`--ds-space-7`，不寫死顏色；開頭註解說明刻意不加 `data-region`）；結果頁放在 `<FootNote />` 之後，首頁放在 `</main>` 之後並自行置中與補內距；README 第 28 行一節補一句 | 新增 `frontend/src/components/SourceNote.vue`；修改 `frontend/src/views/{AheadResultView,RouteResultView,HomeAheadView,HomeRouteView}.vue`、`README.md` | `frontend/tests/unit/components/base.spec.ts` 加 SourceNote 逐字測試與「根元素無 `data-region`」斷言；`frontend/e2e/smoke.spec.ts`（或 us1／us2）加四個畫面的全文可見斷言；結果頁加「來源行在 `[data-region="foot"]` 之後」的 DOM 順序斷言；`us3.spec.ts` 錯誤從未取得資料狀態加可見斷言；`responsive.spec.ts` 加 S2 `/ahead` 於 360px 的 `expectNoHorizontalScroll` | 001 US1、US2、US3、US4、US7（首頁與結果頁區塊順序、FR-016 註記：app-shell、us1～us4、us7、smoke、base.spec）；responsive（區塊順序與水平溢出）；compare（region 清單）；a11y（axe 對比度）；no-credentials 與 lint（check-dist-secrets、check-no-hardcoded-colors）；前端全部單元與端對端測試 |

## Success Criteria *(mandatory)*

- **S-01**：基準的既有自動化測試全數通過，差異僅限「對基準的影響」表所列。
- **S-02**：部署後在正式站四個畫面目視可見來源字樣（使用者實機確認）。

## 驗證紀錄

| 日期 | 範圍 | 結果 |
|---|---|---|
| 2026-12-16 | CR-01 驗收與審查 | 驗收 PASS（CR-01-1～6、R-01～R-03、Edge Cases 全過；四畫面於 1440／360px 實測可見、位置正確、無水平捲動，「無法判定方向」狀態以無條件渲染靜態確認；回歸：前端 vitest 683 passed、typecheck、build＋lint（check-dist-secrets、寫死色碼）通過、playwright 全套 369 passed／1 skipped（perf @observe 原設計略過））；審查 APPROVE（0 MUST-FIX；SHOULD-FIX R1 首頁置中依賴樣式注入順序→SourceNote 改 `margin-block: 0`，已修並經 validator 回歸 PASS（244 passed）；R2 其餘定位狀態未逐一斷言，因無條件渲染不補）；越界放行：無（`evidence/2026-12-16-tdx-term.pdf` 為主對話放入的條文證據） |
| 2026-12-16 | CR-01 Cloud Run 預覽 revision | `tw-freeway-cms-00020-bak`（tag `pr9`，`--no-traffic`；正式流量仍 100% 在 `v040`）：health 200、各 upstream `lastError` null；`/docs`、`/redoc`、`/openapi.json` 404；`nosniff` 與 CSP 標頭存在。Chrome 實機確認 `/`、`/ahead` 來源行可見且在 `<main>` 之後，路段結果頁（國 1 汐止→新竹）在 FR-016 註記之後、區塊順序以 `foot` 結尾、無水平捲動、無連結與 `data-region`。前方結果頁需實際定位未實測（同一 `FootNote`＋`SourceNote` 結構，已由 e2e 覆蓋）。S-02 待切正式流量後確認 |
| 2026-12-16 | S-02 正式站（0.4.1） | 正式流量 100% 在 `tw-freeway-cms-00020-bak`（tag `v041`）。切流量後 TDX 上游自 12:10 起短暫 502（v040 同樣失敗，屬上游異常，TDX 監控頁顯示「部分服務異常」），恢復後複驗：health 各 upstream `lastError` null、`/api/v1/highways` 200。Chrome 實機確認 `/`、`/ahead` 來源行各 1 筆且在 `<main>` 之後；路段結果頁（國 1 汐止→新竹）資料正常載入，來源行在 FR-016 註記之後、無水平捲動、無連結與 `data-region`。前方結果頁需實際定位未實測（同預覽驗證，由 e2e 覆蓋）。S-02 成立 |

## 決策紀錄

| # | 日期 | 議題 | 決定 | 決策者 | 理由與否決的替代方案 |
|---|---|---|---|---|---|
| 1 | 2026-12-16 | 來源字樣的位置與元件（CR-01） | 新增獨立 `SourceNote.vue`，不帶 `data-region`；四個畫面各放一個（結果頁在 FootNote 之後，首頁在 `</main>` 之後）；字樣「資料來源：交通部運輸資料流通服務平臺（TDX）」 | 主對話（Fable 同意） | 影響分析：塞進 FootNote 的 `<p>` 會破壞 FR-016 三處逐字斷言；加 `data-region` 或首頁直接放 FootNote，會連帶改約 9 個測試檔與 001／003 ui-contracts 區塊順序；首頁不適合「無訊息不代表一定順暢」一句。「（TDX）」與 README 既有標題一致 |
| 2 | 2026-12-16 | 規章是否另要求連結或 logo | 只標示文字，不加連結與 logo | 使用者（C3 確認「只需要文字」） | 使用者事後提供條文 PDF（REF-1）：第五點第 2 款只要求「以適當方式清楚標示」，未要求連結或 logo，與本決定一致。若日後規章要求附連結，會與 check-dist-secrets／no-credentials 的禁止清單衝突，屆時交使用者裁決，不自行放寬清單 |
