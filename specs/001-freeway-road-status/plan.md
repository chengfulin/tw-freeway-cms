# Implementation Plan: 國道即時路況查詢 Web App（freeway-road-status）

**Branch**: `001-freeway-road-status` | **Date**: 2026-12-12 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-freeway-road-status/spec.md`（規格來源：StoryBoard v3 ＋ Prototype v3，`.specify/context/freeway-cms-web/v3/`）

## Summary

一個免登入、手機優先的國道 1／2／3／5 即時路況 Web App：交流道或里程起迄查路段（US1、US4）、以瀏覽器定位查前方（US2），結果頁顯示事件、示意條、資料狀態（US3），可篩選類別（US5）、語音播報（US6）、本機收藏（US7）。
技術做法：**單一 Cloud Run 服務**，FastAPI 後端自 TDX 取 CMS 靜態／即時、Section、VD 靜態並以記憶體共用快取，判讀邏輯移植舊 `freeway_cms.py`；同一容器同源提供 Vue 3 SPA。座標→里程投影、方向與距離判定、篩選與播報組句全在前端以純函式實作（座標不送後端，後端失敗時位置仍前進）。

## Technical Context

**Language/Version**: 後端 Python 3.12；前端 TypeScript 5.x（Node 22 LTS 建置）

**Primary Dependencies**: 後端 FastAPI、uvicorn、httpx（TDX）、pydantic v2；前端 Vue 3（Composition API、`<script setup>`）、Vite、Pinia、Vue Router；**無元件庫**（自建元件，設計 token 自 Prototype 萃取，設計系統模式 B）

**Storage**: 無資料庫。後端記憶體快取（Live 60 s、靜態 24 h，TDX 失敗沿用舊資料）；瀏覽器 `localStorage`（收藏，最多 10 筆）

**Testing**: 後端 pytest＋hypothesis（判讀 PBT、與舊檔差分）、pytest-asyncio、respx（TDX 替身）；前端 Vitest＋Vue Test Utils＋fast-check（domain 純函式 PBT；FakeApi＋API 快照只用於此層）；Playwright（E2E、Prototype 並列比對）：一律跑在 FastAPI（`APP_ENV=test TDX_MODE=fixture`）提供的 `vite build --mode test` 產物（`frontend/dist-test/`，Dockerfile 只用 production build），資料狀態以 `page.route` 攔截／改寫 `/api/v1/*`、定位情境看板以逐請求 header 選擇，後端無可變全域狀態，CSP 於真實伺服下驗證；chromium 1440×900 跑全量與 56 張並列比對，webkit、Pixel 7、iPhone 14 模擬只跑冒煙子集；手機實機走查為部署後使用者手動項

**Target Platform**: GCP Cloud Run asia-east1（Linux 容器）；瀏覽器：近 2 版 iOS Safari、Android Chrome、桌機 Chrome（HO Q5）

**Project Type**: web application（`backend/`＋`frontend/`，單一映像部署）

**Performance Goals**: 命中共用快取時查詢到結果 ≤ 2 s（SC-002；API p95 目標 < 150 ms）；資料延遲：後端於 TDX 發布新 UpdateTime 後 60 秒內取得、顯示至多落後 TDX 最新值一個發布步進（SC-001，D-13；上游本身延遲 4–6 分鐘）

**Constraints**: TDX 金鑰只在伺服器（FR-007、§CP-2）；後端記憶體快取單實例（max-instances=1）；min-instances=0（控費，接受冷啟動）；免登入＋簡單速率限制（FR-008）；繁中 UI、RWD 手機優先；全部 AC 以測試替身（TDX、定位、時鐘、語音、storage）驗收，真實 TDX 只做冒煙

**Scale/Scope**: 個人工具，低流量（單人至數人）；5 個畫面、7 個 user story、62 FR、60 AC；後端 3 個資料端點＋health

**使用者授權確認的選型**（2026-12-12，主對話轉達）：上列語言、框架、測試工具、部署方式、邏輯分界、測試替身與 fixture 策略皆已確認；理由與替代方案見 [research.md](./research.md) R-1～R-11。無 NEEDS CLARIFICATION。

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

導入階段 1：§CP-1～§CP-6 為合併條件（MUST）；FE／API／DEP／TR 為【參考】，偏離記於 Complexity Tracking。

| 條款 | 設計落點 | Phase 0 前 | Phase 1 後 |
|---|---|---|---|
| §CP-1 可追溯 | 每個 FR／AC 對到 plan「測試對照」與 tasks；UI 文案以 ui-contracts 錨定 Prototype；判讀差異以 D-5 登記 | PASS | PASS |
| §CP-2 機密不入版控 | TDX id／secret 僅環境變數（Secret Manager 注入）；`.env` 進 `.gitignore`、提供 `.env.example`；log 遮罩、不記 token；前端無任何憑證（FR-007、§FE-3） | PASS | PASS |
| §CP-3 設定外部化 | `APP_ENV`（development／production／test）、`TDX_MODE`（live／fixture；fixture 僅非 production）、`TDX_BASE_URL`、`TDX_AUTH_URL`、`LIVE_TTL_SEC`、`STATIC_TTL_SEC`、`RATE_LIMIT_PER_MINUTE`、`TDX_HTTP_TIMEOUT_SEC`（TDX 請求逾時，預設 10）、`TDX_RETRY_BACKOFF_SEC`（TDX 失敗退避，預設 20）、`STATIC_DIR`（SPA 產物目錄）、`PORT`、`CSP_EXTRA_SOURCES`、`LOG_LEVEL` 皆環境變數（見 quickstart）；定位門檻等業務常數不屬環境設定 | PASS | PASS |
| §CP-4 核心邏輯有測試 | 判讀（classify／interpret／summarize／build_events／near_places）、快取與失敗沿用、前端 domain（投影、方向、距離、範圍、篩選、組句、狀態機、收藏）皆單元＋PBT；外部依賴以 port＋fake 隔離 | PASS | PASS |
| §CP-5 審查 | PR 連結 spec，人為核准合併（流程面，不受設計影響） | PASS | PASS |
| §CP-6 例外可追蹤 | 下方 Complexity Tracking C-1～C-6 | PASS | PASS |
| §FE-1～§FE-7【參考】 | Vue 3＋Vite＋TS＋Pinia；分層 components／views／stores／services／domain；安全標頭與 CSP 由 app 單一負責；禁 `v-html`；Vitest＋VTU＋Playwright | 符合 | 符合 |
| §API-1～§API-9【參考】 | `/api/v1` 版本前綴、REST GET、OpenAPI 3.1（contracts/openapi.yaml）、`/docs` 僅 development、統一錯誤 `{code,message,details}`、`/api/v1/health`、同源不開 CORS；列表端點資料量有界（每國道一份，不分頁，§API-8「小且可控」） | 符合 | 符合 |
| §DEP【參考】 | 多階段 Dockerfile、設定由環境注入、compose 供本機；主部署 Cloud Run 非 Compose（C-2） | 偏離已記 | 偏離已記 |
| §TR-4【參考】 | JSON 結構化 log 到 stdout、TDX 失敗事件、無機密 | 符合 | 符合 |

**Gate 結果**：無 MUST 違反；【參考】條款的偏離皆記錄於 Complexity Tracking。通過。

## Project Structure

### Documentation (this feature)

```text
specs/001-freeway-road-status/
├── plan.md              # 本檔
├── research.md          # Phase 0：決策、TDX 風險、移植差異、延後釐清決定、設計 token
├── data-model.md        # Phase 1：後端領域模型、API 形狀、前端狀態機
├── quickstart.md        # Phase 1：本機啟動與驗證情境
├── contracts/
│   ├── openapi.yaml     # 後端 API 契約（OpenAPI 3.1）
│   └── ui-contracts.md  # 逐畫面區塊順序、元件對照、逐字文案、畫面對照
└── tasks.md             # Phase 2（/speckit-tasks 產出，非本步驟）
```

### Source Code (repository root)

```text
backend/
├── pyproject.toml
├── uv.lock                      # 鎖定依賴（§TR-3）
├── tools/                       # tdx_smoke.py（TDX 冒煙與樣本）、snapshot_api_fixtures.py（Vitest 用 API 快照）
├── app/
│   ├── main.py                  # FastAPI app 組裝、lifespan（預熱）、靜態檔與 SPA fallback
│   ├── config.py                # 讀環境變數、啟動時驗證必要設定（§DEP-2）
│   ├── transport/               # Transport：routers（/api/v1）、rate limit、安全標頭、錯誤處理、request log
│   ├── application/             # 編排：CachedDataset、StatusService、MasterDataService、GeometryService
│   ├── domain/                  # 移植判讀：mileage.py、classify.py、interpret.py、summarize.py、events.py、places.py、polylines.py
│   └── infrastructure/          # TdxClient（OIDC token、四資料集 adapter）、Clock、logging
└── tests/
    ├── unit/                    # domain 純函式（含 hypothesis）
    ├── differential/            # 與舊 freeway_cms.py 差分（LEGACY_FREEWAY_CMS_PATH）＋legacy_expected.json
    ├── contract/                # adapter 對 TDX 樣本、API 對 openapi.yaml
    ├── integration/             # FakeTdxTransport＋Prototype fixture → API 輸出 == EV
    └── fixtures/                # tdx_samples/（真實樣本，去識別化）、tdx_samples/provisional/（手寫暫定樣本，待替換）

frontend/
├── package.json
├── vite.config.ts
├── src/
│   ├── main.ts                  # 依 MODE／fixture 旗標注入定位／時鐘／語音／storage 替身（API 一律真實）
│   ├── router/                  # 路由集中（見 ui-contracts §0）
│   ├── styles/tokens.css        # 設計 token（research「設計 token」組 P＋組 D）
│   ├── styles/tokens.ts
│   ├── components/              # 展示元件（ui-contracts §1）
│   ├── composables/             # useUpdateCycle.ts（S3／S4 更新週期與計時的唯一擁有者）
│   ├── views/                   # HomeRouteView(S1)、HomeAheadView(S2)、RouteResultView(S3)、AheadResultView(S4)
│   ├── stores/                  # query、result（不持有計時）、locate、prefs、favorites、masterData
│   ├── services/                # apiClient、ports.ts、adapters/（browser）、fakes/（定位／時鐘／語音／storage，非 production）
│   └── domain/                  # geometry.ts（project／locate）、direction.ts、ahead.ts、route.ts、filter.ts、summary.ts、autoSpeak.ts、resultMachine.ts、locateMachine.ts、favorites.ts、format.ts
├── tests/unit/                  # Vitest＋fast-check
├── tests/fakes/                 # fakeApi.ts（只供 Vitest）
├── tests/fixtures/              # api-snapshots/（只供 Vitest）、legacy_geometry_expected.json 位於 tests/unit/fixtures/
└── e2e/                         # Playwright：us1～us7.spec.ts、smoke.spec.ts（@smoke 跨瀏覽器）、responsive.spec.ts、compare.spec.ts（Prototype 並列比對）

fixtures/prototype-v3/           # HW、EV、BOARDS、SCN、PRESET 的 JSON（前後端共用）
tools/extract_prototype_fixtures.mjs
Dockerfile                       # node build → python runtime（非 root、PORT 環境變數）
compose.yaml                     # 本機：單服務、env_file .env
.env.example
```

**Structure Decision**：web application 雙目錄（`backend/`、`frontend/`），共用 `fixtures/`；部署時一個多階段 Dockerfile 把 `frontend/dist` 複製進 Python 映像，由 FastAPI 同源提供。

## 前端設計（依 Prototype v3）

- **設計系統模式**：B（自 Prototype 導入），spec 規格來源段已記；無元件庫，自建元件（ui-contracts §1 對照表）。
- **設計 token**：research.md「設計 token」節（Playwright 讀 computed style 萃取；組 P 沿用 Prototype `:root` 名稱、組 D 以 `--ds-` 前綴命名），含深色模式值。元件只能用 token，code review 檢查無寫死色碼（source-package §5）。
- **UI 契約**：[contracts/ui-contracts.md](./contracts/ui-contracts.md)：逐畫面區塊順序（`data-region`）、元件對照、逐字文案與狀態、畫面對照 S<n>→路由→US<k>→截圖、偏離引用（D-1、D-2、D-3、D-6、D-7）。
- **假資料**：Prototype 內嵌 `HW／EV／BOARDS／SCN／PRESET` 一次性轉成 `fixtures/prototype-v3/*.json`，經後端 `TDX_MODE=fixture` 成為唯一基礎資料來源；頁面只經 `apiClient`／stores 取用。前端只在非 production build 注入定位／時鐘／語音／storage 替身；FakeApi 與 API 快照只供 Vitest；E2E 的資料狀態以 Playwright `page.route` 改寫（research R-6、R-11）。
- **Prototype 並列比對 E2E**：`frontend/e2e/compare.spec.ts` 依截圖索引重現 56 個狀態（排除 S2-07），輸出同名截圖到 `test-results/compare/`，並以 DOM 斷言區塊順序與逐字文案（research R-12）。

## 測試對照（必列項）

research R-8 #4（原 spec「延後釐清」第 4 點，已結案）與重點 FR，tasks 階段每列至少一個測試任務：

| 對象 | 層級 | 測試內容 |
|---|---|---|
| FR-049 播報停止 | 前端單元（BroadcastController＋FakeSpeech）＋E2E | 播報中切篩選、切距離、離開結果頁皆立即 `cancel`；不支援語音時隱藏按鈕與開關（AC-P26、S3-19） |
| FR-051 改名 | 前端單元（favorites store）＋E2E | 改名 1–20 字、空名不可儲存、改名後列表與計數 |
| FR-051 刪除 | 前端單元＋E2E | 刪除需確認（取消不刪、確定刪除）、計數遞減、刪到 0 筆顯示「查詢路段後可按收藏」 |
| FR-057 跨國道重判方向 | 前端單元（locateMachine） | 有方位角重判、無方位角以與上一有效定位位移重判、判不出進 pickDirection 且停止自動更新與播報（R-8 #3） |
| FR-058 定位失敗 n | 前端單元（FakeClock） | n 自上次成功定位起算、不足 1 分鐘為 0、手動重新整理也會出現 n＝0（R-8 #2） |
| FR-060 重疊註記 | 前端單元（overlap 判定）＋E2E（S4-09） | 國 1 里程在高架範圍內顯示、範圍外不顯示、與有無事件無關 |
| FR-038(b) 離道計數 | 前端單元 | 有效離道→streak 1 留頁＋標示；再一次有效離道→offRoad；中間夾無效定位不重置（R-8 #1）；有效在道上歸零 |
| SC-005 判讀一致 | 後端差分＋hypothesis | 新舊 `classify`／`interpret`／`build_events`／`near_places` 一致，D-5 差異除外 |
| FR-013 更新守衛 | 前端單元（resultMachine 狀態轉換＋useUpdateCycle 計時與觸發） | loading／error／updating 時忽略觸發且不計嘗試；60 s 計時與離開結果頁清除只由 useUpdateCycle 負責 |
| FR-062 國道資料載入失敗 | 前端單元（locateMachine）＋E2E（`page.route` 使 `/api/v1/geometry` 失敗） | 顯示「無法載入國道資料」＋「重試」「改用路段查詢」；重試成功直接接續定位（AC-S10） |

## Complexity Tracking

> 憲章【參考】條款與既定基準的偏離；皆非 MUST 違反（§CP-6 記錄）。

| # | 偏離 | 為何需要 | 較簡單／基準方案為何不採 |
|---|---|---|---|
| C-1 | 不用 Nuxt 3（tech-standards 對 Vue 專案的常見選擇），改純 Vue 3 SPA | 5 個畫面、無 SEO／SSR 需求、與 API 同源、由 FastAPI 提供靜態檔 | Nuxt 需 Node runtime 或 SSG，部署多一個程序／建置模式，無對應收益 |
| C-2 | 主部署 Cloud Run，非 §DEP-3 Docker Compose 為主 | 憲章專案備註已載明部署目標為 Cloud Run；仍提供 Dockerfile＋compose 供本機 | — （階段 1 DEP 為參考；晉級第三階段時須記例外或修憲） |
| C-3 | 靜態檔由 FastAPI 提供，不用 Nginx（§DEP-7 反向代理）；不做執行期 config 注入 | 單容器、同源；前端無環境相依設定（API 為相對路徑 `/api/v1`），無需執行期注入；TLS 由 Cloud Run 終結，安全標頭由 app 單一負責 | Nginx＋supervisor 多程序容器，Cloud Run 上增加複雜度與冷啟動時間 |
| C-4 | Python 端 PBT 用 hypothesis（前端 fast-check） | 判讀邏輯在 Python，需同語言的 PBT 工具 | tech-standards 未指定 Python PBT 工具；hypothesis 為該語言事實標準 |
| C-5 | 記憶體快取＋Cloud Run `max-instances=1` | HO Q6「共用快取、不加 Redis」；多實例會各自打 TDX、資料時間不一致 | Redis／Memorystore（HO Q6 排除、增加費用）；代價：無水平擴展、重啟後快取清空（冷啟動重新取數），個人工具可接受 |
| C-6 | 與舊 freeway-cms 工具行為差異（資料源改 TDX、事故／障礙拆分、天候判讀位置、出入口與別條國道訊息不成事件、旅行時間句型、方向門檻 30 m→100 m、座標投影移至前端、新增判讀摘要） | spec 權威劃分：以 StoryBoard 為準，舊工具為讓位參考 | 照搬舊行為會違反 FR-004、FR-006、FR-030、FR-033；已登記 spec 偏離 D-5（research R-3） |

## 需使用者裁決

- **D-6（已裁決，採建議）**：情境 B「已通過」含宣導訊息「注意車距 減速慢行」，與 [SB 資料關聯 9]「宣導訊息不顯示」衝突。plan 閘門 2026-12-12 裁決依 StoryBoard：宣導不列，spec AC-P7 已改為「已通過 1 則」、FR-031 已補註（research R-3、R-11）。
- **D-7／G-7（analyze 閘門 2026-12-12 裁決）**：按「開始定位」時國道折線資料載入失敗（含 429）→ S2-03 例外版面「無法載入國道資料」＋「重試」「改用路段查詢」，重試成功直接接續定位；spec 新增 FR-062、AC-S10，SC-004 改 60 項。
- **已知風險：TDX 冒煙**：端點路徑、欄位大小寫、`Messages` 結構、`UpdateTime` 位置未以真實金鑰驗證；Setup 第一個任務以冒煙腳本定案，交流道里程與 fixture 不符時登記偏離、不改資料（research R-2、R-11；quickstart §7）。金鑰未到前 adapter 契約測試以手寫「暫定」樣本先跑，**不算 R-2 驗證完成**；到最後回報任務仍未取得真實樣本時列為未結風險。
- **已知風險：`summarize` 判讀摘要**：新寫函式，只保證 Prototype 17 筆 fixture 與 `EV[].sum` 相符，真實訊息只要求不含國道／方向／里程／類別詞、非空才顯示（research R-3）。
