---

description: "Task list for 003-vertical-mileage-v7（需求來源升版 v7：縱向里程示意與相關規則）"
---

# Tasks: 需求來源升版 v7（縱向里程示意與相關規則）

**Input**: Design documents from `specs/003-vertical-mileage-v7/`（spec.md、plan.md、research.md、data-model.md、contracts/ui-contracts.md、quickstart.md）；規格來源 `.specify/context/freeway-cms-web/v7/`（唯讀；先讀 `index.md`／`AGENTS.md`，依錨點取片段，`prototype/index.html` 只用截圖與限量 grep）

**Prerequisites**: plan.md、spec.md（皆已通過 review 閘門）

**Tests**: 測試先行（憲章 §CP-4、plan「測試對照」）。各 phase 的測試任務 MUST 先寫並確認失敗，再做實作任務。domain 純函式（`vertical.ts` 版面、摺疊、逐段相鄰、縱軸方向；收藏遷移）含 fast-check 性質測試。

**E2E 改寫守則（SC-007，適用所有標「改寫」的 e2e 任務）**：只替換依 v3 版面的選擇器與排列依據（research R-8 所列行號）；〔回歸〕驗收的斷言 MUST NOT 放寬——不得刪除斷言、不得把逐字文案改為部分比對或正規式、不得降低件數／則數／順序檢查、不得把 `toHaveText` 改成 `toBeVisible`；改寫處以註解標原行號（`// 0.2.0 us1.spec.ts:80 → v7 欄位排序`）。差異只限 spec「對 001／002 的影響」表所列條目。

**Organization**: 依 user story 分 phase（spec 優先序 US1→US7）；前端任務標畫面 `S<n>` 並引用 `ui-contracts.md` 章節（source-package §4）。

## Format: `[ID] [P?] [Story] Description`

- **[P]**: 可並行（不同檔案、無未完成相依）
- **[Story]**: 所屬 user story（US1～US7）
- 路徑皆相對專案根；web app 結構 `backend/`、`frontend/`、`fixtures/`、`tools/`

---

## Phase 1: Setup（共用基礎設施）

**Purpose**: 新 devDependency、v7 fixture、測試情境 J／K、design token

- [X] T001 於 `frontend/package.json` 新增 devDependency `@axe-core/playwright`（只用於 E2E，SC-008、research R-1），執行 `npm install` 更新 `frontend/package-lock.json`；確認不進 production bundle（§TR-3）
- [X] T002 參數化 `tools/extract_prototype_fixtures.mjs`：新增 `--version v3|v7` 參數（預設 v3 以維持 0.2.0 可重現），各版本對應來源路徑與預期 sha256（v3 沿用現值；v7 `.specify/context/freeway-cms-web/v7/prototype/index.html`、`9d298e634790d9a13f464077adda55d1078c2cecd14b46631897a5aa69e7f401`），輸出目錄 `fixtures/prototype-<version>/`，每檔 `_source` 記路徑與 sha256；sha256 不符即中止（research R-9）
- [X] T003 執行 `node tools/extract_prototype_fixtures.mjs --version v7` 產生 `fixtures/prototype-v7/*.json`；核對與 v3 差異只有 `EV` 新增 E18（國 5 南向 26K 障礙「散落物」，來源看板南向 23.8K）與 `SCN` 新增情境 J（國 1 北向 106.4K，已通過 2 則）、K（國 2 東向 9.2K，已通過 1 則）；`fixtures/prototype-v3/` 保留不刪（research R-9）
- [X] T004 後端預設改讀 v7、既有測試顯式傳 v3：`backend/app/infrastructure/fake_tdx.py` `FIXTURE_DIR`（`FakeTdxTransport` 預設）改 `fixtures/prototype-v7`、docstring 更新（v3 只供 0.2.0 既有後端測試與 differential）、scenario_boards 加情境 J、K 分組；既有測試的顯式化見 T084；`backend/app/transport/routers.py` `X-Fixture-Scenario` 允許值加 `J`、`K`（測試專用，`APP_ENV=test`）
- [X] T084 既有後端測試 fixture 路徑顯式化（與 T004 同一變更，斷言不改，SC-007、research R-8）：`backend/tests/unit/test_fake_tdx.py:22`（`fake()`）、`:59`（`include_late=True`）與 `backend/tests/integration/test_fixture_end_to_end.py:53` 的 `FakeTdxTransport(...)` 改為顯式傳入 `fixtures/prototype-v3` 目錄（期望值本即讀 v3 檔）；`backend/tests/integration/test_transport.py:24` 維持預設（v7，情境 J／K 需要）；`test_events`、`test_interpret`、`test_summarize`、`differential/` 已顯式讀 v3，不動；`uv run pytest` 既有案例全綠
- [X] T005 [P] 後端測試：新增 `backend/tests/integration/test_fixture_v7_end_to_end.py`（獨立的 v7 `FIX／EV／SCN` 常數與 client，不動 `test_fixture_end_to_end.py` 模組層級綁 v3 的常數）——E18 原文 → 判讀 → 合併與 v7 `EV` 相符；E14＋E15 合併為一張兩段壅塞卡（D-1，002 R-03／R-07）；情境 J、K header 可用且已通過則數依 001 D-6（D-2）；E18 原文不在 legacy differential（綁 v3）涵蓋內，由本檔承擔；`backend/tests/integration/test_transport.py` 加 J、K 允許值與非 test 環境拒絕
- [X] T006 重產 Vitest 快照：`backend/tools/snapshot_api_fixtures.py` 加情境 J、K、`:73` manifest `source` 字串改 `fixtures/prototype-v7`，執行後更新 `frontend/tests/fixtures/api-snapshots/`；`backend/tests/integration/test_api_snapshots.py` 隨之通過；接著跑 `cd frontend && npm run test`，列出實際失敗案例並逐案具名登記於本任務旁（檔名、案例名、原因；預期 0 件），不做概括容許（SC-007）
- [X] T007 [P] `frontend/e2e/helpers/fixture.ts` `ScenarioId` 加 `'J' | 'K'`
- [X] T008 [P] design token（設計系統模式 A，research R-10）：`frontend/src/styles/tokens.css` 組 P 三處主題區塊加 `--hl-bg`（#e3f0ff／深色 #1d3a57）；組 D 加 `--ds-glow`（#ffe58a）、`--ds-w-lane`（40px；≥960px 64px）、`--ds-w-axis`（66px；≥960px 120px）、`--ds-h-node-min` 40px、`--ds-h-interval-min` 56px、`--ds-h-seg-min` 12px、`--ds-w-car` 28px、`--ds-radius-fold` 8px、`--ds-radius-bar` 5px、`--ds-w-res-right-max` 760px；`--ds-w-res-left` 440px→320px；`frontend/src/styles/tokens.ts` 同步常數；`node frontend/scripts/check-no-hardcoded-colors.mjs` 通過（規則不改）

**Checkpoint**: `uv run pytest`、`npm run test` 綠燈（快照已更新）；app／e2e fixture 已為 v7，0.2.0 既有後端測試仍以 v3 通過。

---

## Phase 2: Foundational（阻擋所有 story 的前置）

**Purpose**: 縱向示意 domain 模型、展開狀態、捲動錨點、縱向示意元件（含重疊標籤／子車道）、其他看板訊息收合元件與兩個結果頁的骨幹替換（刪除橫向示意）。重疊標籤與其他看板訊息收合供 US1（AC-P27）、US2（FR-013）、US3 共用，置於本 phase 使各 story 可獨立驗證。

**⚠️ CRITICAL**: 本 phase 完成前不得開始任何 story。本 phase 結束時 us1～us5 e2e 中依 v3 版面的斷言會暫時失敗，由各 story phase 依 R-8 行號改寫；單元測試、lint、typecheck 必須全綠。

### 測試先行（domain／composable）

- [X] T009 [P] 單元測試 `frontend/tests/unit/vertical.spec.ts`（data-model §2～§3）：`tOf`（國 2 取負）、`sideOf`（S／W→L，N／E→R）、`arrowOf`（N／E↑、S／W↓）、0.1K 整數化比較；節點產生三種 axis——`ic`：`lo ≤ km ≤ hi`、起迄 `fixed`；`km`：`lo < km < hi` 交流道＋兩個 `end`「{lo}K」「（近{最近交流道}）」（FR-023，最近交流道等距取小，FR-007）；`ahead`：`me`「目前位置／約 31.2K」＋`end`「前方 1 公里／約 32.2K」（G-5）；插卡區間 `row`（`node[j].t ≤ ta < node[j+1].t`，否則 `n−2`）；卡片欄排序 `(ta, 類別序, 層別, id)`、AC-U3 平面先於高架；slot 並排；色段片段 `top／height`、單點 `dot`、節點列畫滿高；層別字「平」「高」與 `narrowDual` 時為 null；重疊標籤每段 `elevatedRanges` 各一（D-5）；方向小標列 `sub` 依 data-model §3.5 表逐列；`noneSelected`；FR-016：國 1 fixture 的示意節點含系統交流道「汐止系統」（11.7K，汐止→林口）與國道端點「基隆端」（0K，以基隆端為起點時為第一個節點）
- [X] T010 [P] 單元測試 `frontend/tests/unit/verticalFold.spec.ts`（FR-017、G-1、G-5）：連續 ≥3 才摺、文案「⋯ {count} 個交流道（{loKm}–{hiKm}K）」；`fixed`、`end`、`me` 不摺且不計數；事件相鄰 `[iu, il]`（上下緣恰在交流道上即該交流道）；**逐段相鄰**——國 5 南向 0–54.2K 兩段卡坪林、頭城皆相鄰、段間無摺疊列；段間扣除相鄰後仍連續 ≥3 才摺；多段卡 `ta`＝實際畫出最上方一段上緣（截斷後計，16–28K 時為 16K）；已通過段不畫不參與；依篩選後 `items` 判斷（取消壅塞產生摺疊列，S3-14）；`foldOpen` 中的名稱不摺；國 1 南向汐止→新竹 fixture 得「⋯ 6 個交流道（49.3–91.2K）」（S3-17）
- [X] T011 [P] fast-check 性質測試 `frontend/tests/unit/vertical.property.spec.ts`：data-model §3.6 性質 1～7 全部（每件恰在一個 `cards[sideOf(dir)]`；同欄跨列 `(ta, 類別序, 層別)` 非遞減；摺疊列成員皆非 fixed／end／me／相鄰／展開且 `count ≥ 3`、未摺候選連續段 < 3；`foldOpen` 只增不減時摺疊列數不增；國 2 節點里程由上到下遞減、國 1／3／5 遞增；多段卡 `ta` 等於最上方畫出段上緣且不小於軸上端；同側 `ta` 與類別相同時平面在前）；產生器涵蓋國 1／2／3／5、單向／雙向、ic／km／ahead、多段與截斷
- [X] T012 [P] 單元測試 `frontend/tests/unit/useResultUi.spec.ts`（取代並擴充 `frontend/tests/unit/useEventCards.spec.ts`，原案例全部保留）：data-model §4 表逐列——自動／手動更新（成功或失敗）保留 `expandedCards`（`retainIds` 去掉已消失事件）、`foldOpen`、`boardsOpen`（0 則隱藏時值不變）；篩選、切距離保留；重新查詢（查詢、常用路段、重試）與離開結果頁清空且 `boardsOpen=false`（FR-017、FR-025、FR-026）
- [X] T013 [P] 單元測試 `frontend/tests/unit/scrollAnchor.spec.ts`（jsdom 假 `getBoundingClientRect`／`scrollY`，research R-4）：`scrollY=0` 不 capture；取文件順序第一個 `rect.bottom > 8` 的 `[data-anc]`；restore 時 `|Δ| > 1` 才 `scrollBy(0, Δ)`；**名稱對映**：`n-X` 消失→找 `names` 含 X 的 `f-*`；`f-X` 消失→找原先第一個交流道 `n-*`；對映不到依序改用 2 個備援錨點；皆無不補償
- [X] T042 [P] 元件測試 `frontend/tests/unit/components/boardMessageList.spec.ts`：預設收合、標題「其他看板訊息（n）」、`aria-expanded`、0 則不渲染、`open` 由外部（`boardsOpen`）控制以便隱藏後再出現沿用（FR-025、SB US-04 規則 24）

### 實作

- [X] T014 新增 `frontend/src/domain/vertical.ts`：`tOf／sideOf／arrowOf`、`VerticalInput`、`Part`、`VNode`、`VItem`、`FoldRow`、`VRow`、`LanePaint`、`VerticalView` 型別與 `verticalLayout()`（data-model §2～§3 逐條；`parts` 截斷到軸範圍；多段卡依 G-1；摺疊門檻 3 為 domain 常數）；`nearestInterchange` 共用 `frontend/src/domain/km.ts`；使 T009～T011 通過
- [X] T015 `frontend/src/domain/route.ts`：移除 `StripTick`、`StripSegmentModel` 等橫向型別與函式（research R-7 001 FR-039 列），改輸出 `lanes`／`items`（`parts` 由保留的 `stripSegments()` 各段取捨產生，002 R-07）供 `verticalLayout`；事件清單保留類別序供播報（FR-032）；更新 `frontend/tests/unit/route.spec.ts`、`frontend/tests/unit/segments.spec.ts`（保留 `stripSegments` 案例、刪除橫向定位案例）
- [X] T016 `frontend/src/domain/ahead.ts`：移除 `ahead.ts:92,144-172` 橫向示意輸出，改輸出 `axis: {kind:'ahead', meKm, endKm, aheadKm, dir}` 與 `items`；距離、主範圍、更前方取件不變（002 R-07）；`frontend/tests/unit/ahead.spec.ts` 只調整型別相依處，距離與取件斷言不改（R-8「不改」）
- [X] T017 `frontend/src/composables/useEventCards.ts` 擴充為 `useResultUi()`（`expandedCards`、`foldOpen`、`boardsOpen`、`highlighted`，沿用 `retainIds`、`reset()`；呼叫點 `RouteResultView.vue:113` 與 `AheadResultView.vue` 對應處），使 T012 通過
- [X] T018 新增 `frontend/src/composables/useScrollAnchor.ts`：`capture()`／`restore()`（`nextTick`＋一次 `requestAnimationFrame`）、名稱對映、2 個備援錨點（research R-4）；常數「補償門檻 1px」置於檔內；使 T013 通過
- [X] T019 [P] 新增縱向示意元件（ui-contracts §1、§2；樣式只用 token）：`frontend/src/components/VerticalMap.vue`（`data-region="vertical-map"`，`m-l／m-r／m-d` 三種格線：「左卡片欄｜左車道｜中軸｜右車道｜右卡片欄」）、`VerticalNodeRow.vue`（`data-anc="n-<名稱>"`、`.nlab` 名稱＋里程、端點樣式）、`VerticalIntervalRow.vue`（兩側卡片欄插槽、`dashed`）、`LaneTrack.vue`（車道底、平面／高架子車道 `split`）、`FoldRow.vue`（`<button>`、`data-anc="f-<第一個名稱>"`）、`CarMarker.vue`（`aria-hidden`）、`OverlapLabel.vue`、`DirectionBar.vue`（`role=group`、`aria-label`「方向」、cell `b`＋`.dtx`）、`VerticalSkeleton.vue`（`aria-busy=true`、`aria-label`「載入中」）
- [X] T048 重疊標籤與子車道（依 T019 建立的 `OverlapLabel`、`LaneTrack`）：`OverlapLabel` 文字「平面／高架重疊（{from}–{to}K）」由 `hw.elevatedRanges` 組出、多段各自標示（D-5）；`LaneTrack` 依 `split` 畫平面｜高架子道（FR-018，S3-13）
- [X] T020 [P] 改 `frontend/src/components/StripSegment.vue` 為縱向色段／色點：`<button>`、依 `top／height` 定位、最小高 `--ds-h-seg-min`、圓角 `--ds-radius-bar`、內字「平」「高」、`aria-label`＝「{類別} {位置文字}」（層別時加「（平面）」「（高架）」，逐字依 ui-contracts §3.2），emit `select`
- [X] T021 [P] 改 `frontend/src/components/EventCard.vue`：新增 `variant: 'beside' | 'beyond'`；收合／展開內容依 ui-contracts §3.4（beside 收合不顯示位置 FR-002；層別、`dirtag`、「n 面看板」≥2 則收合與展開皆顯示、距離、摘要；展開顯示位置與來源原文）；展開鈕只留 chevron、44×44、`aria-label`「展開原文」⇄「收合原文」、`aria-expanded` 同步（FR-020）；`.flash` 高亮用 `--hl-bg`；更新 `frontend/tests/unit/components/eventCard.spec.ts`（FR-002、FR-020、AC-U5 更前方合併卡「n 面看板」、1 則不顯示）
- [X] T043 改 `frontend/src/components/BoardMessageList.vue`：`section.boards` > `button.boards-h[aria-expanded]`（「其他看板訊息（n）」＋chevron）＋展開清單（每列「國 1 北向 105.0K」＋原文）；`v-model:open` 綁 `useResultUi().boardsOpen`；雙向也只有一個區塊（FR-025，ui-contracts §3.2 `other-messages`）；使 T042 通過
- [X] T022 [P] 元件測試 `frontend/tests/unit/components/verticalMap.spec.ts`（取代 `mileStrip.spec.ts`）：依 `VerticalView` 輸出列順序、`data-anc`、單向另一側留空（FR-015）、卡片在對應側欄、摺疊列 emit 展開、色段 `select` 事件、方向小標列文字
- [X] T023 結果頁骨幹替換：`frontend/src/views/RouteResultView.vue`、`frontend/src/views/AheadResultView.vue` 改用 `VerticalMap`＋`DirectionBar`＋`useResultUi()`，區塊順序依 ui-contracts §3.1／§4.1 的 `data-region`（`result-grid` → `result-left`／`result-right`）；≥960px 左欄 `--ds-w-res-left` sticky、右欄最大 `--ds-w-res-right-max`；移除 `.zone` 兩區與 `MileStrip` 引用
- [X] T024 刪除 `frontend/src/components/MileStrip.vue`、`frontend/src/components/mileStripLayout.ts`、`frontend/tests/unit/components/mileStrip.spec.ts`；`grep -rn "MileStrip\|mileStripLayout\|StripTick" frontend/src frontend/tests` 須為 0（001 FR-039 改版取代）

**Checkpoint**: `npm run test`、`npm run lint`、`npm run typecheck` 全綠（含 T042 `boardMessageList.spec.ts`）；`/route?hw=1&from=頭份&to=新竹` 與 S4 情境 A 能畫出縱向示意與卡片，國 1 汐止→林口有重疊標籤與平面｜高架子道，其他看板訊息預設收合（e2e 版面斷言由各 story 改寫）。

---

## Phase 3: User Story 1 - 以交流道起迄查詢路段路況 (Priority: P1) 🎯 MVP

**Goal**: 交流道起迄查詢的結果以單一縱向示意呈現；雙向為一張共用示意（左南右北、國 2 左西右東），卡片放所屬車道外側並帶方向標籤（FR-003、FR-019 雙向部分、FR-018 窄螢幕雙向）。

**Independent Test**: 查國 1 頭份→新竹單向與雙向、汐止↔林口雙向（375px），檢視示意方位、卡片側別、方向標籤、收合無位置、無橫向捲動。

### Tests for User Story 1（先寫、先失敗）

- [X] T025 [US1] 改寫 `frontend/e2e/us1.spec.ts`（R-8 行號：區塊順序 `62-69`、橫向示意 `74-77`、類別優先序 `80-81,112,125`、雙向兩區 `99-115`；遵守 E2E 改寫守則）：AC-01（S1-03、S3-02 標題「國 1 北向 頭份→新竹」、北向）、AC-02（S1-05 同交流道不可按＋提示）〔回歸〕原斷言強度不變；AC-03 同一張 `vertical-map` 左南向、右北向（S3-09，ui-contracts §3.2 `direction-bar`「南向 ↓｜北向 ↑」）；US1 情境 7「← 修改查詢」還原國 1 汐止→林口（S1-21、S1-22）
- [X] T026 [P] [US1] 新增 v7 情境於 `frontend/e2e/us1.spec.ts`：AC-P26（375×812、雙向 頭份↔新竹：左欄只有壅塞〔南向〕，右欄依序事故、壅塞、施工封閉管制；兩欄頂端對齊；每張卡有方向標籤；收合無位置；全展開後 `scrollWidth ≤ innerWidth`，對照 S3-40）、AC-P27（375×812、南向 汐止→林口左欄上緣依 23、30.5、35.2、38、39K；改雙向後子車道不標「平」「高」、「平面／高架重疊」標籤仍在、北向格「此範圍目前沒有狀況」）、AC-P29（1728 寬、雙向 頭份↔新竹：南向卡在示意左、北向卡在右、無橫捲、收合無位置）

### Implementation for User Story 1

- [X] T027 [US1] `frontend/src/views/RouteResultView.vue` 雙向：`lanes` 傳兩方向給 `verticalLayout`（`mode='d'`），`DirectionBar` 依 L、R 順序兩格；單向依 `sideOf` 放固定側（單向在右側時 cell 靠右，Prototype `.dcell.sr`）（FR-003、FR-015，ui-contracts §3.2 S3-08／S3-09）
- [X] T028 [US1] 雙向卡片方向標籤與窄螢幕子車道：`frontend/src/views/RouteResultView.vue` 以 `matchMedia('(min-width: 960px)')`（`tokens.ts BREAKPOINTS`）計算 `narrowDual` 傳入 `verticalLayout`；`EventCard` 雙向傳 `dirtag`「南向」「北向」（國 2「西向」「東向」）（FR-018、FR-019，AC-P26、AC-P27）

**Checkpoint**: `npx playwright test e2e/us1.spec.ts` 全綠；US1 可獨立展示（MVP）。

---

## Phase 4: User Story 2 - 以定位查詢前方路況 (Priority: P1)

**Goal**: 前方示意為縱向、固定地理方位並含車輛標記；主區小標移到方向小標列；前方距離切換移到左欄；其他看板訊息則數隨距離增減且展開保留；定位失敗標示與其他橫幅同區（FR-010～FR-013、FR-023 前方部分／G-5、FR-027 前方左欄、FR-029／G-2）。

**Independent Test**: 以定位替身模擬情境 A（國 3 南向 31.2K）、J（國 1 北向 106.4K）、K（國 2 東向 9.2K），檢視車輛標記位置、前方延伸方向、軸端點、更前方與已通過區塊。

### Tests for User Story 2（先寫、先失敗）

- [X] T029 [US2] 改寫 `frontend/e2e/us2.spec.ts`（R-8 行號：區塊順序 `109-116`、橫向示意 `133-135,168`；遵守 E2E 改寫守則）：AC-06（S4-01 目前位置與前方 1 公里內事件）、AC-07（S2-04 原因說明＋「改用路段查詢」）、AC-08（S4-08 方向小標列「前方 1 公里內沒有狀況」、更前方列出壅塞；已通過則數依 D-2）、AC-P10（S4-03／S4-04 播報→停止、切距離後語音取消被呼叫）、AC-P11（3 公里摘要以「前方 3 公里有事故。」開頭、更前方另一句）〔回歸〕強度不變；區塊順序改為 ui-contracts §4.1（無 `main-heading`、`ahead-distance` 在 `result-left`）
- [X] T030 [P] [US2] 新增 v7 情境於 `frontend/e2e/us2.spec.ts`：AC-09（情境 J：車輛標記在右車道、前方往上，S4-18）；情境 K 國 2 東向標記在右車道欄、示意下端、前方往上（S4-21、S4-22 3 公里障礙色點）；US2 情境 9 切 3／10 公里時「其他看板訊息（n）」則數變化且展開保留（S4-19、S4-20，FR-013）；US2 情境 10 情境 A 1 公里兩端「目前位置／約 31.2K」「前方 1 公里／約 32.2K」，切 10 公里出現「中和 35.8K」節點（G-5、S4-05）；AC-P28（375×812、情境 A：E9 收合「前方 0.8 公里」「2 面看板」無位置；更前方卡收合即顯示「39–41K（中和–土城）」〔原文 39.2，依 D-3〕；E9 展開顯示「32K（安坑）」、`aria-label`「收合原文」，收合後位置再隱藏，對照 S4-25）；FR-011 進入與自動更新後 `scrollY` 不變（不自動捲動到車輛標記）
- [X] T031 [P] [US2] 新增 G-2 案例（US2 情境 11）於 `frontend/e2e/us2.spec.ts`：定位失敗＋更新失敗＋資料可能過舊三條同在 `banners` 區、同樣式，順序定位失敗最前（FR-029）

### Implementation for User Story 2

- [X] T032 [US2] `frontend/src/views/AheadResultView.vue`：`axis kind='ahead'` 餵 `verticalLayout`，`me` 節點列帶 `CarMarker`（`car` 側＝`sideOf(dir)`）；北向／東向前方往上、南向／西向往下由 `tOf` 自然成立（FR-010）；移除 `main-heading`，`DirectionBar` `sub` 依 data-model §3.5 前方列（「前方 N 公里內」「前方 N 公里內沒有狀況」）（FR-012）；`ahead-beyond`、`passed` 維持獨立區塊不畫進示意（FR-011）；不呼叫任何自動捲動（FR-011）（ui-contracts §4，S4-01～S4-22）
- [X] T033 [US2] `frontend/src/components/DistanceSegmented.vue` 用法移到 `result-left`（`p.dist-l`「前方距離」＋`role=group` `aria-label`「前方距離」），≥960px 在左欄、<960px 依 §4.1 堆疊（FR-027）；更前方卡改用 `EventCard variant="beyond"`（收合即顯示位置、「n 面看板」）
- [X] T034 [US2] `frontend/src/components/StatusBanner.vue` 用法：`AheadResultView.vue` 的 `banners` 區依序輸出「定位失敗，顯示 n 分鐘前的位置」（001 D-2）、「更新失敗，顯示 n 分鐘前的資料」、「資料可能過舊」，同樣式可並存（FR-029、G-2）
- [X] T035 [US2] `frontend/src/views/AheadResultView.vue` 其他看板訊息則數隨距離（`ahead.ts:134-136` 既有）並以 `useResultUi().boardsOpen` 保留展開（FR-013；收合元件已於 Phase 2 T043 完成）

**Checkpoint**: `npx playwright test e2e/us2.spec.ts` 全綠；US1、US2 各自獨立可測。

---

## Phase 5: User Story 3 - 檢視路況查詢結果 (Priority: P1)

**Goal**: 縱向示意完整行為：方位、排序與插卡、摺疊與就地展開、平面／高架分層、多段卡（G-1）、點色段展開高亮、收合／展開內容、其他看板訊息收合驗收（元件於 Phase 2 T042／T043 完成，本 phase 驗 AC-12、FR-025 e2e）、自動更新插入／移除、視野維持、載入骨架、主資料取不到、960px 版面（FR-001、FR-002、FR-014～FR-022、FR-024～FR-028、FR-030、FR-039）。

**Independent Test**: 查國 1 北向頭份→新竹、國 1 南向汐止→新竹、國 2 雙向機場端↔鶯歌系統、里程國 5 南向 30／15，檢視方位、摺疊、卡片位置、收合／展開內容、點色段聯動與自動更新後的視野。

### Tests for User Story 3（先寫、先失敗）

- [X] T036 [US3] 改寫 `frontend/e2e/us3.spec.ts`（R-8 行號：橫向示意 `53-54,78,123,271-285,335-353`、雙向兩區 `271-285`；遵守 E2E 改寫守則）：AC-10（S3-02／S3-03 右側車道該段壅塞色、新竹在上頭份在下、卡片插在色段旁、展開後里程與交流道）；AC-13（3 則原文與「3 面看板」）、AC-14（S3-29「資料可能過舊」）、AC-15（S3-31「更新失敗，顯示 2 分鐘前的資料」、資料時間不變、無「資料可能過舊」）、AC-P14（S3-30 播報句末「這是 12 分鐘前的資料。」）、AC-P15（S3-36「資料時間 —」、「目前無法取得路況資料」＋「重試」、無「重新整理」、底部註記在、「收藏」可按）〔回歸〕強度不變
- [X] T037 [P] [US3] 新增 v7 情境於 `frontend/e2e/us3.spec.ts`：AC-11（S3-19 國 2 雙向上東下西、左西右東）；AC-12（S3-05 收合「其他看板訊息（3）」、點開才見原文）；AC-P25（375×812 國 1 北向頭份→新竹：無橫捲、3 張卡在右欄依 96K、100K、107K、收合無位置、壅塞卡「3 面看板」）；US3 情境 14 摺疊（S3-17「⋯ 6 個交流道（49.3–91.2K）」、兩端仍顯示；S3-18 點開就地展開 6 節點、無再摺回；自動更新與篩選後保持展開）；情境 15 平面／高架分層（S3-13 國 1 南向汐止→林口，自 API `elevatedRanges` 起點 11.7K 拆子道、卡片標層別、標籤「平面／高架重疊（11.7–69.3K）」，D-5）；情境 16 自動更新新增事件插入中段並淡黃底（S3-27）、事件解除卡片與色段移除（S3-28）；情境 17 多段卡（S3-26：國 5 南向 30／15 一張壅塞卡「15–17.5K、26–29.5K（坪林–頭城）」插在 15K 段旁、兩段色段、點任一段展開同一張卡、軸端點「15K（近坪林）」「30K（近頭城）」、無交流道節點；16–28K 以 16K 插卡；0–54.2K 坪林、頭城皆顯示且無摺疊列；卡片數 3／壅塞 1 依 D-1）；FR-021 點色段展開＋`.flash` 高亮、卡片已完整入鏡時 `scrollY` 不變、未入鏡才捲動；色段 Tab 聚焦＋Enter 展開（`aria-expanded="true"`）；FR-026 手動重新整理後展開卡保留；FR-025 其他看板訊息展開跨自動／手動更新保留、重新查詢回收合；FR-030／US3 情境 20 首次載入顯示 `VerticalSkeleton`（`aria-label`「載入中」）且頁首資料時間「—」、無「重新整理」（001 D-10，S3-01）；US3 情境 19 單向無事件（S3-20 國 2 東向、S3-21 國 2 西向：只畫該方向車道於固定側、另一側留空、方向小標列「此範圍目前沒有狀況」，FR-015、FR-024）；US3 情境 22 國 1 南向汐止→林口節點依序含「汐止」「汐止系統」（11.7K）「東湖」，以「基隆端」為起點時第一個節點為「基隆端」「0K」（FR-016）
- [X] T038 [P] [US3] 新增 `frontend/e2e/scroll-anchor.spec.ts`（SC-004、FR-022，quickstart §5.3 第 1～4 步）：觸發逐一為自動更新新增事件（國 3 南向木柵→土城 S3-27 N1）、自動更新事件解除、手動重新整理、篩選切換（國 1 汐止→新竹取消壅塞產生摺疊列）、前方距離切換；`window.scrollTo` 讓變動區下方節點列（如 `[data-anc="n-土城"]`）頂端約在 120px；等待 `updating=false`＋兩次 rAF；斷言 `|after − before| ≤ 24` **且** `scrollY` 確有改變
- [X] T039 [P] [US3] `frontend/e2e/scroll-anchor.spec.ts` 加 quickstart §5.3 第 5 步兩案：(a) 國 1 汐止→新竹，節點列 `n-X` 在 120px 時取消壅塞使 X 被摺入，斷言含 X 的摺疊列（`f-*`）頂端位移 ≤ 24px；(b) 摺疊列在視窗頂後點開，斷言其原先第一個交流道節點 `n-*` 頂端位移 ≤ 24px 且展開內容未被捲出視窗（research R-4 名稱對映）；另標 `@smoke` 一個 SC-004 案例供 webkit 跑（plan 已知風險：Safari）
- [X] T040 [P] [US3] 新增 FR-039／G-4 案例（US3 情境 21）於 `frontend/e2e/us3.spec.ts`：`page.route` 使 `/api/v1/highways` 失敗——從未取得資料時進入錯誤狀態（「目前無法取得路況資料」＋「重試」），恢復後按「重試」同時重載交流道資料並顯示示意；已有結果後主資料重載失敗時沿用上次示意並顯示「更新失敗，顯示 n 分鐘前的資料」（路段與前方各一）
- [X] T041 [P] [US3] 單元測試 AC-U1、AC-U2：`frontend/tests/unit/updateCycle.spec.ts` 加「60 秒自動更新發生且完成後重新計時」（若既有案例已涵蓋——候選 `updateCycle.spec.ts:38`「updates every 60 s after initial load」、`:51`「manual refresh restarts the 60 s count」——確認後在任務旁明確標註對應案例檔名與行號，不得只寫「已涵蓋」）；`frontend/tests/unit/useResultUi.spec.ts` 加 AC-U2「切換前方距離後已展開的交流道保持展開」（實作對應：AC-U1＝`frontend/tests/unit/updateCycle.spec.ts:38`、`:51` 部分涵蓋＋新增 `:82`「完成後才重新計時」；AC-U2＝`frontend/tests/unit/useResultUi.spec.ts:138` 保留＋新增 `:253`、`:272`）

### Implementation for User Story 3

- [X] T044 [US3] `frontend/src/views/RouteResultView.vue`／`AheadResultView.vue` 點色段：`StripSegment` `select` → `useResultUi` 展開並 `highlighted`（`.flash`＋色段 `.vseg.hl` 光暈 `--ds-glow`，短暫）；以 `getBoundingClientRect` 判斷卡片未完整在視窗內才 `scrollIntoView`（FR-021，S3-03、S4-02）
- [X] T045 [US3] 摺疊列互動：`FoldRow` 點擊 → `useScrollAnchor.capture()` → `foldOpen` 加入該列全部 `names` → `restore()`；無再摺回控制（FR-017，S3-18）
- [X] T046 [US3] 視野維持接線：`frontend/src/views/RouteResultView.vue`、`AheadResultView.vue` 在自動更新套用新資料、手動重新整理完成、類別篩選切換、前方距離切換**改動資料前** `capture()`、改動後 `restore()`；保留 CSS `overflow-anchor` 輔助（FR-022，research R-4）
- [X] T047 [US3] 自動更新新事件：`fresh` 由 `frontend/src/domain/eventDiff.ts` 結果傳入 `verticalLayout`，`EventCard` 淡黃底（`@keyframes` 自 `--warn-bg`、`--ds-dur-new`）；事件解除時卡片與色段移除（SB 全域規則 13、US-04 邊界 1，S3-27、S3-28）
- [X] T049 [US3] 載入骨架：結果頁 `loading` 區塊改用 `VerticalSkeleton`（縱向軸線＋卡片佔位），首次查詢頁首資料時間「—」、無「重新整理」（001 D-10）；`SkeletonLoader` 若無其他用處則移除其結果頁用法（FR-030、G-3，S3-01）
- [X] T050 [US3] 主資料取不到（FR-039、G-4，data-model §4）：`frontend/src/stores/result.ts`（及 `frontend/src/stores/masterData.ts` 視需要加 `reload()`）——`loading` 時主資料失敗轉 `error`；`error` 下「重試」先 `masterData.reload()` 再取 status；`ready` 後主資料重載失敗沿用上次 `Highway` 與示意、`failedSince ??= now`；`frontend/tests/unit/resultMachine.spec.ts` 或 `frontend/tests/unit/stores.spec.ts` 加對應單元案例（FakeApi）
- [X] T051 [US3] 960px 版面與無橫捲（FR-027、FR-028）：兩個結果 view CSS 依 ui-contracts §2；車道欄 `--ds-w-lane`、中軸 `--ds-w-axis`；不設節點／卡片上限、不虛擬化；360px 起 `scrollWidth ≤ innerWidth`
- [X] T085 [US3] 窄螢幕卡片精簡樣式（US1 驗收觀察補任務，2026-12-14）：依 Prototype `@media (max-width:959px)` 的 `.vmap.m-d .vc .ev*`（雙向：類別 14px、摘要與位置 12px、徽章 22px、padding 6px 7px，收合時摘要與位置單行 `nowrap`＋`ellipsis`）與單向 `.vc .ev*`（15px／14px）規則，於 `frontend/src/components/EventCard.vue`／`VerticalMap.vue` 以 token 實作（新增所需 token 於 `tokens.css`）；e2e 補 375px 雙向卡片單行截斷斷言，並補國 2 雙向方向標籤「西向」「東向」斷言（US1 審查 R1）（FR-019、FR-027、AC-P26，對照 S3-40）

**Checkpoint**: `npx playwright test e2e/us3.spec.ts e2e/scroll-anchor.spec.ts` 與 `npm run test` 全綠；US1～US3 各自獨立可測。

---

## Phase 6: User Story 4 - 以里程範圍查詢路段路況 (Priority: P2)

**Goal**: 里程欄紅框顯示時機與「已離開過」重置規則、起迄相同且超出範圍提示、「改用路段查詢」不動里程子模式，以及 FR-A5～A7 已確認行為（FR-004～FR-009）。

**Independent Test**: 里程子模式依 AC-P1～AC-P9 鍵盤與滑鼠序列，檢查紅框、範圍文字與提示文字出現時機。

### Tests for User Story 4（先寫、先失敗）

- [X] T052 [P] [US4] 單元測試 `frontend/tests/unit/queryStore.spec.ts`（data-model §6 表逐列）：`resetForRouteQuery()` 只重設 ic 子模式（`mode='ic'`、國道＝判定國道或空、起迄空、`both=false`），km 子模式國道／方向／起迄／`touchedA/B` **不變**（改寫原 FR-035 斷言，001 FR-035 改版取代）；`setKmHighway` 清空方向、起迄、`touched=false`；`setMode` 不變；`setKmA/B` 只改值；`restoreQuery` lastQuery 為 km 時還原且 `touched=false`、為 ic 時 km 不變
- [X] T053 [P] [US4] 單元測試 `frontend/tests/unit/km.spec.ts` 補 FR-005（超出優先於起迄相同，70／70 提示「里程超出範圍，請修正」）、FR-007（絕對距離、等距取里程較小者、候選含系統交流道與端點「基隆端」「南港系統」）、FR-008（0 與 54.2 在範圍內、54.3 超出）、FR-009（7 字元上限、「1.2.3」→「1.2」、只有「.」視為未填）、12.345 截為 12.3
- [X] T054 [US4] 改寫 `frontend/e2e/us4.spec.ts`（R-8 行號：類別優先序 `57,125`、橫向示意 `59-60`；遵守 E2E 改寫守則）：AC-04（S1-16、S3-26 結果頁 15–30K）、AC-05（S1-13 錯誤與國 5 範圍、查詢不可按）〔回歸〕強度不變。FR-006（〔回歸〕001 FR-025～FR-029）由既有案例守住、不另寫：`frontend/e2e/us4.spec.ts:90`（方向選項、sanitize、最近交流道、提示序列）、`:128`（換國道清空）；`frontend/tests/unit/km.spec.ts` `sanitizeKm (FR-026)`、`guidance text sequence (FR-025, FR-027, FR-029)`、`direction options (FR-025)`、`queryStore km fields`（換國道清空）
- [X] T055 [P] [US4] 新增 v7 情境於 `frontend/e2e/us4.spec.ts`：AC-P1（S1-12）、AC-P2（S1-13「超出國道 5 號里程範圍（0–54.2K）」）、AC-P3、AC-P4、AC-P5（S1-14）、AC-P6（S1-15，含「最近交流道：坪林」與不顯示「起迄里程需不同」）、AC-P7（S1-20 子模式切換與「改用路段查詢」後里程值與紅框仍在）、AC-P8（S1-08 換國道 5→3→5 重置）、AC-P9（S1-22 修改查詢還原 30／15 無紅框；反向 ic 條件還原後里程欄不變）；US4 情境 12～16（12.345→12.3＋「最近交流道：坪林」；0／54.2 可查、54.3 紅框；「1.2.3」→「1.2」、>7 字元不接受、「.」視為未填；等距取小；「改用路段查詢」帶入國 3 後切回里程子模式國道／方向／里程／紅框不變，S1-19）

### Implementation for User Story 4

- [X] T056 [US4] `frontend/src/stores/query.ts:192-199` `resetForRouteQuery()` 移除 `resetKm()` 並更新註解（FR-004，research R-6）；`frontend/src/stores/locate.ts:241` 呼叫端註解同步；確認 `HomeRouteView.vue:294-307` 紅框與 `km.ts:87` 判定不需改（已符合）
- [X] T057 [US4] 若 T053／T055 揭露 FR-005～FR-009 與現況不符（research R-6 判定已符合），於 `frontend/src/domain/km.ts`、`frontend/src/components/KmInput.vue`、`frontend/src/views/HomeRouteView.vue` 修正；否則本任務以「只補測試」結案並在任務旁註記

**Checkpoint**: `npx playwright test e2e/us4.spec.ts` 與 `npm run test` 全綠。

---

## Phase 7: User Story 5 - 依類別篩選事件 (Priority: P2)

**Goal**: 全部取消只一組「未選擇任何類別」＋「全選」（位於方向小標列與示意之間），篩選後無事件文字改在方向小標列判斷；標籤列手機在示意上方、桌機在左欄（FR-031、FR-024 篩選部分、FR-027 標籤列位置）。

**Independent Test**: 雙向頭份↔新竹與通勤（國 3 南向木柵→安坑）逐一取消類別，檢查示意、卡片、方向小標列文字與全選按鈕。

### Tests for User Story 5（先寫、先失敗）

- [X] T058 [P] [US5] 單元測試：`frontend/tests/unit/filter.spec.ts` 加 AC-U4（更前方兩件距離相同時類別優先序高者入選，`filter.nearestBeyond`）與方向小標列判斷輸入（主範圍無事件／有事件但全屬未選／`noneSelected`）；既有案例不改
- [X] T059 [US5] 改寫 `frontend/e2e/us5.spec.ts`（R-8 行號：雙向兩區 `23,66-74,115-118`、橫向示意 `26,67,69,177`、類別優先序 `66,74,82,86`；遵守 E2E 改寫守則）：AC-16（S3-06 示意與列表只剩事故、壅塞標籤 2 件未選）、AC-17（自動更新後壅塞仍未選）、AC-P13（S3-27 未選類別新事件不唸、選回後 N1 出現）、US5 情境 7（前方篩選套用更前方、件數不變；S4-13／S4-14 方向小標列「前方 1 公里內，篩選的類別目前沒有狀況」）〔回歸〕強度不變
- [X] T060 [P] [US5] 新增 v7 情境於 `frontend/e2e/us5.spec.ts`：情境 5 雙向只選「事故」北向有事故、南向方向小標列「篩選的類別目前沒有狀況」（S3-10、S3-23 通勤）；情境 6 雙向五類全取消只有一組 `none-selected`（「未選擇任何類別」＋「全選」）位於 `direction-bar` 與 `vertical-map` 之間、示意照常、播報 `disabled`、按「全選」恢復五類（S3-11、S3-12、S3-25）；1440 寬標籤列在 `result-left`、375 寬在示意上方（FR-027）

### Implementation for User Story 5

- [X] T061 [US5] `frontend/src/domain/filter.ts:62-64` 空狀態判斷改輸出給 `DirectionBar` 的每方向 `sub`（路段「此範圍目前沒有狀況」／「篩選的類別目前沒有狀況」，前方「前方 N 公里內沒有狀況」／「前方 N 公里內，篩選的類別目前沒有狀況」），與 `vertical.ts` `dirCells` 整合（FR-024、FR-031，data-model §3.5）
- [X] T062 [US5] `frontend/src/components/EmptyState.vue` 用法：`RouteResultView.vue`、`AheadResultView.vue` 全部取消時只在 `direction-bar` 與 `vertical-map` 之間輸出一組 `data-region="none-selected"`（雙向也一組），移除 `RouteResultView.vue:6` 原位置與雙向兩組；`CategoryTagBar` 放 `result-left`（FR-031、FR-027）
- [X] T086 [US5] 類別標籤欄 ≥960px 直排樣式（US2 驗收觀察補任務，2026-12-14）：`frontend/src/components/CategoryTagBar.vue` 在 `result-left`、視窗 ≥960px 時改為整欄寬直排長條（每類一列、右側件數徽章，對照 S4-01、S4-08、S4-20、S3-02），<960px 維持換行膠囊；樣式只用 token（FR-027、FR-031）

**Checkpoint**: `npx playwright test e2e/us5.spec.ts` 全綠。

---

## Phase 8: User Story 6 - 語音播報路況摘要 (Priority: P3)

**Goal**: 播報規則不變；縱向改版後播報順序不依畫面位置、雙向分方向各唸（FR-032，回歸）。

**Independent Test**: 雙向汐止↔林口、S4 情境 A／I 按播報，比對摘要文字順序與內容。

### Tests for User Story 6（先寫）

- [X] T063 [US6] 檢視並調整 `frontend/e2e/us6.spec.ts` 選擇器（僅限縱向改版造成的區塊位置變動；遵守 E2E 改寫守則）：AC-18（S4-04「前方 3 公里有事故。」開頭、按鈕變停止）、AC-19（S4-07 自動唸新增壅塞）、AC-20（手動重新整理不自動播報）、AC-P12（S2-11 結束前方路況即停止；S3 自動播報開關仍為開）、US6 情境 6（S3-24 摘要「國 3 南向木柵到安坑，篩選的類別目前沒有狀況。」；S3-25 全取消播報不可按）、情境 7（S3-38 不支援語音時按鈕與開關隱藏、只留摘要）〔回歸〕強度不變
- [X] T064 [P] [US6] 新增 `frontend/e2e/us6.spec.ts` 案例 US6 情境 5：雙向汐止↔林口按「播報」→「停止」，摘要依播報順序、分方向各唸，與卡片上下位置無關（以逐字摘要斷言，ui-contracts §3.5 S3-16／S3-37），摘要顯示於按鈕旁；`frontend/tests/unit/summary.spec.ts` 不改（R-8）

### Implementation for User Story 6

- [X] T065 [US6] 確認 `frontend/src/domain/summary.ts`、`frontend/src/components/BroadcastBar.vue` 只依 `route.ts` 類別序事件清單（T015 保留）產生摘要、不讀 `VerticalView` 卡片欄順序；`BroadcastBar` 放 `result-left`（FR-032、FR-027）；如 T063／T064 失敗才修改，否則註記「只補測試」

**Checkpoint**: `npx playwright test e2e/us6.spec.ts` 全綠。

---

## Phase 9: User Story 7 - 收藏常用路段 (Priority: P3)

**Goal**: 名稱去空白、新收藏排最後、名稱可重複、已收藏優先於已滿（FR-033～FR-036，已符合補測試）；`aria-disabled` 與焦點（FR-037）；收藏 schema 版本與遷移（FR-038）。

**Independent Test**: 以鍵盤完成收藏、改名、刪除與「已收藏」按鈕操作，檢查焦點落點、名稱處理與清單順序；注入不同版本的 localStorage 收藏資料。

### Tests for User Story 7（先寫、先失敗）

- [X] T066 [P] [US7] 單元測試 `frontend/tests/unit/favoritesMigration.spec.ts`（data-model §5 表逐列）：`null`／storage 不可用／`JSON.parse` 失敗→0 筆不回寫；陣列（第 0 版）→`migrate[0→1]` 並回寫 `{version:1, items}`；物件無 `version` 有 `items`→第 0 版遷移；`version===1`（0.2.0 實際格式）原樣讀取不回寫；`version` 非整數／負數／無 `items` 陣列→0 筆；`version > 1`→0 筆；遷移時 `name` 去空白、空或 >20 字視為壞筆、缺 `id` 補 `fav-<序號>`、缺 `createdAt` 補當下；壞筆與重複 `id` 丟棄、保留前 10 筆；回寫失敗不拋錯；皆不拋錯（FR-038、001 FR-053／D-9）；另加 fast-check：任意 JSON 字串輸入 `parseFavoritesVersioned` 不拋錯且 `items.length ≤ 10`
- [X] T067 [P] [US7] 單元測試 `frontend/tests/unit/favorites.spec.ts`／`frontend/tests/unit/favoritesStore.spec.ts` 補 FR-033（去前後空白、全空白不可存、20 字於去空白後計）、FR-034（新收藏排最後、改名刪除不改序）、FR-035（名稱可重複、只依查詢條件判定已收藏）、FR-036（已滿 10 筆時已收藏優先）
- [X] T068 [P] [US7] 元件測試 `frontend/tests/unit/components/base.spec.ts` 加 `AppButton` `ariaDisabled`：輸出 `aria-disabled="true"`、無 `disabled` 屬性、可聚焦、click／Enter／Space 不 emit 且 `preventDefault`
- [X] T069 [US7] 改寫 `frontend/e2e/us7.spec.ts`（R-8 行號 `78,143,152,187,224`：`toBeDisabled()` → `toHaveAttribute('aria-disabled','true')` 並加 `not.toHaveAttribute('disabled')`；遵守 E2E 改寫守則）：AC-21（S5-01、S1-23）、AC-22（S3-39 不可按＋「常用路段已達 10 筆上限，請先刪除」）、AC-23（S3-22）、AC-P16（預設名「國 5 南向 15–30K」、`maxlength=20`、起迄互換視為同一筆「已收藏」）〔回歸〕強度不變
- [X] T070 [P] [US7] 新增 v7 情境於 `frontend/e2e/us7.spec.ts`：AC-P17（S5-03 全空白「儲存」不可按；「  通勤  」去空白儲存且可與既有同名；新收藏排最後 S1-23）、AC-P18（S5-01／S3-07 Enter 開 S5 焦點在輸入框且預填「國 1 北向 頭份→新竹」；儲存後「已收藏」`aria-disabled="true"`、無 `disabled`、`document.activeElement` 為該鈕非 BODY、toast「已加入常用路段」）、AC-P19（Enter／Space／點擊不開對話框、`scrollY` 不變、Shift+Tab 後 Tab 可聚焦、自動更新重繪後焦點不掉）、AC-P20（點收藏再取消焦點回「收藏」）、AC-P21（預設組 10 筆：常用路段進入「已收藏」可聚焦；國 5 南港系統→坪林「收藏」不可按＋上限提示，S1-18）、AC-P22（S5-05 刪除確認初始焦點「取消」、Esc 與取消不刪除且焦點回該列「刪除」）、AC-P23（S1-17 刪除後焦點落新的第一筆主按鈕；刪到 0 筆焦點落「常用路段」標題 `tabindex="-1"` 並出現「查詢路段後可按收藏」）、AC-P24（S5-04 改名開啟焦點在輸入框且全選；儲存後焦點回同列改名鈕）；US7 情境 13（`page.addInitScript` 注入 0.2.0 第 1 版 3 筆→照序列出可一鍵查詢；無版本陣列 3 筆→列出且 storage 補 `version:1`；其中 1 筆壞→2 筆；`version:2`→0 筆；皆無 console error）

### Implementation for User Story 7

- [X] T071 [US7] `frontend/src/domain/favorites.ts`：新增 `FAVORITES_VERSION = 1`、`MIGRATIONS: Record<number, (items: unknown[]) => unknown[]>`、`parseFavoritesVersioned(raw: string | null): { items: Favorite[]; migrated: boolean }`（data-model §5；key 維持 `freeway.favorites.v1`）；取代 `favorites.ts:139-158` 讀取；`frontend/src/stores/favorites.ts:188` 讀取改用之，`migrated` 時立即回寫（失敗不致錯）；使 T066 通過
- [X] T072 [US7] `frontend/src/components/AppButton.vue` 新增 `ariaDisabled` prop（輸出 `aria-disabled="true"`、不輸出 `disabled`、攔截 click／Enter／Space、外觀沿用 disabled 樣式 token）；`frontend/src/views/RouteResultView.vue:268` 收藏鈕「已收藏」改用 `ariaDisabled`（滿 10 筆未收藏維持原生不可按＋`fav-hint`）；儲存後焦點留在該鈕（FR-037、FR-036，ui-contracts §3.2 result-header、§5 S5）
- [X] T073 [US7] `frontend/src/views/HomeRouteView.vue:171-178` 刪除後 `focusItem(index)` 改 `focusItem(0)`（新的第一筆主按鈕），0 筆維持落「常用路段」標題（FR-037）；確認 `AppDialog.vue`、`ConfirmDialog.vue`、`FavoriteNameDialog.vue` 既有焦點行為（research R-6 已符合）不需改

**Checkpoint**: `npx playwright test e2e/us7.spec.ts` 與 `npm run test` 全綠；所有 story 獨立可測。

---

## Phase 10: Polish & Cross-Cutting Concerns

**Purpose**: 並列比對 102 張、RWD、無障礙、效能量測、全量回歸、回寫。

- [X] T074 [P] 重寫 `frontend/e2e/helpers/screens.ts` 為 v7 截圖索引（`.specify/context/freeway-cms-web/v7/handoff-notes.md`「截圖索引」105 列扣除 S2-05〔展示控制〕、S3-40、S4-25〔375px 操作對照〕＝**102 列**）：每列含檔名、路由／fixture 情境（含 J、K）、重現操作、預期 `data-region` 序列與逐字文案（ui-contracts §3～§5）；D-1～D-3、D-5、001 D-12／D-14 核准差異於該列註記並以實作值斷言
- [X] T075 `frontend/e2e/compare.spec.ts`（`compare.spec.ts:15,38`）改指 `.specify/context/freeway-cms-web/v7/prototype/screens`、依 T074 102 列輸出同名 full-page 截圖到 `test-results/compare/`（1440×900、chromium），DOM 斷言區塊順序與逐字文案；`frontend/package.json` `e2e:compare` 檢查數 56→**102**（SC-003）
- [X] T076 [P] 改寫 `frontend/e2e/responsive.spec.ts`（R-8 行號 `120-127,154`；遵守 E2E 改寫守則）：360／375／960／1440／1728 寬度下 S1、S3（單向、雙向全展開）、S4 情境 A 斷言 `document.documentElement.scrollWidth <= window.innerWidth`；≥960px 雙欄（左欄標籤／播報／前方距離）、<960px 單欄標籤列在示意上方（SC-005、FR-027）
- [X] T077 [P] 改寫 `frontend/e2e/smoke.spec.ts:57` 類別優先序斷言為縱向欄位排序（遵守 E2E 改寫守則）；確認 `@smoke` 子集含 T039 的 SC-004 案例且於 webkit／Pixel 7／iPhone 14 專案執行
- [X] T078 [P] 新增 `frontend/e2e/a11y.spec.ts`（SC-008、FR-021、FR-037，quickstart §5.5）：`new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa']).analyze()`，`impact ∈ {critical, serious}` 違規須為 0；狀態清單逐一為獨立 test：S1 交流道子模式、S1 里程子模式含紅框、S2 未定位、S2 例外（拒絕定位）、S3 單向、S3 雙向、S3 展開卡片、S3 含摺疊列（汐止→新竹）、S4 情境 A、S5 收藏對話框、S5 刪除確認；另一案以鍵盤 Tab 到色段按 Enter，斷言對應卡片展開鈕 `aria-expanded="true"`
- [X] T079 [P] 新增 `frontend/e2e/perf.spec.ts`（SC-006，research R-12、quickstart §5.4）：通過條件案例——`request.get('/api/v1/highways')` 與 `/api/v1/highways/1/status` 暖快取 → `page.goto('/route?hw=1&from=基隆端&to=高雄端')` → `waitForFunction` 等 `[data-region="vertical-map"] [data-anc]` 最末節點存在且 `document.fonts.status==='loaded'` 回傳 `performance.now()`；連跑 3 次取中位數 ≤ 2000ms；結果與瀏覽器版本寫入 `test-results/perf/sc006.json`。`@observe` 案例（不擋驗收、預設不在 CI 跑）：`PerformanceObserver('longtask')` 記最長任務、rAF 計最低 1 秒 fps、`scrollBy` 每 16ms 40px 到底再回頂，寫入 `test-results/perf/sc006-observe.json`，> 200ms 或 < 30fps 時輸出警告
- [X] T080 E2E 改寫稽核（SC-007）：`git diff 0.2.0 -- frontend/e2e frontend/tests` 逐處核對——被改的斷言都落在 research R-8 行號或 spec「對 001／002 的影響」表條目；無斷言被刪除或放寬（`expect` 數不減、無 `toHaveText`→`toContainText`／`toBeVisible` 降級）；另核對 `git diff 0.2.0 -- backend/tests`：只有 T084 的 fixture 路徑顯式化與新增檔，既有斷言未改；前端單元測試差異只限 R-8 所列（含 T006 逐案具名與「實作期補登」）者；不符者回補
- [X] T081 全量回歸：`cd backend && uv run pytest`；`cd frontend && npm run test && npm run lint && npm run typecheck && npm run e2e && npm run e2e:compare`；`npx playwright test e2e/a11y.spec.ts e2e/responsive.spec.ts e2e/scroll-anchor.spec.ts e2e/perf.spec.ts` 全綠（SC-001～SC-008）；`check-no-hardcoded-colors.mjs` 通過（色碼只在 `tokens.css`）
- [X] T082 依 `specs/003-vertical-mileage-v7/quickstart.md` §4 手動走查 1～11（fixture 模式 1440×900），逐列核對預期；不符者回到對應 story 修正
- [X] T083 產出 `specs/003-vertical-mileage-v7/handback-to-sa.md`（quickstart §6；格式依 `.specify/context/freeway-cms-web/v7/AGENTS.md`「回寫給 SA」原文範本）：鎖定來源 v7 與兩個 sha256（storyboard `033fa836a8be2468a0631157eb6a915c42075e9d7006f717e25a6c2960f45988`、prototype `9d298e634790d9a13f464077adda55d1078c2cecd14b46631897a5aa69e7f401`）、開發位置（repo／`specs/003-vertical-mileage-v7/`／分支 `003-vertical-mileage-v7`）；ID 沿用 spec：D-1、D-2 類型「決策」（業務決策；D-1 併列 002 R-03 與 R-07），D-3、D-4、D-5 類型「偏離」，G-1～G-5 類型「缺口」；每列填來源錨點、來源原文、開發處置、理由（source-package §6 對照表）

**Checkpoint**: T080 稽核無不符、T081 全量回歸全綠（SC-001～SC-008）、T082 走查無不符、`handback-to-sa.md` 已產出。

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**：無相依。T003 依 T002；T004 依 T003；T084 與 T004 同一變更（T004 改預設後 T084 須同時完成才維持綠燈）；T005、T006 依 T004、T084。
- **Foundational (Phase 2)**：依 Setup 完成——**阻擋所有 story**。測試 T009～T013 先於實作 T014～T018；T042 與 T009～T013 同為測試先行；T014 先於 T015、T016；T019～T022 依 T014；T048 依 T019（`OverlapLabel`、`LaneTrack`）；T043 依 T042、T017（`boardsOpen`）；T023 依 T015～T021、T043、T048；T024 依 T023。
- **User Stories (Phase 3～9)**：皆依 Foundational。建議依優先序 US1 → US2 → US3 → US4 → US5 → US6 → US7 循序（實作迴圈以每個 Checkpoint 切分）。
- **Polish (Phase 10)**：依全部 story 完成；T074 先於 T075；T080 先於 T081；T083 最後。

### User Story Dependencies

- **US1 (P1)**：Foundational 後即可；不依其他 story（AC-P27 所需重疊標籤／子車道 T048 已在 Phase 2）。
- **US2 (P1)**：Foundational 後即可；不依其他 story（其他看板訊息收合元件 T043 已在 Phase 2）。
- **US3 (P1)**：Foundational 後即可；與 US1、US2 共用 `RouteResultView.vue`／`AheadResultView.vue`（同檔需循序）。
- **US4 (P2)**：只動首頁表單與 store，與 US1～US3 無檔案衝突，可並行。
- **US5 (P2)**：依 Foundational 的 `DirectionBar`；改兩個結果 view（與 US1～US3 同檔需循序）。
- **US6 (P3)**：依 T015（播報事件清單保留類別序）。
- **US7 (P3)**：只動收藏相關檔案與 `RouteResultView.vue:268`、`HomeRouteView.vue`；可與 US4 並行。

### Within Each User Story

- 測試先寫並確認失敗 → domain／store → 元件 → view 接線
- 同一 view 檔（`RouteResultView.vue`、`AheadResultView.vue`）的任務不可並行

### Parallel Opportunities

- Setup：T005、T007、T008 可並行（T004、T084 完成後）
- Foundational：T009～T013、T042 測試可並行；T019～T022 元件可並行（T048 接在 T019 後、T043 可與 T020～T022 並行）
- US4（T052、T053、T055）與 US7（T066～T068、T070）可在 US1～US3 進行時並行（不同檔案）
- Polish：T074、T076～T079 可並行

---

## Parallel Example: Foundational

```bash
# 測試先行（不同檔案）：
Task: "T009 vertical.spec.ts 單元測試"
Task: "T010 verticalFold.spec.ts 摺疊與逐段相鄰"
Task: "T011 vertical.property.spec.ts fast-check 性質 1～7"
Task: "T012 useResultUi.spec.ts"
Task: "T013 scrollAnchor.spec.ts"
Task: "T042 boardMessageList.spec.ts"

# vertical.ts 完成後元件並行：
Task: "T019 VerticalMap 系列元件"
Task: "T020 StripSegment 縱向"
Task: "T021 EventCard variant"
Task: "T022 verticalMap.spec.ts"
```

## Parallel Example: User Story 7

```bash
Task: "T066 favoritesMigration.spec.ts（含 fast-check）"
Task: "T067 favorites.spec.ts／favoritesStore.spec.ts 補 FR-033～FR-036"
Task: "T068 base.spec.ts AppButton ariaDisabled"
```

---

## Implementation Strategy

### MVP First（US1）

1. Phase 1 Setup → Phase 2 Foundational（縱向示意骨幹、刪除橫向示意）
2. Phase 3 US1 → **STOP and VALIDATE**：`e2e/us1.spec.ts` 全綠
3. 可展示：交流道查詢單向／雙向縱向示意

### Incremental Delivery

1. US2（前方縱向示意）→ US3（完整示意行為、視野維持、主資料錯誤）→ 三個 P1 完成即覆蓋全部結果頁
2. US4（里程表單修正）→ US5（篩選空狀態）→ US6（播報回歸）→ US7（收藏焦點與遷移）
3. Polish：並列比對 102 張、RWD、a11y、效能、回歸稽核、handback

### 需求追溯（FR／SC → 任務）

| 需求 | 任務 |
|---|---|
| FR-001 | T009、T011、T014、T036、T037 |
| FR-002 | T021、T030、T037 |
| FR-003 | T025、T027 |
| FR-004 | T052、T055、T056 |
| FR-005～FR-009 | T053、T055、T057 |
| FR-010～FR-013 | T030、T032、T033、T035 |
| FR-014 | T009、T011、T037 |
| FR-015 | T022、T027、T037 |
| FR-016 | T009、T014、T019、T037 |
| FR-017 | T010、T011、T037、T045 |
| FR-018 | T009、T019、T026、T028、T048 |
| FR-019 | T009、T026、T028 |
| FR-020 | T021、T030 |
| FR-021 | T020、T037、T044、T078 |
| FR-022 | T013、T018、T038、T039、T046 |
| FR-023 | T009、T030、T037 |
| FR-024 | T009、T032、T037、T061 |
| FR-025 | T042、T043、T035、T037 |
| FR-026 | T012、T017、T037 |
| FR-027 | T033、T051、T060、T062、T076 |
| FR-028 | T051、T079 |
| FR-029 | T031、T034 |
| FR-030 | T037、T049 |
| FR-031 | T060、T061、T062 |
| FR-032 | T015、T063、T064、T065 |
| FR-033～FR-036 | T067、T069、T070 |
| FR-037 | T068、T070、T072、T073、T078 |
| FR-038 | T066、T070、T071 |
| FR-039 | T040、T050 |
| G-1～G-5 | G-1 T010、T037；G-2 T031、T034；G-3 T037、T049；G-4 T040、T050；G-5 T009、T030 |
| US2 情境 7（AC-P28 預期「39–41K（中和–土城）」，D-3） | T030 |
| US2 情境 11（G-2 三條標示排序） | T031、T034 |
| US3 情境 19（單向無事件 S3-20／21） | T037、T022、T027 |
| US3 情境 20（載入骨架 S3-01） | T037、T049 |
| US3 情境 21（交流道主資料取不到 G-4） | T040、T050 |
| US3 情境 22（系統交流道與國道端點，FR-016） | T009、T037 |
| SC-001／SC-002 | 各 story 測試任務、T041、T081 |
| SC-003 | T074、T075 |
| SC-004 | T038、T039 |
| SC-005 | T026、T037、T076 |
| SC-006 | T079 |
| SC-007 | T084、T006、T080、T081 |
| SC-008 | T001、T078 |

---

## Notes

- [P] = 不同檔案、無未完成相依；[USk] 對應 spec user story
- 每個 Checkpoint 是實作迴圈的切分點（sdd-implementer 一次一個 phase）
- 不改 `.specify/context/` 來源檔與 `specs/001-*`、`specs/002-*`；實作與來源不同處只登記 D-ID／G-ID，彙整到 T083
- 色碼只在 `tokens.css`；元件一律用 token 與共用元件（sdd-code-reviewer 附帶檢查）
