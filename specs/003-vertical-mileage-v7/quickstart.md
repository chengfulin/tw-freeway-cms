# Quickstart：需求來源升版 v7（驗證指南）

前置、環境變數、本機開發、容器、真實 TDX 冒煙與部署指令沿用 `specs/001-freeway-road-status/quickstart.md` §1～§4、§7、§8；本檔只列 003 的差異與驗證情境。設計細節見 [data-model.md](./data-model.md)、[contracts/ui-contracts.md](./contracts/ui-contracts.md)、[research.md](./research.md)。

## 1. 前置差異

- `cd frontend && npm ci`：會安裝新 devDependency `@axe-core/playwright`（research R-1）。
- Fixture 改用 v7：`node tools/extract_prototype_fixtures.mjs --version v7`（產生 `fixtures/prototype-v7/`，開頭驗 v7 sha256），後端 `TDX_MODE=fixture` 預設讀 v7（`fixtures/prototype-v3/` 保留，僅 0.2.0 既有後端測試與 differential 顯式讀取）；重產 Vitest 快照：`cd backend && uv run python tools/snapshot_api_fixtures.py`（research R-9）。

## 2. 本機開發

同 001 quickstart §3（`APP_ENV=development TDX_MODE=fixture` 後端＋`npm run dev`，開 `http://localhost:5173/?fixture=1`）。v7 新情境 J（國 1 北向 106.4K）、K（國 2 東向 9.2K）可由 `window.__FIXTURE__` 的定位情境選擇；已通過看板只在 E2E（`APP_ENV=test`）出現。

## 3. 自動化驗證

| 指令 | 驗證 | 對應 |
|---|---|---|
| `cd backend && uv run pytest` | 0.2.0 既有後端測試仍以 v3 通過（斷言不改，只顯式傳 v3 路徑）；`test_fixture_v7_end_to_end.py` 驗 v7（E18、情境 J、K）端到端：原文 → 判讀 → 合併與 v7 `EV` 相符（D-1 合併除外） | SC-007 |
| `cd frontend && npm run test` | `domain/vertical.ts` 性質測試（data-model §3.6）、AC-U1～AC-U5、收藏版本遷移（data-model §5）、`queryStore` FR-004、`useScrollAnchor`、元件 `VerticalMap`／`EventCard`／`BoardMessageList` | SC-002、SC-007 |
| `cd frontend && npm run e2e` | US1～US7 全部驗收情境與 AC-P1～AC-P29（chromium 1440×900；AC-P25～P28 以 375×812、AC-P29 以 1728 寬）；`@smoke` 另跑 webkit／Pixel 7／iPhone 14 模擬 | SC-001、SC-002 |
| `cd frontend && npx playwright test e2e/a11y.spec.ts` | axe（WCAG 2.1 A／AA 標籤）在 SC-008 狀態清單 critical／serious 違規 0；色段鍵盤 Tab＋Enter 展開卡片 | SC-008 |
| `cd frontend && npx playwright test e2e/responsive.spec.ts` | 360／375／960／1440／1728 寬度 S1、S3、S4 `document.documentElement.scrollWidth ≤ innerWidth` | SC-005 |
| `cd frontend && npx playwright test e2e/scroll-anchor.spec.ts` | 視野維持（§5.3） | SC-004 |
| `cd frontend && npx playwright test e2e/perf.spec.ts` | 國 1 全線首次載入（§5.4） | SC-006 |
| `cd frontend && npm run e2e:compare` | Prototype v7 並列比對：102 張輸出到 `test-results/compare/`，斷言 `data-region` 序列與逐字文案 | SC-003 |
| `cd frontend && npm run lint && npm run typecheck` | ESLint、無寫死色碼（`check-no-hardcoded-colors.mjs`）、vue-tsc | — |

## 4. 關鍵情境手動走查（fixture 模式，1440×900）

| # | 操作 | 預期 | 對照 |
|---|---|---|---|
| 1 | 國道 1 號 頭份→新竹查詢 | 單一縱向示意、新竹在上頭份在下、車道與卡片在右側；卡片依 96K、100K、107K 由上到下；收合無位置；壅塞卡「3 面看板」；「其他看板訊息（2）」收合 | AC-10、S3-02 |
| 2 | 點壅塞色段 | 壅塞卡展開並高亮、顯示「106–100K（頭份–新竹系統）」與 3 則原文；展開鈕 `aria-label`「收合原文」 | S3-03 |
| 3 | 修改查詢 → 勾雙向 | 左南向右北向；左欄壅塞（南向）、右欄事故／壅塞／施工（北向），每張卡帶方向標籤 | AC-03、S3-09 |
| 4 | 國 1 汐止→新竹 | 「⋯ 6 個交流道（49.3–91.2K）」；點開就地展開、無再摺回 | S3-17、S3-18 |
| 5 | 國 2 雙向機場端↔鶯歌系統 | 上東下西、左西向右東向；西向小標列「此範圍目前沒有狀況」 | AC-11、S3-19 |
| 6 | 里程國 5 南向 30／15 | 軸端點「15K（近坪林）」「30K（近頭城）」；壅塞合併卡一張插在 15K 段旁、示意兩段（D-1） | S3-26 |
| 7 | 雙向全取消類別 | 只有一組「未選擇任何類別」＋「全選」，在方向小標列與示意之間，播報不可按 | S3-11 |
| 8 | 前方情境 A（國 3 南向 31.2K）→ 切 10 公里 | 車輛標記在左車道上端、前方往下；出現「中和 35.8K」；不自動捲動 | S4-01、S4-05 |
| 9 | 前方情境 J（國 1 北向 106.4K） | 標記在右車道下端、前方往上；更前方事故卡收合即顯示「96K（新竹）」 | AC-09、S4-18 |
| 10 | 收藏「回新竹」並用鍵盤操作 | 儲存後焦點在「已收藏」（`aria-disabled="true"`、無 `disabled`）、toast「已加入常用路段」；Enter／Space 無作用 | AC-P18、AC-P19 |
| 11 | DevTools 清空 localStorage 後寫入 `[{"id":"a","name":"通勤","query":{...},"createdAt":"..."}]`（無版本陣列）再重新整理首頁 | 照原順序列出、可一鍵查詢；storage 值變為 `{"version":1,"items":[...]}`；寫入 `{"version":2,...}` 時列 0 筆且不出錯 | FR-038 |

## 5. 量測方法

### 5.1 SC-003 版面比對基準

- viewport **1440×900**、Chromium、full-page 截圖；`compare.spec.ts` 指向 `.specify/context/freeway-cms-web/v7/prototype/screens/`，依 `helpers/screens.ts` 102 列重現（排除 S2-05、S3-40、S4-25）。
- 判定：區塊結構、元件位置、文案、狀態標籤不符者為 0；D-1～D-3、001 D-12、D-14、D-5（重疊範圍）核准差異與像素差不計。validator 以實作截圖與同名來源截圖上下並列目視。

### 5.2 SC-005 無橫向捲動

各寬度（360、375、960、1440、1728）載入 S1、S3（單向、雙向全展開）、S4 情境 A，斷言 `document.documentElement.scrollWidth <= window.innerWidth`。

### 5.3 SC-004 視野維持（≤ 24px）

對每個觸發（自動更新新增事件、自動更新事件解除、手動重新整理、篩選切換、前方距離切換）：
1. 載入能使觸發改變「錨點上方內容高度」的狀態（例：國 3 南向木柵→土城，S3-27 的 N1 插在中段；國 1 汐止→新竹取消壅塞產生摺疊列）。
2. `window.scrollTo` 使某個位於變動區下方的節點列（`[data-anc="n-土城"]` 等）頂端約在視窗 120px 處；記 `before = el.getBoundingClientRect().top`。
3. 觸發後等待 `resultState.updating=false` 與兩次 `requestAnimationFrame`；記 `after`。
4. 斷言 `|after − before| ≤ 24`，並斷言 `scrollY` 確有改變（避免變動區不在上方的假通過）。
5. 另加兩案「錨點本身被摺／被展開」：(a) 國 1 汐止→新竹，讓節點列 `n-X` 在視窗 120px 處後取消壅塞使 X 被摺入摺疊列，斷言該摺疊列頂端位移 ≤ 24px；(b) 讓摺疊列在視窗頂後點開，斷言其原先第一個交流道節點頂端位移 ≤ 24px、展開內容未被捲出視窗（research R-4 名稱對映）。

### 5.4 SC-006 效能

- **通過條件**：`perf.spec.ts`（chromium 1440×900、無節流、FastAPI 提供 `dist-test`、`TDX_MODE=fixture`）先 GET `/api/v1/highways` 與國 1 status 暖快取，再 `page.goto('/route?hw=1&from=基隆端&to=高雄端')`，以 `page.waitForFunction` 等到 `[data-region="vertical-map"] [data-anc]` 最末節點存在且字型載入完成，取 `performance.now()`；3 次中位數 ≤ 2000ms；結果與瀏覽器版本寫入 `test-results/perf/sc006.json`。
- **觀察項（不擋驗收）**：Chrome DevTools Performance 錄製國 1 全線結果頁捲動 10 秒（或 `perf.spec.ts @observe`：`PerformanceObserver('longtask')`＋`requestAnimationFrame` 計 fps，`scrollBy` 每 16ms 40px 到底再回頂）；記錄機器、瀏覽器版本、最長任務 ms、最低 fps；最長任務 > 200ms 或最低 fps < 30 時登記效能問題另議。部署後以真實 TDX 資料（國 1 約 70 個交流道）再做一次。

### 5.5 SC-008 無障礙

`e2e/a11y.spec.ts` 逐狀態 `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()`，過濾 `impact ∈ {critical, serious}` 須為空；另以鍵盤 Tab 到色段按 Enter，斷言對應卡片 `aria-expanded="true"`。

## 6. 回寫

完成時依 `.specify/context/freeway-cms-web/v7/AGENTS.md`「回寫給 SA」產出 `specs/003-vertical-mileage-v7/handback-to-sa.md`：D-1～D-5（回寫來源＝是）、G-1～G-5（缺口）。
